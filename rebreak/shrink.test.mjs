import test from 'node:test'
import assert from 'node:assert/strict'
import { shrink } from './shrink.mjs'
import { selectDifference, emitTest } from './reduce.mjs'

test('deletes irrelevant chunks but retains prerequisite actions and order',async()=>{
  const list=Array.from({length:30},(_,i)=>({method:i?'click':'goto',i}))
  const result=await shrink(list,async subset=>({same:[4,7,19].every(i=>subset.includes(list[i]))}),96)
  assert.deepEqual(result.kept,[0,4,7,19])
  assert.ok(result.complete)
  assert.equal(result.attempts.length,new Set(result.attempts.map(x=>x.ids.join())).size)
  const limited=await shrink(list,async () => ({same:false}),1)
  assert.equal(limited.complete,false)
  assert.equal(limited.kept.length,list.length)
})

test('reject unrelated pages, multiple differences, missing checkpoints and wrong expected values',()=>{
  const observe=(arr,route='/')=>({route,fields:new Map(arr.map((x,i)=>['id'+i,x]))})
  const cmp=(a,b,expected)=>selectDifference(observe(a),observe(b),true,expected)
  assert.throws(()=>cmp(['1','2'],['2','4']))
  assert.throws(()=>cmp(['1'],[]))
  assert.throws(()=>cmp(['1'],['2'],'3'))
  assert.throws(()=>selectDifference(observe(['1']),observe(['2'],'/other'),true))
  assert.equal(cmp(['1','2'],['1','4'],'4').before,'2')
})
test('generated assertions stay literal, portable and readable',()=>{
  const spec=emitTest({title:"Sam's order",changes:{after:'a "quoted" price',locator:'page.getByTestId("total")'},actions:[],viewport:{width:900,height:720},locale:'en-US'})
  assert.ok(spec.includes(JSON.stringify('a "quoted" price')))
  assert.doesNotMatch(spec,/rebreak|https?:\/\//i)
})

test('form assertions preserve meaningful whitespace',()=>{
  const field=value=>({route:'/',fields:new Map([['input',value]])})
  const pair=[field('Ada Lovelace'),field('Ada  Lovelace'),true]
  assert.throws(()=>selectDifference(...pair,'Ada Lovelace','value'))
  assert.equal(selectDifference(...pair,'Ada  Lovelace','value').after,'Ada  Lovelace')
})
