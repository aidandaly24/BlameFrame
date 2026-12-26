import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { parseFlow } from './capture.mjs';

const wrapper = fileURLToPath(new URL('./record.mjs', import.meta.url));

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'rebreak-cli-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const session = '-s=' + cwd.split('rebreak-cli-').at(-1);
  const file = join(cwd, 'cart.ts');
  const run = (...args) => promisify(execFile)(process.execPath, [wrapper, file, '--', session, ...args], {
    cwd, timeout: 45_000,
    env: { ...process.env, PLAYWRIGHT_MCP_EXECUTABLE_PATH: chromium.executablePath(), PWTEST_CLI_GLOBAL_CONFIG: cwd },
  });
  return { cwd, file, run };
}

test('reject unrecordable commands, missing starts, and obvious secrets before invoking the browser', async t => {
  const { cwd, run } = await fixture(t);
  for (const args of [
    ['eval', 'document.title'], ['click', '#save'], ['fill', '#password', 'sensitive-fixture'],
    ['open', 'http://localhost/?token=sensitive-fixture'], ['open', 'http://localhost/', '--raw'],
  ]) {
    await assert.rejects(run(...args), error => {
      assert.equal(error.code, 2);
      assert.match(error.stderr, /Nothing recorded/);
      assert.doesNotMatch(error.stderr, /sensitive-fixture/);
      return true;
    });
  }
  assert.deepEqual(await readdir(cwd), []);
});

test('real playwright-cli session preserves stdout, records clean actions and skips failures', { timeout: 120_000 }, async t => {
  const { run, file } = await fixture(t);
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<title>PRIVATE_PAGE_METADATA</title><input id="name" aria-label="Name">' +
      '<button id="save" onclick="this.textContent = document.querySelector(\'#name\').value + \' saved\'">Save</button>');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/cart';
    const opened = await run('open', url, '--browser=chromium');
    assert.match(opened.stdout, /### Ran Playwright code/);
    assert.match(opened.stdout, /PRIVATE_PAGE_METADATA/);
    assert.equal(await readFile(file, 'utf8'), 'await page.goto("/cart");\n');
    await run('fill', '#name', 'Ada');
    const view = await run('snapshot');
    const ref = view.stdout.match(/button "Save".*?\[ref=(e\d+)\]/)?.[1];
    assert.ok(ref, view.stdout);
    await run('click', ref);
    assert.match((await run('snapshot')).stdout, /Ada saved/);
    const saved = await readFile(file, 'utf8');
    const actions = parseFlow(saved);
    assert.deepEqual(actions.map(a => a.method), ['goto', 'fill', 'click']);
    assert.doesNotMatch(saved, /PRIVATE_PAGE_METADATA|127\.0\.0\.1|###|\.playwright-cli|ref=e\d+/);
    assert.equal(saved, actions.map(a => a.code + '\n').join(''));
    await assert.rejects(run('click', '#missing'), error => /Nothing recorded/.test(error.stderr));
    await assert.rejects(run('click', '#save', '--invalid-option'), error => error.code === 1);
    assert.equal(await readFile(file, 'utf8'), saved);
  } finally {
    try { await run('close'); } finally { server.close(); }
  }
});
