import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { replay } from "./../../../../numbers/scan.mjs"

const spec = {
  "url": "https://example.invalid/home",
  "state": {
    "width": 347,
    "locale": "en-US",
    "value": -100
  },
  "text": "−$100",
  "count": 1
}
spec.flow = fileURLToPath(new URL("./../../../../numbers/cases.mjs",import.meta.url))
test('Show the whole amount '+spec.text,()=>replay(spec))
