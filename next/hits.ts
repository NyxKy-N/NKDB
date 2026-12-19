import {commandBounds} from './path-geometry'
type View={x:number,y:number,s:number}
export type KeyHit={x:number,y:number,r:number,names:string[],composite:boolean}
export type LocatedKey={source:KeyHit,rect:DOMRect}
type Shape={el:Element,key?:KeyHit,x:number,y:number,w:number,h:number,kind:'box'|'diamond'|'pill'|'key'|'isa',path?:Path2D,isaId?:string,filled?:boolean}
const cell=160
const grids=new WeakMap<HTMLElement,ReturnType<typeof grid>>()
function grid(host:HTMLElement,getView:()=>View){

  const cells=new Map<string,Shape[]>()
  const ctx=document.createElement('canvas').getContext('2d')
  function add(shape:Shape){
    const {x,y,w,h}=shape
    if(![x,y,w,h].every(Number.isFinite)||w<0||h<0||w>65536||h>65536)return
    const x0=Math.floor(x/cell),x1=Math.floor((x+w)/cell),y0=Math.floor(y/cell),y1=Math.floor((y+h)/cell)
    if(![x0,x1,y0,y1].every(Number.isSafeInteger)||(x1-x0+1)*(y1-y0+1)>1024)return
    for(let i=x0;i<=x1;i++)for(let j=y0;j<=y1;j++){
      const key=i+','+j
      const bucket=cells.get(key)
      if(bucket)bucket.push(shape)
      else cells.set(key,[shape])
    }
  }
  let staticShapes:Shape[]=[]
  let hasKeys=false
  const halo=document.createElement('span')
  halo.setAttribute('aria-hidden','true')
  halo.style.cssText='position:absolute;pointer-events:none;border-radius:50%;background:color-mix(in srgb,var(--accent) 18%,transparent);z-index:3;'
  const events=new AbortController()
  let oldCursor='',oldTitle:string|null=null
  function resetHover(){
    if(!halo.parentNode)return
    halo.remove()
    host.style.cursor=oldCursor
    if(oldTitle===null)host.removeAttribute('title')
    else host.title=oldTitle
  }
  host.addEventListener('pointermove',e=>{
    if(!hasKeys||e.buttons||e.pointerType==='touch')return resetHover()
    const result=resolve(host,e)
    if(!result?.key)return resetHover()
    const {x,y,r,names}=result.key,v=getView()
    if(!halo.parentNode){
      oldCursor=host.style.cursor;oldTitle=host.getAttribute('title')
      host.append(halo)
    }
    host.style.cursor='pointer'
    host.title=names.join(' + ')
    Object.assign(halo.style,{left:v.x+(x-r)*v.s+'px',top:v.y+(y-r)*v.s+'px',width:2*r*v.s+'px',height:2*r*v.s+'px'})
  },{signal:events.signal,passive:true})
  for(const name of ['pointerleave','pointerdown','wheel'])host.addEventListener(name,resetHover,{signal:events.signal,passive:true})

  // Receive the exact paths produced by the model router. SVG remains an
  // output target, never the source of coordinates or selection identity.
  function setScene(keys:KeyHit[],isas:{id:string,d:string,filled:boolean}[]){
    hasKeys=keys.length>0
    resetHover()
    staticShapes=keys.map(key=>({kind:'key',key,el:host,x:key.x-key.r,y:key.y-key.r,w:2*key.r,h:2*key.r}))
    for(const {id,d,filled} of isas){
      const box=commandBounds(d)
      staticShapes.push({kind:'isa',isaId:id,filled,path:new Path2D(d),el:host,x:box.x,y:box.y,w:box.width,h:box.height})
    }
  }
  function rebuild(){
    cells.clear()
    const margin=5/getView().s
    for(const shape of staticShapes){
      if(shape.kind==='key')add(shape)
      else add({...shape,x:shape.x-margin,y:shape.y-margin,w:shape.w+2*margin,h:shape.h+2*margin})
    }
  }
  function hit(e:MouseEvent):(Shape&{anchor?:LocatedKey})|undefined{
    const r=host.getBoundingClientRect(),v=getView()
    const x=(e.clientX-r.left-host.clientLeft+host.scrollLeft-v.x)/v.s,y=(e.clientY-r.top-host.clientTop+host.scrollTop-v.y)/v.s
    const bucket=cells.get(Math.floor(x/cell)+','+Math.floor(y/cell))
    if(!bucket)return
    for(let i=bucket.length-1;i>=0;i--){
      const b=bucket[i],dx=x-b.x,dy=y-b.y
      if(dx<0||dy<0||dx>b.w||dy>b.h||!b.el.isConnected)continue
      if(b.kind==='isa'){
        if(!ctx||!b.path)continue
        ctx.lineWidth=9/v.s
        if(!ctx.isPointInStroke(b.path,x,y)&&!(b.filled&&ctx.isPointInPath(b.path,x,y)))continue
      }else if(b.kind==='diamond'){
        if(Math.abs(dx-b.w/2)/(b.w*.4625)+Math.abs(dy-b.h/2)/(b.h/2-6)>1)continue
      }else if(b.kind!=='box'){
        const radius=b.h/2
        if(Math.hypot(dx-Math.max(radius,Math.min(b.w-radius,dx)),dy-radius)>radius)continue
      }
      if(b.key){
        const rect=new DOMRect(e.clientX+(b.x-x)*v.s,e.clientY+(b.y-y)*v.s,b.w*v.s,b.h*v.s)
        return {...b,anchor:{source:b.key,rect}}
      }
      return b
    }
  }
  return {add,setScene,rebuild,hit,destroy:()=>{resetHover();events.abort();staticShapes=[];cells.clear();grids.delete(host)},clear:()=>cells.clear()}
}
export function attach(host:HTMLElement,getView:()=>View){
  const index=grid(host,getView)
  grids.set(host,index)
  return index
}
export function resolve(host:HTMLElement,e:MouseEvent){
  const target=e.target
  if(!(target instanceof Element)||target.closest('button,input,textarea,select,a,[contenteditable=true],[data-act],.er-attr-name,.er-attr-card,.er-cpk,.er-fk'))return
  return grids.get(host)?.hit(e)
}
const nkHits={resolve}
export type { nkHits }
Object.assign(window,{nkHits})
