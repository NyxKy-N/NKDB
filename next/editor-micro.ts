import {menuClose,menuSpring,panelPose,panelFrames} from './container-motion'
import {menuMotion} from './file-menus'
import styles from './editor-micro.css?inline'
type Anchor=Element|DOMRect
type Surface={pane:HTMLElement,animations:Animation[],finish:()=>void}
// The motion and editor bundles must drain the same set on route abort.
declare global {interface Window{nkMenuFlights?:Map<HTMLElement,Surface>}}
const pending=window.nkMenuFlights??=new Map<HTMLElement,Surface>()
const canMove=()=>!!window.nkMotion?.enabled('hover')&&!document.documentElement.hasAttribute('data-room-static')
function settle(menu:HTMLElement,complete=false){
  const run=pending.get(menu)
  if(!run)return
  pending.delete(menu)
  for(const a of run.animations)a.cancel()
  run.pane.remove()
  delete menu.dataset.nkOrigin
  if(complete)run.finish()
}

// A single unscaled content tree stays in the destination layout. Only the
// empty glass silhouette travels from the real label bounds to the panel.
export function morphEditorMenu(menu:HTMLElement,anchor:Anchor|null,closing:boolean,finish=()=>{}){
  const previous=pending.get(menu)
  if(previous&&closing&&menu.dataset.nkOrigin==='close')return
  const interrupted=previous?.pane.getBoundingClientRect()
  const alpha=previous?getComputedStyle(previous.pane).opacity:'1'
  const current=new Map<Element,Keyframe>()
  if(previous)for(const child of menu.children){
    const css=getComputedStyle(child)
    current.set(child,{...panelPose(css),opacity:css.opacity,translate:css.translate})
  }
  settle(menu)
  if(!anchor||!menu.animate||!window.nkMotion||!menuMotion())return finish()
  const origin=anchor instanceof Element?anchor.getBoundingClientRect():anchor
  const box=menu.getBoundingClientRect()
  if(!origin.width||!box.width||!box.height)return finish()
  const pane=document.createElement('i')
  pane.className='nk-menu-body'
  pane.ariaHidden='true'
  const outline=(r:DOMRect)=>({
    translate:(r.x-box.x)+'px '+(r.y-box.y)+'px',
    transform:'scale('+r.width/box.width+','+r.height/box.height+')'
  })
  const start=outline(interrupted??(closing?box:origin))
  const target=outline(closing?origin:box)
  const duration=window.nkMotion.ms(closing?170:225)
  const ease=closing?menuClose:menuSpring
  const animations:Animation[]=[]
  menu.dataset.nkOrigin=closing?'close':'open'
  menu.prepend(pane)
  pending.set(menu,{pane,animations,finish})
  try{
    // Keep the pop and the travel on one piece of glass. The host never
    // fades or scales, so layout, backdrop sampling and hit areas stay put.
    const pop=!closing&&!interrupted&&menu.matches('.edge-menu,.node-menu')
    const body=pane.animate(closing?
      [{...start,opacity:alpha,easing:menuClose},{opacity:alpha,offset:.35,easing:'ease-out'},{...target,opacity:0}]:
      pop?[{...start,opacity:0,scale:'.82'},{opacity:1,scale:'1.035',offset:.62},{...target,opacity:1,scale:'1'}]:
      [{...start,opacity:alpha},{...target,opacity:1}],{duration,easing:closing?'linear':ease,fill:'both'})
    body.id='nk-editor-menu'
    animations.push(window.nkMotion.track(body))
    const dx=origin.x+origin.width/2-box.x-box.width/2,dy=origin.y+origin.height/2-box.y-box.height/2
    const unit=4/Math.max(1,Math.hypot(dx,dy))
    let index=0
    for(const child of menu.children){
      if(child===pane)continue
      const delay=closing||interrupted?0:duration*(.22+Math.min(index++,4)*.045)
      const faded={opacity:0,translate:(dx*unit)+'px '+(dy*unit)+'px'}
      animations.push(window.nkMotion.track(child.animate(closing?panelFrames(current.get(child)??{opacity:1},faded,true):panelFrames(current.get(child)??faded,{opacity:1,translate:'none'}),
        {duration:duration*(closing?.55:.56),delay,fill:'both',easing:'ease-out'})))
    }
    const done=()=>{if(pending.get(menu)?.pane===pane)settle(menu,true)}
    body.finished.then(done,done)
  }catch{settle(menu,true)}
}

export function editorFeedback(signal:AbortSignal){
  const sheet=document.createElement('style')
  sheet.textContent=styles
  document.head.append(sheet)
  let pulse:Animation|undefined
  let frame=0,zoom:HTMLElement|undefined,mirror:HTMLElement|undefined
  function resetZoom(){
    cancelAnimationFrame(frame)
    pulse?.cancel();pulse=undefined
    mirror?.remove()
    if(zoom)delete zoom.dataset.nkNumeric
    mirror=zoom=undefined
  }
  function stop(){
    resetZoom()
    for(const menu of pending.keys())settle(menu,true)
  }
  let width=innerWidth,height=innerHeight
  window.addEventListener('resize',event=>{
    if(!event.isTrusted||width===innerWidth&&height===innerHeight)return
    width=innerWidth;height=innerHeight
    stop()
  },{signal})
  for(const name of ['nk:room-motion','nk:motion','nk:performance','pagehide','hashchange','blur'])
    window.addEventListener(name,stop,{signal})
  document.addEventListener('visibilitychange',stop,{signal})
  signal.addEventListener('abort',()=>{stop();sheet.remove()},{once:true})
  // Roll only changed digits, and only on deliberate button presses.
  // Leave the native accessible select and the real zoom logic intact.
  document.addEventListener('wheel',()=>{if(zoom)resetZoom()},{capture:true,passive:true,signal})
  document.addEventListener('click',event=>{
    if(!(event.target instanceof Element))return
    const key=event.target.closest('.zoom-chip button[data-act]')
    const readout=key?.parentElement?.querySelector<HTMLElement>('.zval')
    resetZoom()
    if(readout)roll(readout)
  },{signal,capture:true})
  document.addEventListener('nk:zoom-pick',e=>{
    if(e.target instanceof HTMLElement){
      const box=e.target.closest<HTMLElement>('.zval')
      if(box){resetZoom();roll(box,(e as CustomEvent<number>).detail)}
    }
  },{signal})
  function roll(readout:HTMLElement,goal?:number){
    if(!canMove())return
    const select=readout.querySelector('select')
    if(!select||matchMedia('(forced-colors:active)').matches)return
    const value=()=>parseFloat(select.value)
    const before=value()
    zoom=readout
    frame=requestAnimationFrame(()=>{
      if(!canMove()||!readout.isConnected)return resetZoom()
      const current=goal??value(),delta=current-before
      if(!delta)return resetZoom()
      const overlay=document.createElement('span')
      const a=String(before),b=String(current)
      overlay.className='nk-roll-value'
      overlay.ariaHidden='true'
      overlay.dataset.dir=delta>0?'up':'down'
      for(let i=0;i<b.length;i++){
        const digit=document.createElement('span')
        digit.textContent=b[i]
        if(b[i]!==a[a.length-b.length+i])digit.className='nk-digit'
        overlay.append(digit)
      }
      overlay.append('%')
      const font=getComputedStyle(select)
      const height=Math.min(select.offsetHeight,parseFloat(font.lineHeight)||select.offsetHeight)
      Object.assign(overlay.style,{font:font.font,letterSpacing:font.letterSpacing,
        textAlign:font.textAlign,lineHeight:font.lineHeight,color:font.color,
        padding:font.padding,top:(select.offsetTop+(select.offsetHeight-height)/2)+'px',left:select.offsetLeft+'px',
        width:select.offsetWidth+'px',height:height+'px'})
      readout.dataset.nkNumeric=current===100?'home':'step'
      readout.append(overlay)
      pulse=window.nkMotion!.track(overlay.animate([{color:'var(--accent)'},{color:font.color}],{duration:window.nkMotion!.ms(240)}))
      mirror=overlay
      const done=()=>{if(mirror===overlay)resetZoom()}
      Promise.allSettled(overlay.getAnimations({subtree:true}).map(a=>a.finished)).then(done)
    })
  }
}
