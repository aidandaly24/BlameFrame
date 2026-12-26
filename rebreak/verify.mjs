import { execFileSync, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { stripVTControlCharacters as plain } from 'node:util'

const json = JSON.stringify
const unknown = reason => ({ status: 'inconclusive', reason })
const hash = data => createHash('sha256').update(data).digest('hex')

// Import the unchanged spec after installing observers in its test suite. No
// source rewriting, extra HTTP probes against the target, or app instrumentation.
const observer = `
import { createRequire } from 'node:module'
const { test } = createRequire(specURL)('@playwright/test')
let visited, errors
test.beforeEach(async ({ context, page }) => {
  visited = false
  errors = []
  context.on('weberror', e => errors.push(e.error().message))
  context.on('requestfailed', req => {
    if (req.isNavigationRequest()) errors.push('Navigation failed: ' + req.failure()?.errorText)
  })
  context.on('response', res => {
    if (!res.request().isNavigationRequest()) return
    if (res.status() >= 400) errors.push('Navigation returned HTTP ' + res.status())
    if (res.frame() === page.mainFrame()) visited = res.ok() && new URL(res.url()).origin === targetOrigin
  })
})
test.afterEach(async ({ page }, info) => {
  if (page.isClosed() || new URL(page.url()).origin !== targetOrigin) visited = false
  await info.attach('rebreak-navigation', { body: JSON.stringify({ visited, errors }), contentType: 'application/json' })
})
`

function inspect(test, run) {
  const diagnostic = plain(run.errors[0]?.message || run.status).slice(0, 1000)
  if (test.expectedStatus !== 'passed' || !['passed', 'failed'].includes(run.status))
    return unknown('Unexpected test status: ' + diagnostic)
  const nav = run.attachments.find(a => a.name === 'rebreak-navigation')
  if (!nav?.body) return unknown('Setup did not complete: ' + diagnostic)
  const { visited, errors } = JSON.parse(nav.body)
  if (errors.length) return unknown(errors[0])
  if (!visited) return unknown('No successful navigation to the target: ' + diagnostic)

  // Exclude hooks and fixtures, even if they use expect themselves.
  const body = steps => steps.flatMap(s => s.category === 'test.step' ? body(s.steps) : [s])
  const asserts = body(run.steps).filter(s => s.category === 'expect' && s.location)
  const checkpoints = asserts.map(({location: p, title, subtitle}) =>
    [relative(process.cwd(), p.file), p.line, p.column, title, subtitle].filter(Boolean).join(':'))
  const evidence = {
    test: test.titlePath().slice(2).join(' › '), checkpoints,
    screenshots: run.attachments.filter(a => a.name === 'screenshot' && a.path)
      .map(a => relative(process.cwd(), a.path))
  }
  const failures = asserts.filter(s => s.error)
  if (run.status === 'passed' && !failures.length && checkpoints.length)
    return { ...evidence, status: 'passed', reason: 'All assertions passed' }

  const error = failures[0]?.error
  if (failures.length !== 1 || run.errors.length !== 1 || !error.message ||
      error.message !== run.errors[0].message)
    return { ...evidence, ...unknown('No single failing assertion in the test body: ' + diagnostic) }

  // Ignore variable retry counts in Playwright's call log, retain actual and
  // expected values. A locator that never resolved is insufficient evidence.
  const msg = plain(error.message)
  const reason = msg.split('\nCall log:')[0].trim()
  if (/element\(s\) not found|no elements? found|strict mode violation|resolved to 0 elements|Received:\s*\[\]/i.test(msg)
      || (/toHaveCount/.test(msg) && /Received(?: count)?:\s*0\b/.test(msg))
      || !/Expected/i.test(reason) || !/Received/i.test(reason))
    return { ...evidence, ...unknown(diagnostic) }
  const checkpoint = checkpoints[asserts.indexOf(failures[0])]
  return { ...evidence, status: 'failed', reason: reason.slice(0, 1000), checkpoint, signature: hash(checkpoint + '\n' + reason) }
}

// Use Playwright's reporter API instead of parsing a process exit code or stdout.
export default class Reporter {
  constructor({ report }) { this.report = report }
  onBegin(config, suite) { this.tests = suite.allTests() }
  onError(error) { this.error = plain(error.message || 'Runner error').slice(0, 1000) }
  onEnd(result) {
    const [test] = this.tests || []
    let attempt
    if (this.error) attempt = unknown(this.error)
    else if (this.tests.length !== 1) attempt = unknown('Expected one test, selected ' + this.tests.length)
    else if (test.results.length !== 1 || !['passed', 'failed'].includes(result.status))
      attempt = unknown('Interrupted run or retries')
    else attempt = inspect(test, test.results[0])
    writeFileSync(this.report, json(attempt))
  }
}

function verdict(before, after) {
  const stable = runs => runs.every(r => r.status !== 'inconclusive' &&
    r.status === runs[0].status && r.signature === runs[0].signature &&
    json(r.checkpoints) === json(runs[0].checkpoints) && r.test === runs[0].test)
  const [b] = before, [a] = after
  if (!stable(before) || !stable(after) || b.test !== a.test) return 'inconclusive'
  if (b.status === 'passed' && a.status === 'passed')
    return json(b.checkpoints) === json(a.checkpoints) ? 'missed' : 'inconclusive'
  if (b.status === a.status) return 'inconclusive'
  const [red, green] = b.status === 'failed' ? [b,a] : [a,b]
  if (json(red.checkpoints) !== json(green.checkpoints.slice(0, red.checkpoints.length))) return 'inconclusive'
  return red === b ? 'caught' : 'regressed'
}

function launch(command, args, options = {}) {
  const child = spawn(command, args, { detached: true, stdio: ['ignore','ignore','pipe'], ...options })
  let stderr = ''
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-1200) })
  const done = new Promise(resolve => {
    child.once('error', e => resolve({ error: e.message }))
    child.once('close', code => resolve({ code, error: plain(stderr) }))
  })
  // Both Playwright and a shell command may have children. Terminate only
  // our own detached process group, including on timeout or callback failure.
  async function stop() {
    if (!child.pid) return
    try {
      process.kill(-child.pid, 'SIGTERM')
      await wait(250)
      process.kill(-child.pid, 'SIGKILL')
    } catch (e) { if (e.code !== 'ESRCH') throw e }
  }
  return { done, stop }
}

async function invoke(dir, spec, baseURL, grep, timeout, retain) {
  mkdirSync(dir)
  const report = join(dir, 'run.json')
  const config = join(dir, 'playwright.config.cjs')
  const settings = {
    testDir: dir, testMatch: '**/probe.spec.mjs', respectGitIgnore: false, forbidOnly: true,
    reporter: [[fileURLToPath(import.meta.url), { report }]],
    workers: 1, retries: 0, timeout, outputDir: join(dir, 'artifacts'),
    use: { browserName: 'chromium', baseURL, screenshot: retain ? 'only-on-failure' : 'off' }
  }
  writeFileSync(config, 'module.exports = ' + json(settings) + '\nmodule.exports.grep = ' + grep.toString())
  writeFileSync(join(dir, 'observe.mjs'), 'const specURL = ' + json(pathToFileURL(spec).href) + '\nconst targetOrigin = ' + json(new URL(baseURL).origin) + '\n' + observer)
  writeFileSync(join(dir, 'probe.spec.mjs'), "import './observe.mjs'\nimport " + json(pathToFileURL(spec).href))
  // Use the target project's installation for the runner, observer and test.
  // A second Playwright singleton cannot register its hooks on this suite.
  const cli = createRequire(pathToFileURL(spec)).resolve('@playwright/test/cli')
  const proc = launch(process.execPath, [cli, 'test', '--config', config])
  let timer
  try {
    const exit = await Promise.race([proc.done, new Promise(resolve => {
      timer = setTimeout(() => resolve(null), timeout)
    })])
    if (!exit) return unknown('Playwright invocation timed out')
    try {
      const attempt = JSON.parse(readFileSync(report, 'utf8'))
      if (attempt.status === 'inconclusive' || exit.code === (attempt.status === 'passed' ? 0 : 1))
        return attempt
    } catch {}
    return unknown(exit.error || 'Playwright did not produce a consistent result')
  } finally {
    clearTimeout(timer)
    await proc.stop()
  }
}

export async function verify({ spec, before, after, repeat = 2, out, grep, timeout = 30000 }) {
  if (!Number.isSafeInteger(repeat) || repeat < 1 || !Number.isSafeInteger(timeout) || timeout < 1)
    throw new Error('repeat and timeout must be positive integers')
  const targets = { before: new URL(before).href, after: new URL(after).href }
  const pattern = new RegExp(grep)
  const file = resolve(spec)
  const specSha256 = hash(readFileSync(file))
  const base = out ? resolve(out) : tmpdir()
  mkdirSync(base, { recursive: true })
  const dir = mkdtempSync(join(base, 'verify-'))
  const result = { spec, specSha256, targets, before: [], after: [] }
  try {
    for (let i = 1; i <= repeat; i++) {
      for (const [side, url] of Object.entries(targets)) {
        const run = join(dir, side + '-' + i)
        const attempt = await invoke(run, file, url, pattern, timeout, Boolean(out))
        result[side].push(attempt)
        if (hash(readFileSync(file)) !== specSha256)
          return { ...result, verdict: 'inconclusive', reason: 'Spec changed during verification' }
      }
    }
    return { ...result, verdict: verdict(result.before, result.after) }
  } finally {
    if (!out) rmSync(dir, { recursive: true, force: true })
  }
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

async function freePort() {
  const server = createServer()
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      server.close(() => resolve(port))
    })
  })
}

async function ready(url, proc, timeout) {
  const deadline = Date.now() + timeout
  const stopped = proc.done.then(({ error, code }) => {
    return new Error('Start command exited (' + code + '): ' + error)
  })
  while (Date.now() < deadline) {
    const probe = fetch(url, { signal: AbortSignal.timeout(Math.max(1, Math.min(500, deadline - Date.now()))), redirect: 'manual' })
      .then(res => { res.body?.cancel(); return res.status < 500 }, () => false)
    const ok = await Promise.race([probe, stopped])
    if (ok instanceof Error) throw ok
    if (ok) return
    await wait(75)
  }
  throw new Error('App boot timed out at ' + url)
}

// The supplied command and both revisions must be trusted. Worktrees isolate
// checkouts, not permissions. The command must stay in the foreground.
export async function withRevisions({ beforeRef, afterRef, start, timeout = 30000 }, callback) {
  if (!start || !beforeRef || !afterRef || !Number.isSafeInteger(timeout) || timeout < 1)
    throw new Error('Expected two revisions, a start command and a positive timeout')
  const prefix = git('rev-parse', '--show-prefix')
  const root = mkdtempSync(join(tmpdir(), 'rebreak-'))
  const apps = [], trees = [], urls = {}
  try {
    for (const [side, ref] of Object.entries({ before: beforeRef, after: afterRef })) {
      const sha = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}')
      const path = join(root, side)
      git('worktree', 'add', '--quiet', '--detach', path, sha)
      trees.push(path)
      const PORT = String(await freePort())
      const cwd = join(path, prefix)
      const app = launch(start, [], { cwd, shell: true, env: { ...process.env, PWD: cwd, PORT, HOST: '127.0.0.1' } })
      apps.push(app)
      urls[side] = 'http://127.0.0.1:' + PORT
      await ready(urls[side], app, timeout)
    }
    return await callback(urls)
  } finally {
    const cleanup = await Promise.allSettled(apps.map(app => app.stop()))
    const errors = cleanup.filter(r => r.status === 'rejected').map(r => r.reason)
    for (const path of trees) {
      // Discard files created by startup only in this run's temporary checkout.
      try { git('worktree', 'remove', '--force', path) } catch (e) { errors.push(e) }
    }
    if (errors.length) throw new AggregateError(errors, 'Temporary app cleanup failed: ' + root)
    rmSync(root, { recursive: true, force: true })
  }
}
