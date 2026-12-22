type Camera={x:number,y:number,s:number}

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
  world.parentElement!.addEventListener('wheel',retarget,{passive:true,capture:true,signal})
  signal.addEventListener('abort',settle,{once:true})
  function applyView(time=0){
    const from=shown,to={...read()},m=window.nkMotion
    retarget()
    if(!time||!m?.enabled('camera')||large()){paint(to);return}
    finish=m.tween('camera',time,t=>paint({x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t,s:from.s+(to.s-from.s)*t}))
  }
  function zoomAt(cx:number,cy:number,factor:number){
    const v=read()
    const s=Math.min(maxScale,Math.max(.25,v.s*factor))
    if(!Number.isFinite(s)||v.s<=0)return
    if(s===v.s){if(shown.s!==s)applyView(158);return}
    const ratio=s/v.s
    v.x=cx-(cx-v.x)*ratio
    v.y=cy-(cy-v.y)*ratio
    v.s=s
    applyView(158)
  }
  return {applyView,zoomAt,visible:()=>shown}
}
