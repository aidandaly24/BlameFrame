import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'

const browser = await chromium.launch()
try {
  console.log('Chromium', browser.version())
  const page = await browser.newPage()
  await page.goto('https://blameframe.aidan-daly.com/')
  await page.locator('#strip button').nth(5).waitFor()
  await mkdir('out/numbers', {recursive:true})
  console.log(await page.locator('body').innerText())
  await page.screenshot({path:'out/numbers/existing.png'})
} finally { await browser.close() }
