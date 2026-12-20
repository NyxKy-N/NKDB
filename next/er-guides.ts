// A guide session is local to one gesture. Never write presentation state into the model.
type P={x:number,y:number}
type Shape=P&{w:number,h:number}
type Source=()=>Record<string,Shape>
type Match={value:number,line:number,gap:boolean}
type Index={x:Match[],y:Match[]}
type Request={moving?:Set<string>,field?:string,anchor?:P}
export type Snap=ReturnType<typeof guides>
const axes=['x','y'] as const
function index(points:Shape[],box:Shape){
  const result:Index={x:[],y:[]}
  for(const key of axes){
    const size=key==='x'?'w':'h'
    const half=box[size]/2
    const values=new Map<number,Match>()
    const add=(value:number,line:number,gap=false)=>{
      if(!values.has(value))values.set(value,{value,line,gap})
    }
    const centers=new Set<number>()
    for(const p of points){
      const center=p[key],extent=p[size]/2
      add(center,center)
      if(half&&extent){
        add(center-extent+half,center-extent)
        add(center+extent-half,center+extent)
      }
      centers.add(center)
    }
    const sorted=[...centers].sort((a,b)=>a-b)
    for(let i=1;i<sorted.length;i++){
      const a=sorted[i-1],b=sorted[i]
      if(b-a<Math.max(28,2*half))continue
      if(b-a>Math.max(56,half*4))add((a+b)/2,(a+b)/2,true)
      add(2*b-a,2*b-a,true)
      add(2*a-b,2*a-b,true)
    }
    result[key]=[...values.values()].sort((a,b)=>a.value-b.value)
  }
  return result
}
function nearest(rows:Match[],v:number,t:number):Match|undefined{
  let l=0,r=rows.length
  while(l<r){
    const m=(l+r)>>>1
    if(rows[m].value<v)l=m+1;else r=m
  }
  const a=rows[l-1],b=rows[l]
  const best=!a?b:!b||Math.abs(v-a.value)<Math.abs(v-b.value)?a:b
  return best&&Math.abs(best.value-v)<=t?best:undefined
}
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
  type Segment=[number,number,number,number,boolean]
  let prior=''
  function clear(){
    token=undefined
    if(prior){
      prior=''
      sheet.width=sheet.height=1
      delete sheet.dataset.snapGuide
    }
  }
  function draw(segments:Segment[]){
    if(!pen||!width||!height)return
    const ratio=Math.min(devicePixelRatio,2,4096/width,4096/height)
    const key=segments.length?[width,height,ratio,...segments].join('|'):''
    if(key===prior)return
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
      pen.strokeStyle=getComputedStyle(sheet).color
    }else pen.clearRect(0,0,width,height)
    sheet.dataset.snapGuide=''
    for(const [x,y,a,b,dashed] of segments){
      pen.setLineDash(dashed?[5,4]:[])
      pen.beginPath();pen.moveTo(x,y);pen.lineTo(a,b);pen.stroke()
    }
  }
  function project(e:PointerEvent,id:object,p:P,request:Request){
    const pixels=Number(config.snap??6)
    if(![3,6,10].includes(pixels)||e.ctrlKey||e.metaKey){if(token)clear();return p}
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
    let angle:Segment|undefined
    if(anchor){
      const dx=raw.x-anchor.x,dy=raw.y-anchor.y,d=Math.hypot(dx,dy)
      const step=Math.PI/12,a=Math.round(Math.atan2(dy,dx)/step)*step
      const x=d*Math.cos(a),y=d*Math.sin(a)
      if(d>t&&Math.hypot(dx-x,dy-y)<=t){
        result.x=anchor.x+x;result.y=anchor.y+y
        angle=[v.x+anchor.x*v.s,v.y+anchor.y*v.s,v.x+result.x*v.s,v.y+result.y*v.s,true]
      }
    }
    for(const key of axes){
      const match=nearest(targets[key],raw[key],t)
      if(match){
        if(Math.abs(result[key]-match.value)>.5)angle=undefined
        result[key]=match.value
      }
      if(!match)continue
      const line=Math.round(match.line*v.s+v[key])+.5
      segments.push(key==='x'?[line,0,line,height,match.gap]:[0,line,width,line,match.gap])
    }
    if(angle)segments.push(angle)
    draw(segments)
    return {x:result.x===raw.x?p.x:result.x-center.x,y:result.y===raw.y?p.y:result.y-center.y}
  }
  return {project,clear,destroy(){clear();sheet.remove()}}
}
