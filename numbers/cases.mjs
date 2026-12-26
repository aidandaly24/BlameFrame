import { readFileSync } from 'node:fs'
const newsreader=readFileSync(new URL('./font/Newsreader.woff2',import.meta.url)).toString('base64')

// Original, reduced HTML models of public bugs. No screenshots or app code vendored.
// Inputs describe the supported test domain. They are shared by both methods.
export const cases = {
  home: { widths: [320, 390, 430], locales: ['en-US','de-DE'], values: [42,-999,9999,-9999] },
  report: { widths: [960,1280,1440], locales: ['en-US','de-DE'], values: [42,9999,999999.99,12345678.90] },
  store: { widths: [360,768,1200], locales: ['en-IN','de-DE'], values: [12,48.50,599,1299] }
}

const paper = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>
*{box-sizing:border-box}body{margin:0;background:#f3f5f7;color:#192834;font:15px Arial,sans-serif}
main{margin:56px auto;background:white;padding:24px;max-width:720px}
h1{font-size:20px;margin:0 0 20px;font-weight:600}
button{cursor:pointer;font:inherit}small{display:block;letter-spacing:1.5px;font-size:11px;font-weight:700}
</style>`

function home(fixed, money) {
  const shown = money.replace('-', '−')
  return `<style>
  @font-face{font-family:Newsreader;font-weight:200 800;src:url(data:font/woff2;base64,${newsreader}) format('woff2')}
  body{background:#f7f2e8;color:#253932}
  main{background:inherit;padding:16px 20px;max-width:680px}
  section{display:flex;align-items:center;justify-content:space-between;gap:24px}
  p{font: 600 ${shown.length>=9 ? 48 : 60}px/1 Newsreader,serif;letter-spacing:-.025em;margin:10px 0;color:#973e2b}
  aside{width:112px;flex:none;padding:7px 15px}
  i{display:block;height:101px;border-radius:4px 9px 9px 4px;background:repeating-linear-gradient(#fff6dc 0 10px,#bdc5b5 10px 11px);border:2px solid;border-left:10px double;box-shadow:5px 4px #f2b438;transform:rotate(8deg)}
  footer{font:italic 17px Georgia,serif;margin-top:18px;border-top:1px solid #c6bba6;padding:16px 0}
  ${fixed ? 'p span{white-space:nowrap}@media(max-width:'+(shown.length>=8?639:389)+'px){aside{display:none}}' : ''}
  </style><main><section><div><small>SAFE TO SPEND</small><p>${fixed?'<span>'+shown+'</span>':shown}</p></div>
  <aside><i></i></aside></section><footer>December · Household ledger</footer></main>`
}

function report(fixed, money, value, variant) {
  const width = fixed && Math.abs(Math.round(value*100)) >= 10_000_000 ? 130 : 96
  return `<style>main{max-width:900px;border-radius:12px}
  section,header{display:grid;grid-template-columns:104px 1fr 1fr ${width}px;gap:18px;align-items:center;padding:14px 0;border-top:1px solid #e5e7e8}
  header{font-size:12px;color:#66716c}
  section b,header b{text-align:right;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  section b{font-size:15px}section em{height:24px;width:24px;border-radius:6px;background:#e7eee9}
  ${variant==='date'?'section{grid-template-columns:142px 1fr 1fr '+width+'px}':''}</style>
  <main><h1>Travel expenses</h1><header><span>Date</span><span>Merchant</span><span>Category</span><b>Amount</b></header>
  <section><span>Dec 14</span><span>Juniper Air</span><span>Flights</span><b>${money}</b></section>
  <section><span>Dec 16</span><span>Westlake</span><span>Lodging</span><b>${money}</b></section></main>`
}

function store(fixed, money) {
  return `<style>
  body{background:#f1f5f9;color:#172033}
  main{display:flex;flex-direction:column;margin-top:64px;max-width:230px;border-radius:13px;padding:9px;border:1px solid #e7ecf5;box-shadow:0 4px 12px #182d5010}
  h1{font-weight:bold;font-size:14px;margin:7px 0 3px}small{font-weight:400;letter-spacing:normal;color:#15803d}
  section{display:flex;align-items:center;min-height:23px;gap:6px;flex-wrap:wrap;margin:5px 0 8px}
  b{font-size:16px}form{width:100%;margin-top:${fixed?0:-20}px}
  button{width:100%;padding:8px 10px;border:1px solid;border-radius:8px;background:white;color:#0755e9;font-size:12px}
  @media(max-width:750px){button{min-height:44px}}</style>
  <main><h1>Field notes · A5</h1><small>● In stock</small><section><b>${money}</b></section>
  <form><button type="button">🛒 &nbsp; Add to Cart</button></form></main>`
}

// Also usable as a normal CLI flow. example: --url https://example.invalid/home
export default async function render(page,{url,value}) {
  const link = new URL(url)
  const name = link.pathname.slice(1)
  const fixed = link.searchParams.has('fixed')
  const locale = await page.evaluate(()=>navigator.language)
  const money = new Intl.NumberFormat(locale, {style:'currency',
    currency: name==='store'?'INR':locale==='de-DE'?'EUR':'USD',
    maximumFractionDigits: name==='home'?0:2, minimumFractionDigits: name==='home'?0:2
  }).format(value)
  const body = {home, report, store}[name](fixed, money, value, link.searchParams.get('variant'))
  await page.setContent(paper+'<button id="open">Open</button><template>'+body+'</template>')
  await page.locator('#open').evaluate(el=>{ el.onclick=()=>{
    document.body.replaceChildren(document.querySelector('template').content.cloneNode(true))
  } })
  await page.locator('#open').click()
  await page.evaluate(async()=>{ document.body.offsetWidth; await document.fonts.ready })
}
