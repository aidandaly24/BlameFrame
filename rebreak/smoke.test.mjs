import { test } from 'node:test'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { strict as assert } from 'node:assert'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, readFile, mkdir, writeFile, cp, rm } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { chromium } from 'playwright'
import render from '../numbers/cases.mjs'

const exec=promisify(execFile)
const cli=resolve('rebreak/cli.mjs')
async function serve(t,content) {
  const server=createServer((req,res)=>{
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
    res.end(content)
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  return 'http://127.0.0.1:'+server.address().port
}
async function workspace(t) {
  const root=resolve('out')
  await mkdir(root,{recursive:true})
  const out=await mkdtemp(join(root,'smoke-'))
  t.after(()=>rm(out,{recursive:true,force:true}))
  await writeFile(join(out,'session.ts'),"await page.goto('/')")
  return out
}
async function generate(t,html,check,target,expected) {
  const out=await workspace(t)
  if(check==='value') {
    // Model a second project's independent Playwright install.
    for (const dep of ['playwright-core','playwright','@playwright/test']) {
      await cp(resolve('node_modules',dep),join(out,'node_modules',dep),{recursive:true})
    }
  }
  const urls=['--before',await serve(t,html[0]),'--after',await serve(t,html[1])]
  const args=[cli,'make',join(out,'session.ts'),...urls,'--out',out,'--check',check,'--target',target,'--expect',expected,'--repeat','1','--width','347']
  try {
    await exec(process.execPath,args)
  } catch (e) {
    assert.fail(e.message+' '+e.stdout+' '+await readFile(join(out,'evidence.json'),'utf8').catch(()=>e.stderr))
  }
  const data=JSON.parse(await readFile(join(out,'evidence.json')))
  assert.equal(data.verdict,'caught')
  assert.equal(data.changes.after,expected)
  const spec=join(out,'regression.spec.ts')
  assert.doesNotMatch(await readFile(spec,'utf8'),/from ['"]rebreak|127.0.0.1:/)
  return {data,out,urls,spec}
}

test('Tally #500 reduction: same amount, two lines before and one after',async t=>{
  const browser=await chromium.launch()
  const html=[]
  try {
    for(const q of ['','?fixed']) {
      const p=await browser.newPage({viewport:{width:347,height:800},locale:'en-US'})
      await render(p,{url:'https://example.invalid/home'+q,value:-100})
      html.push(await p.content())
    }
  } finally { await browser.close() }
  const {data}=await generate(t,html,'lines',"page.locator('main p')",'1')
  assert.equal(data.changes.before,'2')
  assert.equal(data.changes.text,'−$100')
})

test('form values and verify command work with two running URLs',async t=>{
  const {urls,out,spec}=await generate(t,['Ada','Lovelace'].map(name=>'<input aria-label="Name" value="'+name+'">'),
    'value',"page.getByLabel('Name')",'Lovelace')
  const {stdout}=await exec(process.execPath,[cli,'verify',spec,...urls,'--out',join(out,'second'),'--repeat','1'])
  assert.match(stdout,/Verdict +caught/)
})

test('init stays within a project and refuses to overwrite',async t=>{
  const cwd=await workspace(t)
  const init=()=>exec(process.execPath,[cli,'init'],{cwd})
  await init()
  await assert.rejects(init(),e=>e.code===2)
  assert.match(await readFile(join(cwd,'.agents/skills/rebreak/SKILL.md'),'utf8'),/name: rebreak/)
})
