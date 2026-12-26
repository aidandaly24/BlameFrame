import { chromium } from 'playwright'
import { mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { fixture } from './fixture.mjs'
import { capture, contextKey, viewport, targets } from './capture.mjs'
import { analyze, inlineEngine } from './engine.mjs'

export async function run(browser, out = 'out', capturePage = capture) {
  const repo = fixture()
  let page
  try {
    mkdirSync(out, { recursive: true })
    page = await browser.newPage({ viewport, deviceScaleFactor: 1, locale: 'en-US' })
    await page.route('**/*', route => route.abort())
    const context = contextKey(browser)
    const frames = [], rasters = []
    const manifest = []
    for (const revision of repo.revisions) {
      let image
      try {
        image = await capturePage(page, repo.source(revision.sha))
      } catch (error) {
        console.warn('Missed', revision.sha, error.message)
        rasters.push(null)
        frames.push({ ...revision, context: null, checks: {}, src: null })
        continue
      }
      rasters.push(image.rgba)
      const png = 'r' + (frames.length + 1) + '.png'
      writeFileSync(join(out, png), image.png)
      manifest.push({ sha: revision.sha, label: revision.label, png })
      frames.push({ ...revision, context, checks: image.checks,
        src: 'data:image/png;base64,' + image.png.toString('base64') })
    }
    // Compare one point inside the most recently visible fare with the ink history.
    // Both candidates come from observations, never from commit names or ordinals.
    const box = frames.findLast(f => f.checks.fare?.state === 'pass')?.checks.fare.box
    const offset = box ? 4 * ((box.y + 8) * viewport.width + box.x + 8) : null
    const report = analyze(frames.map((frame, i) => ({
      ...frame, state: frame.checks.fare?.state ?? 'unknown',
      pixel: offset === null ? null : rasters[i]?.readUInt32BE(offset)
    })), context)
    async function undo(boundary, file) {
      const sha = frames[boundary.through].sha
      const snapshot = await capture(page, repo.reverse(sha))
      writeFileSync(join(out, file), snapshot.png)
      return { sha, checks: snapshot.checks, src: 'data:image/png;base64,' + snapshot.png.toString('base64') }
    }
    const replay = report.current?.exact ? await undo(report.current, 'replay.png') : null
    const paint = report.pixel.kind === 'changed' ? report.pixel.boundary : null
    const control = replay && paint?.exact && paint.through > report.current.through
      ? await undo(paint, 'pixel-replay.png') : null
    const data = { frames, replay, control, context, targets }
    // Keep missed slots in the evidence. A legacy PNG manifest cannot express gaps.
    if (manifest.length === frames.length) {
      writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2))
    } else {
      rmSync(join(out, 'manifest.json'), { force: true })
    }
    const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
    const core = inlineEngine()
    const safe = JSON.stringify(data).replaceAll('<', '\\u003c')
    const html = read('viewer.html').replace('/*ENGINE*/', () => core).replace('/*DATA*/', () => safe)
    writeFileSync(join(out, 'index.html'), html)
    console.log(context)
    console.table(frames.map((f, i) => ({ revision: i + 1, sha: f.sha.slice(0, 7),
      fare: report.states[i], visible: f.checks.fare?.visible, expected: f.checks.fare?.expected })))
    console.log('Current boundary', report.current, 'Replayed fare', replay?.checks.fare.state)
    return { data, report }
  } finally {
    repo.dispose()
    await page?.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const browser = await chromium.launch()
  try { await run(browser) } finally { await browser.close() }
}
