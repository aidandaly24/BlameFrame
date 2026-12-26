import { chromium } from 'playwright'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { audit } from './stock.mjs'
import render, { cases } from './cases.mjs'

import { inspect, confirm } from './measure.mjs'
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
      const page=await browser.newPage({viewport:{width:state.width,height:800},locale:state.locale})
      await render(page,{...state,url})
      return page
    }
    const stock = await timed(()=>audit({browser,id,states,open,out}))
    const log = JSON.parse(await readFile(join(out,'observations.json'))).log
    console.log('STOCK',JSON.stringify({id,...stock,n:log.length,errors:log.filter(x=>x.error).length,example:log[0]}))
    const state={width:cases[name].widths[0],value:cases[name].values.at(-1),locale:cases[name].locales[0]}
    const page=await open(state), obs=await inspect(page)
    for (const [i,row] of obs.rows.entries()) {
      const result=await confirm(page,obs,i)
      console.log('SAMPLE',JSON.stringify({id,row,result}))
    }
    await page.context().close()
    viewsById[id]={stock}
    await write(join(out,'findings.json'),stock)
  }
} finally { await browser.close() }
