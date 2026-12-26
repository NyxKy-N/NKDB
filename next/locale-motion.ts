// Keep real DOM, focus and hit targets. No snapshots of inputs, canvases or project contents.
type Scene={text:HTMLElement[],boxes:Map<string,{el:HTMLElement,r:DOMRect}>}
const toolbar='.nk-project-actions>button,.nk-project-actions>.nk-export,.nk-project-menu>summary,.ws-tabs,#query,#sort,#card-view,[data-do=showtrash],.nk-workspace-bar>*,.ws-shell>aside>a'
const cards=toolbar+',article[data-card],.ws-cards>article,.workspace-prefs fieldset,.ws-report>section,.about-card,.release-list>details,.nk-overview,.nk-profile,.nk-device-card,.nk-security,.nk-session,.nk-login-card,body>header:has(.nk-language),.download,#faq details'
const labels='h1,h2,h3,h4,p,legend,summary,button,a,label,small,.nk-lang-key,[data-i18n-label],.ws-logo,.ws-tabs span,select'
const blocked='[hidden],[inert],canvas,svg,pre,code,[contenteditable=true],.nk-save-aurora,.er-world,.noer-world,.ra-world,[data-set-lang],.dd-lang'
function scene(doc:Document,home:boolean):Scene{
  const win=doc.defaultView!
  const text:HTMLElement[]=[],boxes:Scene['boxes']=new Map()
  const visible=(r:DOMRect)=>r.height>0&&r.width>0&&r.bottom>0&&r.right>0&&r.top<win.innerHeight&&r.left<win.innerWidth
  const selector=home?'[data-t]':labels
  for(const el of doc.querySelectorAll<HTMLElement>(selector)){
    if(text.length>=96)break
    if(el.matches('[data-card] h2,[data-card] p,.nk-card-meta small,.nk-card-tags,.ws-shell header>small')||el.closest(blocked)||el.parentElement?.closest(selector)||el.querySelector('canvas,textarea,input[type=password]'))continue
    if(visible(el.getBoundingClientRect()))text.push(el.querySelector<HTMLElement>(':scope > [data-nk-ink]')??el)
  }
  const counts=new Map<string,number>()
  for(const el of doc.querySelectorAll<HTMLElement>(cards)){
    if(boxes.size>=48)break
    const base=el.dataset.card?'card:'+el.dataset.card:el.id?'id:'+el.id:
      el.dataset.do?'action:'+el.dataset.do:el.getAttribute('href')||el.tagName+'.'+el.classList[0]
    const index=counts.get(base)??0
    counts.set(base,index+1)
    const key=base+':'+index
    const r=el.getBoundingClientRect()
    if(visible(r)&&!el.closest(blocked)&&!el.parentElement?.closest(cards))boxes.set(key,{el,r})
  }
  return {text,boxes}
}

// Preserve the painted rectangles during a reversal. The next run owns
// these paused effects until its new layout is ready to measure.
let current:((flush:boolean,carry?:Animation[])=>void)|undefined
function ink(el:HTMLElement,win:Window){
  const style=win.getComputedStyle(el)
  if(el.matches('button,summary,select,.ws-shell>aside>a')){
    return [{color:style.color},{color:'transparent'}]
  }
  return [{opacity:style.opacity},{opacity:0}]
}
export function changeLocale(doc:Document,commit:()=>void,unchanged=false){
  if(unchanged&&!current)return
  const home=doc!==document
  const win=doc.defaultView
  const m=window.nkMotion
  const media=matchMedia('(prefers-reduced-motion:reduce),(forced-colors:active)')
  const enabled=()=>!!win&&!doc.hidden&&!media.matches&&document.documentElement.dataset.roomStatic!=='1'&&
    (home?doc.documentElement.hasAttribute('data-nk-fold'):m?.enabled('page'))
  const duration=(ms:number)=>home?ms*(Number(doc.documentElement.style.getPropertyValue('--ui-rate'))||1):m!.ms(ms)
  if(!enabled()||!win||!doc.body.animate){current?.(false);commit();return}
  const life=new AbortController(),animations:Animation[]=[]
  const before=scene(doc,home)
  const initial=before.text.map(el=>ink(el,win))
  current?.(false,animations)
  let applied=false
  const apply=()=>{if(!applied){applied=true;commit()}}
  function stop(flush:boolean,carry?:Animation[]){
    if(life.signal.aborted)return
    life.abort()
    current=undefined
    for(const a of animations){
      if(carry&&a.id==='nk-locale-box'&&a.playState!=='idle'){
        a.pause()
        carry.push(a)
      }else a.cancel()
    }
    if(flush)apply()
  }
  current=stop
  const cancel=()=>stop(true)
  for(const target of new Set([window,win])){
    for(const type of ['pagehide','hashchange','resize','nk:motion','nk:room-motion'])
      target.addEventListener(type,cancel,{signal:life.signal})
  }
  doc.addEventListener('visibilitychange',cancel,{signal:life.signal})
  media.addEventListener('change',cancel,{signal:life.signal})
  m?.signal()?.addEventListener('abort',cancel,{signal:life.signal})
  function play(el:HTMLElement,frames:Keyframe[],time:number,id:string,delay=0){
    const a=el.animate(frames,{id:'nk-locale-'+id,duration:duration(time),delay:duration(delay),
      easing:id==='box'?'cubic-bezier(.34,0,.2,1)':'cubic-bezier(.22,.75,.22,1)',fill:'both'})
    animations.push(a)
    m?.track(a)
    return a.finished.catch(()=>{})
  }
  async function run(){
    try{
      const layout=home?!m?.read().disabled.includes('layout'):m?.enabled('layout')
      const outgoing=before.text.map((el,i)=>play(el,initial[i],125,'out'))
      await Promise.all(outgoing)
      if(life.signal.aborted)return
      apply()
      await Promise.resolve()
      if(life.signal.aborted||!enabled())return
      for(const a of animations)a.cancel()
      const after=scene(doc,home)
      const target=after.text.map(el=>ink(el,win!).reverse())
      const jobs:Promise<unknown>[]=[]
      if(layout){
        for(const [key,{el,r}] of after.boxes){
          const from=before.boxes.get(key)?.r
          if(!from)continue
          const dx=from.x-r.x,dy=from.y-r.y
          const sx=from.width/r.width,sy=from.height/r.height
          if(Math.abs(dx)+Math.abs(dy)+Math.abs(from.width-r.width)+Math.abs(from.height-r.height)<.5)continue
          if(Math.min(sx,sy)<.3||Math.max(sx,sy)>3)continue
          jobs.push(play(el,[{transformOrigin:'0 0',translate:dx+'px '+dy+'px',scale:sx+' '+sy},
            {transformOrigin:'0 0',translate:'0px 0px',scale:'1 1'}],280,'box'))
        }
      }
      after.text.forEach((el,i)=>jobs.push(play(el,target[i],190,'in',layout?48:0)))
      await Promise.all(jobs)
    }finally{stop(true)}
  }
  void run().catch(()=>stop(true))
}
