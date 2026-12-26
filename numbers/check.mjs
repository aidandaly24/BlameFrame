import { strict as assert } from 'node:assert'
import { chromium } from 'playwright'
import { spawnSync } from 'node:child_process'
import { inspect, confirm } from './measure.mjs'
import render from './cases.mjs'

const browser=await chromium.launch()
try {
  const page=await browser.newPage({viewport:{width:390,height:800}})
  const sample=async (html,selector)=>{
    await page.setContent('<style>body{margin:50px;font:28px Arial}section{position:absolute;left:50px;top:50px;width:75px;height:36px}</style>'+html)
    const obs=await inspect(page,selector)
    if (!obs.rows.length) return 'absent'
    const result=await confirm(page,obs,0)
    console.log('CONTROL',html,obs.rows[0].kind,result.status,result.reason??'')
    return result.status
  }
  assert.equal(await sample('<span>$1,200</span><section></section>'),'clear')
  assert.equal(await sample('<strong>€120</strong><section style="pointer-events:none;background:#fed"></section>'),'fail')
  assert.equal(await sample('<b style="opacity:0.6">$209</b>'),'unknown')
  assert.equal(await sample('<b>Income 823</b>','b'),'clear')
  assert.equal(await sample('<div style="width:70px;white-space:nowrap;overflow:hidden"><b>−$123,456.78</b></div>'),'fail')
  assert.equal(await sample('<span>−</span><b>$125</b>'),'unknown') // split DOM text is outside scope
  assert.equal(await sample('<b>Balance</b>'),'absent')
  // A neighboring defect. Date width changes the merchant column, amounts stay intact.
  await page.setViewportSize({width:1280,height:800})
  await render(page,{url:'https://example.invalid/report?fixed&variant=date',value:12345678.9})
  const offset=await page.evaluate(()=>document.querySelector('section span:nth-child(2)').getBoundingClientRect().left-
    document.querySelector('header span:nth-child(2)').getBoundingClientRect().left)
  const obs=await inspect(page)
  assert.equal(offset,38)
  assert.equal(obs.rows.length,2)
  assert.ok(obs.rows.every(x=>!x.kind&&!x.unknown))
  console.log('LIMIT merchant offset missed, px',offset)
} finally { await browser.close() }

function cli(expect,...args) {
  const run=spawnSync(process.execPath,['numbers/cli.mjs','--widths','390','--locales','en-US','--out','out/smoke',...args],
    {encoding:'utf8',timeout:20000})
  assert.equal(run.status,expect,run.stdout+run.stderr)
  console.log('CLI',JSON.parse(run.stdout).status)
}
cli(0,'--url','data:text/html,<b>$12.00</b>')
cli(2,'--url','data:text/html,<b>Empty</b>')
cli(1,'--url','https://example.invalid/store','--flow','numbers/cases.mjs','--values','42')
cli(1,'--url','data:text/html,<b style="display:block;width:36px;overflow:hidden">${value}</b>','--values','987654321')
