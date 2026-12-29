// Presence is disposable UI. Never feed an interpolated point back into
// a camera gesture, a document, or the cursor wire payload.
export type Timing = {receivedAt?:number, rtt?:number}
type Trail = {last:number, timer:number, fade?:Animation}
const trails = new WeakMap<HTMLElement,Trail>()
export function forgetCursor(el:HTMLElement) {
  const prior=trails.get(el)
  if(prior){
    clearTimeout(prior.timer)
    prior.fade?.cancel()
    trails.delete(el)
  }
  el.remove()
}
export function moveCursor(el:HTMLElement,transform:string,p:Timing,expire:()=>void) {
  const now=p.receivedAt??performance.now()
  const prior=trails.get(el)
  const gap=prior ? now-prior.last : 0
  if(prior){
    clearTimeout(prior.timer)
    prior.fade?.cancel()
  }
  // Re-target from the current compositor transform. After a stall, jump
  // straight to the fresh sample rather than traversing a stale trajectory.
  const allowed=window.nkMotion?.enabled('cursor') && !document.hidden
  const ms=allowed && gap>0 && gap<240
    ? window.nkMotion!.ms(Math.min(94,Math.max(28,gap*.8+Math.min(p.rtt??0,300)*.12)))
    : 0
  const transition=ms ? 'transform '+Math.round(ms)+'ms linear' : 'none'
  if(el.style.transition!==transition)el.style.transition=transition
  el.style.transform=transform
  const state:Trail={last:now,timer:0}
  const discard=()=>{if(trails.get(el)===state)expire()}
  state.timer=window.setTimeout(()=>{
    if(allowed && window.nkMotion?.enabled('cursor') && !document.hidden && el.isConnected){
      state.fade=window.nkMotion.track(el.animate([{opacity:1},{opacity:.44}],{duration:window.nkMotion.ms(220),fill:'forwards'}))
    }
    state.timer=window.setTimeout(discard,2050)
  },1450)
  trails.set(el,state)
}
