import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const dir='out/rebreak/'
const report=pathToFileURL(dir+'report.html').href
const browser=await chromium.launch()
try {
  for(const [width,height,name] of [[1440,960,'preview'],[390,844,'mobile']]) {
    const page=await browser.newPage({viewport:{width,height}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('request',r=>{ if(/^https?:/.test(r.url())) errors.push(r.url()) })
    await page.goto(report)
    assert.equal(await page.locator('#timeline li').count(),10)
    assert.equal(await page.locator('#count').textContent(),'3')
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && [...document.images].filter(i=>i.naturalWidth>0).length===2))
    await page.screenshot({path:dir+name+'.png',fullPage:true})
    await page.locator('#show-test').click()
    assert.equal(await page.locator('#spec').textContent(),readFileSync(dir+'regression.spec.ts','utf8'))
    await page.locator('#close').click()
    await page.locator('#replay').click()
    await page.locator('#timeline[data-state="reduced"]').waitFor({timeout:6000})
    await page.locator('#replay').click()
    assert.equal(await page.locator('#timeline').getAttribute('data-state'),'full')
    assert.deepEqual(errors,[])
    console.log('Report controls, offline rendering and layout passed at',width)
  }
} finally { await browser.close() }
