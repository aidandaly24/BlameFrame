/** One slot per Git revision, oldest first. A missed capture still has a slot. */
export type State = 'pass' | 'fail' | 'unknown'
export type Slot = {
  sha: string
  parent: string | null
  context: string | null
  state: State
  pixel?: number | null
}

export type Boundary = {
  after: number | null
  through: number
  exact: boolean
}

export type Event = Boundary & { state: 'pass' | 'fail' }
export type PixelEdit =
  | { kind: 'unknown' | 'unchanged' }
  | { kind: 'changed', boundary: Boundary }

/** All positions are zero-based. "after" is exclusive, "through" inclusive. */
function boundary(after: number | null, through: number): Boundary {
  return { after, through, exact: after !== null && after + 1 === through }
}

// A missing screenshot between identical pixels can hide an edit AND an undo.
function lastEdit(colors: (number | null)[]): PixelEdit {
  const final = colors.at(-1)
  if (final == null) return { kind: 'unknown' }
  let through = colors.length - 1
  for (let i = through - 1; i >= 0; i--) {
    if (colors[i] == null) continue
    if (colors[i] !== final) return { kind: 'changed', boundary: boundary(i, through) }
    if (i + 1 !== through) return { kind: 'unknown' }
    through = i
  }
  return { kind: through === 0 ? 'unchanged' : 'unknown' }
}

/** A context fingerprints route, browser, viewport, DPR, fonts and check version.
 * One call describes one logical target. The caller supplies its expected context.
 * Labels and authors never enter the attribution path.
 */
export function analyze(slots: readonly Slot[], context: string) {
  if (!slots.length || !context) throw new Error('Missing history or capture context')
  const seen = new Set<string>()
  const states: State[] = []
  const colors: (number | null)[] = []
  for (const [i, slot] of slots.entries()) {
    if (!slot.sha || seen.has(slot.sha) || (i && slot.parent !== slots[i - 1].sha))
      throw new Error('Expected a single consecutive revision path with unique IDs')
    if (!['pass', 'fail', 'unknown'].includes(slot.state)) throw new Error('Invalid state')
    seen.add(slot.sha)
    const comparable = slot.context === context
    states.push(comparable ? slot.state : 'unknown')
    colors.push(comparable && Number.isInteger(slot.pixel) ? slot.pixel ?? null : null)
  }

  const events: Event[] = []
  let previous: number | null = null
  for (const [i, state] of states.entries()) {
    if (state === 'unknown') continue
    if (previous === null ? state === 'fail' : states[previous] !== state) {
      events.push({ ...boundary(previous, i), state })
    }
    previous = i
  }

  const firstObserved = states.indexOf('fail')
  // Missing early observations may hide an entire earlier incident.
  const firstPossible = states.findIndex(s => s !== 'pass')
  const first = firstObserved < 0 ? null : boundary(firstPossible > 0 ? firstPossible - 1 : null, firstObserved)
  const latest = states[states.length - 1]
  let current: Boundary | null = null
  if (latest === 'fail') {
    // The oldest possible start follows the last pass. The newest possible
    // start is the beginning of the final uninterrupted run of failures.
    const pass = states.lastIndexOf('pass')
    let through = states.length - 1
    while (through > 0 && states[through - 1] === 'fail') through--
    current = boundary(pass < 0 ? null : pass, through)
  }

  return { latest, states, first, current, events, pixel: lastEdit(colors) }
}
