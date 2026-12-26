#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { mkdir, readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verify, withRevisions } from './verify.mjs'
import { prove } from './prove.mjs'

const usage=`Rebreak • Check whether a test notices a fix
  rebreak verify test.spec.ts --before URL --after URL [--grep name]
  rebreak make session.ts --before URL --after URL [--weak old.spec.ts]
  rebreak record session.ts -- [-s=name] open URL [--browser=chrome]
  rebreak init                   install a project-local agent skill
  rebreak demo                   run the included checkout

Replace both URLs with --before-ref SHA --after-ref SHA --start 'npm run start'
The command must serve the app in the foreground on 127.0.0.1:$PORT.
Use only disposable data, trusted revisions and scripts. Actions are repeated.

make options
  --target 'page.getByTestId("total")'   default: one changed text-only test ID
  --check text|value|lines               value and lines require --target
  --expect '$48.00'                      otherwise propose the fixed version's text
  --ready 'page.getByRole("heading")'    wait for a specific UI checkpoint
  --title TEXT  --width 1280  --height 800  --locale en-US
  --settle 150  --step-timeout 1800  --budget 48
both commands
  --out DIR  --repeat 2  --timeout 30000   timeouts in milliseconds
Exit codes: 0 caught, 1 missed or regressed, 2 inconclusive or invalid input.`

const string={type:'string'}
const fields='before after before-ref after-ref start out repeat timeout title weak grep width height locale settle step-timeout budget target expect ready check'.split(' ')
function integer(a,key,fallback,min=1,max=600000) {
  const n=Number(a[key]??fallback)
  if(!Number.isSafeInteger(n)||n<min||n>max) throw Error('Invalid --'+key)
  return n
}
function validate(url) {
  const u=new URL(url)
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash)
    throw Error('Supply HTTP(S) base URLs without credentials, query or hash')
  return u.href
}
export async function main(args) {
  const {values:a,positionals:[cmd,path,...extra]}=parseArgs({args,allowPositionals:true,
    options:{help:{type:'boolean',short:'h'},...Object.fromEntries(fields.map(k=>[k,string]))}})
  if(a.help||!cmd||cmd==='help') { console.log(usage); return 0 }
  if(cmd==='demo') { await import('./demo.mjs'); return 0 }
  if(cmd==='init') {
    const dir=resolve('.agents/skills/rebreak')
    await mkdir(dir,{recursive:true})
    const tool=fileURLToPath(new URL('./cli.mjs',import.meta.url))
    const skill=(await readFile(new URL('./SKILL.md',import.meta.url),'utf8')).replaceAll('node rebreak/cli.mjs','node '+JSON.stringify(tool))
    await writeFile(join(dir,'SKILL.md'),skill,{flag:'wx'})
    console.log('Installed '+dir)
    return 0
  }
  if(!['verify','make'].includes(cmd)||!path||extra.length) throw Error(usage)
  const refs=a['before-ref']||a['after-ref']||a.start
  if(refs && (a.before||a.after)) throw Error('Choose URLs or Git refs')
  if(!refs && !(a.before&&a.after)) throw Error('Provide --before and --after')
  const repeat=integer(a,'repeat',2,1,20), timeout=integer(a,'timeout',30000)
  let out=a.out
  if(!out) {
    await mkdir('out',{recursive:true})
    out=await mkdtemp(join('out','rebreak-'))
  } else await mkdir(out,{recursive:true})
  const revisions=refs?{beforeRef:a['before-ref'],afterRef:a['after-ref']}:undefined
  const run=async pair=>{
    const opts={...pair,out,repeat,timeout,revisions}
    if(cmd==='verify') {
      const result=await verify({...opts,spec:path,grep:a.grep})
      await writeFile(join(out,'evidence.json'),JSON.stringify({...result,revisions},null,2)+'\n')
      return result
    }
    return prove({...opts,flow:path,title:a.title||'Regression check',weak:a.weak,
      target:a.target,check:a.check,expected:a.expect,ready:a.ready,locale:a.locale||'en-US',
      viewport:{width:integer(a,'width',1280,1,4096),height:integer(a,'height',800,1,4096)},
      settle:integer(a,'settle',150,0),stepTimeout:integer(a,'step-timeout',1800),budget:integer(a,'budget',48,0,500)})
  }
  let result
  try {
    result=refs?await withRevisions({...revisions,start:a.start,timeout},run)
      :await run({before:validate(a.before),after:validate(a.after)})
  } catch (e) {
    await writeFile(join(out,'error.json'),JSON.stringify({verdict:'inconclusive',reason:e.message},null,2)+'\n')
    throw e
  }
  if(result.original) console.log('Original test  '+result.original)
  if(result.actions) {
    console.log('Actions        '+result.actions.length+' to '+result.kept.length+(result.complete?'':' (budget reached)'))
    console.log('Observed       '+result.changes.before+' before, '+result.changes.after+' after')
    if(result.inferred) console.log('Review proposed expectation against your requirement before committing.')
  }
  console.log('Verdict        '+result.verdict)
  console.log('Evidence       '+join(out,'evidence.json'))
  if(result.actions) console.log('Report         '+join(out,'report.html'))
  if(result.verdict==='inconclusive') console.error(result.reason??[...result.before,...result.after].find(r=>r.status==='inconclusive')?.reason??'The comparison did not isolate a single stable failure.')
  return {caught:0,missed:1,regressed:1,inconclusive:2}[result.verdict]
}
try {
  if(process.argv[2]==='record') {
    const {record}=await import('./record.mjs')
    process.exitCode=await record(process.argv.slice(3))
  } else process.exitCode=await main(process.argv.slice(2))
}
catch(e) { console.error('Rebreak: '+e.message); process.exitCode=2 }
