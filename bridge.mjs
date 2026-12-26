// This function also ships inside the single-file offline viewer. Keep it self-contained.
export function createEngine(bytes) {
  const module = new WebAssembly.Module(bytes)
  if (WebAssembly.Module.imports(module).length) throw new Error('Unexpected WebAssembly imports')
  const e = new WebAssembly.Instance(module, {}).exports
  e.__wasm_call_ctors?.()
  if (e.bf_version(0) !== 1) throw new Error('Incompatible BlameFrame engine')
  const labels = ['unknown', 'pass', 'fail']

  // Allocate both word arrays together. Never keep a view across a call that can grow memory.
  function invoke(fn, data, outputWords) {
    const words = data.byteLength / 4
    const size = data.byteLength + outputWords * 4
    const ptr = e.blood_alloc(size, 16) >>> 0
    if (!ptr) throw new Error('Cannot allocate capture buffer')
    try {
      new Uint8Array(e.memory.buffer, ptr, data.byteLength).set(data)
      const dst = ptr + data.byteLength
      const rc = fn(ptr, words, dst, outputWords)
      if (rc !== 0) throw new Error('Invalid engine input (' + rc + ')')
      return new Uint32Array(e.memory.buffer, dst, outputWords).slice()
    } finally {
      e.blood_free(ptr, size)
    }
  }

  function analyze(slots, context) {
    if (!slots.length || slots.length > 65536 || !context) throw new Error('Invalid history size or context')
    const seen = new Set(), states = []
    const rows = new Uint32Array(3 * slots.length)
    for (const [i, slot] of slots.entries()) {
      if (!slot.sha || seen.has(slot.sha) || (i && slot.parent !== slots[i - 1].sha))
        throw new Error('Expected a single consecutive revision path with unique IDs')
      seen.add(slot.sha)
      if (!labels.includes(slot.state)) throw new Error('Invalid state')
      const comparable = slot.context === context
      const state = comparable ? slot.state : 'unknown'
      states.push(state)
      rows[3 * i] = labels.indexOf(state)
      if (comparable && Number.isInteger(slot.pixel)) {
        if (slot.pixel < 0 || slot.pixel > 0xffffffff) throw new Error('Expected an unsigned RGBA pixel')
        rows[3 * i + 1] = 1
        rows[3 * i + 2] = slot.pixel
      }
    }
    const out = invoke(e.bf_history, new Uint8Array(rows.buffer), 8 + rows.length)
    const boundary = offset => {
      const a = out[offset], b = out[offset + 1]
      return b === 0 ? null : { after: a ? a - 1 : null, through: b - 1, exact: a !== 0 && a + 1 === b }
    }
    const events = Array.from({ length: out[7] }, (_, i) => ({
      ...boundary(8 + 3 * i), state: labels[out[10 + 3 * i]]
    }))
    const pixel = out[4] === 2 ? { kind: 'changed', boundary: boundary(5) }
      : { kind: out[4] === 1 ? 'unchanged' : 'unknown' }
    return { latest: states.at(-1), states, first: boundary(0), current: boundary(2), events, pixel }
  }

  function measureInk(...planes) {
    const n = planes[0]?.byteLength
    if (planes.length !== 4 || n % 4 || n > 128000000 ||
        planes.some(p => !(p instanceof Uint8Array) || p.byteLength !== n))
      throw new Error('Expected four aligned RGBA samples')
    const data = new Uint8Array(4 * n)
    planes.forEach((plane, i) => data.set(plane, i * n))
    const [code, expected, visible] = invoke(e.bf_ink, data, 3)
    const reason = !expected ? 'No reference ink' : code === 2 ? 'All reference ink missing'
      : code === 1 ? 'Full ink matches reference' : 'Partial or altered ink'
    return { state: labels[code], expected, visible, reason }
  }
  return { analyze, measureInk }
}
