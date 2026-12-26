// Keep the initial navigation. Only remove groups whose two observations
// match the original pair. A failed action is never an interesting result.
export async function shrink(actions, matches, budget = 48) {
  if (!Number.isSafeInteger(budget) || budget < 0) throw Error('Invalid reduction budget')
  if (!actions.length || actions[0].method !== 'goto') throw Error('Start the recording with page.goto()')
  const attempts = [], seen = new Map()
  let kept = actions.map((_, i) => i), complete = true
  async function accepts(ids) {
    const key = ids.join(',')
    if (seen.has(key)) return seen.get(key)
    if (attempts.length >= budget) { complete = false; return false }
    const result = await matches(ids.map(i => actions[i]))
    attempts.push({ ids, ...result })
    seen.set(key, result.same === true)
    return result.same === true
  }
  // Hierarchical deletion followed by a single-action check. Restart after a
  // deletion because a previously essential action may have become redundant.
  for (let chunk = Math.max(1, Math.ceil((kept.length - 1) / 2)); chunk >= 1; chunk = Math.floor(chunk / 2)) {
    for (let start = 1; start < kept.length && complete;) {
      const subset = kept.slice(0, start).concat(kept.slice(start + chunk))
      if (await accepts(subset)) { kept = subset; start = 1 }
      else start += chunk
    }
  }
  return { kept, attempts, complete }
}
