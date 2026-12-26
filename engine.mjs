import { readFileSync } from 'node:fs'
import { createEngine } from './bridge.mjs'

const wasm = readFileSync(new URL('./out/blameframe.wasm', import.meta.url))
export const { analyze, measureInk } = createEngine(wasm)

export function inlineEngine() {
  const bytes = wasm.toString('base64')
  return createEngine.toString() +
    '\nconst { analyze } = createEngine(Uint8Array.from(atob("' + bytes + '"), c => c.charCodeAt(0)))'
}
