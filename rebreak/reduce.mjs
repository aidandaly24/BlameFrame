import { chromium } from 'playwright'
import { parseFlow, parseLocator, locate, perform } from './capture.mjs'
import { shrink } from './shrink.mjs'

const normalize = s => s.replace(/\s+/g, ' ').trim()
const describe = e => String(e.message).split('\n')[0].slice(0,180)
const same = (a,b) => a.before === b.before && a.after === b.after &&
  a.route === b.route && a.locator === b.locator && a.text === b.text

// Never infer the correct business rule from a difference alone. A proposed
// oracle is explicitly identified, and only selected when unambiguous.
// Serialized verbatim into the generated test. Suitable for a single
// horizontal run of text with consistent line metrics (e.g. a price).
function lineCount(element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const rows = new Set()
  while (walker.nextNode()) {
    if (!walker.currentNode.textContent.trim()) continue
    const range = document.createRange()
    range.selectNodeContents(walker.currentNode)
    for (const box of range.getClientRects()) {
      if (box.width && box.height) rows.add(Math.round(box.top))
    }
  }
  return String(rows.size)
}

async function observe(page, target, check) {
  if (target) {
    const el = locate(page, target)
    if (await el.count() !== 1 || !(await el.isVisible())) throw Error('Checkpoint missing, ambiguous or invisible')
    if(check==='lines') {
      const text=normalize(await el.textContent())
      const count=await el.evaluate(lineCount)
      if(!text || count==='0') throw Error('No rendered text for line check')
      return [[target.code,count],['@text',text]]
    }
    if(check==='value') return [[target.code,await el.inputValue()]]
    return [[target.code,normalize(await el.textContent())]]
  }
  const leaves=await page.locator('[data-testid]').evaluateAll(nodes => nodes.map(el => ({
    id: el.dataset.testid, value: el.textContent, leaf: !el.children.length,
    visible: !!el.getBoundingClientRect().height && el.checkVisibility({opacityProperty:true,visibilityProperty:true})
  })))
  const unique=leaves.filter(el=>el.leaf && el.visible && el.id && leaves.filter(x=>x.id===el.id).length===1)
  return unique.map(({id,value})=>['page.getByTestId('+JSON.stringify(id)+')',normalize(value)])
}

async function run(browser, baseURL, actions, target, options, screenshot) {
  const context=await browser.newContext({baseURL,viewport:options.viewport,locale:options.locale,
    reducedMotion:'reduce',serviceWorkers:'block'})
  const page=await context.newPage()
  const origin=new URL(baseURL).origin
  let unhealthy=false
  page.setDefaultTimeout(options.stepTimeout)
  page.on('pageerror',()=>{unhealthy=true})
  page.on('response',response=>{
    if(response.request().isNavigationRequest() && response.status()>=400) unhealthy=true
  })
  try {
    for(const action of actions) {
      await perform(page,action)
      if(new URL(page.url()).origin!==origin) throw Error('Unexpected navigation outside the app')
    }
    if(options.ready) await locate(page,options.ready).waitFor({state:'visible'})
    await page.evaluate(async()=>{ await document.fonts.ready })
    const first=await observe(page,target,options.check)
    await page.waitForTimeout(options.settle)
    const second=await observe(page,target,options.check)
    if(unhealthy || JSON.stringify(first)!==JSON.stringify(second)) throw Error('Page failed or text was unstable')
    if(screenshot) await locate(page,target).scrollIntoViewIfNeeded()
    const image=screenshot ? 'data:image/png;base64,'+(await page.screenshot({animations:'disabled'})).toString('base64') : undefined
    const crop=screenshot ? await locate(page,target).screenshot({animations:'disabled'}) : undefined
    return {route:new URL(page.url()).pathname,fields:new Map(second),image,crop}
  } finally { await context.close() }
}

export function selectDifference(before,after,target,expected,check='text') {
  if(before.route!==after.route) throw Error('The two builds landed on different routes')
  const differences=[...after.fields].filter(([key,text]) =>
    before.fields.has(key) && before.fields.get(key)!==text)
  if(differences.length!==1) throw Error(differences.length
    ? 'Multiple differences. Supply --target for the intended checkpoint.'
    : 'No distinct text at a shared checkpoint. Supply --target or check the recording.')
  const [[locator,value]]=differences
  const previous=before.fields.get(locator)
  if(!value || !previous || Math.max(value.length,previous.length)>240)
    throw Error('Use a short, nonempty text checkpoint')
  if(expected!==undefined && value!==(check==='value' ? expected : normalize(expected))) throw Error('The fixed build does not show --expect')
  if(!target) parseLocator(locator)
  if(before.fields.has('@text') && before.fields.get('@text')!==after.fields.get('@text'))
    throw Error('A line check needs the same text on both builds')
  return {before:previous,after:value,route:before.route,locator,text:before.fields.get('@text')}
}

export function emitTest({title,changes,actions,viewport,locale,ready,check='text'}) {
  const quote=JSON.stringify
  return [
    "import { test, expect } from '@playwright/test'",
    '',
    'test.use({ viewport: '+quote(viewport)+', locale: '+quote(locale)+", reducedMotion: 'reduce', serviceWorkers: 'block' })",
    '',
    'test('+quote(title)+', async ({ page }) => {',
    ...actions.map(a=>'  '+a.code),
    ...(ready ? ["  await expect("+ready.code+").toBeVisible()"] : []),
    "  const result = "+changes.locator,
    "  await expect(result).toBeVisible()",
    ...(check==='lines' ? [
      '  await expect(result).toHaveText('+quote(changes.text)+')',
      '  await page.evaluate(() => document.fonts.ready)',
      '  const lines = await result.evaluate('+lineCount.toString().replaceAll('\n','\n  ')+')',
      '  expect(lines).toBe('+quote(changes.after)+')'
    ] : ["  await expect(result)."+(check==='value'?'toHaveValue':'toHaveText')+"("+quote(changes.after)+", { timeout: 2000 })"]),
    '})',''
  ].join('\n')
}

export async function reduce({
  before, after, source, title, target, expected, ready, check='text', locale='en-US',
  viewport={width:1280,height:800}, settle=150, stepTimeout=1800, budget=48
}) {
  const actions=parseFlow(source)
  if(actions[0].method!=='goto') throw Error('Start the recording with page.goto()')
  if(!['text','lines','value'].includes(check) || (check!=='text' && !target))
    throw Error('--check must be text, lines or value. Supply --target for lines and value.')
  const options={check,viewport,locale,settle,stepTimeout,ready:ready?parseLocator(ready):undefined}
  const browser=await chromium.launch()
  let checkpoint=target?parseLocator(target):undefined
  async function pair(steps, capture=false) {
    const b=await run(browser,before,steps,checkpoint,options,capture)
    const a=await run(browser,after,steps,checkpoint,options,capture)
    const changes=selectDifference(b,a,checkpoint,expected,check)
    return {changes,images:{before:b.image,after:a.image},crops:{before:b.crop,after:a.crop}}
  }
  try {
    const {changes}=await pair(actions)
    checkpoint=parseLocator(changes.locator)
    const repeat=await pair(actions)
    if(!same(repeat.changes,changes)) throw Error('Original observations disagree across fresh runs')
    const reduction=await shrink(actions,async steps=>{
      try {
        const result=await pair(steps)
        return same(result.changes,changes) ? {same:true} : {same:false,reason:'Different outcome or route'}
      } catch(error) { return {same:false,reason:describe(error)} }
    },budget)
    const steps=reduction.kept.map(i=>actions[i])
    const final=await pair(steps,true)
    if(!same(final.changes,changes)) throw Error('Reduced path did not preserve the original observations')
    const spec=emitTest({title,changes,actions:steps,viewport,locale,check,ready:options.ready})
    return {spec, ...final, ...reduction, inferred:expected===undefined,
      actions:actions.map(({label},i)=>({label,kept:reduction.kept.includes(i)}))}
  } finally { await browser.close() }
}
