#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { scan } from './scan.mjs'

const string={type:'string'}
const {values:a}=parseArgs({options:{
  url:string, flow:string, widths:string, locales:string, values:string, selector:string,
  height:string, out:string, 'no-shrink':{type:'boolean'}, help:{type:'boolean'}
}})
if (a.help || !a.url) {
  console.log('node numbers/cli.mjs --url URL [--flow setup.mjs] [--values=-999,42,12345678] [--widths 320,390,1280] [--height 800] [--locales en-US,de-DE] [--selector CSS] [--out DIR] [--no-shrink]')
  process.exit(a.help?0:2)
}
const variable=!!a.flow || a.url.includes('{value}')
if (a.values && !variable) throw Error('Vary data via {value} in the URL or a --flow module')
const opts={
  url:a.url, flow:a.flow, selector:a.selector, out:a.out||'out/probe', height:Number(a.height||800),
  locales:(a.locales||'en-US,de-DE').split(','), widths:(a.widths||'320,390,1280').split(',').map(Number),
  values:variable?(a.values||'42,-999,-9999,12345678.9').split(',').map(Number):[null],
  minimize:!a['no-shrink']
}
if (![...opts.widths,opts.height].every(x=>Number.isInteger(x)&&x>0) ||
    (variable && !opts.values.every(Number.isFinite))) throw Error('Invalid dimensions or values')
const browser=await chromium.launch()
try {
  const {status,states,unknown,findings}=await scan(browser,opts)
  console.log(JSON.stringify({status,states:states.length,unknown:unknown.length,
    evidence:opts.out+'/evidence.json',findings:findings.map(({state,target,test,file})=>
      ({state,kind:target.kind,text:target.text,crop:opts.out+'/'+file,test:opts.out+'/'+test}))},null,2))
  process.exitCode={clear:0,fail:1,unknown:2}[status]
} finally { await browser.close() }
