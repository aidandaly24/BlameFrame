import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync, mkdirSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { run } from './demo.mjs'
import { capture, viewport } from './capture.mjs'
import { fixture } from './fixture.mjs'

const browser = await chromium.launch()
const out = mkdtempSync(join(tmpdir(), 'blameframe-test-'))
try {
  const { report, data } = await run(browser, out)
  const { frames, replay } = data
  assert.deepEqual(report.states, ['pass', 'fail', 'pass', 'fail', 'fail', 'fail'])
  assert.equal(report.current.through, 3)
  assert.equal(report.first.through, 1)
  assert.equal(data.control.sha, frames[4].sha)
  assert.equal(data.control.checks.fare.state, 'fail')
  assert.equal(replay.sha, frames[3].sha)
  assert.equal(replay.checks.fare.state, 'pass')
  assert.ok(frames.every(f => f.checks.schedule.state === 'pass'))
  const box = frames[0].checks.fare.box
  const pin = { x: box.x + 8, y: box.y + 8 }
  function color(src, x, y) {
    const { width, data } = PNG.sync.read(Buffer.from(src.split(',')[1], 'base64'))
    return data.readUInt32BE((y * width + x) * 4)
  }
  // The latest button color must survive the layout reversal.
  assert.equal(color(frames.at(-1).src, pin.x, pin.y), 0x195be1ff)
  assert.equal(color(data.control.src, pin.x, pin.y), 0x175748ff)
  assert.equal(color(replay.src, viewport.width - 95, pin.y), 0x195be1ff)

  const page = await browser.newPage({ viewport, deviceScaleFactor: 1, locale: 'en-US' })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route(/^https?:/, r => r.abort())
  const repo = fixture()
  try {
    const base = repo.source(repo.revisions[0].sha)
    const broken = repo.source(repo.revisions[1].sha)
    async function check(source, css, expected, change = html => html) {
      const result = await capture(page, { html: change(source.html), style: source.style + '\n' + css })
      assert.equal(result.checks.fare.state, expected, css || 'price change')
      return result
    }
    await check(base, '', 'pass', html => html.replace('€68', '€88'))
    await check(base, '#fare { left: 100px }', 'pass')
    await check(base, '#fare { clip-path: inset(0 20px 0 0) }', 'unknown')
    await check(base, '#book { left: 48px; right:auto }', 'unknown')
    await check(base, '', 'unknown', html => html.replace('</main>', '<span id="fare">€99</span></main>'))
    const invisible = await check(broken, '', 'fail', html => html.replace('€68', '€88'))
    assert.deepEqual(invisible.png, Buffer.from(frames[1].src.split(',')[1], 'base64'))
    await check(broken, '#book { opacity:0 }', 'pass')
    assert.equal(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).id, pin), 'book')
  } finally { repo.dispose() }

  await page.goto(pathToFileURL(join(out, 'index.html')).href)
  await page.locator('#strip button').last().waitFor()
  const shot = page.locator('#shot')
  const click = async () => {
    const rect = await shot.boundingBox()
    await shot.click({ position: { x: pin.x * rect.width / viewport.width, y: pin.y * rect.height / viewport.height } })
  }
  await click()
  assert.match(await page.locator('#pixel').innerText(), /r5/)
  await page.locator('#strip button').nth(2).click()
  await click()
  assert.match(await page.locator('#events').innerText(), /Current failure\s*r4/)
  assert.match(await page.locator('#events').innerText(), /First failure\s*r2/)
  assert.match(await page.locator('#proof').innerText(), /inset-inline-start/)
  assert.equal(await page.locator('#proof img').count(), 4)
  await page.getByRole('button', {name:/Undo r5/}).click()
  assert.equal(await page.locator('#message').textContent(), 'Fare · Hidden')
  await page.getByRole('button', {name:/Undo r4/}).click()
  assert.equal(await page.locator('#message').textContent(), 'Fare · Visible')
  await page.getByRole('button', {name:'Latest build',exact:true}).click()
  if (process.argv.includes('--snapshot')) {
    const folder = new URL('./examples/', import.meta.url)
    mkdirSync(folder, {recursive:true})
    await page.getByRole('button', {name:/Undo r4/}).click()
    await page.setViewportSize({width:1152,height:875})
    await page.evaluate(() => { window.scrollTo(0, 0); document.activeElement?.blur() })
    const strip = await page.locator('#strip').boundingBox()
    const height = Math.ceil(strip.y + strip.height + 22)
    await page.screenshot({path:join('examples','preview.png'), clip:{x:0,y:0,width:1152,height}})
    copyFileSync(join(out,'index.html'), new URL('BlameFrame.html', folder))
  }
  await page.getByRole('button', { name: /First failure/ }).click()
  assert.match(await page.locator('#revision').innerText(), /r2/)
  await page.getByRole('button', { name: 'Travel date' }).click()
  assert.equal(await page.locator('#events button').count(), 0)
  assert.match(await page.locator('#answer').innerText(), /Visible in the latest/)
  // Scrambled input order must round-trip through the local PNG inspector.
  const input = page.locator('#files')
  const upload = (i, name) => ({ name, mimeType:'image/png', buffer:Buffer.from(frames[i].src.split(',')[1], 'base64') })
  await input.setInputFiles([upload(0,'alone.png')])
  await page.getByText('Select 2–32 PNG files together.').waitFor()
  await input.setInputFiles([upload(4,'10.png'), upload(3,'2.png'), upload(5,'11.png')])
  await page.getByText('Which screenshot changed?').waitFor()
  assert.deepEqual(await page.locator('#strip small').allInnerTexts(), ['2.png','10.png','11.png'])
  await click()
  assert.match(await page.locator('#answer').innerText(), /Last change between r1 and r2/)
  assert.equal(await page.locator('#proof img').count(), 2)
  await page.keyboard.press('ArrowLeft')
  assert.equal(await page.locator('#message').textContent(), '10.png')
  await page.getByRole('button',{name:'Load example'}).click()
  await page.locator('#strip button').nth(5).waitFor()
  assert.equal(await page.locator('#title').textContent(), 'Where did the fare go?')
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  let count = 0
  const missing = await run(browser, join(out, 'gap'), async (page, source) => {
    if (++count === 4) throw new Error('intentional capture gap')
    return capture(page, source)
  })
  assert.deepEqual(missing.report.current, { after: 2, through: 4, exact: false })
  assert.equal(missing.data.replay, null)
  await page.goto(pathToFileURL(join(out, 'gap', 'index.html')).href)
  await page.getByRole('button', { name: 'Fare', exact: true }).click()
  assert.match(await page.locator('#events').innerText(), /After r3 through r5/)
  assert.equal(await page.locator('#proof pre').count(), 0)
  // Verify that the prebuilt download also opens without access to the network.
  await page.goto(new URL('./examples/BlameFrame.html', import.meta.url).href)
  await page.getByRole('button', { name: 'Fare', exact: true }).click()
  await page.getByRole('button', { name: /Undo r5/ }).click()
  assert.equal(await page.locator('#message').textContent(), 'Fare · Hidden')
  await page.getByRole('button', { name: /Undo r4/ }).click()
  assert.equal(await page.locator('#message').textContent(), 'Fare · Visible')
  assert.deepEqual(errors, [])
  console.log('Browser fixture, controls, replay and offline viewer passed.')
} finally {
  await browser.close()
  rmSync(out, { recursive: true, force: true })
}
