import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { verify } from './verify.mjs'
import { reduce } from './reduce.mjs'
import { renderReport } from './report.mjs'

const json = obj => JSON.stringify(obj, null, 2)+'\n'
const sideStatus = rows => rows.every(row=>row.status===rows[0].status) ? rows[0].status : 'inconclusive'

// The visual evidence comes from the last fresh replay of the selected actions.
// The verdict comes from running the exported file with Playwright Test.
export async function prove(options) {
  const { before, after, out, weak, title, repeat, timeout } = options
  const start=performance.now()
  await mkdir(out,{recursive:true})
  const compare = spec => verify({before,after,spec,out,repeat,timeout})
  const original = weak ? await compare(weak) : null
  if(original) await writeFile(join(out,'original.json'),json(original))
  const source=await readFile(options.flow,'utf8')
  const { images, crops, spec, changes, actions, attempts, kept, complete, inferred }=await reduce({...options,source})
  const file=join(out,'regression.spec.ts')
  await writeFile(file,spec,{flag:'wx'})
  const result=await compare(file)
  // A different failing assertion (e.g. hidden instead of wrong value) is
  // not evidence that the reduced script reproduced the measured discrepancy.
  const check=options.check||'text'
  const matcher={text:'toHaveText',lines:'toBe',value:'toHaveValue'}[check]
  if(result.verdict==='caught' && result.before.some(run=>
    !run.checkpoint?.includes(matcher) || !run.reason.includes(JSON.stringify(changes.before)))) {
    result.verdict='inconclusive'
    result.reason='The generated assertion did not fail on the observed checkpoint and value.'
  }
  const proof={
    title,verdict:result.verdict,original:original?.verdict??null,repeat,
    expected:changes.after,inferred,spec,actions,trials:attempts.length,
    durationMs:Math.round(performance.now()-start),
    before:{status:sideStatus(result.before),image:images.before,actual:changes.before},
    after:{status:sideStatus(result.after),image:images.after,actual:changes.after}
  }
  const evidence={...result,check,original:original?.verdict??null,changes,inferred,actions,attempts,kept,complete,
    durationMs:proof.durationMs,revisions:options.revisions??null}
  await Promise.all([
    writeFile(join(out,'proof.json'),json(proof)),
    writeFile(join(out,'evidence.json'),json(evidence)),
    writeFile(join(out,'report.html'),renderReport(proof)),
    ...['before','after'].map(side=>writeFile(join(out,side+'-target.png'),crops[side])),
    ...['before','after'].map(side=>writeFile(join(out,side+'.png'),Buffer.from(images[side].split(',')[1],'base64')))
  ])
  return evidence
}
