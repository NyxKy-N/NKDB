import {animatePanel,menuContentPose,menuMask,menuTiming,panelFrames} from './container-motion'
import {verticalEdges} from './scroll-edges'

type Point={clientX:number,clientY:number}
type Edge={x:number,top:number,bottom:number}

// Interpolate the two rays from the last point on the trigger to the
// near corners. Mirror automatically for menus that open on the left.
export function towardMenu(from:Point,previous:Point,now:Point,edge:Edge){
  const dx=edge.x-from.clientX
  if(!dx||(now.clientX-previous.clientX)*Math.sign(dx)<-1)return false
  const fraction=(now.clientX-from.clientX)/dx
  const y=now.clientY-from.clientY
  return fraction>0&&fraction<=1.05&&y>=(edge.top-from.clientY)*fraction-6&&y<=(edge.bottom-from.clientY)*fraction+6
}

export function exportCascade(panel:HTMLElement,trigger:HTMLButtonElement,items:HTMLButtonElement[],
  signal:AbortSignal,motion:()=>boolean,highlight:(row?:HTMLElement)=>void,inline:()=>void){
  const pane=document.createElement('div')
  pane.className='nk-cascade nk-fly'
  pane.popover='manual'
  pane.id='nk-file-exports'
  pane.role='group'
  pane.ariaLabel=trigger.textContent
  const slots=items.map(item=>({item,after:item.nextSibling}))
  const mark=document.createElement('i')
  mark.className='nk-glide'
  mark.ariaHidden='true'
  let flight:Animation|undefined,foldedClip='',fullClip=''
  let active=false,hover=false,left=false,timer=0
  let origin:Point|undefined,previous:Point|undefined,edge:Edge|undefined
  const expanded=()=>trigger.getAttribute('aria-expanded')==='true'
  function place(){
    if(!('showPopover' in pane)||!matchMedia('(hover:hover) and (pointer:fine)').matches)return
    const parent=panel.getBoundingClientRect(),row=trigger.getBoundingClientRect()
    const vp=window.visualViewport,x=vp?.offsetLeft||0,y=vp?.offsetTop||0
    const right=x+(vp?.width||innerWidth),bottom=y+(vp?.height||innerHeight)
    const w=Math.min(306,Math.max(202,...items.map(b=>42+8*(b.textContent?.length||0))))
    // The flyout meets the trigger inside the parent's outer padding.
    // Mirror the same overlap at the left edge, retaining an 8px viewport inset.
    const overlap=13
    const flip=parent.right-overlap+w>right-8
    if(flip&&parent.left+overlap-w<x+8||row.bottom<parent.top||row.top>parent.bottom)return
    return {flip,x:flip?parent.left+overlap-w:parent.right-overlap,y,bottom,w,top:row.top-6,row}
  }
  function position(r:NonNullable<ReturnType<typeof place>>){
    left=r.flip
    trigger.dataset.side=left?'left':'right'
    const x=Math.round(r.x)
    pane.style.setProperty('--sw',r.w+'px')
    pane.style.setProperty('--sx',x+'px')
    pane.style.setProperty('--sh',Math.max(36,r.bottom-r.y-16)+'px')
    const h=pane.offsetHeight
    const top=Math.max(r.y+8,Math.min(r.top,r.bottom-h-8))
    pane.style.setProperty('--sy',Math.round(top)+'px')
    const center=Math.max(0,Math.min(h,r.row.top+r.row.height/2-top))
    pane.style.transformOrigin=(left?'right ':'left ')+center+'px'
    const mask=menuMask(pane)
    const inset=Math.max(0,r.w-13)+'px'
    const above=Math.max(0,center-r.row.height/2)+'px'
    const below=Math.max(0,h-center-r.row.height/2)+'px'
    foldedClip=mask([above,left?'0px':inset,below,left?inset:'0px'].join(' '))
    fullClip=mask('0px')
    edge={x:left?x+r.w:x,top:top-10,bottom:top+h+10}
  }
  function restore(){
    for(let i=slots.length-1;i>=0;i--){
      const {item,after}=slots[i]
      if(item.parentNode!==pane)continue
      item.hidden=true
      panel.insertBefore(item,after?.parentNode===panel?after:null)
    }
    pane.remove()
    trigger.removeAttribute('aria-controls')
    delete trigger.dataset.side
  }
  function stop(){
    flight?.cancel()
    flight=undefined
  }
  function reveal(closing=false){
    const folded={opacity:0,clipPath:foldedClip}
    const visible={opacity:1,clipPath:fullClip}
    const from=flight?menuContentPose(pane):closing?visible:folded
    stop()
    const timing=menuTiming(pane.offsetHeight,closing)
    const a=window.nkMotion!.track(animatePanel(pane,panelFrames(from,closing?folded:visible,closing),timing))
    a.id=closing?'nk-export-exit':'nk-export-flight'
    flight=a
    const done=()=>{
      if(flight!==a)return
      flight=undefined
      if(closing)restore()
    }
    a.finished.then(done,done)
  }
  function close(focus=false,instant=false){
    clear()
    if(!active){if(instant&&flight){stop();restore()}return}
    active=false;hover=false;origin=previous=edge=undefined
    trigger.setAttribute('aria-expanded','false')
    if(focus||pane.contains(document.activeElement))trigger.focus({preventScroll:true})
    pane.inert=true
    mark.remove()
    highlight(focus?trigger:undefined)
    if(!instant&&motion())reveal(true)
    else {stop();restore()}
  }
  function show(byHover:boolean){
    clear()
    const r=place()
    if(!r){
      if(!byHover){stop();restore();inline()}
      return
    }
    if(!active){
      active=true;hover=byHover
      trigger.setAttribute('aria-expanded','true')
      trigger.setAttribute('aria-controls',pane.id)
      if(!pane.isConnected)trigger.after(pane)
      for(const item of items)if(item.parentNode!==pane){pane.append(item);item.hidden=false}
      pane.inert=false
      if(!pane.matches(':popover-open'))pane.showPopover()
      position(r)
      highlight(trigger)
      if(motion())reveal()
      else stop()
    }
    if(!byHover){hover=false;items.find(b=>!b.disabled)?.focus({preventScroll:true})}
  }
  trigger.onclick=()=>{
    if(active&&!hover)close(true)
    else if(!active&&expanded())inline()
    else show(false)
  }
  trigger.addEventListener('pointerenter',e=>{
    if(e.pointerType!=='mouse'||e.buttons||expanded())return
    show(true)
    if(active)origin=previous=e
  },{signal})
  document.addEventListener('pointermove',e=>{
    if(!active||e.pointerType!=='mouse'||!(e.target instanceof Element))return
    if(trigger.contains(e.target)){clear();origin=previous=e;return}
    if(pane.contains(e.target)){clear();origin=previous=undefined;return}
    if(!hover)return
    const aiming=origin&&previous&&edge&&towardMenu(origin,previous,e,edge)
    previous=e
    if(!aiming&&panel.contains(e.target)){
      close();highlight(e.target.closest<HTMLElement>('button:enabled')||undefined)
    }else if(!timer){
      timer=window.setTimeout(()=>close(),aiming?320:130)
    }
  },{signal,passive:true})
  function clear(){clearTimeout(timer);timer=0}
  for(const node of [pane,trigger])node.addEventListener('pointerenter',clear,{signal})
  pane.addEventListener('pointerleave',e=>{
    if(active&&hover&&e.pointerType==='mouse'){clear();timer=window.setTimeout(()=>close(),180)}
  },{signal})
  panel.addEventListener('focusin',e=>{
    if(active&&e.target instanceof Node&&!pane.contains(e.target)&&e.target!==trigger)close()
  },{signal})
  panel.addEventListener('scroll',()=>{if(active)close(false,true)},{signal,passive:true})
  document.addEventListener('pointercancel',()=>close(),{signal})
  signal.addEventListener('abort',()=>{clear();stop();restore()},{once:true})
  verticalEdges(pane,signal)
  return {
    pane,mark,active:()=>active,close,show,
    sync(){if(active){const r=place();if(r)position(r);else close(true,true)}}
  }
}
