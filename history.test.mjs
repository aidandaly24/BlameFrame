import { analyze as referenceHistory } from './history.ts'
import { measureInk as referenceInk } from './ink.ts'
import * as blood from './engine.mjs'

function analyze(slots, context) {
  const observed = blood.analyze(slots, context)
  equal(observed, referenceHistory(slots, context), 'Blood and TypeScript history')
  return observed
}

function measureInk(...planes) {
  const check = blood.measureInk(...planes)
  equal(check, referenceInk(...planes), 'Blood and TypeScript ink')
  return check
}

function equal(actual, expected, scenario) {
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error(scenario + ': got ' + JSON.stringify(actual) + ', expected ' + JSON.stringify(expected))
}

const context = 'fixture-1'
const ids = ['fda', '938', '003', 'bbb', 'cf3', 'ec0', '122', '987']
function slots(pattern, colors = []) {
  return Array.from(pattern, (c, i) => ({
    sha: ids[i], parent: ids[i - 1] ?? null, context,
    label: c === 'F' ? 'Fix everything' : 'Break layout',
    state: ({ P: 'pass', F: 'fail', '?': 'unknown' })[c], pixel: colors[i]
  }))
}

const report = (pattern, colors) => analyze(slots(pattern, colors), context)
const demo = report('PFPFFF', [0, 1, 0, 1, 2, 2])
equal(demo.events.map(e => [e.through + 1, e.state]), [[2,'fail'],[3,'pass'],[4,'fail']], 'incidents')
equal(demo.current, { after: 2, through: 3, exact: true }, 'recurrence')
equal(demo.pixel, { kind: 'changed', boundary: { after: 3, through: 4, exact: true } }, 'repaint')
equal(report('PP', [1, 2]).current, null, 'visible price update')
equal(report('PF?', [0, 1, null]).latest, 'unknown', 'missing latest')
equal(report('P?FF').current, { after: 0, through: 2, exact: false }, 'gap')
equal(report('PF?F').current, { after: 0, through: 3, exact: false }, 'possible hidden recovery')
equal(report('FF', [5, 5]).pixel.kind, 'unchanged', 'hidden edit')
equal(report('P?P', [3, null, 3]).pixel.kind, 'unknown', 'possible hidden pixel edit')
equal(report('P?F', [3, null, 6]).pixel.boundary.exact, false, 'pixel gap')
equal(report('FPP').current, null, 'fixed')
equal(report('FF').current.after, null, 'left-censored onset')
const shuffled = slots('PFPFFF', [0, 1, 0, 1, 2, 2])
for (const s of shuffled) {
  s.sha = 'id-' + (100 - ids.indexOf(s.sha))
  if (s.parent !== null) s.parent = 'id-' + (100 - ids.indexOf(s.parent))
  s.label = s.sha
}
equal(analyze(shuffled, context), demo, 'different labels and identifiers')

const other = slots('PF', [1, 2])
other[1].context = 'different-viewport'
equal(analyze(other, context).latest, 'unknown', 'context mismatch')
equal(analyze(other, context).pixel.kind, 'unknown', 'mismatched pixel')
for (const patch of [{ sha: ids[0] }, { parent: 'wrong' }, { state: 'typo' }]) {
  const bad = slots('PF')
  Object.assign(bad[1], patch)
  let rejected = false
  try { analyze(bad, context) } catch { rejected = true }
  equal(rejected, true, 'invalid path or state')
}

// Oracle: replace each gap every possible way, then inspect completed paths.
// This deliberately does not reuse the engine's boundary calculation.
function* completions(pattern) {
  if (!pattern.includes('?')) return yield pattern
  yield* completions(pattern.replace('?', 'P'))
  yield* completions(pattern.replace('?', 'F'))
}

function bounds(indices) {
  const lo = Math.min(...indices), hi = Math.max(...indices)
  return { after: lo ? lo - 1 : null, through: hi, exact: lo > 0 && lo === hi }
}

let count = 0
function visit(pattern) {
  if (pattern.length) {
    count++
    const colors = Array.from(pattern, s => s === '?' ? null : Number(s === 'F'))
    const observed = report(pattern, colors)
    const paths = [...completions(pattern)]
    const firsts = paths.map(p => p.indexOf('F'))
    const starts = paths.map(p => p.endsWith('F') ? p.lastIndexOf('P') + 1 : -1)
    equal(observed.first, firsts.includes(-1) ? null : bounds(firsts), 'first ' + pattern)
    equal(observed.current, starts.includes(-1) ? null : bounds(starts), 'active ' + pattern)
    const edits = paths.map(p => Math.max(p.lastIndexOf('PF'), p.lastIndexOf('FP')) + 1)
    if (observed.pixel.kind === 'changed') {
      equal(edits.includes(0), false, 'unproven edit ' + pattern)
      equal(observed.pixel.boundary, bounds(edits), 'edit ' + pattern)
    } else if (observed.pixel.kind === 'unchanged') {
      equal(Math.max(...edits), 0, 'missed edit ' + pattern)
    }
  }
  if (pattern.length < 8) for (const s of 'PF?') visit(pattern + s)
}
visit('')
console.log('Verified ' + count + ' histories of length 1–8 against all binary completions.')

// Two synthetic glyph pixels. This tests measurement math in isolation.
const crop = (a, b) => Uint8Array.of(a, a, a, 255, b, b, b, 255)
const white = crop(255, 255), ink = crop(20, 80), button = crop(100, 100)
equal(measureInk(ink, white, ink, white).state, 'pass', 'unobstructed or transparent')
equal(measureInk(button, button, ink, white).state, 'fail', 'opaque')
equal(measureInk(crop(20, 100), crop(255, 100), ink, white).state, 'unknown', 'partial')
equal(measureInk(white, white, white, white).state, 'unknown', 'empty reference')
equal(measureInk(crop(21, 80), white, ink, white).state, 'unknown', 'altered color')
// Deterministic larger paths with independent color, context and status gaps.
let seed = 591
function draw(n) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return Math.floor(seed / 4294967296 * n)
}
for (let i = 0; i < 512; i++) {
  const length = 1 + draw(256)
  const random = Array.from({ length }, (_, j) => ({
    sha: String(j + 1), parent: j ? String(j) : null,
    state: ['pass', 'fail', 'unknown'][draw(3)],
    context: draw(9) === 0 ? null : context,
    pixel: [null, 0, 1, 0xf0f0f0ff, 0xffffffff][draw(5)]
  }))
  analyze(random, context)
  const p = Uint8Array.from({ length: 4 * length }, () => draw(256))
  const q = p.slice()
  if (draw(2)) q[draw(p.length)] ^= 1
  const r = p.slice()
  if (draw(2)) r[draw(p.length)] ^= 2
  measureInk(p, q, r, q)
}
console.log('Blood/Wasm agrees with TypeScript across histories and RGBA controls.')
