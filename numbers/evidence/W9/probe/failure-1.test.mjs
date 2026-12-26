import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { replay } from "./../../../../numbers/scan.mjs"

const spec = {
  "url": "https://example.invalid/report",
  "state": {
    "width": 1440,
    "locale": "en-US",
    "value": 10000000
  },
  "text": "$10,000,000.00",
  "count": 2
}
spec.flow = fileURLToPath(new URL("./../../../../numbers/cases.mjs",import.meta.url))
test('Show the whole amount '+spec.text,()=>replay(spec))
