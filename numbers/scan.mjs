import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, relative, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { inspect, confirm, crop } from './measure.mjs'

const json = x=>JSON.stringify(x,null,2)
const modulePath = (out,path)=>'./'+relative(resolve(out),resolve(path)).replaceAll('\\','/')
async function visit(browser, options, state, run) {
  const {width,locale,value}=state
  const page=await browser.newPage({viewport:{width,height:options.height??800},deviceScaleFactor:1,locale,
    reducedMotion:'reduce'})
  page.setDefaultTimeout(8000)
  try {
    const url=options.url.replaceAll('{value}',encodeURIComponent(value)).replaceAll('{locale}',encodeURIComponent(locale))
    if (options.flow) {
      const setup=(await import(pathToFileURL(resolve(options.flow)))).default
      await setup(page,{url,...state})
    } else {
      const response=await page.goto(url,{waitUntil:'load'})
      if (response && !response.ok()) throw Error('HTTP '+response.status())
    }
    const obs=await inspect(page,options.selector)
    return await run(page,obs)
  } finally { await page.context().close() }
}

// Test contract: preserve the observed token(s), even if a fix changes the markup.
// A missing target or an indeterminate probe must never quietly turn a test green.
export async function replay(spec) {
  const browser=await chromium.launch()
  try {
    return await visit(browser,{...spec,url:process.env.BF_URL||spec.url},spec.state,async(page,obs)=>{
      const matches=obs.rows.map((row,i)=>({row,i})).filter(x=>x.row.text===spec.text)
      if(matches.length!==spec.count) throw Error('INCONCLUSIVE: expected '+spec.count+' occurrence(s) of '+spec.text+', got '+matches.length)
      for (const {row,i} of matches) {
        const proof=await confirm(page,obs,i)
        if (proof.status==='unknown') throw Error('INCONCLUSIVE: '+proof.reason)
        if (proof.status==='fail') throw Error('UNREADABLE: '+row.kind+' '+row.text+' at '+row.target)
      }
    })
  } finally { await browser.close() }
}

function regression(out, options, state, rows, row) {
  const {url,selector,height}=options
  const spec={url,selector,height,state,text:row.text,count:rows.filter(x=>x.text===row.text).length}
  const source=modulePath(out,fileURLToPath(import.meta.url))
  const flow=options.flow?'fileURLToPath(new URL('+json(modulePath(out,options.flow))+',import.meta.url))':'undefined'
  return "import test from 'node:test'\nimport { fileURLToPath } from 'node:url'\n"+
    'import { replay } from '+json(source)+'\n\nconst spec = '+json(spec)+'\n'+
    'spec.flow = '+flow+'\n'+
    "test('Show the whole amount '+spec.text,()=>replay(spec))\n"
}

export function matrix({widths,locales,values}) {
  return widths.flatMap(width=>locales.flatMap(locale=>values.map(value=>({width,locale,value}))))
}

export async function scan(browser, options, states=matrix(options)) {
  const {out}=options
  await mkdir(out,{recursive:true})
  const evidence={schema:1,chromium:browser.version(),height:options.height??800,dpr:1,states:[],findings:[],unknown:[],dismissed:[]}
  const {unknown,findings}=evidence
  const groups=new Map(), emitted=new Map()
  const isSame=(a,b)=>a.kind===b.kind && a.target===b.target
  const read=async state=>visit(browser,options,state,(_,obs)=>obs.rows)
  for(const state of states) {
    let rows
    try { rows=await read(state) }
    catch(error) { unknown.push({state,reason:error.message});continue }
    evidence.states.push({state,rows:rows.map(({chars,...info})=>info)})
    if (!rows.length) unknown.push({state,reason:'No supported numeric text in viewport'})
    for(const row of rows) {
      if (row.unknown) { unknown.push({state,reason:row.unknown,target:row.target}); continue }
      if (!row.kind) continue
      const key=JSON.stringify([row.kind,row.target])
      if (!groups.has(key)) groups.set(key,[])
      groups.get(key).push({state,row})
    }
  }

  for(const group of groups.values()) {
    // Find the smallest failing magnitude in the supplied set, then the widest
    // failing viewport. Reduce only within the supplied width/value envelope.
    const priority=options.locales??[...new Set(states.map(s=>s.locale))]
    group.sort((a,b)=>priority.indexOf(a.state.locale)-priority.indexOf(b.state.locale)||
      Math.abs(a.state.value)-Math.abs(b.state.value)||b.state.width-a.state.width)
    const {row,state:seed}=group[0]
    let state={...seed}, neighbor, attempts=0
    const trace=[]
    async function tryState(next) {
      const rows=await read(next)
      attempts++
      const match=rows.find(x=>x.target===row.target)
      const result=!match||match.unknown?'unknown':isSame(match,row)?'candidate':match.kind?'other':'clear'
      trace.push({state:next,result,text:match?.text})
      return result
    }
    try {
      const {value,locale,width}=seed
      const bound=Math.min(...states.map(s=>Math.abs(s.value)))
      if (options.minimize!==false && Number.isFinite(value) && Math.abs(value)>bound) {
        let lo=Math.ceil(bound), hi=Math.abs(value)
        const signed=x=>Math.sign(value)*x
        while (hi-lo>=1 && attempts<30) {
          const mid=attempts===0?lo:Math.floor((lo+Math.floor(hi))/2)
          const test={width,locale,value:signed(mid)}
          const v=await tryState(test)
          if (v==='candidate') {hi=mid; state=test}
          else if (v==='clear') {lo=mid+1; neighbor=test}
          else break
        }
      }
      const wider=[...new Set(states.map(s=>s.width))].filter(x=>x>width).sort((a,b)=>a-b)
      if(options.minimize!==false && wider.length) {
        let lo=width,hi=wider[0]
        if (await tryState({...state,width:hi})==='clear') {
          neighbor={...state,width:hi}
          while(hi-lo>1 && attempts<44) {
            const mid=Math.floor((hi+lo)/2), test={...state,width:mid}
            const v=await tryState(test)
            if (v==='candidate') {lo=mid; state=test}
            else if (v==='clear') {hi=mid; neighbor=test}
            else break
          }
        }
      }
      const verify=async s=>visit(browser,options,s,async(page,obs)=>{
        const index=obs.rows.findIndex(r=>!r.unknown && isSame(r,row))
        if(index<0) return {proof:{status:'unknown',reason:'Candidate did not reproduce'}}
        const target=obs.rows[index], proof=await confirm(page,obs,index)
        if(proof.status!=='fail') return {proof}
        const path='failure-'+(findings.length+1)
        const file=path+'.png'
        await writeFile(join(out,file),await crop(page,target))
        // One test covers every occurrence of an identical amount in this state.
        const source=regression(out,options,s,obs.rows,target)
        const test=emitted.get(source)??path+'.test.mjs'
        if (!emitted.has(source)) {
          await writeFile(join(out,test),source)
          emitted.set(source,test)
        }
        return {target,proof,file,test}
      })
      let check=await verify(state)
      if(check.proof.status!=='fail' && trace.length) {
        state=seed
        neighbor=undefined
        check=await verify(seed)
      }
      if(check.proof.status==='fail') {
        findings.push({state,seed,neighbor,trace,candidates:group.length,...check})
      } else {
        const sink=check.proof.status==='unknown'?unknown:evidence.dismissed
        sink.push({state,target:row.target,...check.proof})
      }
    } catch(error) { unknown.push({state,target:row.target,reason:error.message}) }
  }
  evidence.status=findings.length?'fail':unknown.length?'unknown':'clear'
  await writeFile(join(out,'evidence.json'),json(evidence)+'\n')
  return evidence
}
