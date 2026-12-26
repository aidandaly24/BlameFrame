// Exercise the public deployment independently of the local HTML and PNG tests.
import { strict as assert } from 'node:assert'
import { chromium } from 'playwright'

const url = 'https://blameframe.aidan-daly.com/'
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 940 } })
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  page.setDefaultTimeout(18000)
  const response = await page.goto(url)
  assert.equal(response.status(), 200)
  assert.match(response.headers()['content-type'], /text\/html/)
  assert.equal(page.url(), url)
  await page.locator('#strip button').nth(5).waitFor()
  const click = name => page.getByRole('button', { name }).click()
  const check = async (selector, pattern) => assert.match(await page.locator(selector).innerText(), pattern)
  await check('#rightState', /Fare hidden/)
  await click('Play demo')
  await page.getByRole('button', { name: 'Stop demo' }).waitFor()
  await page.getByRole('button', { name: 'Play demo' }).waitFor()
  await check('#rightState', /Fare visible/)
  await click('Latest build')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('#leftMark').click({ force: true })
  await check('#result', /Commit 04 hid the fare/)
  await click(/Undo 05/)
  await check('#rightState', /Fare hidden/)
  await click(/Undo 04/)
  await check('#rightState', /Fare visible/)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const image = await page.request.get(url + 'preview.png')
  assert.equal(image.status(), 200)
  assert.match(image.headers()['content-type'], /image\/png/)
  assert.deepEqual(errors, [])
  console.log('Live page passed at ' + url + ' with HTML, guided replay, mobile fare selection, both reversals and social preview.')
} finally {
  await browser.close()
}
