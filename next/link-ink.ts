import {allows} from './surface-effect'

type Point={x:number,y:number}
type Box=Point&{w:number,h:number}
type Camera=Point&{s:number}

// Intersect the ray with the true edge, including the inset relation diamond.
function port(b:Box,to:Point,diamond=false){
  const x=b.x+b.w/2,y=b.y+b.h/2,dx=to.x-x,dy=to.y-y
  const divisor=diamond?Math.abs(dx)/(b.w*74/160)+Math.abs(dy)/(b.h/2-6):
    Math.max(Math.abs(dx)*2/b.w,Math.abs(dy)*2/b.h)
  return divisor?{x:x+dx/divisor,y:y+dy/divisor}:{x,y}
}

// A temporary screen-space layer. Endpoint resolution happens on input only,
// so ticking the dash offset never queries DOM layout or scans a model.
export function linkInk(host:HTMLElement,signal:AbortSignal){
  const layer=document.createElement('canvas')
  layer.className='nk-link-ink'
  layer.ariaHidden='true'
  layer.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:9;width:100%;height:100%'
  let frame=0,paint:((time:number)=>void)|undefined
  function tick(time:number){
    frame=0
    if(!paint||!layer.isConnected||document.hidden)return clear()
    const animate=allows('edges')
    paint(animate?time*window.nkMotion!.read().speed:0)
    if(animate)frame=requestAnimationFrame(tick)
  }
  function clear(){
    cancelAnimationFrame(frame);frame=0;paint=undefined
    if(layer.isConnected){layer.remove();layer.width=layer.height=0}
  }
  function schedule(){if(!frame&&paint)frame=requestAnimationFrame(tick)}
  for(const name of ['pointerleave','pointercancel','wheel','contextmenu'])host.addEventListener(name,clear,{signal})
  for(const name of ['pagehide','hashchange','blur','resize'])window.addEventListener(name,clear,{signal})
  for(const name of ['nk:motion','nk:room-motion','nk:performance'])window.addEventListener(name,schedule,{signal})
  document.addEventListener('visibilitychange',clear,{signal})
  signal.addEventListener('abort',clear,{once:true})
  function draw(view:Camera,source:Box,pointer:Point,target?:Box,diamond=false){
    if(!layer.isConnected)host.append(layer)
    const w=host.clientWidth,h=host.clientHeight
    if(!w||!h)return clear()
    const ratio=Math.min(2,devicePixelRatio,4096/w,4096/h)
    const width=Math.ceil(w*ratio),height=Math.ceil(h*ratio)
    if(layer.width!==width)layer.width=width
    if(layer.height!==height)layer.height=height
    const c=layer.getContext('2d')
    if(!c)return clear()
    const world=(p:Point)=>({x:view.x+p.x*view.s,y:view.y+p.y*view.s})
    const center=(b:Box)=>({x:b.x+b.w/2,y:b.y+b.h/2})
    const a=world(port(source,target?center(target):pointer,diamond))
    const b=world(target?port(target,center(source)):pointer)
    const dx=b.x-a.x,dy=b.y-a.y
    const k=Math.min(.09,42/Math.max(1,Math.hypot(dx,dy)))
    const ink=getComputedStyle(host).getPropertyValue('--accent').trim()
    paint=time=>{
      c.setTransform(ratio,0,0,ratio,0,0);c.clearRect(0,0,w,h)
      c.strokeStyle=c.fillStyle=ink;c.lineWidth=target?2:1.6;c.lineCap='round'
      c.globalAlpha=target ? .94 : .62
      c.setLineDash([6,5]);c.lineDashOffset=-time*.033
      c.beginPath();c.moveTo(a.x,a.y)
      c.quadraticCurveTo(a.x+dx/2-dy*k,a.y+dy/2+dx*k,b.x,b.y);c.stroke()
      c.setLineDash([]);c.beginPath();c.arc(b.x,b.y,target?4:2.5,0,Math.PI*2);c.fill()
      if(target){c.globalAlpha=.4;c.beginPath();c.arc(b.x,b.y,8,0,Math.PI*2);c.stroke()}
    }
    schedule()
  }
  return {draw,clear}
}
