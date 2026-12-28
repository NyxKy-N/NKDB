import {duration} from './er-motion'
import {axes,index,nearest,type Shape,type Index} from './snap-index'
// A guide session is local to one gesture. Never write presentation state into the model.
type P={x:number,y:number}
type Source=()=>Record<string,Shape>
type Request={moving?:Set<string>,field?:string,anchor?:P}
export type Snap=ReturnType<typeof guides>
export function guides(world:HTMLElement,view:()=>P&{s:number},config:Record<string,string|boolean>,geometry:Source,fields:(id:string)=>P[]){
  let token:object|undefined,targets:Index,center:P,width=0,height=0
  // The world may contain tens of thousands of markers. Appending and
  // removing guide elements there invalidates style for the entire model.
  // Keep a single viewport-sized, non-interactive overlay outside the world.
  const sheet=document.createElement('canvas')
  sheet.width=sheet.height=1
  sheet.setAttribute('aria-hidden','true')
  sheet.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:30;opacity:.82;color:var(--accent);'
  world.parentElement?.append(sheet)
  const pen=sheet.getContext('2d')
  type Segment=[number,number,number,number,string]
  let prior='',fade:Animation|undefined
  let panel=''
  function cancelFade(){
    fade?.cancel()
    fade=undefined
  }
  function clear(finish=true){
    token=undefined
    if(!prior)return
    prior=''
    delete sheet.dataset.snapGuide
    cancelFade()
    const ms=finish&&duration('edges',95)
    if(!ms||!sheet.animate){sheet.width=sheet.height=1;return}
    const exit=fade=sheet.animate([{opacity:.82},{opacity:0}],{duration:ms})
    window.nkMotion?.track(exit)
    exit.oncancel=exit.onfinish=()=>{
      if(fade!==exit)return
      fade=undefined
      sheet.width=sheet.height=1
    }
  }
  function draw(segments:Segment[]){
    if(!pen||!width||!height)return
    const ratio=Math.min(devicePixelRatio,2,4096/width,4096/height)
    const key=segments.length?[width,height,ratio,...segments].join('|'):''
    if(key===prior)return
    const first=!prior
    prior=key
    if(!key){
      pen.clearRect(0,0,width,height)
      delete sheet.dataset.snapGuide
      return
    }
    const w=Math.ceil(width*ratio),h=Math.ceil(height*ratio)
    if(sheet.width!==w||sheet.height!==h){
      sheet.width=w;sheet.height=h
      sheet.style.width=width+'px';sheet.style.height=height+'px'
      pen.setTransform(ratio,0,0,ratio,0,0)
      const styles=getComputedStyle(sheet)
      pen.strokeStyle=styles.color
      panel=styles.getPropertyValue('--panel').trim()||'white'
    }else pen.clearRect(0,0,width,height)
    sheet.dataset.snapGuide=''
    if(first){
      cancelFade()
      const ms=duration('edges',75)
      if(ms&&sheet.animate)fade=window.nkMotion!.track(sheet.animate([{opacity:.48},{opacity:.82}],{duration:ms}))
    }
    for(const [x,y,a,b,label] of segments){
      pen.lineWidth=label?1.5:1
      pen.setLineDash(label?[5,4]:[])
      pen.beginPath();pen.moveTo(x,y);pen.lineTo(a,b);pen.stroke()
      if(label&&x!==a&&y!==b){
        pen.save()
        pen.fillStyle=pen.strokeStyle
        for(const [cx,cy] of [[x,y],[a,b]]){
          pen.beginPath();pen.arc(cx,cy,2.6,0,Math.PI*2);pen.fill()
        }
        pen.restore()
      }
      if(label){
        // Display centre-to-centre distances in model units, independent of zoom.
        const left=Math.max(2,Math.min(width-78,(x===a?x:10)+6))
        const top=Math.max(2,Math.min(height-26,(y===b?y:10)+6))
        pen.save()
        pen.font='600 12px system-ui'
        pen.fillStyle=panel
        pen.fillRect(left,top,pen.measureText(label).width+12,21)
        pen.fillStyle=pen.strokeStyle
        pen.fillText(label,left+6,top+15)
        pen.restore()
      }
    }
  }
  function project(e:PointerEvent,id:object,p:P,request:Request){
    const pixels=Number(config.snap??6)
    if(![3,6,10].includes(pixels)||e.ctrlKey||e.metaKey){if(token||fade){cancelFade();clear(false);sheet.width=sheet.height=1}return p}
    if(id!==token){
      token=id
      width=world.parentElement?.clientWidth||0;height=world.parentElement?.clientHeight||0
      let targetsList:Shape[]=[],box={x:0,y:0,w:0,h:0}
      if(request.field){
        targetsList=fields(request.field).map(q=>({...q,w:0,h:0}))
        if(request.anchor)targetsList.push({...request.anchor,w:0,h:0})
      }else{
        let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
        for(const [key,g] of Object.entries(geometry())){
          if(!g.w||!g.h)continue
          if(!request.moving?.has(key)){targetsList.push(g);continue}
          minX=Math.min(minX,g.x-g.w/2);minY=Math.min(minY,g.y-g.h/2)
          maxX=Math.max(maxX,g.x+g.w/2);maxY=Math.max(maxY,g.y+g.h/2)
        }
        if(minX!==Infinity)box={x:minX,y:minY,w:maxX-minX,h:maxY-minY}
      }
      center={x:box.w/2,y:box.h/2}
      targets=index(targetsList,box)
    }
    const v=view(),t=pixels/v.s
    const raw={x:p.x+center.x,y:p.y+center.y}
    const result={...raw}
    const anchor=request.anchor
    const segments:Segment[]=[]
    const outlines=new Set<Shape>()
    let angle:Segment|undefined
    if(anchor){
      const dx=raw.x-anchor.x,dy=raw.y-anchor.y,d=Math.hypot(dx,dy)
      const step=Math.PI/12,a=Math.round(Math.atan2(dy,dx)/step)*step
      const x=d*Math.cos(a),y=d*Math.sin(a)
      if(d>t&&Math.hypot(dx-x,dy-y)<=t){
        result.x=anchor.x+x;result.y=anchor.y+y
        angle=[v.x+anchor.x*v.s,v.y+anchor.y*v.s,v.x+result.x*v.s,v.y+result.y*v.s,Math.round(a*180/Math.PI)+'°']
      }
    }
    for(const key of axes){
      const match=nearest(targets[key],raw[key],t)
      if(match){
        if(Math.abs(result[key]-match.value)>.5)angle=undefined
        result[key]=match.value
        if(match.shape?.w)outlines.add(match.shape)
      }
      if(!match){
        // Ease the last four screen pixels into the configured exact snap zone.
        if(!request.field&&!anchor){
          const near=nearest(targets[key],raw[key],t+4/v.s)
          if(near?.shape){
            const d=near.value-raw[key],f=1-(Math.abs(d)-t)*v.s/4
            result[key]+=d*f*f
            outlines.add(near.shape)
          }
        }
        continue
      }
      const line=Math.round(match.line*v.s+v[key])+.5
      const caption=match.gap?'↔ '+Math.round(match.gap*10)/10:''
      segments.push(key==='x'?[line,0,line,height,caption]:[0,line,width,line,caption])
    }
    if(angle)segments.push(angle)
    for(const shape of outlines){
      const x=v.x+(shape.x-shape.w/2)*v.s,y=v.y+(shape.y-shape.h/2)*v.s
      const r=x+shape.w*v.s,b=y+shape.h*v.s
      segments.push([x,y,r,y,''],[r,y,r,b,''],[r,b,x,b,''],[x,b,x,y,''])
    }
    draw(segments)
    return {x:result.x===raw.x?p.x:result.x-center.x,y:result.y===raw.y?p.y:result.y-center.y}
  }
  return {project,clear,destroy(){cancelFade();clear(false);sheet.remove()}}
}
