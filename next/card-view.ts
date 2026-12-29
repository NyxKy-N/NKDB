import {cameraFraction} from './motion-geometry'
type Camera={x:number,y:number,s:number}

// Only fit legacy drafts without a usable camera. A delayed fit after restore
// otherwise becomes a new draft write when the editor closes.
export function savedCamera(view:Partial<Camera>|null|undefined,maxScale:number,minScale=.25):Camera|undefined{
  if(!view)return
  const {x,y,s}=view
  if(typeof x!=='number'||typeof y!=='number'||typeof s!=='number'||
     !Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(s)||s<=0)return
  return {x,y,s:Math.min(maxScale,Math.max(minScale,s))}
}

// Use the current view on every call because draft restore and peer follow replace it.
export function cardView(world:HTMLElement,label:HTMLElement|null,read:()=>Camera,
    maxScale:number,redraw:()=>void,signal:AbortSignal,large:()=>boolean){
  world.style.transformOrigin='0 0'
  let shown={...read()},finish:((settle?:boolean)=>void)|undefined
  function paint({x,y,s}:Camera){
    shown={x,y,s}
    world.style.transform='translate('+x+'px, '+y+'px) scale('+s+')'
    const text=Math.round(s*100)+'%'
    if(label&&label.textContent!==text)label.textContent=text
    redraw()
  }
  // Retarget a wheel burst from the last rendered frame, keeping the cumulative
  // zoom destination in the model. A drag adopts the current visible camera.
  const retarget=()=>{finish?.(false);finish=undefined}
  const settle=()=>{finish?.();finish=undefined}
  function freeze(){
    if(!finish)return
    retarget()
    Object.assign(read(),shown)
  }
  world.parentElement!.addEventListener('pointerdown',freeze,{capture:true,signal})

  signal.addEventListener('abort',settle,{once:true})
  function applyView(time=0){
    const from=shown,to={...read()},m=window.nkMotion
    retarget()
    if(!time||!m?.enabled('camera')||large()){paint(to);return}
    finish=m.tween('camera',time,phase=>{
      const t=cameraFraction(from.s,to.s,phase)
      paint(t===1?to:{x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t,s:from.s+(to.s-from.s)*t})
    })
  }
  function zoomAt(cx:number,cy:number,factor:number,stepped=true){
    const v=read()
    const s=Math.min(maxScale,Math.max(.25,v.s*factor))
    if(!Number.isFinite(s)||v.s<=0)return
    if(s===v.s)return
    // Keep the point under the pointer fixed even when it moves between
    // notches. Accumulate scale against the goal, geometry against the frame.
    const ratio=s/shown.s
    v.x=cx-(cx-shown.x)*ratio
    v.y=cy-(cy-shown.y)*ratio
    v.s=s
    applyView(stepped?96:48)
  }
  return {applyView,zoomAt,visible:()=>shown}
}
