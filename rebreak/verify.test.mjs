import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { verify, withRevisions } from './verify.mjs'

const text = "await expect(page.getByTestId('total')).toHaveText('$48.00', { timeout: 600 })"
const visible = "await expect(page.getByTestId('total')).toBeVisible({ timeout: 600 })"

function fixture(t, assertion = text, extra = '') {
  const out = resolve('out')
  mkdirSync(out, { recursive: true })
  const dir = mkdtempSync(join(out, 'verify-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const spec = join(dir, 'checkout.spec.mjs')
  writeFileSync(spec, [
    "import { test, expect } from '@playwright/test'",
    "test('checkout', async ({ page }) => {",
    "  await page.goto('./')",
    '  ' + assertion,
    '})', extra
  ].join('\n'))
  return { spec, out: dir, repeat: 1 }
}

async function app(t, price, code = 200) {
  let visits = 0
  const server = createServer((req, res) => {
    if (req.url !== '/') return res.writeHead(204).end()
    const amount = typeof price === 'function' ? price(visits++) : price
    res.writeHead(code, { 'content-type': 'text/html' })
    res.end(amount ? '<p data-testid="total">' + amount + '</p>' : 'No checkout')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return 'http://127.0.0.1:' + server.address().port
}

test('same visible locator, different values: caught twice, then regressed in reverse', async t => {
  const before = await app(t, '$49.00'), after = await app(t, '$48.00')
  const options = fixture(t, text, "test('unrelated', () => {})")
  const bytes = readFileSync(options.spec)
  const result = await verify({ ...options, before, after, repeat: 2, grep: 'checkout' })
  assert.equal(result.verdict, 'caught', JSON.stringify(result))
  assert.equal(result.before[0].signature, result.before[1].signature)
  assert.ok(readFileSync(result.before[0].screenshots[0]).length > 0)
  assert.deepEqual(readFileSync(options.spec), bytes)
  assert.equal((await verify({ ...options, before: after, after: before, grep: /checkout/ })).verdict, 'regressed')
  assert.equal((await verify({ ...options, before, after })).verdict, 'inconclusive')
})

test('a visibility-only check stays green on the wrong total', async t => {
  const result = await verify({ ...fixture(t, visible), before: await app(t, '$49.00'), after: await app(t, '$48.00') })
  assert.equal(result.verdict, 'missed', JSON.stringify(result))
})

test('missing locator, HTTP failure, thrown error and skip cannot prove a catch', async t => {
  const after = await app(t, '$48.00')
  for (const [before, statement] of [
    [await app(t, null), text],
    [await app(t, '$49.00', 500), text],
    [await app(t, '$49.00'), "if (await page.getByText('$49.00').count()) throw Error('setup failed'); " + text],
    [await app(t, '$49.00'), "test.skip(!!await page.getByText('$49.00').count()); " + text]
  ]) {
    const result = await verify({ ...fixture(t, statement), before, after })
    assert.equal(result.before[0].status, 'inconclusive', JSON.stringify(result))
    assert.equal(result.after[0].status, 'passed', JSON.stringify(result))
    assert.equal(result.verdict, 'inconclusive')
  }
})

test('mixed runs and changing failure signatures are inconclusive', async t => {
  const after = await app(t, '$48.00')
  for (const price of ['$48.00', '$47.00']) {
    const before = await app(t, i => i === 0 ? '$49.00' : price)
    const result = await verify({ ...fixture(t), before, after, repeat: 2 })
    assert.equal(result.before[0].status, 'failed', JSON.stringify(result))
    assert.equal(result.before[1].status, price === '$48.00' ? 'passed' : 'failed')
    assert.equal(result.verdict, 'inconclusive')
  }
})

test('detached Git revisions serve distinct content and clean up on success, callback error and boot timeout', async t => {
  const cwd = process.cwd(), dir = mkdtempSync(join(tmpdir(), 'verify-git-'))
  process.chdir(dir)
  t.after(() => { process.chdir(cwd); rmSync(dir, { recursive: true, force: true }) })
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { encoding: 'utf8' })
  git('init', '-q')
  for (const value of ['old', 'new']) {
    writeFileSync('app.mjs', [
      "import { createServer } from 'node:http'",
      "import { writeFileSync } from 'node:fs'",
      "writeFileSync('cache.tmp', 'generated')",
      "createServer((req, res) => res.end('" + value + "')).listen(+process.env.PORT, '127.0.0.1')"
    ].join('\n'))
    git('add', 'app.mjs')
    git('commit', '-qm', value)
  }
  writeFileSync('app.mjs', 'dirty checkout')
  const original = git('worktree', 'list', '--porcelain')
  const options = { beforeRef: 'HEAD^', afterRef: 'HEAD', start: 'node app.mjs', timeout: 5000 }
  let urls
  assert.equal(await withRevisions(options, async ({ before, after }) => {
    urls = [before, after]
    assert.notEqual(before, after)
    assert.deepEqual(await Promise.all(urls.map(url => fetch(url).then(r => r.text()))), ['old', 'new'])
    return 42
  }), 42)
  for (const url of urls) await assert.rejects(fetch(url))
  await assert.rejects(withRevisions(options, () => { throw Error('callback') }), /callback/)
  await assert.rejects(withRevisions({ ...options, start: 'sleep 10', timeout: 200 }, () => {}), /timed out/)
  assert.equal(git('worktree', 'list', '--porcelain'), original)
  assert.equal(readFileSync('app.mjs', 'utf8'), 'dirty checkout')
})
