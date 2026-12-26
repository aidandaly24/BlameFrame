import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { replay } from "./../../../../numbers/scan.mjs"

const spec = {
  "url": "https://example.invalid/store",
  "state": {
    "width": 1200,
    "locale": "en-IN",
    "value": 12
  },
  "text": "₹12.00",
  "count": 1
}
spec.flow = fileURLToPath(new URL("./../../../../numbers/cases.mjs",import.meta.url))
test('Show the whole amount '+spec.text,()=>replay(spec))
