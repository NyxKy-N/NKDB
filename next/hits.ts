import {pathBounds} from './path-geometry'
type View={x:number,y:number,s:number}
type Shape={el:Element,x:number,y:number,w:number,h:number,kind:'box'|'diamond'|'pill'|'key'|'isa',path?:Path2D}
const cell=160
const grids=new WeakMap<HTMLElement,ReturnType<typeof grid>>()
function grid(host:HTMLElement,getView:()=>View){
  const paths=new WeakMap<SVGGeometryElement,{d:string,path:Path2D}>()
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
  let staticShapes:Shape[]=[],changed=true
  // The vast majority of mutations are ordinary attribute stems and
  // participant routes, which have no entries in the special hit layer.
  function invalidate(records:MutationRecord[]){
    if(changed)return
    for(const r of records){
      const el=r.target
      if(r.type==='childList'||r.attributeName==='data-isa'||
          (el instanceof Element&&el.matches('[data-isa],.e-keyhit'))){
        changed=true
        return
      }
    }
  }
  const observer=new MutationObserver(invalidate)
  const edges=host.querySelector('#erEdges')
  if(edges)observer.observe(edges,{subtree:true,childList:true,attributes:true,attributeFilter:['d','points','x1','y1','x2','y2','cx','cy','r','data-isa']})
  function rebuild(){
    cells.clear()
    const margin=5/getView().s
    function addStatic(){
      for(const shape of staticShapes){
        if(shape.kind==='key')add(shape)
        else add({...shape,x:shape.x-margin,y:shape.y-margin,w:shape.w+2*margin,h:shape.h+2*margin})
      }
    }
    // Zoom changes the hit radius in model units, never the path geometry.
    invalidate(observer.takeRecords())
    if(!changed)return addStatic()
    changed=false;staticShapes=[]
    const svg=host.querySelector<SVGSVGElement>('#erEdges')
    if(!svg)return
    for(const el of svg.querySelectorAll<SVGGeometryElement>('[data-isa],.e-keyhit')){

      if(el.classList.contains('e-keyhit')){
        const box=pathBounds(el,[el.getAttribute('cx'),el.getAttribute('cy'),el.getAttribute('r')].join(','))
        staticShapes.push({kind:'key',el,x:box.x,y:box.y,w:box.width,h:box.height})
        continue
      }
      const d=el.localName==='polygon'?'M'+el.getAttribute('points')+'Z':
        el.localName==='line'?'M'+el.getAttribute('x1')+','+el.getAttribute('y1')+'L'+el.getAttribute('x2')+','+el.getAttribute('y2'):el.getAttribute('d')
      if(!d)continue
      const box=pathBounds(el,d)
      const old=paths.get(el)
      const entry=old?.d===d?old:{d,path:new Path2D(d)}
      if(old!==entry)paths.set(el,entry)
      staticShapes.push({kind:'isa',path:entry.path,el,x:box.x,y:box.y,w:box.width,h:box.height})
    }
    addStatic()
  }
  function hit(e:MouseEvent){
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
        if(!ctx.isPointInStroke(b.path,x,y)&&!(b.el.localName==='polygon'&&ctx.isPointInPath(b.path,x,y)))continue
      }else if(b.kind==='diamond'){
        if(Math.abs(dx-b.w/2)/(b.w*.4625)+Math.abs(dy-b.h/2)/(b.h/2-6)>1)continue
      }else if(b.kind!=='box'){
        const radius=b.h/2
        if(Math.hypot(dx-Math.max(radius,Math.min(b.w-radius,dx)),dy-radius)>radius)continue
      }
      return b
    }
  }
  return {add,rebuild,hit,destroy:()=>{observer.disconnect();staticShapes=[];cells.clear();grids.delete(host)},clear:()=>cells.clear()}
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
function special(host:HTMLElement,e:MouseEvent){
  const s=resolve(host,e)
  if(s?.kind==='isa'){
    const id=s.el.getAttribute('data-isa')
    return id?host.querySelector<HTMLElement>('.isa-label[data-node="'+CSS.escape(id)+'"]')||undefined:undefined
  }
  if(s?.kind==='key')return s.el
}
const nkHits={resolve,special}
export type { nkHits }
Object.assign(window,{nkHits})
