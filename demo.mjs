import { chromium } from 'playwright'
import { mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { stripTypeScriptTypes } from 'node:module'
import { fixture } from './fixture.mjs'
import { capture, contextKey, viewport, targets } from './capture.mjs'
import { analyze } from './history.ts'

export async function run(browser, out = 'out', capturePage = capture) {
  const repo = fixture()
  let page
  try {
    mkdirSync(out, { recursive: true })
    page = await browser.newPage({ viewport, deviceScaleFactor: 1, locale: 'en-US' })
    await page.route('**/*', route => route.abort())
    const context = contextKey(browser)
    const frames = []
    const manifest = []
    for (const revision of repo.revisions) {
      let image
      try {
        image = await capturePage(page, repo.source(revision.sha))
      } catch (error) {
        console.warn('Missed', revision.sha, error.message)
        frames.push({ ...revision, context: null, checks: {}, src: null })
        continue
      }
      const png = 'r' + (frames.length + 1) + '.png'
      writeFileSync(join(out, png), image.png)
      manifest.push({ sha: revision.sha, label: revision.label, png })
      frames.push({ ...revision, context, checks: image.checks,
        src: 'data:image/png;base64,' + image.png.toString('base64') })
    }
    const report = analyze(frames.map(frame => ({
      ...frame, state: frame.checks.fare?.state ?? 'unknown'
    })), context)
    let replay = null
    if (report.current?.exact) {
      const sha = frames[report.current.through].sha
      const corrected = await capture(page, repo.reverse(sha))
      writeFileSync(join(out, 'replay.png'), corrected.png)
      replay = { sha, checks: corrected.checks,
        src: 'data:image/png;base64,' + corrected.png.toString('base64') }
    }
    const data = { frames, replay, context, targets }
    // Keep missed slots in the evidence. A legacy PNG manifest cannot express gaps.
    if (manifest.length === frames.length) {
      writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2))
    } else {
      rmSync(join(out, 'manifest.json'), { force: true })
    }
    const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
    const core = stripTypeScriptTypes(read('history.ts')).replace('export function analyze', 'function analyze')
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
