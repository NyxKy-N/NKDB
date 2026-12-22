import {allows} from './surface-effect'
import {approach} from './scrub'
import type {Category} from './motion-api'
import type {View} from './er-types'

// A stage has one camera and one existing Canvas redraw loop. Keep animation
// state out of the model, undo stack, exported geometry and network payloads.
export function duration(kind:Category,ms:number){
  const motion=window.nkMotion
  if(!motion||((kind==='nodes'||kind==='edges')&&!allows(kind))||document.documentElement.dataset.roomStatic||document.hidden||!motion.enabled(kind))return 0
  return motion.ms(ms)
}
export function camera(host:HTMLElement,signal:AbortSignal,current:()=>View,paint:(intermediate?:boolean)=>void,large:()=>boolean){
  let frame=0,goal:View|undefined,wheel=false
  const stop=()=>{
    if(frame)cancelAnimationFrame(frame)
    frame=0
    goal=undefined
  }
  function to(target:View,time=320){
    stop()
    const from={...current()}
    const durationMs=large()?0:duration('camera',time)
    function commit(){
      Object.assign(current(),target)
      paint()
    }
    if(!durationMs||Math.abs(from.x-target.x)+Math.abs(from.y-target.y)+500*Math.abs(from.s-target.s)<2){
      commit()
      return
    }
    goal=target
    wheel=time===96
    const start=performance.now()
    const step=(now:number)=>{
      frame=0
      if(signal.aborted||goal!==target)return
      const t=Math.max(0,(now-start)/durationMs)
      if(t>=1||!duration('camera',time)||large()){
        goal=undefined
        commit()
        return
      }
      const remaining=1-approach(t)
      // Interpolating all three components with the same factor preserves
      // the wheel's world-space anchor throughout the zoom.
      const view=current()
      view.x=target.x+(from.x-target.x)*remaining
      view.y=target.y+(from.y-target.y)*remaining
      view.s=target.s+(from.s-target.s)*remaining
      paint(true)
      frame=requestAnimationFrame(step)
    }
    frame=requestAnimationFrame(step)
  }
  host.addEventListener('pointerdown',stop,{capture:true,signal})
  const settle=()=>{
    if(!goal)return
    Object.assign(current(),goal)
    stop()
    paint()
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)settle()},{signal})
  window.addEventListener('nk:room-motion',()=>{
    if(document.documentElement.dataset.roomStatic==='1')settle()
  },{signal})
  signal.addEventListener('abort',stop,{once:true})
  return {stop,to,snapshot:()=>goal??current(),targetScale:()=>wheel&&goal?goal.s:current().s}
}

// A small transient pulse is represented only by Canvas geometry. It has no
// model or DOM references and is deliberately absent from the hit index.
type Box={x:number,y:number,w:number,h:number,rel:boolean}
export function outline(c:CanvasRenderingContext2D,b:Box,inset:number,r:number){
  const {x:a,y:b0,w,h}=b
  c.beginPath()
  if(b.rel){
    c.moveTo(a+w/2,b0+6);c.lineTo(a+w*154/160,b0+h/2)
    c.lineTo(a+w/2,b0+h-6);c.lineTo(a+w*6/160,b0+h/2);c.closePath()
  }else c.roundRect(a+inset,b0+inset,w-2*inset,h-2*inset,r)
}

// Match Canvas roundRect's top tangent and the diamond's top vertex.
function inkTip(b:Box,r:number,u:number){
  const {x,y,w,h}=b
  if(b.rel){
    const dx=w*74/160,dy=h/2-6,length=4*Math.hypot(dx,dy)
    const q=Math.min(3,Math.floor(u*4)),f=u*4-q
    return {length,x:x+w/2+dx*[f,1-f,-f,f-1][q],y:y+6+dy*[f,1+f,2-f,1-f][q]}
  }
  r=Math.max(0,Math.min(w/2,h/2,r))
  const a=w-2*r,d=h-2*r,arc=r*Math.PI/2,length=2*(a+d)+4*arc
  let left=u*length
  for(let i=0;i<4;i++){
    const run=i%2?d:a
    if(left<=run)return {length,x:x+[r+left,w,w-r-left,0][i],y:y+[0,r+left,h,h-r-left][i]}
    left-=run
    if(left<=arc&&r){
      const theta=(i-1)*Math.PI/2+left/r
      return {length,x:x+(i<2?w-r:r)+r*Math.cos(theta),y:y+(i===0||i===3?r:h-r)+r*Math.sin(theta)}
    }
    left-=arc
  }
  return {length,x:x+r,y}
}

export function nodeFeedback(){
  type Rect=Box&{r:number,color:string}
  type Pulse=Rect&{start:number,remove:boolean,created?:boolean}
  const entering=new Set<string>()
  const stamps=new Map<string,Rect>()
  const pulses=new Map<string,Pulse>()
  let lastIds:Set<string>|undefined,selected:string|undefined
  function reset(){
    lastIds=undefined
    selected=undefined
    entering.clear()
    stamps.clear()
    pulses.clear()
  }
  function update(ids:string[]){
    if(ids.length>160||!duration('nodes',160))return reset()
    const next=new Set(ids)
    const start=performance.now()
    entering.clear()
    if(lastIds){
      for(const [id,b] of stamps){
        if(next.has(id))continue
        if(pulses.size<20)pulses.set(id,{...b,start,remove:true})
        stamps.delete(id)
      }
      for(const id of next)if(!lastIds.has(id)){pulses.delete(id);entering.add(id)}
    }
    lastIds=next
  }
  function mark(id:string,b:Box,r:number,color:string,chosen:boolean){
    if(!lastIds)return
    const {x,y,w,h,rel}=b
    const stamp={x,y,w,h,rel,r,color}
    const created=entering.delete(id)
    if((created||chosen&&selected!==id)&&pulses.size<20)
      pulses.set(id,{...stamp,start:performance.now(),remove:false,created})
    if(chosen)selected=id
    else if(selected===id){
      selected=undefined
      pulses.delete(id)
    }
    stamps.set(id,stamp)
  }
  function paint(c:CanvasRenderingContext2D,now:number,scale:number){
    if(!pulses.size)return false
    const ms=duration('nodes',220)
    if(!ms){reset();return false}
    for(const [id,p] of pulses){
      const t=Math.max(0,(now-p.start)/(ms*(p.remove ? .75 : p.created ? 1 : 150/220)))
      const b=p.remove?p:stamps.get(id)
      if(!b||t>=1){pulses.delete(id);continue}
      c.save()
      if(p.created||p.remove){
        const u=p.remove?1-t*t:1-(1-t)**3
        const tip=inkTip(b,b.r,u)
        c.globalAlpha=Math.min(.94,(1-t)*(p.remove?1.4:4))
        c.lineCap='round';c.lineWidth=2.3/scale
        c.strokeStyle=c.fillStyle=b.color
        c.setLineDash([tip.length*u,tip.length+1])
        outline(c,b,0,b.r)
        c.stroke()
        c.beginPath();c.arc(tip.x,tip.y,2.6/scale,0,Math.PI*2);c.fill()
        c.restore()
        continue
      }
      c.globalAlpha=(1-t)*.65
      c.lineWidth=(p.remove?2:3)/scale
      c.strokeStyle=b.color
      const factor=1-.055*(1-t)**3
      {
        const edge=b.rel?Math.hypot((b.h-12)/2,b.w*74/160):(b.w+b.h)/2
        const part=edge*(1-(1-t)**3)
        c.setLineDash([part,Math.max(0,edge-part)])
        c.lineDashOffset=part/2
      }
      const cx=b.x+b.w/2,cy=b.y+b.h/2
      c.translate(cx,cy);c.scale(factor,factor);c.translate(-cx,-cy)
      outline(c,b,0,b.r)
      c.stroke()
      c.restore()
    }
    return !!pulses.size
  }
  return {update,mark,paint,reset,interrupt(){pulses.clear();entering.clear()}}
}
