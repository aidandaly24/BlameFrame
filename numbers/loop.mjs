// Optional comparison loop. Only measured app screenshots change between frames.
import { PNG } from 'pngjs'
import gifenc from 'gifenc'
import { chromium } from 'playwright'
import { readFile, writeFile } from 'node:fs/promises'
import render from './cases.mjs'
import { inspect } from './measure.mjs'

const { GIFEncoder, quantize, applyPalette }=gifenc
const gif=GIFEncoder()
const root='out/numbers'
const {N7}=JSON.parse(await readFile(root+'/summary.json'))
const {state,neighbor,text}=N7.probe.results[0]
if (neighbor.width!==state.width+1 || neighbor.value!==state.value) throw Error('Need adjacent measured widths')
const browser=await chromium.launch()
try {
  const sheet=await browser.newPage({viewport:{width:1200,height:675}})
  const samples=[[neighbor,false,'Fits',1800],[state,false,'Sign wraps',2600],[state,true,'Fixed',2200]]
  for (const [s,fixed,caption,delay] of samples) {
    const page=await browser.newPage({viewport:{width:s.width,height:800},locale:s.locale,deviceScaleFactor:2})
    await render(page,{...s,url:'https://example.invalid/home'+(fixed?'?fixed':'')})
    const {rows}=await inspect(page)
    const visible=await page.getByText(text,{exact:true}).first().isVisible()
    if (!visible || rows[0].text!==text || (caption==='Sign wraps')!==(rows[0].kind==='split-sign')) throw Error('Unexpected render')
    const png=await page.screenshot({clip:{x:0,y:40,width:s.width,height:240}})
    const color=caption==='Sign wraps'?'#ff8d5b':'#85dbb1'
    await sheet.setContent(`<!doctype html><style>
      *{box-sizing:border-box}body{padding:56px;background:#191a1c;color:#f5f2ed;margin:0;font:24px Arial}
      header,main,footer{display:flex;align-items:center;justify-content:space-between}
      header{border-bottom:1px solid #505254;padding-bottom:22px}header b{letter-spacing:-1px;font-size:30px}
      main{height:456px}section{width:440px}h1{font-size:64px;letter-spacing:-2.4px;line-height:1.03;margin:0 0 40px}
      code{display:block;color:#bfc3c9;font:22px/1.65 monospace}em{color:#fafafa;font-style:normal}
      img{width:${s.width*1.7}px}footer{border-top:1px solid #505254;padding-top:22px}
      footer b{color:${color};font-size:30px}span{color:#bfc3c9;font-size:21px}
    </style><header><b>BlameFrame</b><span>Tally #500 · Chromium reproduction</span></header>
    <main><section><h1>One pixel<br>moves the<br>minus sign.</h1>
      <code>textContent &nbsp; <em>${text}</em><br>isVisible() &nbsp; <em>${visible}</em></code></section>
      <img src="data:image/png;base64,${png.toString('base64')}"></main>
    <footer><span>${fixed?'After fix':'Before fix'} &nbsp; / &nbsp; ${s.width} CSS px</span><b>${caption}</b></footer>`)
    const {data,width,height}=PNG.sync.read(await sheet.screenshot())
    const palette=quantize(data,256)
    gif.writeFrame(applyPalette(data,palette),width,height,{palette,delay,repeat:0})
    await page.context().close()
  }
  gif.finish()
  await writeFile(root+'/captures/one-pixel.gif',gif.bytes())
} finally { await browser.close() }
