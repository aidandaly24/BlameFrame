import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Actual historical snapshots of the disposable checkout in this repository.
// No changes to the caller's checkout, index or branch are required.
const before='30f5cece53ad48a29c642e7fbe6264a12e8f59c5'
const after='d2e30f6ab7c1a929cda7160d76c3c5eb8e3225fa'
mkdirSync('out',{recursive:true})
const out=existsSync('out/rebreak') ? mkdtempSync('out/rebreak-') : 'out/rebreak'
mkdirSync(out,{recursive:true})
let input='rebreak/example/session.ts'
if(process.argv.includes('--live')) {
  const {recordCheckout}=await import('./example/record-checkout.mjs')
  input=join(out,'session.ts')
  await recordCheckout(input)
}
const run=spawnSync(process.execPath,[
  'rebreak/cli.mjs','make',input,
  '--weak','rebreak/example/visibility.spec.ts','--title','Undo restores the cart total',
  '--before-ref',before,'--after-ref',after,'--start','node rebreak/example/server.mjs',
  '--expect','$48.00','--width','480','--height','330','--settle','60','--step-timeout','900','--out',out
],{stdio:'inherit'})
if(run.status!==0) throw Error('No verified test. Check '+out+' and ensure both example commits are present in this clone.')
const evidence=JSON.parse(readFileSync(join(out,'evidence.json')))
assert.equal(evidence.original,'missed')
assert.equal(evidence.verdict,'caught')
assert.equal(evidence.complete,true)
assert.equal(evidence.changes.before,'$0.00')
assert.equal(evidence.changes.after,'$48.00')
assert.deepEqual(evidence.kept,[0,6,7])
assert.ok(evidence.before.every(r=>r.status==='failed' && r.reason.includes('$0.00')))
assert.ok(evidence.after.every(r=>r.status==='passed'))
console.log('Confirmed twice on each build. Standalone test at '+join(out,'regression.spec.ts'))
