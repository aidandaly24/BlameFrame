#!/usr/bin/env node
// Use synthetic fixtures. Normal CLI output and its own .playwright-cli files
// may contain private page data. Only normalized action code goes into cart.ts.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { appendFile, lstat, open, readFile, unlink } from 'node:fs/promises';
import { constants } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseFlow } from './capture.mjs';

const usage = 'Usage: node rebreak/record.mjs SESSION.ts -- [-s=name] open URL [--browser=chromium]';
const methods = new Map(['goto', 'fill', 'click', 'dblclick', 'hover', 'check', 'uncheck', 'press'].map(k => [k, k]));
methods.set('select', 'selectOption');
methods.set('open', 'goto');
const observe = new Set(['snapshot', 'screenshot', 'console', 'network', 'find', 'list', 'tab-list', 'close', '--help', '--version', '-h', '-v']);

function request(args) {
  const flags = args.slice();
  if (['--session', '-s'].includes(flags[0])) flags.splice(0, 2);
  else if (/^(?:-s|--session)=/.test(flags[0])) flags.shift();
  const command = flags.shift();
  if (!command) throw Error(usage);
  if (observe.has(command) || flags.includes('--help')) return { command };
  const method = methods.get(command);
  if (!method) throw Error('Unsupported command. Use open, goto, fill, click, dblclick, hover, check, uncheck, select or press.');
  if (flags.some(a => /^--(?:raw|json|modifiers)(?:=|$)/.test(a)))
    throw Error('Recording requires text output and unmodified actions.');
  // Reject recognizable credentials before forwarding them to the CLI.
  if (method === 'goto') {
    const url = flags.find(a => !a.startsWith('-'));
    if (!url) throw Error(usage);
    parseFlow('await page.goto(' + JSON.stringify(url) + ');');
  }
  if (method === 'fill' && flags.length >= 2)
    parseFlow('await page.fill(' + JSON.stringify(flags[0]) + ', ' + JSON.stringify(flags[1]) + ');');
  return { command, method, submit: method === 'fill' && flags.includes('--submit') };
}

async function invoke(args) {
  const bin = fileURLToPath(import.meta.resolve('@playwright/cli/playwright-cli.js'));
  const child = spawn(process.execPath, [bin, ...args], { stdio: ['inherit', 'pipe', 'inherit'], shell: false });
  const chunks = [];
  let bytes = 0;
  child.stdout.on('data', data => {
    bytes += data.length;
    if (bytes <= 1_000_000) chunks.push(data);
  });
  child.stdout.pipe(process.stdout, { end: false });
  const [code, signal] = await once(child, 'close');
  const status = code ?? (128 + (constants.signals[signal] ?? 1));
  if (status) {
    console.error('Rebreak: playwright-cli failed. Nothing recorded.');
    return { status };
  }
  if (bytes > 1_000_000) throw Error('CLI output exceeded the capture limit.');
  return { status, text: Buffer.concat(chunks).toString('utf8') };
}

function canonical(actions) {
  return actions.map(a => a.code + '\n').join('');
}

async function existing(file) {
  const info = await lstat(file).catch(e => {
    if (e.code !== 'ENOENT') throw e;
  });
  if (!info) return '';
  if (!info.isFile() || info.size > 1_000_000) throw Error('Choose a regular session file under 1 MB.');
  const source = await readFile(file, 'utf8');
  if (source) {
    const previous = parseFlow(source);
    if (previous[0].method !== 'goto' || source !== canonical(previous))
      throw Error('Choose a new file or a recording written by Rebreak.');
  }
  return source;
}

export async function record([file, separator, ...args]) {
  if (file === '--help' || file === '-h') {
    console.log(usage + '\n' + [
      'Use one new file per live session. Example with a local fixture:',
      'node rebreak/record.mjs cart.ts -- -s=cart open http://localhost:3000/cart --browser=chromium',
      'node rebreak/record.mjs cart.ts -- -s=cart snapshot',
      "node rebreak/record.mjs cart.ts -- -s=cart click '#checkout'",
      'node rebreak/record.mjs cart.ts -- -s=cart close',
      'Use synthetic data. Recorded literals, CLI output and browser artifacts may contain private information.',
    ].join('\n'));
    return 0;
  }
  if (!file?.endsWith('.ts') || separator !== '--' || !args.length) throw Error(usage);
  const { command, method, submit } = request(args);
  if (!method) {
    const { status, text } = await invoke(args);
    if (/^### Error\b/m.test(text)) throw Error('CLI inspection failed.');
    return status;
  }

  // The lock spans the actual browser interaction, so concurrent callers
  // cannot race to append actions in a different order from playback.
  const lock = file + '.lock';
  const handle = await open(lock, 'wx', 0o600);
  try {
    const prior = await existing(file);
    if (!prior && method !== 'goto') throw Error('Begin the recording with open URL or goto URL.');
    if (prior && command === 'open') throw Error('Use a new session file when reopening the browser.');
    const { status, text } = await invoke(args);
    if (status) return status;
    if (/^### Error\b/m.test(text) || (text.match(/^### Ran Playwright code\s*$/gm) ?? []).length !== 1)
      throw Error('Failed or ambiguous CLI action. Check the output and restart capture if the page changed.');
    const actions = parseFlow(text);
    if (actions[0].method !== method || actions.length !== (submit ? 2 : 1)
      || (submit && (actions[1].method !== 'press' || actions[1].args.at(-1) !== 'Enter')))
      throw Error('Generated code differs from the requested action. Restart the recording.');
    const next = canonical(actions);
    if (prior.length + next.length > 1_000_000) throw Error('Session exceeds the capture limit.');
    await appendFile(file, next, { mode: 0o600 });
    return 0;
  } finally {
    await handle.close();
    await unlink(lock);
  }
}

if (import.meta.main) {
  try {
    process.exitCode = await record(process.argv.slice(2));
  } catch (error) {
    const reason = error.code === 'EEXIST' ? 'Session lock already exists. Run one command at a time.' : error.message;
    console.error('Rebreak: ' + reason + ' Nothing recorded. Review the session before continuing.');
    process.exitCode = 2;
  }
}
