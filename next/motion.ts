import polish from './workspace-polish.css?inline'
import {spring as makeSpring,createTimeline,stagger,type Timeline} from 'animejs'
import {policy} from './motion-policy'
import type {Category,Entry,Motion} from './motion-api'
import style from './motion.css?inline'
import surface from './tool-surface.css?inline'
import {desktopMotion} from './desktop-motion'

const times={card:280,member:175,menu:175,panel:225,dialog:220,toast:190,node:155,row:145,hint:125,lesson:320}
const feature:Record<Entry,Category>={card:'page',member:'collaboration',menu:'dialog',panel:'page',
  dialog:'dialog',toast:'toast',node:'nodes',row:'nodes',hint:'hover',lesson:'teaching'}
const decel='cubic-bezier(.2,.8,.25,1)'
const spring=makeSpring({mass:1,stiffness:300,damping:26}).ease
const sheet=document.createElement('style')
sheet.textContent=style+surface+polish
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
function stop(){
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
  if(!enabled(key)||!el.isConnected||ghosts.size>=6||document.documentElement.dataset.motion==='reduced')return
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
    play(box,[{opacity:.72,transform:'none'},{opacity:0,transform:'translate('+dx+'px,'+dy+'px) scale('+origin.width/b.width+','+origin.height/b.height+')'}],205,'cubic-bezier(.4,0,1,1)')
  }else play(box,[{opacity:.55},{opacity:0,scale:'.96'}],130,'ease-in')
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
  const desktop=enabled('decoration')&&matchMedia('(min-width:1025px) and (pointer:fine)').matches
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
  if(actions.length)line.add(actions,{opacity:[.55,1],y:[first?5:3,0],duration:ms(first?290:185),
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
  // Route-scoped delegation avoids listeners per card or field.
  document.addEventListener('toggle',event=>{
    const d=event.target
    if(d instanceof HTMLDetailsElement&&d.open&&enabled(feature.panel)){
      const child=d.querySelector<HTMLElement>(':scope > :not(summary)')
      if(child)enter(child,'panel')
    }
  },{capture:true,signal})
  document.addEventListener('click',event=>{
    if(!enabled('hover')||!(event.target instanceof Element))return
    const action=event.target.closest<HTMLElement>('[data-tab],.ws-toggle input,.seg button,.swatch,[aria-pressed],.ws-fold summary')
    if(action)play(action,[{scale:'.978'},{scale:'1'}],135)
  },{capture:true,signal})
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
      function watch(){
        if(signal.aborted)return
        view.querySelectorAll<HTMLElement>('.about-card,.release-list>details,.ws-report section,.ws-report article').forEach(el=>{
          if(!seen.has(el)){seen.add(el);if(!visible(el))scroll?.observe(el)}
        })
      }
      watch()
      changes=new MutationObserver(watch)
      changes.observe(view,{subtree:true,childList:true})
    }
  }
  // A cold route may still be mounting the lazy workspace when the
  // first frame arrives. Retry only until a real target is available.
  let attempts=0
  function begin(){
    frame=0
    if(signal.aborted||active!==key||!enabled('page'))return
    if(first&&attempts++<12&&!view.querySelector('.about-title,.release-page h1,.ws-shell,.tool-bar,.tr-body,.ws-report')){
      frame=requestAnimationFrame(begin)
      return
    }
    entrance(first)
  }
  if(!entered&&enabled('page'))frame=requestAnimationFrame(begin)
}
function theme(update:()=>void,el:HTMLElement){
  if(!enabled('decoration')||!document.startViewTransition||document.querySelector('.view-tool #erCanvas'))return update()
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
      document.documentElement.animate({clipPath:['circle(0'+circle,'circle('+Math.hypot(innerWidth,innerHeight)+circle]},
        {duration:ms(290),easing:decel,pseudoElement:'::view-transition-new(root)'})
    }).catch(()=>{})
    vt.finished.catch(commit).finally(()=>{if(themeTransition===vt)themeTransition=undefined})
  }catch{commit()}
}
const motion:Motion={...pref,prepare(key){
  if(!sheet.isConnected)document.head.append(sheet)
  pref.mount()
  if(key!=='er')pref.reset()
},enter,exit,move,cancel,preview,before,route,theme,stop,count:()=>running.size+Number(!!timeline)}
window.nkMotion=motion
