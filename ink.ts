import type { State } from './history.ts'

export type InkCheck = {
  state: State
  expected: number
  visible: number
  reason: string
}

/**
 * Flat, static text fixture only. Supply identical aligned RGBA crops with:
 *  a. the normal page, b. the text ink removed, c. the cover removed,
 *  d. both removed. The reference must show the full glyphs on plain paper.
 * A partial mask, changed foreground or unexpected ink is inconclusive.
 */
export function measureInk(page: Uint8Array, paper: Uint8Array, clear: Uint8Array, blank: Uint8Array): InkCheck {
  const n = page.length
  if (n % 4 || [paper, clear, blank].some(crop => crop.length !== n))
    throw new Error('Expected aligned RGBA samples')

  let expected = 0, visible = 0, different = 0
  for (let i = 0; i < n; i += 4) {
    let ink = false, reference = false, changed = false
    for (let k = i; k < i + 4; k++) {
      ink ||= page[k] !== paper[k]
      reference ||= clear[k] !== blank[k]
      changed ||= page[k] !== clear[k] || paper[k] !== blank[k]
    }
    if (ink) visible++
    if (reference) expected++
    if ((reference || ink) && changed) different++
  }
  if (!expected) return { state: 'unknown', expected, visible, reason: 'No reference ink' }
  if (!visible) return { state: 'fail', expected, visible, reason: 'All reference ink missing' }
  if (different) return { state: 'unknown', expected, visible, reason: 'Partial or altered ink' }
  return { state: 'pass', expected, visible, reason: 'Full ink matches reference' }
}
