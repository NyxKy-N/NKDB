import {duration} from './er-motion'
import type {RouteSegment,ScenePath} from './edges'
type Point={x:number,y:number}
type Stem={p1:Point,p2:Point,attr:Point&{w:number,h:number}}
type Stroke={d:string,attr?:Stem['attr'],role?:ScenePath['role']}
type Pulse=Stroke&{start:number,remove:boolean,path:Path2D,probe?:SVGPathElement,length:number,tip:(u:number)=>Point}

// Short-lived accent pass on the existing node canvas. Underlying geometry
// remains authoritative and hittable even when a gesture interrupts a pulse.
export function connectionFeedback(host:HTMLElement){
  let last:Map<string,Stroke>|undefined
  const pulses=new Map<string,Pulse>()
  const theme=getComputedStyle(host)
  const pool:SVGPathElement[]=[]
  let ink=''
  function release(id:string){
    const pulse=pulses.get(id)
    if(pulse?.probe)pool.push(pulse.probe)
    pulses.delete(id)
  }
  function interrupt(){for(const id of pulses.keys())release(id)}
  function reset(){last=undefined;interrupt()}
  function update(stems:Record<string,Stem>,routes:RouteSegment[],paths:ScenePath[]){
    if(routes.length+paths.length>180||!duration('edges',220))return reset()
    const next=new Map<string,Stroke>()
    const line=({p1:a,p2:b}:{p1:Point,p2:Point})=>'M'+a.x+','+a.y+' L'+b.x+','+b.y
    for(const id in stems){
      if(next.size>=220)return reset()
      const s=stems[id]
      next.set('a'+id,{d:line(s),attr:{x:s.attr.x,y:s.attr.y,w:s.attr.w,h:s.attr.h}})
    }
    for(const route of routes){
      const key='r'+route.field.id
      const old=next.get(key)
      if(old)old.d+=' '+line(route)
      else next.set(key,{d:line(route)})
    }
    const seen=new Map<string,number>()
    for(const p of paths){
      if(p.role==='cross'||p.role==='dot')continue
      const group=p.role+':'+(p.from?.length??0)+':'+(p.from||'')+':'+(p.to||'')
      const count=seen.get(group)||0
      seen.set(group,count+1)
      next.set(group+':'+count,{d:p.d,role:p.role})
    }
    const before=last
    last=next
    if(!before||Math.abs(next.size-before.size)>12){interrupt();return}
    const start=performance.now()
    const add=(id:string,v:Stroke,remove:boolean)=>{
      if(pulses.size>=12)return
      release(id)
      let probe:SVGPathElement|undefined,length=0,tip:(u:number)=>Point
      if(/[CQASHTV]/i.test(v.d)){
        const curve=probe=pool.pop()??document.createElementNS('http://www.w3.org/2000/svg','path')
        curve.setAttribute('d',v.d)
        length=curve.getTotalLength()
        tip=u=>curve.getPointAtLength(length*u)
      }else{
        // Straight segments, including multi-leg routes and closed ISA outlines.
        const commands=v.role==='triangle'?v.d.trim().replace(/\s+(?=[-+\d.])/g,' L'):v.d
        const legs:{x:number,y:number,dx:number,dy:number,start:number,len:number}[]=[]
        let x=0,y=0,mx=0,my=0
        for(const m of commands.matchAll(/([MLZ])\s*([-+\d.eE]+)?[,\s]*([-+\d.eE]+)?/g)){
          if(m[1]==='M'){mx=x=Number(m[2]);my=y=Number(m[3]);continue}
          const dx=(m[1]==='Z'?mx:Number(m[2]))-x,dy=(m[1]==='Z'?my:Number(m[3]))-y
          const len=Math.hypot(dx,dy)
          if(len)legs.push({x,y,dx,dy,start:length,len})
          x+=dx;y+=dy;length+=len
        }
        tip=u=>{
          const at=length*u,b=legs.find(l=>l.start+l.len>=at)??legs[legs.length-1]
          const f=(at-b.start)/b.len
          return {x:b.x+b.dx*f,y:b.y+b.dy*f}
        }
      }
      if(!length||!Number.isFinite(length)){if(probe)pool.push(probe);return}
      if(!pulses.size)ink=theme.getPropertyValue('--accent').trim()
      pulses.set(id,{...v,remove,start,length,probe,tip,path:new Path2D(v.d)})
    }
    for(const [id,v] of before)if(!next.has(id))add(id,v,true)
    for(const [id,v] of next){
      if(!before.has(id))add(id,v,false)
      else if(v.d!==before.get(id)?.d)release(id)
    }
  }
  function paint(c:CanvasRenderingContext2D,s:number){
    if(!pulses.size)return false
    const ms=duration('edges',226)
    if(!ms){reset();return false}
    const now=performance.now()
    c.save()
    c.strokeStyle=ink;c.fillStyle=ink;c.lineCap='round';c.lineWidth=2/s
    for(const [id,v] of pulses){
      const t=(now-v.start)/(ms*(v.role==='triangle'?(v.remove?165:220)/226:v.role==='keychain'?240/226:1))
      if(t>=1){release(id);continue}
      // Share Anime's curve, not a timer per edge. getPointAtLength and
      // the piecewise distance table consume the same normalised distance.
      const progress=window.nkMotion!.edgeProgress(Math.max(0,t))
      const u=v.remove?1-progress:progress
      c.globalAlpha=Math.min(.85,(1-t)*4)
      c.setLineDash([v.length*u,v.length+1]);c.stroke(v.path);c.setLineDash([])
      const point=v.tip(u)
      c.beginPath();c.arc(point.x,point.y,2.6/s,0,Math.PI*2);c.fill()
      if(v.attr){
        const {x,y,w,h}=v.attr
        c.beginPath();c.ellipse(x,y,(w/2+2/s)*u,(h/2+2/s)*u,0,0,Math.PI*2);c.stroke()
      }
    }
    c.restore()
    return !!pulses.size
  }
  return {update,paint,reset,interrupt}
}
