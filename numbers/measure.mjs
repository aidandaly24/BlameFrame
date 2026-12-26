import { PNG } from 'pngjs'

// This function runs in the page. Keep live node references here, not in the report.
function measure(selector) {
  const results = []
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const label = e => {
    const parts=[]
    for (; e && e!==document.body; e=e.parentElement) {
      if (e.id) { parts.unshift('#'+CSS.escape(e.id)); break }
      const index = [...e.parentNode.children].filter(a=>a.localName===e.localName).indexOf(e)+1
      parts.unshift(e.localName+':nth-of-type('+index+')')
    }
    return parts.join(' > ') || 'body'
  }
  const rect = r=>({x:r.x,y:r.y,width:r.width,height:r.height})
  const price = /[+\-−]?\s*(?:\p{Sc}\s*[+\-−]?\s*\p{Nd}+(?:[.,'’\u00a0\u202f ]\p{Nd}+)*|\p{Nd}+(?:[.,'’\u00a0\u202f ]\p{Nd}+)*\s*\p{Sc})/gu
  const number = /[+\-−]?\s*\p{Sc}?\s*\p{Nd}+(?:[.,'’\u00a0\u202f ]\p{Nd}+)*\s*\p{Sc}?/gu
  const probes = []
  for (let n; (n=walk.nextNode());) {
    const el=n.parentElement
    if (!el || el.closest('script,style,noscript,textarea,select') || (selector&&!el.closest(selector))) continue
    if (getComputedStyle(el).visibility!=='visible' || !el.getClientRects().length) continue
    for (const match of n.data.matchAll(selector ? number : price)) {
      const text=match[0].trim(), offset=match.index+match[0].indexOf(text)
      const range=document.createRange()
      range.setStart(n,offset)
      range.setEnd(n,offset+text.length)
      const box=range.getBoundingClientRect()
      if (!box.height || box.bottom<=0 || box.top>=innerHeight) continue
      const chars=[]
      for (const m of text.matchAll(/[\p{Nd}+\-−\p{Sc}]/gu)) {
        const unit=range.cloneRange()
        unit.setStart(n,offset+m.index)
        unit.setEnd(n,offset+m.index+m[0].length)
        chars.push({char:m[0],...rect(unit.getBoundingClientRect())})
      }
      const info={target:label(el),text,box:rect(box),chars}
      const item={info,el,range}
      results.push(item)
      let unsafe
      const prev=n.previousSibling??el.previousSibling
      if (prev && /^[−+\-]$/u.test(prev.textContent.trim())) unsafe='Possible sign in a separate node'
      for(let a=el;a;a=a.parentElement) {
        const c=getComputedStyle(a)
        if (c.writingMode!=='horizontal-tb'||c.transform!=='none'||c.opacity!=='1'||c.clipPath!=='none'||c.maskImage!=='none'||c.filter!=='none')
          unsafe='Unsupported transform, opacity, writing mode, mask, filter or clip path'
        if (!item.adjust && !['inline','contents'].includes(c.display) && a.clientWidth) {
          const left=a.getBoundingClientRect().left+a.clientLeft
          const overflow=Math.max(left-box.left,box.right-left-a.clientWidth)
          if (overflow>1 && ['hidden','clip'].includes(c.overflowX)) {
            item.adjust=a
            Object.assign(info,{kind:'clipped',boundary:label(a),overflowPx:overflow,overflowStyle:c.textOverflow})
          } else if (overflow>1 && ['scroll','auto'].includes(c.overflowX)) unsafe='Inside a horizontal scrollport'
        }
      }
      if (unsafe || box.left<0 || box.right>innerWidth || box.top<0 || box.bottom>innerHeight) {
        info.unknown=unsafe||'Amount crosses the viewport boundary'
        continue
      }
      const sign=chars.find(c=>/[-−+]/.test(c.char)), digit=chars.find(c=>/\p{Nd}/u.test(c.char))
      if (sign && digit && Math.abs(sign.y-digit.y)>digit.height*.6) {
        info.kind='split-sign'
        info.separationPx=Math.abs(sign.y-digit.y)
      }
      if (!info.kind) probes.push(item)
    }
  }
  // Temporarily include click-through overlays in hit testing. Verify the paint
  // independently because a hit can be transparent, or cover only whitespace.
  if (probes.length) {
    const sheet=new CSSStyleSheet()
    sheet.replaceSync('* { pointer-events:auto!important }')
    document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet]
    try {
      for(const item of probes) {
        const {info,el}=item
        const hits=new Map()
        for(const c of info.chars) for(const f of [.22,.5,.78]) {
          let hit=document.elementFromPoint(c.x+c.width/2,c.y+c.height*f)
          if (!hit || hit===el || hit.contains(el)) continue
          while (hit.parentElement && !hit.parentElement.contains(el) &&
            getComputedStyle(hit).backgroundColor==='rgba(0, 0, 0, 0)' && !hit.textContent.trim()) hit=hit.parentElement
          hits.set(hit,(hits.get(hit)||0)+1)
        }
        if (hits.size) {
          const [cover,count]=[...hits].sort((a,b)=>b[1]-a[1])[0]
          item.adjust=cover
          Object.assign(info,{kind:'covered',obstruction:label(cover),hits:count,obstructions:hits.size})
        }
      }
    } finally {
      document.adoptedStyleSheets=document.adoptedStyleSheets.filter(s=>s!==sheet)
    }
  }
  return results
}

export async function inspect(page, selector) {
  await page.evaluate(async()=>{
    await document.fonts.ready
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
  })
  const handle=await page.evaluateHandle(measure,selector)
  const rows=await handle.evaluate(items=>items.map(i=>i.info))
  return {handle,rows}
}

export function cropBox(box,viewport,pad=42) {
  const x=Math.max(0,Math.floor(box.x-pad)), y=Math.max(0,Math.floor(box.y-pad))
  return {x,y,width:Math.min(viewport.width,Math.ceil(box.x+box.width+pad))-x,
    height:Math.min(viewport.height,Math.ceil(box.y+box.height+pad))-y}
}

export async function crop(page,row,pad=42) {
  return page.screenshot({clip:cropBox(row.box,page.viewportSize(),pad),scale:'css'})
}

// Measure which pixels change when the target text is suppressed. Compare
// this mask before and after one reversible intervention. No reference image.
export async function confirm(page, observation, index) {
  const {handle, rows}=observation, row=rows[index]
  if(row.unknown) return {status:'unknown',reason:row.unknown}
  if(!row.kind) return {status:'clear'}
  const change=async (hide,expose,restore=false)=>handle.evaluate((items,{index,hide,expose,restore})=>{
    const item=items[index], {el,adjust,range,info}=item
    const save=e=>[e,e.getAttribute('style')]
    if (!item.original) item.original=[save(el),...(adjust && adjust!==el?[save(adjust)]:[])]
    for(const [e,v] of item.original) {
      if (v===null) e.removeAttribute('style')
      else e.setAttribute('style',v)
    }
    if (!restore) {
      const set=(e,p,v)=>e.style.setProperty(p,v,'important')
      if (hide) {
        set(el,'-webkit-text-fill-color','transparent')
        set(el,'text-shadow','none')
      }
      if (expose && info.kind==='covered') set(adjust,'opacity','0')
      if (expose && info.kind==='clipped') {
        set(adjust,'text-overflow','clip')
        set(adjust,'overflow','visible')
      }
    }
    const b=range.getBoundingClientRect()
    return el.isConnected && range.toString()===info.text &&
      ['x','y','width','height'].every(k=>Math.abs(info.box[k]-b[k])<.2)
  },{index,hide,expose,restore})
  const clip=cropBox(row.box,page.viewportSize(),3)
  const shot=async()=>PNG.sync.read(await page.screenshot({clip,scale:'css'})).data
  const unknown=reason=>({status:'unknown',reason})
  let a,b,c,d,stable=true
  try {
    a=await shot()
    stable=await change(true,false)
    b=await shot()
    if (row.kind!=='split-sign') {
      stable=await change(false,true)&&stable
      c=await shot()
      stable=await change(true,true)&&stable
      d=await shot()
    }
  } finally { stable=await change(false,false,true)&&stable }
  if (!stable) return unknown('Text or geometry changed during the probe')
  const end=await shot()
  // Use the same change definition for stability and for ink. On layer
  // promotion Chromium may round edge pixels differently after restoration.
  const delta=(a,b,i)=>Math.max(...[0,1,2].map(k=>Math.abs(a[i+k]-b[i+k])))>=24
  let maxDrift=0
  for(let i=0;i<a.length;i++) maxDrift=Math.max(maxDrift,Math.abs(a[i]-end[i]))
  if (maxDrift>=24) return unknown('Unstable crop, max channel change '+maxDrift)
  const counts=row.chars.map(ch=>{
    let seen=0, reference=0, lost=0
    for(let y=Math.round(ch.y);y<Math.round(ch.y+ch.height);y++)
      for(let x=Math.round(ch.x);x<Math.round(ch.x+ch.width);x++) {
        const i=4*((y-clip.y)*clip.width+x-clip.x)
        const on=delta(a,b,i)||delta(end,b,i)
        if(on) seen++
        if(c && delta(c,d,i)) { reference++; if(!on) lost++ }
      }
    return {char:ch.char,seen,reference,lost}
  })
  if(row.kind==='split-sign') {
    const sign=counts.find(v=>/[-+−]/.test(v.char))
    if(sign.seen<3 || !counts.some(v=>/\p{Nd}/u.test(v.char)&&v.seen>=3))
      return unknown('Sign or number could not be verified in paint')
    return {status:'fail',maxDrift,counts}
  }
  const lost=counts.filter(v=>v.lost>=4 && v.lost>=v.reference*.2)
  if (lost.length) return {status:'fail',maxDrift,counts}
  if(row.kind==='covered' && row.obstructions===1 && counts.every(v=>v.seen>=3 && !v.lost))
    return {status:'clear',reason:'Hit test changed no measured ink',counts}
  return {...unknown('No decisive restoration of glyph pixels'),counts}
}
