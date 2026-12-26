import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { renderReport } from './report.mjs';

const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const run = {
  title: 'Undo restores the cart total',
  verdict: 'caught',
  original: 'missed',
  expected: '$48.00',
  before: { image, actual: '$0.00', status: 'failed' },
  after: { image, actual: '$48.00', status: 'passed' },
  actions: [
    { label: 'Open /', kept: true },
    { label: 'Shipping details', kept: false },
    { label: 'Remove', kept: true },
    { label: 'Undo', kept: true },
  ],
  spec: "expect(total).toBe('$48.00');\n",
  repeat: 3,
  trials: 9,
  durationMs: 5812,
};

test('both screenshots and the entire trace are available before replay', () => {
  const html = renderReport(run);
  assert.match(html, /original test passed on both versions/);
  assert.match(html, /id="before" class="failed"[\s\S]*?<dd>\$0\.00<\/dd>/);
  assert.match(html, /id="after" class="passed"[\s\S]*?Actual<\/dt><dd>\$48\.00<\/dd>/);
  assert.equal(html.split(image).length, 3);
  assert.match(html, /id="timeline" data-state="full"/);
  assert.equal(html.match(/<li data-kept="true"/g).length, 3);
  assert.match(html, /1 removed · 3 kept/);
  assert.match(html, /9 trials · 3 repeats · 5\.8s/);
  assert.match(html, /id="replay"/);
  assert.match(html, /id="copy"/);
});

test('run strings and spec are inert, and only the static script is authorized', () => {
  const attack = '</title></code><script>alert(1)</script><img src=x onerror="x">&';
  const html = renderReport({
    ...run, title: attack, expected: attack, spec: attack,
    actions: [{ label: attack, kept: true }],
    before: { image: image + '" onload="x', actual: attack, status: attack },
    after: { image: 'https://example.com/track.png', actual: attack, status: 'passed' },
  });
  assert.doesNotMatch(html, /<img|<script>alert|https?:\/\//);
  assert.match(html, /<code id="spec">&lt;\/title&gt;&lt;\/code&gt;/);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1);
  const source = scripts[0][1];
  assert.ok(renderReport(run).includes(source));
  const hash = createHash('sha256').update(source).digest('base64');
  assert.ok(html.includes("script-src 'sha256-" + hash + "'"));
  assert.ok(html.includes("default-src 'none'"));
});

test('missing evidence and empty code produce useful fallbacks', () => {
  const html = renderReport({
    ...run, before: null, after: { actual: '', status: 'inconclusive' },
    original: null, verdict: 'inconclusive', actions: [], spec: '',
  });
  assert.match(html, /did not confirm/);
  assert.match(html, /No actions recorded/);
  assert.match(html, /Test unavailable/);
  assert.match(html, /Screenshot unavailable/);
  assert.match(html, /<dd>\(empty\)<\/dd>/);
  assert.doesNotMatch(html, /<img|id="replay"|id="show-test"|class="passed"|original test/);
});

test('misses and regressions are distinct from a successful fix', () => {
  const missed = renderReport({ ...run, before: run.after, verdict: 'missed', original: null });
  assert.match(missed, /missed the bug/);
  const regressed = renderReport({
    ...run, before: run.after, after: run.before, verdict: 'regressed', original: null,
    actions: run.actions.filter(a => a.kept),
  });
  assert.match(regressed, /passed before the change and failed after/);
  assert.doesNotMatch(regressed, /id="replay"|passed on both versions/);
});
