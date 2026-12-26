import { createHash } from 'node:crypto';

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => entities[c]);
const number = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;

const icons = {
  code: 'm7 6-6 6 6 6m10-12 6 6-6 6M14 3l-4 18',
  copy: 'M9 9h12v12H9zM5 15H3V3h12v2',
  passed: 'm4 12 5 5 11-11',
  failed: 'M5 5l14 14M19 5 5 19',
  inconclusive: 'M4 12h16',
  play: 'M6 4v16l13-8z',
  reset: 'M4 4v6h6M4 10a8 8 0 1 1 2 8',
};
function icon(key) {
  return `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" fill="${key === 'play' ? 'currentColor' : 'none'}"><path d="${icons[key]}"/></svg>`;
}

function summary(verdict, original) {
  const intro = {
    missed: 'The original test passed on both versions.',
    caught: 'The original test caught the bug.',
    regressed: 'The original test failed only after the change.',
    inconclusive: 'The original test was inconclusive.',
  }[original] || '';
  const outcome = {
    caught: 'The generated test fails before the fix and passes after.',
    missed: 'The generated test passed on both versions and missed the bug.',
    regressed: 'The generated test passed before the change and failed after.',
    inconclusive: 'The generated test did not confirm the fix.',
  }[verdict] || 'The comparison was inconclusive.';
  return `${escape(intro)} <strong>${escape(outcome)}</strong>`;
}

function comparison(id, sample, expected) {
  const status = ['passed', 'failed'].includes(sample?.status) ? sample.status : 'inconclusive';
  const label = { passed: 'Passed', failed: 'Failed', inconclusive: 'Inconclusive' }[status];
  const heading = id === 'before' ? 'Before' : 'After';
  const src = sample?.image;
  const hasPng = typeof src === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(src);
  const value = v => v == null ? '—' : v === '' ? '(empty)' : escape(v);
  return `<section id="${id}" class="${status}" aria-labelledby="${id}-title">
    <div class="section-head">
      <h2 id="${id}-title">${heading}</h2>
      <span class="result"><i>${icon(status)}</i>${label}</span>
    </div>
    <div class="shot${hasPng ? '' : ' unavailable'}">
      ${hasPng ? `<img src="${src}" alt="${heading} screenshot">` : ''}
      <span>Screenshot unavailable</span>
    </div>
    <dl><div><dt>Expected</dt><dd>${value(expected)}</dd></div>
      <div><dt>Actual</dt><dd>${value(sample?.actual)}</dd></div></dl>
  </section>`;
}

function trace(actions) {
  const total = actions.length;
  const kept = actions.filter(a => a?.kept === true).length;
  const rows = actions.map((a, index) => {
    const label = escape(a?.label || 'Unnamed action');
    const keep = a?.kept === true;
    return `<li data-kept="${keep}">
      <div><div class="step"><span class="index">${String(index + 1).padStart(2, '0')}</span>
        <span class="node" aria-hidden="true"></span>
        <span class="action"><span class="sr">${keep ? 'Kept' : 'Removed'} </span>${label}</span>
      </div></div>
    </li>`;
  });
  return `<section class="trace" aria-label="Action reduction">
    <div class="section-head">
      <h2>${kept === total ? '' : `${total} <span class="arrow">→</span> `}<span id="count">${kept}</span> <span id="unit">${kept === 1 ? 'action' : 'actions'}</span></h2>
      ${kept === total ? '' : `<button id="replay" aria-controls="timeline" aria-label="Replay reduction"><span>${icon('play')}Replay</span><span hidden>${icon('reset')}Reset</span></button>`}
    </div>
    <ol id="timeline" data-state="full">${rows.join('')}</ol>
    ${total ? '' : '<p>No actions recorded.</p>'}
    <p class="note" role="status">${kept < total ? `${total - kept} removed · ${kept} kept` : 'No actions removed'}</p>
  </section>`;
}

/** Produce a portable, self-contained report. All run data stays in escaped HTML. */
export function renderReport(data) {
  const { title, verdict, original, before, after, expected, actions, spec, trials, repeat, durationMs } = data;
  const name = escape(title || 'Regression test');
  const test = typeof spec === 'string' && spec.trim().length > 0;
  const seconds = Number.isFinite(durationMs) && durationMs >= 0 ? ` · ${(durationMs / 1000).toFixed(1)}s` : '';
  const hash = createHash('sha256').update(script).digest('base64');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'">
<title>${name} · Rebreak</title>
<style>${css}</style>
</head>
<body>
<header>
  <div class="brand"><svg aria-hidden="true" width="36" height="36" viewBox="0 0 36 36" fill="currentColor">
    <path d="M2 2h31L22 15h-9l5-6H2zM34 34H3l11-13h9l-5 6h16z"/>
  </svg>Rebreak</div>
  ${test ? `<button id="show-test" aria-haspopup="dialog">${icon('code')}View test</button>` : '<span class="note">Test unavailable</span>'}
</header>
<main>
  <h1>${name}</h1>
  <p class="summary">${summary(verdict, original)}${data.inferred ? ' The expected result comes from the second build. Check it against the bug report.' : ''}</p>
  <div class="proof">
    ${comparison('before', before, expected)}
    ${comparison('after', after, expected)}
    ${trace(Array.isArray(actions) ? actions : [])}
  </div>
</main>
<footer>${plural(number(trials), 'trial')} · ${plural(number(repeat), 'repeat')}${seconds}</footer>
${test ? `<dialog id="test" aria-labelledby="spec-title">
  <div class="tools">
    <h2 id="spec-title">Generated test</h2>
    <button id="copy">${icon('copy')}Copy</button>
    <button id="close" aria-label="Close" autofocus>${icon('failed')}</button>
  </div>
  <pre tabindex="0"><code id="spec">${escape(spec)}</code></pre>
  <div id="notice" role="status"></div>
</dialog>` : ''}
<script>${script}</script>
</body>
</html>`;
}

const css = `
*{box-sizing:border-box}
:root{--ink:#171818;--muted:#666763;--rule:#d6d6cf;--red:#e43a1e;--mono:ui-monospace,'SFMono-Regular',Consolas,'Liberation Mono',monospace}
body{margin:0 auto;padding:0 32px;max-width:1344px;background:#fafaf7;color:var(--ink);font:16px/1.4 'Helvetica Neue',Arial,sans-serif}
h1,h2,p,ol,dl,dd,pre{margin:0}
header,.section-head,.tools,.result,.brand,button,button span:not([hidden]){display:flex;align-items:center;gap:9px}
header,.section-head{justify-content:space-between}
header{height:88px;border-bottom:1px solid var(--rule)}
.brand{font-size:27px;font-weight:750;letter-spacing:-1.4px}
.brand svg,.arrow{color:var(--red)}
button{border:1px solid var(--rule);background:white;color:inherit;font:600 15px/1 Arial,sans-serif;padding:0 16px;height:41px;cursor:pointer;border-radius:7px}
button:hover{border-color:currentColor}
button:focus-visible{outline:3px solid #3566ed;outline-offset:3px}
#show-test,#copy{background:var(--ink);color:white;border-color:var(--ink)}
#show-test:hover,#copy:hover{background:#383837}
h1{margin-top:47px;font-size:clamp(34px,4.25vw,60px);line-height:1.07;letter-spacing:-.053em;overflow-wrap:anywhere}
.summary{font-size:clamp(16px,1.35vw,19px);color:#555652;letter-spacing:-.018em;margin:15px 0 46px}
.summary strong{color:var(--ink);font-weight:600}
.proof{display:grid;grid-template-columns:minmax(236px,272px) repeat(2,minmax(0,1fr));gap:24px}
.trace{grid-area:1/1}
.section-head{margin-bottom:15px;min-height:36px}
h2{font-size:25px;line-height:1.16;letter-spacing:-.04em}
.result{font-size:18px;letter-spacing:-.02em;font-weight:600;color:var(--tone);gap:7px}
.result i{display:grid;place-items:center;background:var(--tone);color:#fff;width:22px;height:22px;border-radius:50%}
.result svg{width:16px;stroke-width:3}
.failed{--tone:#cb3016}
.passed{--tone:#08744d}
.inconclusive{--tone:var(--muted)}
.shot{display:grid;place-items:center;aspect-ratio:480/330;background:#fff;position:relative;border-radius:8px;box-shadow:0 1px 4px #1a1a1510}
.shot::after{content:"";position:absolute;inset:0;box-shadow:inset 0 0 0 1px #20151029;border-radius:inherit;pointer-events:none}
.shot img{position:absolute;width:100%;height:100%;object-fit:contain;border-radius:inherit}
.shot span,.shot.unavailable img{display:none}
.shot.unavailable span{display:block;color:var(--muted)}
dl{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:23px}
dt,footer,.note{font:14px/1.5 var(--mono);color:var(--muted)}
dt{font-size:13px;letter-spacing:.08em;text-transform:uppercase;font-weight:bold}
dd{font:bold clamp(22px,2.3vw,33px)/1.23 var(--mono);letter-spacing:-.05em;overflow-wrap:anywhere;white-space:pre-wrap;margin-top:4px}
dl div:last-child dd{color:var(--tone)}
.trace{padding-right:5px}
.trace h2{font-variant-numeric:tabular-nums;font-size:22px}
#replay{height:34px;font-size:14px;padding:0 10px}
#replay span{gap:4px}
#replay svg{width:14px}
#replay:disabled{cursor:progress;color:var(--muted)}
ol{padding:0;list-style:none}
li{display:grid;grid-template-rows:1fr;opacity:1}
li>div{overflow:hidden}
.step{display:grid;align-items:center;grid-template-columns:22px 13px 1fr;gap:10px;padding:8px 0;min-height:37px}
.index{font:13px var(--mono);color:var(--muted)}
.node{position:relative;background:var(--ink);width:10px;height:10px;margin:auto;border-radius:50%}
.node::before,.node::after{content:"";position:absolute;left:4px;width:2px;height:100vh;background:var(--rule)}
.node::before{bottom:100%}
.node::after{top:100%}
li:first-child .node::before,li:last-child .node::after{display:none}
.action{font-size:16px;line-height:1.25;font-weight:600;letter-spacing:-.02em;overflow-wrap:anywhere}
[data-state=full] [data-kept=false] .action{color:var(--muted);font-weight:400;text-decoration:line-through;text-decoration-color:#9b9b91}
[data-state=full] [data-kept=false] .node{background:var(--rule);box-shadow:inset 0 0 0 2px #fafaf7}
[data-state=playing] li{transition:grid-template-rows .38s ease,opacity .3s ease,color .18s ease}
[data-state=playing] li.cutting{color:var(--red);text-decoration:line-through}
li.collapsed{grid-template-rows:0fr;opacity:0}
[data-state=reduced] li.collapsed{display:none}
.trace .note{margin-top:16px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
footer{margin-top:38px;border-top:1px solid var(--rule);padding:20px 0 35px;word-spacing:.24em}
dialog{padding:0;border:none;border-radius:12px;width:min(900px,94vw);color:var(--ink);background:#fafaf7}
dialog::backdrop{background:#10110f99}
.tools{padding:16px}
.tools h2{margin-right:auto;font-size:20px}
#close{padding:0;width:41px;justify-content:center}
pre{background:#181919;color:#f2f2ed;font:14px/1.6 var(--mono);padding:20px;max-height:65vh;overflow:auto;tab-size:2}
#notice:not(:empty){padding:10px 16px}
@media(max-width:1120px){
 .proof{grid-template-columns:repeat(2,minmax(0,1fr));row-gap:32px}
 .trace{grid-area:2/1/3/-1;padding:0;border-top:1px solid var(--rule);padding-top:24px}
}
@media(max-width:740px){
 body{padding:0 18px}
 header{height:70px}
 .brand{font-size:23px;gap:6px}
 .brand svg{width:30px}
 h1{margin-top:30px;font-size:clamp(33px,8.7vw,45px)}
 .summary{margin:12px 0 28px}
 .proof{display:flex;flex-direction:column}
 .section-head{margin-bottom:9px}
 dl{margin-top:14px}
 dd{font-size:25px}
 h2{font-size:23px}
 .tools{padding:10px;gap:6px}
 .tools h2{font-size:17px}
 button{padding:0 11px}
}
@media(prefers-reduced-motion:reduce){[data-state=playing] li{transition:none}}
@media print{button,dialog{display:none}body{padding:0;background:white}.proof section{break-inside:avoid}}
`;

const script = `
'use strict';
const byId = id => document.getElementById(id);
for (const img of document.images) {
  const missing = () => img.parentElement.classList.add('unavailable');
  img.addEventListener('error', missing);
  if (img.complete && !img.naturalWidth) missing();
}

const dialog = byId('test');
byId('show-test')?.addEventListener('click', () => {
  byId('notice').textContent = '';
  dialog.showModal();
});
byId('close')?.addEventListener('click', () => dialog.close());
byId('copy')?.addEventListener('click', async () => {
  const code = byId('spec');
  try {
    await navigator.clipboard.writeText(code.textContent);
    byId('notice').textContent = 'Test copied.';
  } catch {
    const range = document.createRange();
    range.selectNodeContents(code);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    byId('notice').textContent = 'Test selected. Press Ctrl+C or ⌘C to copy.';
  }
});

const replay = byId('replay');
const trace = byId('timeline');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function showCount(n) {
  byId('count').textContent = n;
  byId('unit').textContent = n === 1 ? 'action' : 'actions';
}
replay?.addEventListener('click', async () => {
  const cuts = [...trace.querySelectorAll('[data-kept=false]')];
  const note = document.querySelector('.trace .note');
  const total = trace.children.length;
  const kept = total - cuts.length;
  const reset = trace.dataset.state === 'reduced';
  if (reset) {
    for (const row of cuts) row.classList.remove('collapsed', 'cutting');
    trace.dataset.state = 'full';
  } else {
    replay.disabled = true;
    trace.dataset.state = 'playing';
    note.textContent = 'Replaying reduction…';
    showCount(total);
    const animate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (animate) await sleep(400);
    const batch = Math.ceil(cuts.length / 10);
    for (let i = 0; i < cuts.length; i += batch) {
      const rows = cuts.slice(i, i + batch);
      for (const row of rows) row.classList.add('cutting');
      if (animate) await sleep(160);
      for (const row of rows) row.classList.add('collapsed');
      showCount(total - i - rows.length);
      if (animate) await sleep(120);
    }
    if (animate) await sleep(300);
    trace.dataset.state = 'reduced';
    note.textContent = cuts.length + ' removed · ' + kept + ' kept';
    replay.disabled = false;
  }
  replay.firstElementChild.hidden = !reset;
  replay.lastElementChild.hidden = reset;
  replay.setAttribute('aria-label', reset ? 'Replay reduction' : 'Reset reduction');
});
`;
