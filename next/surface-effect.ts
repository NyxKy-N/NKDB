import type {Category} from './motion-api'

const quiet=typeof matchMedia==='undefined'?{matches:true}:matchMedia('(prefers-reduced-motion:reduce),(forced-colors:active)')
export function allows(kind:Category){
  return !document.hidden&&!document.documentElement.matches('[data-room-static="1"],[data-nk-economy],[data-nk-motion=reduced]')&&
    !quiet.matches&&!!window.nkMotion?.enabled(kind)
}

// Keep only the current animation for each surface. A cancelled exit must
// settle on policy changes, but never remove a surface that just reopened.
const active=new WeakMap<Element,Animation>()
export function stopEffect(el:Element){
  const a=active.get(el)
  active.delete(el)
  a?.cancel()
}
export function effect(el:Element,kind:Category,frames:Keyframe[],time:number,easing:string,done?:()=>void){
  const previous=active.get(el)
  if(previous?.playState==='running'&&frames.length>1){
    const first={...frames[0]},computed=getComputedStyle(el)
    for(const key of ['opacity','transform','scale','translate','rotate','clipPath']){
      if(frames.some(frame=>key in frame)){
        const value=computed[key as keyof CSSStyleDeclaration]
        if(typeof value==='string'&&value)first[key]=value
      }
    }
    frames=[first,...frames.slice(1)]
  }
  stopEffect(el)
  const m=window.nkMotion
  if(!m||!el.isConnected||!allows(kind)){done?.();return}
  const a=m.track(el.animate(frames,{duration:m.ms(time),easing}))
  active.set(el,a)
  const finish=()=>{if(active.get(el)===a){active.delete(el);done?.()}}
  a.finished.then(finish,finish)
  return a
}
