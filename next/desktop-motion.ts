import {selectionInk} from './selection-ink'
import {inspectorEdges,verticalEdges,pageEdges} from './scroll-edges'
import {bindProjectFeedback} from './project-feedback'
import {bindToolFeedback} from './tool-feedback'
import {bindErFeedback} from './er-feedback'
import {editorFeedback} from './editor-micro'
import {copyFeedback} from './action-feedback'
import type {Category} from './motion-api'

type Effects={
  enabled:(name:Category)=>boolean
  play:(el:HTMLElement,frames:Keyframe[],time:number,easing?:string)=>void
  cancel:(el:HTMLElement)=>void
}

// Tint only the control under the pointer, without a moving underline.
// It never moves the target, changes scroll offsets, or intercepts a pointer.
export function desktopMotion(view:HTMLElement,signal:AbortSignal,{enabled,play,cancel}:Effects){
  const precise=matchMedia('(hover:hover) and (pointer:fine) and (min-width:641px)')
  const controls='.tool-bar > button,.tool-bar > details > summary,.nk-project-actions>button:not([data-do=new]),.app-header .ddq,.about-actions a,.about-card a,.release-page a'
  const canPlay=()=>precise.matches&&enabled('hover')&&enabled('decoration')
  let last:HTMLElement|undefined,frame=0,reveal=0
  inspectorEdges(view,signal)
  pageEdges(view,signal)
  // Version cards are mounted and replaced independently of the route.
  view.addEventListener('toggle',event=>{
    const card=event.target
    if(!(card instanceof HTMLDetailsElement)||!card.open||!card.matches('.ws-versions'))return
    const body=card.querySelector<HTMLElement>(':scope > div')
    if(body)verticalEdges(body,signal)
  },{capture:true,signal})
  copyFeedback(signal)

  editorFeedback(signal)
  bindProjectFeedback(signal)
  bindToolFeedback(signal)
  bindErFeedback(signal)
  let tab:HTMLElement|undefined
  function clearSlide(){
    if(!tab)return
    tab.removeAttribute('data-nk-slide')
    for(const prop of ['x','width','left','top','w','h'])tab.style.removeProperty('--slide-'+prop)
    tab=undefined
  }
  // Draw on the group, outside each button's clip. Measure during capture,
  // then let the editor continue handling the actual selection and focus.
  document.addEventListener('click',event=>{
    if(!enabled('hover')||!(event.target instanceof Element))return
    const next=event.target.closest<HTMLElement>('.tabbar .tab,.tr-out-tabs .tr-out-tab')
    const group=next?.parentElement
    if(!next||!group||next.matches('.active,[aria-pressed=true],:disabled'))return
    const previous=group.querySelector<HTMLElement>(':scope > :is(.active,[aria-pressed=true])')
    if(!previous)return
    const a=previous.getBoundingClientRect(),b=next.getBoundingClientRect(),g=group.getBoundingClientRect()
    if(!a.width||!b.width||Math.abs(a.top-b.top)>4)return
    const old=tab===group?getComputedStyle(group,'::before'):null
    const pose=old&&old.transform!=='none'?new DOMMatrixReadOnly(old.transform):null
    const x=old&&pose?g.left+group.clientLeft-group.scrollLeft+parseFloat(old.left)+pose.e:a.x
    const w=old&&pose?parseFloat(old.width)*pose.a:a.width
    clearSlide()
    // Flush the old animation name once on immediate reversal.
    if(pose)group.getAnimations({subtree:true})
    tab=group
    group.style.setProperty('--slide-x',(x-b.x)+'px')
    group.style.setProperty('--slide-width',String(w/b.width))
    group.style.setProperty('--slide-left',(b.x-g.x-group.clientLeft+group.scrollLeft)+'px')
    group.style.setProperty('--slide-top',(b.y-g.y-group.clientTop+group.scrollTop)+'px')
    group.style.setProperty('--slide-w',b.width+'px')
    group.style.setProperty('--slide-h',b.height+'px')
    group.setAttribute('data-nk-slide','')
    const flight=group.getAnimations({subtree:true}).find(a=>a instanceof CSSAnimation&&a.animationName==='nk-tab-slide')
    if(flight)selectionInk(group,{x,y:a.y,width:w,height:a.height},b,flight)
    else clearSlide()
  },{capture:true,signal})
  function endSlide(e:AnimationEvent){
    if(e.animationName==='nk-tab-slide'&&e.target===tab&&!tab?.getAnimations({subtree:true}).some(a=>
      a instanceof CSSAnimation&&a.animationName==='nk-tab-slide'&&a.playState==='running'))clearSlide()
  }
  for(const name of ['animationend','animationcancel'] as const)document.addEventListener(name,endSlide,{signal})
  for(const name of ['nk:room-motion','nk:motion','nk:performance','pagehide'])window.addEventListener(name,clearSlide,{signal})
  signal.addEventListener('abort',clearSlide,{once:true})
  const mark=document.createElement('span')
  mark.className='nk-action-mark'
  mark.ariaHidden='true'
  function clear(){
    cancelAnimationFrame(frame)
    last?.removeAttribute("data-nk-marked")
    last=undefined
    cancel(mark)
    mark.remove()
  }
  function focus(target:EventTarget|null,clientX?:number){
    const button=target instanceof Element?target.closest<HTMLElement>(controls):null
    if(!button||button.closest('details[open],.nk-fly')||button.matches(':disabled,.danger,.btn--danger,[data-do^="delete:"],.current,[data-act="undo"],[data-act="redo"]')||!canPlay())return clear()
    if(last===button)return
    cancelAnimationFrame(frame)
    last?.removeAttribute("data-nk-marked")
    last=button
    button.dataset.nkMarked=""
    frame=requestAnimationFrame(()=>{
      if(!button.isConnected||!canPlay())return clear()
      const next=button.getBoundingClientRect()
      if(!next.width||!next.height)return clear()
      const radius=getComputedStyle(button).borderRadius
      Object.assign(mark.style,{left:next.x+'px',top:next.y+'px',width:next.width+'px',height:next.height+'px',
        borderRadius:radius==='0px'?'10px':radius,transformOrigin:clientX===undefined?'center':clientX<next.left+next.width/2?'left':'right'})
      if(!mark.isConnected)document.body.append(mark)
      play(mark,[{opacity:0,scale:'.91 .95'},{}],150)
    })
  }
  function show(e:Event){focus(e.target,e instanceof PointerEvent?e.clientX:undefined)}
  function leave(e:PointerEvent){
    if(last?.contains(e.target as Node)&&!(e.relatedTarget instanceof Node&&last.contains(e.relatedTarget)))focus(e.relatedTarget,e.clientX)
  }
  for(const name of ['pointerover','focusin'])document.addEventListener(name,show,{signal})
  document.addEventListener('pointerout',leave,{signal})
  document.addEventListener('pointerdown',clear,{capture:true,signal})
  document.addEventListener('toggle',e=>{
    if(e.target instanceof HTMLDetailsElement&&e.target.open)clear()
  },{capture:true,signal})
  document.addEventListener('focusout',clear,{signal})
  document.addEventListener('scroll',clear,{capture:true,passive:true,signal})
  document.addEventListener('visibilitychange',clear,{signal})
  window.addEventListener('resize',clear,{signal})
  window.addEventListener('blur',clear,{signal})
  for(const name of ['nk:room-motion','nk:motion','nk:performance','hashchange','pagehide'])window.addEventListener(name,clear,{signal})
  precise.addEventListener('change',clear,{signal})
  signal.addEventListener('abort',clear,{once:true})

  function cancelReveal(){cancelAnimationFrame(reveal);reveal=0}
  for(const event of ['nk:room-motion','nk:performance','nk:motion','pagehide','hashchange','blur'])
    window.addEventListener(event,cancelReveal,{signal})
  signal.addEventListener('abort',cancelReveal,{once:true})
  // Once a panel is visible, reveal only its small heading and current group.
  view.addEventListener('click',e=>{
    if(!canPlay()||!enabled('page')||!(e.target instanceof Element))return
    const handle=e.target.closest<HTMLElement>('.st-right,.st-left,.tabbar [data-tab],.tr-out-tab,.m-acc-head')
    if(!handle||handle.matches('.tab.active,.tr-out-tab.active'))return
    cancelAnimationFrame(reveal)
    reveal=requestAnimationFrame(()=>{
      if(signal.aborted||!handle.isConnected||document.hidden||!canPlay()||!enabled('page'))return
      const panel=handle.matches('.m-acc-head')?handle.nextElementSibling:
        handle.matches('.tr-out-tab')?view.querySelector('.tr-out-wrap .tr-out-schema:not(.hidden),.tr-out-wrap .tr-out-sql:not(.hidden)'):
        handle.matches('.st-left')?view.querySelector('.tool-left .panel-title'):
        view.querySelector('.tool-right .tab-panel:not(.hidden) .insp-section')
      if(panel instanceof HTMLElement&&panel.offsetWidth)play(panel,[{opacity:.55,translate:'0 4px'},{}],185)
    })
  },{signal,capture:true})
}
