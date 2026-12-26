import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

function measure() {
  const vw=document.documentElement.clientWidth, vh=innerHeight;
  const styles=new Map(), css=e=>{if(!styles.has(e))styles.set(e,getComputedStyle(e));return styles.get(e)};
  const loc=e=>{const p=[];for(;e&&e!==document.body&&p.length<4;e=e.parentElement){let t=e.localName;if(e.id&&!/^:/.test(e.id)){p.unshift('#'+e.id);break}const cls=[...e.classList].filter(x=>/^[a-z][\w-]{0,35}$/i.test(x)).slice(0,2);if(cls.length)t+='.'+cls.join('.');else if(e.parentElement&&e.parentElement.children.length>1)t+=':nth-child('+([...e.parentElement.children].indexOf(e)+1)+')';p.unshift(t)}return p.join(' > ')||'body'};
  const round=n=>Math.round(n*10)/10, box=r=>[r.left,r.top+scrollY,r.width,r.height].map(round), clean=s=>s.replace(/\s+/g,' ').trim().slice(0,75);
  const amount=/(?:\p{Sc}|\b(?:USD|EUR|CAD|GBP|JPY|CHF|AUD|INR|CNY|BRL|SEK|PLN|CZK|DKK|NOK|AED|HKD|NZD)\b)|\p{Nd}/iu;
  const onlyMoney=/^[\s\p{Cf}()\p{Sc}+.\-−]*(?:[A-Za-z]{1,3}\s*)?[\p{Sc}\s\p{Cf}.+\-−]*\p{Nd}[\p{Nd}.,'’\u066b\u066c\u00a0\u202f\p{Cf}]*(?: \p{Nd}{3}(?:[,.]\p{Nd}+)?)?[()\s\p{Sc}\p{Cf}.\-−]*(?:[A-Za-z]{1,3})?[\p{Cf}\s.)]*$/u;
  const visible=e=>{if(!e||css(e).visibility!=='visible')return false;for(let a=e;a;a=a.parentElement){let c=css(a);if(c.display==='none'||Number(c.opacity)<0.04||c.contentVisibility==='hidden')return false;if(c.clip!=='auto'&&a.clientWidth<=2||c.clipPath!=='none'&&a.clientWidth<=2)return false}return true};
  let parts=[], targets=[], groups=new Map(), facts=[],issues=[];
  const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  for(let n; n=walk.nextNode();){const e=n.parentElement;if(!/\S/.test(n.data)||!e||e.closest('script,style,noscript,textarea,select,option,title')||!visible(e))continue;
    let g=e;for(let a=e,k=0;a&&a!==document.body&&k<5;k++,a=a.parentElement){const s=a.textContent.trim();if(s.length>80||!onlyMoney.test(s)){if(a!==e)break;continue}g=a}
    const range=document.createRange();for(const m of n.data.matchAll(/\S+/gu)){
      range.setStart(n,m.index);range.setEnd(n,m.index+m[0].length);
      for(const r of range.getClientRects()){if(r.width<0.5||r.height<1)continue;
        const t={e,g,r,s:m[0]};parts.push(t);
        if(amount.test(t.s)||onlyMoney.test(g.textContent.trim())){targets.push(t);if(!groups.has(g))groups.set(g,[]);groups.get(g).push(t)}
      }
    }
  }
  for(const e of document.querySelectorAll('img,svg,canvas,video')){if(visible(e)){const r=e.getBoundingClientRect();if(r.width>2&&r.height>2&&r.width<vw*.6)parts.push({e,r,s:'<'+e.localName+'>'})}}
  const record=(reason,g,s,r,other,extra={})=>issues.push({reason,at:loc(g),text:clean(s),rect:box(r),...(other?{other:loc(other)}:{}),...extra});
  for(const [g,ts] of groups){const lines=[];for(const {r} of ts){if(!lines.some(p=>Math.abs(p.top+p.height/2-r.top-r.height/2)<Math.max(p.height,r.height)*.59))lines.push(r)}
    let s=clean(g.textContent);const c=css(g);facts.push([loc(g),s,box(g.getBoundingClientRect()),lines.length,c.fontSize,c.whiteSpace,c.textOverflow,ts.slice(0,8).map(t=>[t.s,box(t.r)])]);
    if(lines.length>1&&(onlyMoney.test(g.textContent.trim())||ts.some(t=>ts.some(u=>u!==t&&t.e===u.e&&u.s===t.s&&Math.abs(u.r.top-t.r.top)>t.r.height*.6))))record('amount spans multiple lines',g,s,lines[0],null,{lines:lines.map(box)});
  }
  for(const {e,g,r,s} of targets){
    const label=g.textContent.length<=75?g.textContent:s;
    let clipped=false,escaped=null;
    for(let a=e;a&&a!==document.body&&a!==document.documentElement;a=a.parentElement){const c=css(a);if(c.display==='inline'||c.display==='contents'||!a.clientWidth)continue;
      const b=a.getBoundingClientRect(), x=b.left+a.clientLeft,y=b.top+a.clientTop;
      const dx=Math.max(x-r.left,r.right-x-a.clientWidth),dy=Math.max(y-r.top,r.bottom-y-a.clientHeight);
      const cutX=c.overflowX!=='visible'&&dx>1.6,cutY=c.overflowY!=='visible'&&dy>Math.max(2.5,r.height*.16);
      if(cutX||cutY){const axis=cutX?'x':'y',flow=cutX?c.overflowX:c.overflowY;
        record(flow==='auto'||flow==='scroll'?'amount outside scrollport':c.textOverflow==='ellipsis'&&cutX?'amount exceeds ellipsis boundary':'amount crosses clipping boundary',g,label,r,a,{axis,overflow:flow,px:round(cutX?dx:dy),boundary:box(b),scrollSize:[a.scrollWidth,a.scrollHeight],client:[a.clientWidth,a.clientHeight]});clipped=true;break}
      if(dx>4&&!escaped&&a.clientWidth>8)escaped={a,b,dx};
    }
    if(clipped)continue;
    if(r.left < -1.5 || r.right>vw+1.5)record('amount extends past viewport',g,label,r,null,{viewport:vw,px:round(Math.max(-r.left,r.right-vw))});
    else if(escaped)record('amount extends outside element',g,label,r,escaped.a,{boundary:box(escaped.b),px:round(escaped.dx)});
    for(const p of parts){const b=p.r;if(p.r===r||p.e.contains(e)&&p.s.startsWith('<')||e.contains(p.e)&&p.s.startsWith('<')&&e===p.e)continue;
      const dx=Math.min(r.right,b.right)-Math.max(r.left,b.left),dy=Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top);
      if(dx>2.5&&dy>Math.min(r.height,b.height)*.38&&!(p.e===e&&p.s===s&&dx>r.width*.97&&dy>r.height*.97))record('text or icon overlaps amount',g,label,r,p.e,{otherText:clean(p.s),otherRect:box(b),intersection:[round(dx),round(dy)]});
    }
    const y=r.top+r.height*.5;if(y>0&&y<vh)for(const f of [.1,.5,.9]){const x=r.left+f*r.width;if(x<0||x>vw)continue;const hit=document.elementFromPoint(x,y);if(!hit||hit.contains(e)||e.contains(hit))continue;let h=hit;while(h&&!h.contains(e)&&!e.contains(h)){const c=css(h);if((!['transparent','rgba(0, 0, 0, 0)'].includes(c.backgroundColor)||c.backgroundImage!=='none')&&Number(c.opacity)>.5){record('different painted element over amount',g,label,r,h,{otherText:clean(h.textContent),otherRect:box(h.getBoundingClientRect()),sample:[round(x),round(y+scrollY)]});break}h=h.parentElement}}
  }
  for(const e of document.querySelectorAll('input,textarea'))if(visible(e)&&amount.test(e.value)&&e.clientWidth){const r=e.getBoundingClientRect();facts.push([loc(e),clean(e.value),box(r),e.scrollWidth,e.clientWidth]);if(e.scrollWidth>e.clientWidth+2)record('value wider than field',e,e.value,r,null,{px:e.scrollWidth-e.clientWidth})}
  return {vw,sw:document.documentElement.scrollWidth,lang:document.documentElement.lang,facts,issues};
}

export async function audit({browser,id,states,open,out}) {
  const start=Date.now(), results=new Map(), log=[], saved=new Set();
  const key=x=>[x.reason,x.at,x.other,x.axis].join('|');
  const pool=[...states],seen=new Set(),score=s=>[s.width,s.locale,s.value,s.width+'_'+s.locale,s.width+'_'+s.value,s.locale+'_'+s.value].map((x,i)=>i+'_'+x);
  const ms=()=>Date.now()-start;
  while(pool.length&&ms()<27500){pool.sort((a,b)=>score(b).filter(x=>!seen.has(x)).length-score(a).filter(x=>!seen.has(x)).length);const state=pool.shift();score(state).forEach(x=>seen.add(x));let page;
    try{page=await open(state);await page.evaluate(async()=>{await Promise.race([document.fonts.ready,new Promise(r=>setTimeout(r,250))]);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))) });
      const data=await page.evaluate(measure);const idx=log.length;let capture=idx===0;const local=new Set();
      for(const item of data.issues){const k=key(item);if(local.has(k))continue;local.add(k);if(!results.has(k)){results.set(k,{...state,...item,example:idx,cases:[]});capture=true}results.get(k).cases.push(idx)}
      const file=`state-${idx}.png`;
      if((capture||(!saved.has(state.locale)&&String(state.value).length===Math.max(...states.map(s=>String(s.value).length))))&&ms()<26500){await page.screenshot({path:join(out,file),fullPage:true,timeout:1400}).then(()=>{data.image=file;if(String(state.value).length===Math.max(...states.map(s=>String(s.value).length)))saved.add(state.locale)}).catch(()=>{})}
      log.push({idx,...state,...data});
    }catch(error){log.push({...state,error:String(error).slice(0,180)})}finally{if(page)await page.context().close()}
  }
  await writeFile(join(out,'observations.json'),JSON.stringify({id,elapsed:ms(),total:states.length,log}));
  if(log.length&&!log.some(x=>x.facts))throw Error(log[0].error||'No measurable page');
  return [...results.values()];
}