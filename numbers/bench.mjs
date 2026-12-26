import { inspect } from './measure.mjs'
import { scan } from './scan.mjs'
import { spawnSync } from 'node:child_process'
import { strict as assert } from 'node:assert'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { audit } from './stock.mjs'
import render, { cases } from './cases.mjs'

const root = 'out/numbers'
const views = [
  ['B6','report',true], ['N7','home',false], ['L2','store',false],
  ['H5','home',true], ['X3','store',true], ['W9','report',false]
]
const viewsById = {}
const moneyURL = (name,fixed) => 'https://example.invalid/'+name+(fixed?'?fixed':'')
const browser = await chromium.launch()
console.log('ENV',process.version,browser.version(),process.env.GITHUB_SHA)
const write = async (file,v)=> writeFile(file,JSON.stringify(v,null,2)+'\n')
function grid({widths,locales,values}) {
  const list = widths.flatMap(width=>locales.flatMap(locale=>values.map(value=>({width,locale,value}))))
  let seed = 1226
  for(let n=list.length-1;n>0;n--){
    seed = (Math.imul(seed,1664525)+1013904223)>>>0
    const j = seed%(n+1)
    ;[list[n],list[j]]=[list[j],list[n]]
  }
  return list
}

async function timed(fn) {
  let handle
  const start = performance.now()
  try {
    const results = await Promise.race([fn(),new Promise((_,reject)=>{
      handle=setTimeout(()=>reject(Error('30s budget exhausted')),30000)
    })])
    return {ms:Math.round(performance.now()-start),results}
  } finally { clearTimeout(handle) }
}

try {
  for(const [id,name,fixed] of views) {
    const out = join(root,id,'stock'), url=moneyURL(name,fixed)
    const states=grid(cases[name])
    await mkdir(out,{recursive:true})
    const open = async state=>{
      const page=await browser.newPage({viewport:{width:state.width,height:800},locale:state.locale,reducedMotion:'reduce'})
      await render(page,{...state,url})
      return page
    }
    const stock = await timed(()=>audit({browser,id,states,open,out}))
    const log = JSON.parse(await readFile(join(out,'observations.json'))).log
    console.log('STOCK',JSON.stringify({id,...stock,n:log.length,errors:log.filter(x=>x.error).length}))
    const dir=join(root,id,'probe')
    const options={url,flow:'numbers/cases.mjs',out:dir,...cases[name]}
    const test=await timed(()=>scan(browser,options,states))
    const {findings,unknown,states:samples,dismissed,status}=test.results
    console.log('PROBE',JSON.stringify({id,status,ms:test.ms,n:samples.length,unknown:unknown.slice(0,3),dismissed,
      count:unknown.length,findings:findings.map(({seed,state,neighbor,candidates,target,proof})=>({seed,state,neighbor,candidates,text:target.text,kind:target.kind,proof}))}))
    viewsById[id]={name,fixed,stock:{...stock,completed:log.length,errors:log.filter(x=>x.error).length},
      probe:{ms:test.ms,n:samples.length,status,unknown:unknown.length,results:findings.map(({state,target,neighbor})=>({state,text:target.text,kind:target.kind,neighbor}))}}
    const tests=new Set()
    for (const item of findings) {
      if (tests.has(item.test)) continue
      tests.add(item.test)
      const file=resolve(dir,item.test)
      const attempt=target=>spawnSync(process.execPath,['--test',file],{encoding:'utf8',env:{...process.env,BF_URL:target},timeout:20000})
      const red=attempt(url), green=attempt(moneyURL(name,true))
      console.log('REPLAY',id,item.test,red.status,green.status,red.stdout.match(/UNREADABLE: [^']+/)?.[0]?.slice(0,120))
      if (!red.stdout.includes('UNREADABLE:') || green.status!==0) console.log(red.stdout,green.stdout)
      assert.equal(red.status,1)
      assert.ok(red.stdout.includes('UNREADABLE: '+item.target.kind))
      assert.equal(green.status,0)
      viewsById[id].replay={red:red.status,green:green.status,observed:red.stdout.includes('UNREADABLE:')}
      await writeFile(join(dir,item.test+'.log'),red.stdout+'\n'+green.stdout)
    }
    assert.equal(tests.size,fixed?0:1)
    await write(join(out,'findings.json'),stock)
  }
  await write(join(root,'summary.json'),viewsById)
  for(const [id,{name,fixed,stock,probe,replay}] of Object.entries(viewsById)) {
    assert.equal(stock.completed,24)
    assert.equal(stock.errors,0)
    assert.equal(probe.n,24)
    if (fixed) {
      assert.equal(probe.status,'clear',id)
      continue
    }
    const expected={store:'covered',home:'split-sign',report:'clipped'}[name]
    assert.ok(probe.results.some(item=>item.kind===expected),id)
    assert.deepEqual(replay,{red:1,green:0,observed:true})
    const {state,text,neighbor}=probe.results[0]
    const page=await browser.newPage({viewport:{width:state.width,height:800},locale:state.locale})
    await render(page,{...state,url:moneyURL(name,false)})
    const visible=await page.getByText(text,{exact:true}).first().isVisible()
    console.log('VISIBLE',id,text,visible)
    viewsById[id].visible=visible
    assert.ok(visible)
    if(neighbor) {
      await page.setViewportSize({width:neighbor.width,height:800})
      await render(page,{...neighbor,url:moneyURL(name,false)})
      const {rows}=await inspect(page)
      assert.ok(rows.length && rows.every(row=>!row.kind && !row.unknown))
      console.log('NEIGHBOR',id,JSON.stringify(neighbor),rows[0].text)
    }
    await page.context().close()
  }

  await write(join(root,'summary.json'),viewsById)
} finally { await browser.close() }
