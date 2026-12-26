// Render the verified Object Supply example. Never illustrate a passing run
// from a guessed value, a stale screenshot, or an inconclusive result.
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import gifenc from 'gifenc'

const { GIFEncoder, quantize, applyPalette } = gifenc
const dir = 'out/rebreak'
const { actions, before, after, expected, original, verdict, spec } =
  JSON.parse(readFileSync(dir + '/proof.json', 'utf8'))
const kept = actions.filter(a => a.kept)
const cut = actions.filter(a => !a.kept)
const lines = spec.split(/\r?\n/).map(line => line.trim())
const locator = lines.find(line => line.includes('const result = page.getByTestId('))
const visible = lines.find(line => line.includes('expect(result).toBeVisible('))
const exact = lines.find(line => line.includes('expect(result).toHaveText('))

if (verdict !== 'caught' || original !== 'missed' ||
    before.status !== 'failed' || after.status !== 'passed' ||
    before.actual === expected || after.actual !== expected ||
    ![before, after].every(s => /^data:image\/png;base64,[a-z0-9+/]+=*$/i.test(s.image)) ||
    !locator || !visible || !exact?.includes(expected) || !cut.length || !kept.length)
  throw Error('The example must reproduce the missed bug and verify the generated test first')

const esc = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const width = 1064, height = 740
const header = `<!doctype html><meta charset="utf-8">
<style>
*{box-sizing:border-box}body{margin:0;padding:35px 40px;background:#141516;color:#faf9f5;font:32px Arial,sans-serif;letter-spacing:-1px}
header,.pair,.outcome,.line,.row,.intro{display:flex;align-items:center}
header{font-weight:bold;font-size:36px;letter-spacing:-1.8px;gap:10px}
h1{font-size:69px;line-height:1.06;margin:35px 0 39px;letter-spacing:-3.4px}
img{display:block;width:100%;border-radius:9px}
code,.num{font-family:'Liberation Mono',monospace;letter-spacing:-1.4px}
.red{color:#ff6049}.green{color:#59dba1}.muted{color:#b2b4b7}
.intro{gap:47px}.intro img{width:580px}
.money{font-weight:bold;letter-spacing:-4px;line-height:1.05;font-size:86px;margin:5px 0 8px}
.check{border-top:1px solid #535353;margin-top:30px;padding-top:26px}
.check b{display:block;font-size:40px;letter-spacing:-1.6px;margin-top:7px}
.trace{position:relative;height:615px}
.count{position:absolute;top:188px;left:0}
.count b{display:block;font-size:96px;letter-spacing:-6px;margin-bottom:6px}
.count strong{font-size:41px;letter-spacing:-1.7px}
.row{position:absolute;left:425px;gap:23px;font-size:35px;height:54px;white-space:nowrap}
.num{font-size:25px;color:#a1a2a3}
.deleted{color:#cb8b84;text-decoration:line-through 3px #ff6049}
.source{margin-top:65px;font:38px/1.65 'Liberation Mono',monospace;letter-spacing:-1.45px;white-space:pre}
.insert{margin-top:25px;border-left:6px solid #ff6049;padding-left:23px}
.insert b{color:#ffd383}
.pair{gap:24px}.pair section{width:480px}
.line,.outcome{justify-content:space-between;font-size:36px;font-weight:bold;letter-spacing:-1.5px}
.line{margin-bottom:17px}
.outcome{font-size:61px;letter-spacing:-2.8px;margin-top:14px}
</style>
<header><svg width="43" height="43" viewBox="0 0 36 36" fill="#ff6049">
<path d="M2 2h31L22 15h-9l5-6H2zM34 34H3l11-13h9l-5 6h16z"/></svg>Rebreak</header>`

function reduction(removed, progress = 0) {
  const reduced = removed === cut.length
  let rank = 0
  const rows = actions.map((action, index) => {
    const deleted = !action.kept && cut.indexOf(action) < removed
    const start = (615 - 54 * actions.length) / 2 + 54 * index
    const end = (615 - 72 * kept.length) / 2 + 72 * rank + 9
    if (action.kept) rank++
    if (deleted && progress > 0) return ''
    return `<div class="row" style="top:${Math.round(start + progress * (end - start))}px">
      <span class="num">${String(index + 1).padStart(2, '0')}</span>
      <span class="${deleted ? 'deleted' : ''}">${esc(action.label)}</span></div>`
  })
  return `<div class="trace"><div class="count">
    <b>${actions.length}${removed ? ` <span class="red">→</span> ${actions.length - removed}` : ''}</b>
    <strong>${reduced ? 'actions kept' : removed ? 'actions left' : 'recorded actions'}</strong>
  </div>${rows.join('')}</div>`
}

function result(title, sample) {
  const fail = sample.status === 'failed'
  return `<section><div class="line">${title}<span class="${fail ? 'red' : 'green'}">${fail ? '✕ Failed' : '✓ Passed'}</span></div>
    <img src="${sample.image}"><div class="outcome ${fail ? 'red' : 'green'}">${esc(sample.actual)}</div></section>`
}

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width, height } })
  const gif = GIFEncoder()
  let previous, duration = 0
  async function frame(markup, delay) {
    await page.setContent(header + markup)
    await page.evaluate(async () => {
      await Promise.all([...document.images].map(img => img.decode()))
      for (const el of document.querySelectorAll('body *')) {
        const rect = el.getBoundingClientRect()
        if (rect.right > innerWidth || rect.bottom > innerHeight ||
            el.scrollWidth > innerWidth - rect.left + 1)
          throw Error('Film overflow: ' + el.tagName + ' ' + el.textContent.slice(0, 60))
      }
    })
    const { data } = PNG.sync.read(await page.screenshot())
    const palette = quantize(data, 192)
    const indices = applyPalette(data, palette)
    // Retain identical pixels from the prior frame to keep each cut tiny.
    const transparentIndex = previous ? palette.length : 0
    const pixels = new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4)
    if (previous) {
      palette.push([0, 0, 0])
      for (let i = 0; i < pixels.length; i++)
        if (pixels[i] === previous[i]) indices[i] = transparentIndex
    }
    gif.writeFrame(indices, width, height, {
      palette, delay, repeat: 0, dispose: 1, transparent: !!previous, transparentIndex,
    })
    previous = pixels
    duration += delay
  }

  await frame(`<h1>Undo restored the lamp.</h1>
    <div class="intro"><img src="${before.image}"><div>
      <div class="muted">Cart total</div><div class="money red">${esc(before.actual)}</div>
      <div>Expected ${esc(expected)}</div>
      <div class="check"><code>.toBeVisible()</code><b class="green">✓ Test passed</b></div>
    </div></div>`, 2900)

  await frame(reduction(0), 850)
  for (let i = 1; i <= cut.length; i++) await frame(reduction(i), i === cut.length ? 360 : 160)
  for (const t of [0.15, 0.4, 0.7, 0.9, 1]) await frame(reduction(cut.length, t), t === 1 ? 1000 : 80)

  const source = `<h1>Generated Playwright test</h1><div class="source muted">${esc(locator)}
${esc(visible)}</div>`
  await frame(source, 600)
  const assertion = esc(exact).replace(').toHaveText(', ')\n  .toHaveText(')
    .replace(esc(expected), `<b>${esc(expected)}</b>`)
  await frame(source + `<div class="source insert">${assertion}</div>`, 2200)

  await frame(`<h1>Same test. Expected ${esc(expected)}.</h1><div class="pair">
    ${result('Before fix', before)}${result('After fix', after)}</div>`, 3500)
  gif.finish()
  const bytes = gif.bytes()
  writeFileSync(dir + '/rebreak.gif', bytes)
  console.log('Demo:', duration / 1000, 'seconds,', bytes.length, 'GIF bytes')
  if (spawnSync('ffmpeg', ['-version']).status === 0) {
    const video = spawnSync('ffmpeg', ['-loglevel', 'error', '-y', '-ignore_loop', '1',
      '-i', dir + '/rebreak.gif', '-an', '-vf', 'fps=25,tpad=stop_mode=clone:stop_duration=4', '-t', String(duration / 1000),
      '-c:v', 'libx264', '-crf', '16',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', dir + '/rebreak.mp4'])
    if (video.status !== 0) console.warn('Optional video skipped', video.stderr?.toString())
  }
} finally { await browser.close() }
