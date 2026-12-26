// Compose actual Chromium crops for review. This never runs against user URLs.
import { chromium } from 'playwright'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import render from './cases.mjs'
import { inspect } from './measure.mjs'

const browser=await chromium.launch(), root='out/numbers', dest=join(root,'captures')
const values=JSON.parse(await readFile(join(root,'summary.json')))
await mkdir(dest,{recursive:true})
const img=png=>'data:image/png;base64,'+png.toString('base64')
const pairs=[['N7','Sign wraps'],['W9','Digits clipped'],['L2','Price covered']]
const rows=[]
try {
  for(const [id,label] of pairs) {
    const {name,probe}=values[id]
    const {state,text}=probe.results[0]
    const page=await browser.newPage({viewport:{width:state.width,height:800},locale:state.locale,deviceScaleFactor:2})
    const pair=[]
    for (const fixed of [false,true]) {
      await render(page,{...state,url:'https://example.invalid/'+name+(fixed?'?fixed':'')})
      const {rows:matches}=await inspect(page)
      const {box}=matches.find(r=>r.text===text)
      const area={
        home:[0,54,state.width,184],
        report:[Math.round(state.width/2)+272,145,176,116],
        store:[Math.round(state.width/2)-114,79,228,98]
      }[name]
      const [x,y,width,height]=area
      if(box.x<x || box.y<y || box.x+box.width>x+width || box.y+box.height>y+height) throw Error('Bad crop '+name+JSON.stringify(box))
      const png=await page.screenshot({clip:{x,y,width,height}})
      const file=name+(fixed?'-fixed':'-broken')+'.png'
      await writeFile(join(dest,file),png)
      pair.push(img(png))
    }
    rows.push(`<section class="${name}"><div><small>${label}</small><strong>${text}</strong>
      <code>${state.width}px · ${state.locale}</code></div>
      <figure><img src="${pair[0]}"></figure><figure><img src="${pair[1]}"></figure></section>`)
    await page.close()
  }
  const sheet=await browser.newPage({viewport:{width:1320,height:920}})
  await sheet.setContent(`<!doctype html><style>
    *{box-sizing:border-box}body{margin:0;background:#131518;color:#fafaf5;font:20px Arial;padding:40px 54px}
    h1{font-size:57px;letter-spacing:-2.2px;font-weight:600;margin:0 auto 28px 0}
    header{display:flex;align-items:baseline}header span{font-size:25px;font-weight:700;letter-spacing:-1px}
    nav,section{display:grid;grid-template-columns:320px 1fr 1fr;gap:24px;align-items:center}
    nav{font:bold 18px monospace;letter-spacing:1.4px;padding-bottom:14px;color:#ccc}
    nav span:nth-child(2){color:#ffa17f}nav span:nth-child(3){color:#82e8bc}
    section{border-top:1px solid #46494c;height:222px}
    figure{height:186px;margin:0;display:flex;justify-content:center;align-items:center;overflow:hidden;background:white}
    img{display:block;height:100%}.home figure{background:#f7f2e8}.home img{height:auto;width:100%;object-fit:cover}
    small,code{display:block;font-size:20px;color:#b9bdbc}strong{font-size:36px;line-height:1.7;letter-spacing:-.7px}
    footer{font-size:18px;margin-top:12px;color:#b9bdbc;display:flex;justify-content:space-between}
  </style><header><h1>Same number. Different screen.</h1><span>BlameFrame</span></header>
  <nav><span>DOM TEXT</span><span>BEFORE FIX</span><span>AFTER FIX</span></nav>
  ${rows.join('')}<footer><span>Chromium captures · Reduced examples from Tally, Expensify and stackTest</span><span>Playwright</span></footer>`)
  await sheet.screenshot({path:join(dest,'comparison.png')})
} finally { await browser.close() }
