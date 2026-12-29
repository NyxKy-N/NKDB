import {animate} from 'animejs/animation'
import {cubicBezier,eases} from 'animejs/easings'
import type {Entrance} from './screens'
import {springOpen,springClose} from './container-motion'
import {allows} from './surface-effect'
import {bindSelects} from './select-popover'
import {bindLightbox} from './report-lightbox'
import {bindFileMenus} from './file-menus'
import {bindHints} from './hints'
import polish from './workspace-polish.css?inline'
import {gsap} from 'gsap'
import {frame as motionFrame,cancelFrame,spring as makeSpring} from 'motion'
type Timeline=gsap.core.Timeline
import {policy} from './motion-policy'
import type {Category,Entry,Motion} from './motion-api'
import style from './motion.css?inline'
import surface from './tool-surface.css?inline'
import menuSurface from './surface-motion.css?inline'
import actionStyles from './action-feedback.css?inline'
import {desktopMotion} from './desktop-motion'
import {stopAurora} from './device-sync/aurora-pool.js'

const times={card:280,member:175,menu:175,panel:225,dialog:220,toast:190,node:155,row:145,hint:125,lesson:320}
const feature:Record<Entry,Category>={card:'page',member:'collaboration',menu:'dialog',panel:'page',
  dialog:'dialog',toast:'toast',node:'nodes',row:'nodes',hint:'hover',lesson:'teaching'}
const decel='cubic-bezier(.2,.8,.25,1)'
const response=makeSpring({keyframes:[0,1],mass:1,stiffness:300,damping:26})
const spring=(t:number)=>t>=1?1:response.next(t*550).value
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
let releaseTools:(()=>void)|undefined
let endClock:(()=>void)|undefined
function endTimeline(){
  // Detach ownership before cancellation. A synchronous completion callback
  // may otherwise dispose the next route's toolbar.
  const clock=endClock,tools=releaseTools,last=timeline
  endClock=undefined
  releaseTools=undefined
  timeline=undefined
  targets=[]
  clock?.()
  tools?.()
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
  function finish(settle=true){
    if(!interpolators.delete(finish))return
    cancelFrame(tick)
    if(settle)paint(1)
  }
  function tick({timestamp}:{timestamp:number}){
    if(!interpolators.has(finish))return
    const t=Math.max(0,(timestamp-start)/duration)
    if(t>=1||!enabled(kind))return finish()
    paint(linear?t:1-(1-t)**3)
  }
  // Cameras, tools, layout and tour updates share Motion's read/update/render
  // scheduler. A cancelled callback cannot re-register itself during paint.
  interpolators.add(finish)
  motionFrame.update(tick,true)
  paint(0)
  return finish
}
// Lifetime of non-WAAPI resources. The returned disposer is idempotent,
// including when a component unmounts while a route is being aborted.
const leases=new Map<()=>void,string>()
function own(name:string,dispose:()=>void){
  const done=()=>{if(leases.delete(done))dispose()}
  leases.set(done,name)
  return done
}
// The checkmark is sampled by our shared frame clock. Its Anime.js
// interpolator contains only a numeric target, never a button or route.
// Keep at most one paused sampler. Concurrent checks seek independently.
function makeCheckSampler(){
  const state={offset:1}
  const stroke=animate(state,{offset:0,duration:200,ease:cubicBezier(.22,1,.36,1),autoplay:false,composition:'none'})
  return {sample(t:number){stroke.seek(200*t);return state.offset},dispose:()=>stroke.cancel()}
}
let checkSampler:ReturnType<typeof makeCheckSampler>|undefined
function prepareCheck(){
  if(!document.hidden&&enabled('hover'))checkSampler??=makeCheckSampler()
}
function check(path:SVGPathElement){
  if(!enabled('hover')||document.hidden)return ()=>{}
  const sampler=checkSampler??=makeCheckSampler()
  path.style.strokeDasharray='1'
  const done=own('animejs',()=>{
    path.style.removeProperty('stroke-dasharray')
    path.style.removeProperty('stroke-dashoffset')
  })
  const cancel=tween('hover',200,t=>{
    if(t===1)return done()
    path.style.strokeDashoffset=String(sampler.sample(t))
  },true)
  return ()=>{cancel(false);done()}
}
function diagnostics(){
  return {owners:[...leases.values()],gsap:!!timeline,motionReact:!!releaseTools,
    native:trackedAnimations.size+running.size,updates:interpolators.size,
    gpu:Reflect.get(window,Symbol.for('nkdb.aurora.stats'))??null}
}
function stop(){stopEffects(false)}
function stopEffects(navigating:boolean){
  for(const done of [...leases.keys()])done()
  checkSampler?.dispose()
  checkSampler=undefined
  stopAurora(navigating)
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
    track(el.animate([{opacity:.55},{opacity:1}],{duration:220/config.speed}))
    return
  }
  if(!enabled('page'))return
  const cards=Array.from(el.querySelectorAll<HTMLElement>('[data-sample]'))
  if(!cards.length)return
  targets=cards
  timeline=gsap.timeline({paused:true,onComplete:endTimeline})
  timeline.fromTo(cards,{y:7,scale:.85,opacity:.5},{y:0,scale:1,opacity:1,duration:ms(430)/1000,ease:spring,stagger:ms(48)/1000},0)
  timeline.play()
}
// Only static headings and bounded, visible content participate in the timeline.
function entrance(first:boolean){
  if(!enabled('page')||!active||active==='home')return
  const header=view.querySelector<HTMLElement>('.about-title,.release-page h1,.ws-shell section>header,.tool-bar')
  const rows:HTMLElement[]=[]
  // A restored list can begin far below its first item. Limit geometry reads
  // to a small batch around the focused card even on a large project list.
  const candidates=view.querySelectorAll<HTMLElement>('.about-card,.ws-cards>article,.release-list>details,.ws-report>section')
  const focus=document.activeElement?.closest('.about-card,.ws-cards>article,.release-list>details,.ws-report>section')
  const start=focus?Math.max(0,Array.prototype.indexOf.call(candidates,focus)-3):0
  for(let i=start;i<Math.min(candidates.length,start+16)&&rows.length<12;i++){
    if(visible(candidates[i]))rows.push(candidates[i])
  }
  const desktop=enabled('decoration')&&matchMedia('(min-width:641px) and (pointer:fine)').matches
  const actions=desktop?Array.from(view.querySelectorAll<HTMLElement>(
    '.tool-bar > button,.tool-bar > details > summary,.nk-project-actions button,.nk-paper-grid > label,.tr-pane-head h2'
  )).slice(0,12).filter(visible):[]
  if(!header&&!rows.length&&!actions.length)return
  endTimeline()
  // The header can contain a live floating menu. Use a compositor animation
  // with no fill so its opacity is always restored, including on interruption.
  if(header&&!document.querySelector('[data-shared-view]')&&!actions.some(el=>header.contains(el)))play(header,[{opacity:.9},{}],first?225:150,'ease-out')
  if(!rows.length&&!actions.length)return
  targets=[...rows,...actions]
  // Editor controls are React-owned. Sample the existing spring at high
  // refresh density, then let the compositor play it without per-frame
  // toolbar mutations. Retain the GSAP timeline for mixed DOM surfaces.
  if(!rows.length&&header?.matches('.tool-bar')&&actions.every(el=>header.contains(el))){
    const detail:Entrance={
      targets:actions,duration:ms(first?290:185)/1000,stagger:ms(first?17:9)/1000,
      opacity:Array.from({length:91},(_,i)=>Math.min(1,.88+.12*spring(i/90))),
      own(dispose,finished){
        releaseTools=dispose
        const settle=()=>{if(releaseTools===dispose)endTimeline()}
        finished.then(settle,settle)
      }
    }
    if(!header.dispatchEvent(new CustomEvent('nk:toolbar-entrance',{detail,cancelable:true})))return
  }
  const begin=performance.now()
  let prev=begin,late=0
  const line=timeline=gsap.timeline({paused:true,onComplete:endTimeline,onUpdate:()=>{
    const now=performance.now()
    // Never rewind the timeline from its own update. A synchronous revert could
    // write the starting opacity back onto the toolbar after cancellation.
    if(now-prev>42&&++late===3)queueMicrotask(()=>{if(timeline===line)pref.slow()})
    prev=now
  }})
  // Toolbars can become interactive before the entrance ends. Stagger light,
  // never move the buttons under a pointer that is already targeting them.
  if(actions.length)line.fromTo(actions,{opacity:.88},{opacity:1,duration:ms(first?290:185)/1000,
    ease:spring,stagger:ms(first?17:9)/1000},0)
  if(rows.length){
    // Keep the stagger inside the pane's slide in both directions. The pane
    // owns movement during rail navigation, the rows only settle their ink.
    const rail=!!document.querySelector('.nk-nav-flight')
    const report=active==='report'
    const distance=rail||document.documentElement.dataset.motion==='reduced'?0:first?report?12:8:4
    const step=Math.min(rail?9:first?22:10,(rail?55:100)/Math.max(1,rows.length-1))
    line.fromTo(rows,{opacity:rail?.91:.86,y:distance},{opacity:1,y:0,duration:ms(rail?190:first?275:170)/1000,
      ease:rail?'power2.out':report?'power3.out':'power2.out',stagger:ms(step)/1000},rail?0:ms(30)/1000)
  }
  // Drive the mixed page timeline from the same frame queue as the
  // camera, teaching and vector feedback. GSAP still owns the stagger.
  const length=line.totalDuration()
  const cancel=tween('page',length*1000/(ms(1000)/1000),t=>{
    if(timeline===line)line.totalTime(length*t,false)
  },true)
  endClock=()=>cancel(false)
}
const nav='.app-header .ddq-tool.is-active'
function before(){
  const current=enabled('page')?(document.querySelector<HTMLElement>('body>.nk-highlight')??document.querySelector<HTMLElement>(nav)):null
  indicator=current&&active&&active!=='home'&&enabled('page')&&visible(current)?current.getBoundingClientRect():undefined
  stopEffects(true)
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
      const distance=Math.hypot(delta,offset)
      const stretch=Math.min(.09,distance/Math.max(1,next.width)*.035)
      play(highlight,[
        {translate:delta+'px '+offset+'px',scale:indicator.width/next.width+' '+indicator.height/next.height,opacity:.65},
        {scale:Math.abs(delta)>Math.abs(offset)?(1+stretch)+' 1':'1 '+(1+stretch),opacity:.58,offset:.46},
        {translate:'0 0',scale:'1 1',opacity:0}
      ],Math.min(260,175+distance*.22),'cubic-bezier(.2,.76,.22,1)')
      if(running.has(highlight))ghosts.add(highlight)
      else highlight.remove()
    }
  }
  indicator=undefined
  // Interaction takes precedence over any entrance transform.
  const takeOver=()=>{cancelAnimationFrame(frame);frame=0;if(timeline||releaseTools)endTimeline()}
  document.addEventListener('pointerdown',takeOver,{capture:true,signal})
  document.addEventListener('keydown',event=>{if(!event.isComposing)takeOver()},{capture:true,signal})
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
          if(!el.inert&&!targets.includes(el)&&enabled('decoration')&&!el.getAnimations().length)enter(el,'card')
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
          if(key==='changelog')for(const n of r.removedNodes){
            if(n instanceof HTMLDetailsElement&&(!n.isConnected||n.inert)){
              added.delete(n)
              scroll?.unobserve(n)
              seen.delete(n)
            }
          }
          for(const n of r.addedNodes)if(n instanceof HTMLElement&&!n.inert)added.add(n)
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
    // Page surfaces and title cues do not own card or toolbar feedback.
    // Revisit the same targets with the existing short timeline.
    entrance(first)
  }
  // A live tour already carries the user's attention between routes.
  // Never fade the page to its blank background underneath the spotlight.
  if(entered||!enabled('page')||document.querySelector('.nk-workspace-tour[data-moving]'))return
  // The account renderer and login hero own their asynchronous entrance.
  if(!['login','account','devices'].includes(key))frame=requestAnimationFrame(begin)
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
const motion:Motion={...pref,own,check,prepareCheck,diagnostics,edgeProgress:eases.outQuad,prepare(key){
  if(!sheet.isConnected)document.head.append(sheet)
  pref.mount()
  // A slow entrance belongs to the previous route. Keep the editor's
  // measured graph budget, even when reattaching an existing ER canvas.
  pref.reset(key==='er')
  if(!document.body.dataset.route)window.dispatchEvent(new Event('nk:editor-motion-ready'))
},track,tween,signal:()=>scope?.signal,enter,exit,move,cancel,preview,before,route,theme,stop,count:()=>leases.size+interpolators.size+trackedAnimations.size+running.size+Number(!!timeline||!!releaseTools)}
window.nkMotion=motion
