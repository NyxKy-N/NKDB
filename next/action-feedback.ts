import {allows,effect,stopEffect} from './surface-effect'
import {springOpen,springClose} from './container-motion'
// One transient acknowledgement per route. Never alter React's text, accessibility
// label or button geometry. Downloads are acknowledged only by the file writer.
function icon(){
  const ns='http://www.w3.org/2000/svg'
  const svg=document.createElementNS(ns,'svg')
  svg.setAttribute('viewBox','0 0 24 24')
  svg.setAttribute('width','16')
  svg.setAttribute('height','16')
  svg.setAttribute('fill','none')
  svg.setAttribute('aria-hidden','true')
  {
    const stroke=document.createElementNS(ns,'path')
    stroke.setAttribute('d','M4 13L10 19L21 5')
    stroke.setAttribute('pathLength','1')
    svg.append(stroke)
  }
  return svg
}
export function copyFeedback(signal:AbortSignal){
  actionFeedback(signal)
  let active:HTMLElement|undefined,timer=0
  const badge=document.createElement('span')
  badge.className='nk-ack'
  badge.setAttribute('aria-hidden','true')
  const label=document.createElement('span')
  const tick=icon()
  badge.append(tick,label)
  let stopStroke:(()=>void)|undefined
  function clear(){
    stopStroke?.()
    stopStroke=undefined
    clearTimeout(timer)
    stopEffect(badge)
    badge.remove()
    active?.removeAttribute('data-nk-copied')
    active?.removeAttribute('data-nk-generated')
    active=undefined
  }
  function show(e:Event){
    if(!(e.target instanceof Element))return
    const button=e.target.closest<HTMLElement>('button,.nk-export>summary')
    if(!button?.isConnected||!button.offsetWidth)return
    if(e.cancelable)e.preventDefault()
    const copy=e.type==='nk:copied'
    const lang=document.documentElement.lang
    clearTimeout(timer)
    if(active!==button){
      clear()
      active=button
      label.textContent=e.type==='nk:preview'?(lang.startsWith('zh')?'打印预览':lang==='it'?'Anteprima':'Preview'):
        copy?(lang.startsWith('zh')?'已复制':lang==='it'?'Copiato':'Copied'):(lang.startsWith('zh')?'完成':lang==='it'?'Fatto':'Done')
      badge.classList.toggle('compact',button.clientWidth<(lang==='it'?82:72))
      button.setAttribute(copy?'data-nk-copied':'data-nk-generated','')
      button.append(badge)
    }else{
      stopEffect(badge)
      stopStroke?.()
    }
    stopStroke=window.nkMotion?.check(tick.firstElementChild as SVGPathElement)
    if(allows('shared'))effect(badge,'hover',[{opacity:.15,translate:'0 4px'},{}],220,springOpen)
    timer=window.setTimeout(()=>{
      if(!allows('shared'))return clear()
      effect(badge,'hover',[{opacity:1},{opacity:0,translate:'0 -4px'}],130,springClose,()=>{
        const el=active
        clear()
        if(el)effect(el,'hover',[{opacity:.72},{opacity:1}],95,springOpen)
      })
    },1200)
  }
  for(const name of ['nk:copied','nk:download','nk:preview'])document.addEventListener(name,show,{signal})
  for(const name of ['nk:room-motion','nk:motion','nk:performance','pagehide','hashchange','ddb:lang'])window.addEventListener(name,clear,{signal})
  document.addEventListener('visibilitychange',clear,{signal})
  signal.addEventListener('abort',clear,{once:true})
}

const primary=':is(.nk-project-actions>[data-do=new],.ws-dialog button.primary,.ws-dialog .btn--primary,.modal-foot .btn--primary,.nk-workspace-bar .primary,#nk-save):enabled:not(.danger,.btn--danger)'
const fields='.workspace-prefs input[type=range],.board-toolbox input[type=range],.ws-dialog input[type=range],.modal input[type=range]'
// Keep moving effects out of the editor's pointer path unless a CTA is active.
export function actionFeedback(signal:AbortSignal){
  const precise=matchMedia('(hover:hover) and (pointer:fine)')
  let owner:HTMLElement|undefined,rect:DOMRect|undefined,frame=0,x=0,y=0
  const enabled=()=>precise.matches&&!!window.nkMotion?.enabled('hover')
  const direction=(b:DOMRect,e:PointerEvent)=>{
    const dx=(e.clientX-b.left)/b.width-.5,dy=(e.clientY-b.top)/b.height-.5
    return Math.abs(dx)>Math.abs(dy)?(dx>0?'right':'left'):(dy>0?'bottom':'top')
  }
  function paint(){
    frame=0
    if(!owner||!rect||!owner.isConnected||!enabled()||!window.nkMotion?.enabled('decoration'))return reset()
    owner.style.setProperty('--nk-spot',Math.round(Math.max(0,Math.min(rect.width,x-rect.left)))+'px '+Math.round(Math.max(0,Math.min(rect.height,y-rect.top)))+'px')
  }
  function follow(e:PointerEvent){
    x=e.clientX;y=e.clientY
    if(!frame)frame=requestAnimationFrame(paint)
  }
  const fading=new Map<HTMLElement,number>()
  function cancelCleanup(el:HTMLElement){
    clearTimeout(fading.get(el))
    fading.delete(el)
  }
  function reset(defer=false){
    cancelAnimationFrame(frame)
    frame=0
    if(owner){
      const el=owner
      cancelCleanup(el)
      const clean=()=>{el.style.removeProperty('--nk-spot');fading.delete(el)}
      if(defer)fading.set(el,window.setTimeout(clean,(window.nkMotion?.ms(350)??350)+50))
      else clean()
    }
    owner?.removeAttribute('data-nk-light')
    owner=rect=undefined
    document.removeEventListener('pointermove',follow)
  }
  function side(e:PointerEvent){
    if(e.pointerType==='touch'||!enabled()||!(e.target instanceof Element))return
    const el=e.target.closest<HTMLElement>(primary+',.ws-cards article,.workspace-prefs fieldset')
    if(el&&e.target.closest('.danger,.btn--danger,[data-do^="delete"]'))return reset()
    if(!el||e.relatedTarget instanceof Node&&el.contains(e.relatedTarget))return
    const b=el.getBoundingClientRect()
    if(!b.width||!b.height)return
    reset(e.type==='pointerout')
    if(e.type==='pointerover')cancelCleanup(el)
    if(el.matches('article,fieldset')){
      if(e.type==='pointerout'||!window.nkMotion?.enabled('decoration'))return
      el.dataset.nkLight=''
    }else{
      const edge=direction(b,e)
      el.dataset.nkFill=edge
      // Use the entry/exit measurement for the entire sweep, including
      // wide translated labels. The shadow itself never changes layout.
      const distance=edge==='left'||edge==='right'?b.width:b.height
      el.style.setProperty('--nk-fill-distance',Math.ceil(distance)+'px')
      if(el.matches('[data-do=new]')){
        el.style.setProperty('--beam-start',({top:12,bottom:62,right:37,left:87})[edge]+'%')
        return
      }
    }
    if(e.type==='pointerover'&&window.nkMotion?.enabled('decoration')){
      owner=el;rect=b
      follow(e)
      document.addEventListener('pointermove',follow,{passive:true,signal})
    }
  }
  document.addEventListener('pointerover',side,{passive:true,signal})
  document.addEventListener('pointerout',side,{passive:true,signal})
  const bubble=document.createElement('output')
  bubble.className='nk-track-value'
  bubble.setAttribute('aria-hidden','true')
  if('showPopover' in bubble)bubble.setAttribute('popover','manual')
  let track:HTMLInputElement|undefined,sliderFrame=0
  function hideBubble(){
    cancelAnimationFrame(sliderFrame)
    sliderFrame=0
    stopEffect(bubble)
    bubble.remove()
    track=undefined
  }
  function stop(){
    hideBubble()
    reset()
    for(const [el,id] of fading){clearTimeout(id);el.style.removeProperty('--nk-spot')}
    fading.clear()
  }
  function showValue(field:EventTarget|null){
    if(!(field instanceof HTMLInputElement)||!field.matches(fields)||field.disabled)return
    const range=Number(field.max||100)-Number(field.min)
    const p=range>0?(field.valueAsNumber-Number(field.min))/range:0
    if(field!==track||!track.isConnected)return
    const b=field.getBoundingClientRect()
    if(!b.width||b.bottom<0||b.top>innerHeight)return hideBubble()
    if(bubble.value!==field.value)bubble.value=field.value
    bubble.style.left=Math.max(26,Math.min(innerWidth-26,b.x+9+p*(b.width-18)))+'px'
    bubble.style.top=(b.top>38?b.top-32:b.bottom+4)+'px'
    if(!bubble.isConnected){
      (field.closest('dialog')||document.body).append(bubble)
      bubble.showPopover?.()
      effect(bubble,'hover',[{scale:'.78',translate:'0 4px',opacity:0},{}],150,springOpen)
    }
  }
  document.addEventListener('pointerdown',e=>{
    hideBubble()
    if(e.target instanceof HTMLInputElement&&e.target.matches(fields)&&!e.target.disabled){
      track=e.target;showValue(track)
    }
  },{signal,capture:true})
  document.addEventListener('input',e=>showValue(e.target),{signal,capture:true})
  document.addEventListener('close',e=>{
    if(track&&e.target instanceof HTMLDialogElement&&e.target.contains(track))hideBubble()
  },{signal,capture:true})
  document.addEventListener('scroll',()=>{
    // A range can scroll its own form on focus or when text size changes.
    if(track&&!sliderFrame)sliderFrame=requestAnimationFrame(()=>{
      sliderFrame=0
      if(track?.isConnected)showValue(track)
      else if(track)hideBubble()
    })
    if(owner)reset()
  },{signal,capture:true,passive:true})
  window.addEventListener('pointerup',()=>{
    if(!track)return
    track=undefined
    effect(bubble,'hover',[{},{opacity:0,scale:'.84',translate:'0 3px'}],110,springClose,hideBubble)
  },{signal})
  for(const name of ['pointercancel','blur','nk:motion','nk:room-motion','nk:performance','pagehide','hashchange','resize'])
    window.addEventListener(name,stop,{signal})
  document.addEventListener('visibilitychange',stop,{signal})
  signal.addEventListener('abort',stop,{once:true})
}