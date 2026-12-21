type Camera={x:number,y:number,s:number}

// Use the current view on every call because draft restore and peer follow replace it.
export function cardView(world:HTMLElement,label:HTMLElement|null,read:()=>Camera,
    maxScale:number,redraw:()=>void){
  world.style.transformOrigin='0 0'
  function applyView(){
    const {x,y,s}=read()
    const pose='translate('+x+'px, '+y+'px) scale('+s+')'
    if(world.style.transform!==pose)world.style.transform=pose
    const text=Math.round(s*100)+'%'
    if(label&&label.textContent!==text)label.textContent=text
    redraw()
  }
  function zoomAt(cx:number,cy:number,factor:number){
    const v=read()
    const s=Math.min(maxScale,Math.max(.25,v.s*factor))
    if(!Number.isFinite(s)||v.s<=0||s===v.s)return
    const ratio=s/v.s
    v.x=cx-(cx-v.x)*ratio
    v.y=cy-(cy-v.y)*ratio
    v.s=s
    applyView()
  }
  return {applyView,zoomAt}
}
