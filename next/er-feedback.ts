import {duration} from './er-motion'

// Native caret, composition, commit and cancel stay with the editor.
export function bindErFeedback(signal:AbortSignal){
  let active:Animation|undefined
  let cursor=NaN
  const stop=()=>{active?.cancel();active=undefined}
  document.addEventListener('pointerdown',e=>{cursor=e.clientX;stop()},{capture:true,signal})
  document.addEventListener('focusin',e=>{
    const el=e.target
    if(!(el instanceof HTMLElement)||!el.matches('#erWorld [contenteditable=true]'))return
    const ms=duration('nodes',170)
    if(!ms)return
    const r=el.getBoundingClientRect()
    const anchor=cursor>=r.left&&cursor<=r.right?(cursor-r.left)/r.width*100:50
    stop()
    const origin=anchor+'% 50%'
    active=el.animate([{transform:'scaleX(0)',transformOrigin:origin},{transform:'scaleX(1)',transformOrigin:origin}],
      {pseudoElement:'::after',duration:ms,easing:'ease-out'})
    window.nkMotion?.track(active)
  },{signal})
  document.addEventListener('focusout',stop,{signal})
  for(const name of ['nk:room-motion','nk:motion','pagehide'])window.addEventListener(name,stop,{signal})
  signal.addEventListener('abort',stop,{once:true})
}
