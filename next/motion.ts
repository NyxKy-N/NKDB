import {springOpen,springClose} from './container-motion'
import {allows} from './surface-effect'
import {bindSelects} from './select-popover'
import {bindLightbox} from './report-lightbox'
import {bindFileMenus} from './file-menus'
import {bindHints} from './hints'
import polish from './workspace-polish.css?inline'
import {spring as makeSpring,createTimeline,stagger,type Timeline} from 'animejs'
import {policy} from './motion-policy'
import type {Category,Entry,Motion} from './motion-api'
import style from './motion.css?inline'
import surface from './tool-surface.css?inline'
import menuSurface from './surface-motion.css?inline'
import actionStyles from './action-feedback.css?inline'
import {desktopMotion} from './desktop-motion'

const times={card:280,member:175,menu:175,panel:225,dialog:220,toast:190,node:155,row:145,hint:125,lesson:320}
const feature:Record<Entry,Category>={card:'page',member:'collaboration',menu:'dialog',panel:'page',
  dialog:'dialog',toast:'toast',node:'nodes',row:'nodes',hint:'hover',lesson:'teaching'}
const decel='cubic-bezier(.2,.8,.25,1)'
const spring=makeSpring({mass:1,stiffness:300,damping:26}).ease
const sheet=document.createElement('style')
sheet.textContent=style+surface+polish+menuSurface+actionStyles
const running=new Map<HTMLElement,Animation>()
const ghosts=new Set<HTMLElement>()
const enteringShell=new WeakMap<HTMLElement,HTMLElement>()
const visited=new Set<string>()
let timeline:Timeline|undefined, targets:HTMLElement[]=[]
let scroll:IntersectionObserver|undefined,changes:MutationObserver|undefined
let scope:AbortController|undefined
let frame=0,active='',indicator:DOMRect|undefined
let themeTransition:ViewTransition|undefined
const view=document.getElementById('view')!
const pref=policy(stop)
const {enabled,ms}=pref
const visible=(el:HTMLElement)=>{
  const box=el.getBoundingClientRect()
  return box.width>0&&box.height>0&&box.top<innerHeight&&box.bottom>0
}
function endTimeline(){
  const last=timeline
  timeline=undefined
  targets=[]
  last?.revert()
}
function cancel(el:HTMLElement){
  const shell=enteringShell.get(el)
  if(shell){enteringShell.delete(el);cancel(shell)}
  if(targets.includes(el))endTimeline()
  const old=running.get(el)
  if(old){running.delete(el);old.cancel()}
  if(ghosts.delete(el))el.remove()
}
const trackedAnimations=new Set<Animation>()
function track(animation:Animation){
  trackedAnimations.add(animation)
  const done=()=>trackedAnimations.delete(animation)
  animation.finished.then(done,done)
  return animation
}
const interpolators=new Set<()=>void>()
function tween(kind:Category,time:number,paint:(t:number)=>void,linear=false){
  if(!enabled(kind)||!ms(time)){paint(1);return ()=>{}}
  const start=performance.now(),duration=ms(time)
  let id=0
  function finish(settle=true){
    if(!interpolators.delete(finish))return
    cancelAnimationFrame(id)
    if(settle)paint(1)
  }
  function tick(now:number){
    const t=Math.max(0,(now-start)/duration)
    if(t>=1||!enabled(kind))return finish()
    paint(linear?t:1-(1-t)**3)
    id=requestAnimationFrame(tick)
  }
  interpolators.add(finish)
  id=requestAnimationFrame(tick)
  paint(0)
  return finish
}
function stop(){
  for(const finish of [...interpolators])finish()
  for(const a of trackedAnimations)a.cancel()
  trackedAnimations.clear()
  cancelAnimationFrame(frame)
  frame=0
  endTimeline()
  for(const el of running.keys())cancel(el)
  for(const shell of ghosts)shell.remove()
  ghosts.clear()
  themeTransition?.skipTransition()
  themeTransition=undefined
}
function play(el:HTMLElement,frames:Keyframe[],time:number,easing=decel){
  if(document.documentElement.dataset.roomStatic==='1'||!time||!el.isConnected||!el.animate||document.hidden)return
  cancel(el)
  try{
    const anim=el.animate(frames,{duration:ms(time),easing})
    running.set(el,anim)
    // A cold compositor can consume the whole opening duration before
    // presenting its first frame. Limit initial progress until the panel
    // is visible, then give timing back to the compositor.
    if(el.matches('.modal')&&frames[0].opacity!==undefined&&Number(frames[0].opacity)<1&&
       document.timeline.currentTime!==null&&performance.now()<2500){
      anim.pause()
      let last:number|undefined,elapsed=0
      const begin=(now:number)=>{
        if(running.get(el)!==anim)return
        if(!el.isConnected||document.hidden){cancel(el);return}
        if(last!==undefined)elapsed+=Math.min(48,Math.max(0,now-last))
        last=now
        anim.currentTime=elapsed
        if(elapsed>=32)anim.play()
        else requestAnimationFrame(begin)
      }
      requestAnimationFrame(begin)
    }
    const release=()=>{if(running.get(el)===anim)cancel(el)}
    anim.finished.then(release,release)
  }catch{cancel(el)}
}
function enter(el:HTMLElement,kind:Entry,origin?:DOMRect|null){
  if(!enabled(feature[kind])||running.size>=28)return
  const mild=document.documentElement.dataset.motion==='reduced'
  const start:Keyframe={opacity:.35}
  if(!mild&&kind!=='node'){
    if(kind==='dialog'){
      const x=origin?Math.max(-24,Math.min(24,(origin.x+origin.width/2-innerWidth/2)*.08)):0
      const y=matchMedia('(max-width:640px)').matches?24:origin?Math.max(-20,Math.min(20,(origin.y-innerHeight/2)*.08)):8
      start.translate=x+'px '+y+'px'
      start.scale='.977'
      if(origin&&origin.width&&origin.height&&enabled('shared')&&ghosts.size<6){
        const b=el.getBoundingClientRect()
        if(b.width&&b.height){
          const shell=document.createElement('div')
          shell.className='nk-motion-shell'
          shell.ariaHidden='true'
          shell.inert=true
          const css=getComputedStyle(el)
          const dx=origin.x+origin.width/2-b.x-b.width/2
          const dy=origin.y+origin.height/2-b.y-b.height/2
          Object.assign(shell.style,{left:b.x+'px',top:b.y+'px',width:b.width+'px',height:b.height+'px',
            borderRadius:css.borderRadius,backgroundColor:css.backgroundColor})
          document.body.append(shell)
          play(shell,[{opacity:.65,transform:'translate('+dx+'px,'+dy+'px) scale('+origin.width/b.width+','+origin.height/b.height+')'},{opacity:0,transform:'none'}],210)
          if(running.has(shell)){ghosts.add(shell);enteringShell.set(el,shell)}
          else shell.remove()
          start.opacity=0
        }
      }
    }else if(kind==='member')start.scale='.88'
    else if(kind!=='row')start.translate='0 '+(kind==='toast'?-7:kind==='menu'?-4:kind==='card'?10:5)+'px'
  }
  play(el,[start,{}],times[kind])
}
// Silhouette only. Never copy controls, user content, IDs or a canvas tree.
function exit(el:HTMLElement,origin?:DOMRect|null){
  const key=el.matches('.toast')?'toast':el.matches('.modal')?'dialog':el.closest('.ws-cards')?'page':'collaboration'
  if(!allows(key)||!el.isConnected||ghosts.size>=6||document.documentElement.dataset.motion==='reduced')return
  const opening=enteringShell.get(el)
  const b=(opening?.isConnected?opening:el).getBoundingClientRect()
  if(!b.width||b.bottom<0||b.top>innerHeight)return
  const box=document.createElement('div')
  box.inert=true
  box.ariaHidden='true'
  box.className='nk-motion-shell'
  const css=getComputedStyle(el)
  Object.assign(box.style,{left:b.x+'px',top:b.y+'px',width:b.width+'px',height:b.height+'px',
    borderRadius:css.borderRadius,backgroundColor:css.backgroundColor})
  document.body.append(box)
  if(origin&&origin.width&&origin.height&&origin.bottom>0&&origin.top<innerHeight&&origin.right>0&&origin.left<innerWidth){
    const dx=origin.x+origin.width/2-b.x-b.width/2
    const dy=origin.y+origin.height/2-b.y-b.height/2
    play(box,[{opacity:.94,transform:'none'},{opacity:0,transform:'translate('+dx+'px,'+dy+'px) scale('+origin.width/b.width+','+origin.height/b.height+')'}],205,springClose)
  }else play(box,[{opacity:.94},{opacity:0,scale:'.96'}],130,springClose)
  if(running.has(box))ghosts.add(box)
  else box.remove()
}
function move(el:HTMLElement,dx:number,dy:number){
  if(enabled(el.closest('.ws-cards')?'page':'collaboration')&&Number.isFinite(dx+dy)&&Math.abs(dx)+Math.abs(dy)>1)
    play(el,[{translate:dx+'px '+dy+'px'},{translate:'0px 0px'}],285)
}
function preview(el:HTMLElement){
  if(document.documentElement.dataset.roomStatic==='1')return
  endTimeline()
  if(!active){
    const config=pref.read()
    if(config.mode==='off'||config.mode==='reduced'||matchMedia('(prefers-reduced-motion: reduce)').matches)return
    el.animate([{opacity:.55},{opacity:1}],{duration:220/config.speed})
    return
  }
  if(!enabled('page'))return
  const cards=Array.from(el.querySelectorAll<HTMLElement>('[data-sample]'))
  if(!cards.length)return
  targets=cards
  timeline=createTimeline({autoplay:false,onComplete:endTimeline})
  timeline.add(cards,{y:[7,0],scale:[.85,1],opacity:[.5,1],duration:ms(430),ease:spring,delay:stagger(ms(48))},0)
  timeline.play()
}
// Only static headings and bounded, visible content participate in the timeline.
function entrance(first:boolean){
  if(!enabled('page')||!active||active==='home')return
  const header=view.querySelector<HTMLElement>('.about-title,.release-page h1,.ws-shell section>header,.tool-bar')
  const rows=Array.from(view.querySelectorAll<HTMLElement>('.about-card,.ws-cards>article,.release-list>details,.ws-report>section')).slice(0,12).filter(visible)
  const desktop=enabled('decoration')&&matchMedia('(min-width:641px) and (pointer:fine)').matches
  const actions=desktop?Array.from(view.querySelectorAll<HTMLElement>(
    '.tool-bar > button,.tool-bar > details > summary,.nk-project-actions button,.nk-paper-grid > label,.tr-pane-head h2'
  )).slice(0,12).filter(visible):[]
  if(!header&&!rows.length&&!actions.length)return
  endTimeline()
  // The header can contain a live floating menu. Use a compositor animation
  // with no fill so its opacity is always restored, including on interruption.
  if(header)play(header,[{opacity:.65},{}],first?225:150,'ease-out')
  if(!rows.length&&!actions.length)return
  targets=[...rows,...actions]
  const begin=performance.now()
  let prev=begin,late=0
  const line=timeline=createTimeline({autoplay:false,onComplete:endTimeline,onUpdate:()=>{
    const now=performance.now()
    // Never rewind the timeline from its own update. Anime may otherwise
    // write the starting opacity back onto the toolbar after cancellation.
    if(now-prev>42&&++late===3)queueMicrotask(()=>{if(timeline===line)pref.slow()})
    prev=now
  }})
  // Toolbars can become interactive before the entrance ends. Stagger light,
  // never move the buttons under a pointer that is already targeting them.
  if(actions.length)line.add(actions,{opacity:[.55,1],duration:ms(first?290:185),
    ease:spring,delay:stagger(ms(first?17:9))},0)
  if(rows.length)line.add(rows,{opacity:[.45,1],y:[first?9:4,0],duration:ms(first?275:170),ease:'outCubic',
    delay:stagger(ms(first?22:10))},ms(30))
  line.play()
}
const nav='.app-header .ddq-tool.is-active'
function before(){
  const current=enabled('page')?document.querySelector<HTMLElement>(nav):null
  indicator=current&&active&&active!=='home'&&enabled('page')&&visible(current)?current.getBoundingClientRect():undefined
  stop()
  scope?.abort()
  scope=undefined
  scroll?.disconnect()
  changes?.disconnect()
  scroll=undefined
  changes=undefined
  active=''
}
// Dense room layers keep stable pages on a cached editor. Count pages'
// children without flattening the tree or requesting any layout.
function layerSize(id:string){
  const host=document.getElementById(id)
  if(!host)return 0
  if(!host.firstElementChild?.classList.contains('nk-field-page'))return host.childElementCount
  let size=0
  for(const page of host.children)size+=page.childElementCount
  return size
}
// Native details owns toggling where intrinsic sizes can transition. Older
// engines need an explicit end height, removed even on interruption.
function legacyFolds(signal:AbortSignal){
  if(CSS.supports('interpolate-size:allow-keywords')&&CSS.supports('selector(details::details-content)'))return
  const flights=new Map<HTMLDetailsElement,{animation:Animation,opening:boolean,content:Animation[]}>()
  document.addEventListener('click',e=>{
    if(e.defaultPrevented||!allows('page')||!(e.target instanceof Element)||e.target.closest('button,input,select,a'))return
    const head=e.target.closest('summary')
    const box=head?.parentElement
    if(!head||!(box instanceof HTMLDetailsElement)||box.matches('.dd-file-menu,.nk-project-menu,.nk-export,.nk-navigation,.nk-language,.tr-exports'))return
    e.preventDefault()
    const old=flights.get(box),opening=old?!old.opening:!box.open
    const start=box.getBoundingClientRect().height
    const children=Array.from(box.children).filter(el=>el!==head)
    const alpha=old?children.map(child=>getComputedStyle(child).opacity):null
    old?.animation.cancel()
    old?.content.forEach(a=>a.cancel())
    box.open=false
    const small=box.offsetHeight
    box.open=true
    const end=opening?box.offsetHeight:small
    const duration=ms(opening?240:175)
    const animation=track(box.animate([start,end].map(height=>({height:height+'px',boxSizing:'border-box',overflow:'clip'})),
      {duration,easing:opening?springOpen:springClose,fill:'both'}))
    const content=children.map((child,i)=>track(child.animate(
      [{opacity:alpha?.[i]??(opening?0:1)},{opacity:opening?1:0}],
      {duration:duration*.72,easing:'ease-out',fill:'both'})))
    flights.set(box,{animation,opening,content})
    const finish=()=>{
      if(flights.get(box)?.animation!==animation)return
      flights.delete(box);box.open=opening;animation.cancel();content.forEach(a=>a.cancel())
    }
    animation.finished.then(finish,finish)
  },{signal})
  signal.addEventListener('abort',()=>{for(const {animation} of flights.values())animation.cancel()},{once:true})
}
function route(key:string,{entered=false}={}){
  if(key==='home'){
    before()
    pref.unmount()
    sheet.remove()
    return
  }
  if(key==='er'){
    pref.scene(layerSize('erNodes'),layerSize('erAttrNodes'))
  }
  const first=!visited.has(key)
  visited.add(key)
  active=key
  if(!sheet.isConnected)document.head.append(sheet)
  pref.mount()
  scope=new AbortController()
  const signal=scope.signal
  bindFileMenus(signal,track)
  bindSelects(signal)
  if(key==='report')bindLightbox(signal)
  bindHints(signal)
  desktopMotion(view,signal,{enabled,play,cancel})
  const selected=indicator&&enabled('page')?document.querySelector<HTMLElement>(nav):null
  if(indicator&&selected&&enabled('page')&&visible(selected)){
    const next=selected.getBoundingClientRect()
    // Move the highlight, never the navigation hit targets.
    const delta=indicator.x+indicator.width/2-next.x-next.width/2
    const offset=indicator.y+indicator.height/2-next.y-next.height/2
    if(next.width&&next.height&&(Math.abs(delta)+Math.abs(offset)>1||indicator.width!==next.width)){
      const highlight=document.createElement('i')
      highlight.className='nk-highlight'
      highlight.ariaHidden='true'
      Object.assign(highlight.style,{left:next.x+'px',top:next.y+'px',width:next.width+'px',height:next.height+'px'})
      document.body.append(highlight)
      play(highlight,[{translate:delta+'px '+offset+'px',scale:indicator.width/next.width+' '+indicator.height/next.height,opacity:.65},{translate:'0 0',opacity:0}],240)
      if(running.has(highlight))ghosts.add(highlight)
      else highlight.remove()
    }
  }
  indicator=undefined
  // Interaction takes precedence over any entrance transform.
  document.addEventListener('pointerdown',()=>{cancelAnimationFrame(frame);frame=0;if(timeline)endTimeline()},{capture:true,signal})
  legacyFolds(signal)
  // Route-scoped delegation avoids listeners per card or field.
  document.addEventListener('invalid',e=>{
    if(e.target instanceof HTMLElement&&enabled('dialog'))play(e.target,[{opacity:.55},{opacity:1}],140)
  },{capture:true,signal})
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()},{signal})
  window.addEventListener('beforeprint',stop,{signal})
  window.addEventListener('pagehide',stop,{signal})
  if(key==='about'||key==='changelog'||key==='report'){
    const seen=new WeakSet<HTMLElement>()
    if('IntersectionObserver' in window){
      scroll=new IntersectionObserver(entries=>{
        if(signal.aborted)return
        for(const row of entries)if(row.isIntersecting&&row.target.isConnected){
          const el=row.target as HTMLElement
          scroll?.unobserve(el)
          if(!targets.includes(el)&&enabled('decoration'))enter(el,'card')
        }
      },{threshold:.04})
      const selector='.about-card,.release-list>details,.ws-report section,.ws-report article'
      const added=new Set<HTMLElement>()
      let pending=0
      function observe(el:HTMLElement){
        if(!seen.has(el)){seen.add(el);if(!visible(el))scroll?.observe(el)}
      }
      function flush(){
        pending=0
        for(const node of added){
          if(!view.contains(node))continue
          if(node.matches(selector))observe(node)
          if(node.childElementCount)node.querySelectorAll<HTMLElement>(selector).forEach(observe)
        }
        added.clear()
      }
      view.querySelectorAll<HTMLElement>(selector).forEach(observe)
      changes=new MutationObserver(records=>{
        for(const r of records){
          // Inputs only rewrite paper content, never the outer surface we track.
          if(r.target instanceof Element&&r.target.closest('#paperBody'))continue
          for(const n of r.addedNodes)if(n instanceof HTMLElement)added.add(n)
        }
        if(added.size&&!pending)pending=requestAnimationFrame(flush)
      })
      signal.addEventListener('abort',()=>{cancelAnimationFrame(pending);added.clear()},{once:true})
      changes.observe(view,{subtree:true,childList:true})
    }
  }
  // A cold route may still be mounting the lazy workspace when the
  // first frame arrives. Retry only until a real target is available.
  let attempts=0
  function begin(){
    frame=0
    if(signal.aborted||active!==key||!enabled('page')||document.querySelector('.nk-workspace-tour'))return
    if(first&&attempts++<12&&!view.querySelector('.about-title,.release-page h1,.ws-shell,.tool-bar,.tr-body,.ws-report,.nk-account-body')){
      frame=requestAnimationFrame(begin)
      return
    }
    // Fade the new workspace without transforming fixed menus or canvas coordinates.
    if(!view.getAnimations().some(a=>a.id==='nk-sibling')){
      track(view.animate([{opacity:.18},{opacity:1}],{duration:ms(320),easing:decel})).id='nk-page-fade'
    }
    entrance(first)
  }
  // A live tour already carries the user's attention between routes.
  // Never fade the page to its blank background underneath the spotlight.
  if(entered||!enabled('page')||document.querySelector('.nk-workspace-tour[data-moving]'))return
  // The account guard can redirect or await the device store for several frames.
  // Start the route animation on the first real surface, never on Loading.
  if(['login','account','devices'].includes(key)){
    const ready=()=>{
      const card=view.querySelector<HTMLElement>('.nk-account-body')
      if(!card)return
      observer.disconnect()
      if(signal.aborted||active!==key||!enabled('page'))return
      if(!view.dispatchEvent(new CustomEvent('nk:account-ready',{detail:key,bubbles:true,cancelable:true})))return
      // Login stages its own title, prints and sheet. Avoid a second whole-view fade.
      if(key!=='login'){
        begin()
        track(card.animate([{translate:'0 16px'},{translate:'0 0'}],{duration:ms(320),easing:decel}))
      }
    }
    const observer=new MutationObserver(ready)
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true})
    observer.observe(view,{childList:true,subtree:true})
    ready()
  }else frame=requestAnimationFrame(begin)
}
function theme(update:()=>void,el:HTMLElement){
  if(!allows('decoration')||!document.startViewTransition||
    (active==='er'&&layerSize('erNodes')+layerSize('erAttrNodes')>120))return update()
  const b=el.getBoundingClientRect()
  const x=b.left+b.width/2,y=b.top+b.height/2
  themeTransition?.skipTransition()
  let applied=false
  const commit=()=>{if(!applied){applied=true;update()}}
  try{
    const vt=themeTransition=document.startViewTransition(commit)
    vt.ready.then(()=>{
      if(themeTransition!==vt)return
      const circle='px at '+x+'px '+y+'px)'
      track(document.documentElement.animate({clipPath:['circle(0'+circle,'circle('+Math.hypot(innerWidth,innerHeight)+circle]},
        {duration:ms(290),easing:decel,pseudoElement:'::view-transition-new(root)'}))
    }).catch(()=>{})
    vt.finished.catch(commit).finally(()=>{if(themeTransition===vt)themeTransition=undefined})
  }catch{commit()}
}
const motion:Motion={...pref,prepare(key){
  if(!sheet.isConnected)document.head.append(sheet)
  pref.mount()
  if(key!=='er')pref.reset()
},track,tween,signal:()=>scope?.signal,enter,exit,move,cancel,preview,before,route,theme,stop,count:()=>interpolators.size+trackedAnimations.size+running.size+Number(!!timeline)}
window.nkMotion=motion
