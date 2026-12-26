// Prove that the checked-in example is the live export, then run the export
// with plain Playwright Test, with no Rebreak fixtures, reporter or hooks.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile, mkdtemp, writeFile, copyFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = await mkdtemp(resolve('out/standalone-'))
const source = 'out/rebreak/regression.spec.ts'
const evidence = JSON.parse(await readFile('out/rebreak/evidence.json'))
assert.equal(await readFile(source, 'utf8'), await readFile('rebreak/showcase/regression.spec.ts', 'utf8'))
try {
  await copyFile(source, join(dir, 'cart.spec.ts'))
  await writeFile(join(dir, 'playwright.config.cjs'),
    'module.exports = { testDir: ".", use: { baseURL: process.env.BASE_URL }, retries: 0 }')
  for (const side of ['before', 'after']) {
    const revision = evidence.revisions[side + 'Ref']
    assert.match(revision, /^[a-f0-9]{40}$/)
    const html = execFileSync('git', ['show', revision + ':rebreak/example/index.html'])
    const app = createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(html)
    })
    app.listen(0, '127.0.0.1')
    await once(app, 'listening')
    try {
      const cli = fileURLToPath(import.meta.resolve('@playwright/test/cli'))
      const child = spawn(process.execPath, [cli, 'test', '--reporter=json'], {
        cwd: dir, timeout: 30000,
        env: { ...process.env, BASE_URL: 'http://127.0.0.1:' + app.address().port },
        stdio: ['ignore','pipe','inherit']
      })
      let raw = ''
      child.stdout.on('data', chunk => { raw += chunk })
      const [code] = await once(child, 'close')
      const { stats, suites, errors } = JSON.parse(raw)
      assert.deepEqual(errors, [])
      assert.equal(stats.skipped + stats.flaky, 0)
      assert.equal(stats.expected + stats.unexpected, 1)
      assert.equal(stats.unexpected, side === 'before' ? 1 : 0, raw)
      assert.equal(code, stats.unexpected)
      if (side === 'before') {
        const result = suites[0].specs[0].tests[0].results[0]
        assert.match(result.error.message, /toHaveText/)
        assert.ok(result.error.message.includes('$0.00'))
      }
      console.log('Stock Playwright on ' + revision.slice(0, 8) + ' — ' + (code ? 'failed on $0.00 as expected' : 'passed'))
    } finally { app.close() }
  }
} finally { await rm(dir, { recursive: true, force: true }) }
