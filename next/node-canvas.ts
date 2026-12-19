import {translation} from './translation'
import {ViewportIndex} from './viewport-index'
import {elementSize} from './dimensions'
import {attach} from './hits'
// Vue owns hit targets and editable text. Draw active shapes last so selection stays above its neighbours.
import {attributes} from './attribute-canvas'
type View={x:number,y:number,s:number}
export function nodeCanvas(host:HTMLElement,nodes:HTMLElement,view:()=>View){
  const sheet=document.createElement('canvas')
  const ctx=sheet.getContext('2d')
  const grid=attach(host,view)
  if(!ctx||!ctx.roundRect){
    return {view:grid.rebuild,destroy:grid.destroy,
      setScene:(...args:Parameters<typeof grid.setScene>)=>{grid.setScene(...args);grid.rebuild()}}
  }
  sheet.setAttribute('aria-hidden','true')
  sheet.className='nk-node-sheet'
  sheet.style.cssText='position:absolute;left:0;top:0;pointer-events:none;z-index:2;transform-origin:0 0'
  nodes.before(sheet)
  const css=document.createElement('style')
  // The ER geometry index uses model sizes, not DOM border boxes. Remove
  // distant markers from screen layout without unmounting Vue edit targets.
  css.textContent=`@media screen {
    #erCanvas{overflow:clip}
    #erNodes > [data-raster],#erAttrNodes > [data-raster]{opacity:0!important}
    #erNodes > [data-er-culled],#erAttrNodes > [data-er-culled],#erOverlay > .er-card[data-er-culled]:not(:focus){display:none!important}
  }`
  host.append(css)
  let painted=new Set<HTMLElement>(),frame=0
  type Shape={node:HTMLElement,x:number,y:number,w:number,h:number,rel:boolean}
  const attrHost=host.querySelector<HTMLElement>('#erAttrNodes')
  const attrs=attrHost?attributes(attrHost,schedule):undefined
  const index=new ViewportIndex<HTMLElement,Shape>()
  let dirty=true
  function measure(){
    index.clear()
    for(const n of nodes.children){
      if(!(n instanceof HTMLElement)||!n.matches('.er-node'))continue
      const matrix=translation(n.style.transform)
      index.set(n,{node:n,x:matrix.e,y:matrix.f,...elementSize(n),rel:n.classList.contains('er-rel')})
    }
    dirty=false
  }
  function clear(){
    for(const n of painted)n.removeAttribute('data-raster')
    painted.clear()
    grid.clear()
    sheet.hidden=true
  }
  function draw(){
    frame=0
    const width=host.clientWidth,height=host.clientHeight
    if(!width||!height)return clear()
    if(dirty)measure()
    const {x,y,s}=view()
    const ratio=Math.min(devicePixelRatio,2,4096/width,4096/height)
    const w=Math.ceil(width*ratio),h=Math.ceil(height*ratio)
    if(sheet.width!==w||sheet.height!==h){sheet.width=w;sheet.height=h}
    sheet.style.width=width+'px'
    sheet.style.height=height+'px'
    sheet.style.transform='translate('+(-x/s)+'px,'+(-y/s)+'px) scale('+1/s+')'
    const c=ctx!
    c.resetTransform()
    c.clearRect(0,0,w,h)
    c.setTransform(ratio*s,0,0,ratio*s,x*ratio,y*ratio)
    c.textAlign='center'
    c.textBaseline='middle'
    grid.rebuild()
    const next=new Set<HTMLElement>()
    const styles=new Map<string,{bg:string,line:string,lw:number,r:number,font:string,ink:string}>()
    const visible:Shape[]=[],active:Shape[]=[]
    for(const shape of index.near(-x/s-340,-y/s-92,(width-x)/s,(height-y)/s)){
      const {node:n,x:a,y:b,w,h}=shape
      if(a*s+x>width||(a+w)*s+x<0||b*s+y>height||(b+h)*s+y<0)continue
      if(n.classList.length===2)visible.push(shape)
      else if([...n.classList].every(k=>['er-node','er-entity','er-rel','weak','selected','dragging','ws-selected'].includes(k)))active.push(shape)
    }
    for(const {node:n,x:a,y:b,w,h,rel} of visible.concat(active)){
      const title=n.querySelector<HTMLElement>('[data-edit-name]')
      if(!title||!w||!h)continue
      const editing=title.isContentEditable
      const key=n.className+(n.matches(':hover')?' hover':'')
      let p=styles.get(key)
      if(!p){
        const body=getComputedStyle(rel?n.querySelector('polygon')!:n)
        const text=getComputedStyle(title)
        p={bg:rel?body.fill:body.backgroundColor,line:rel?body.stroke:body.borderColor,
          lw:parseFloat(rel?body.strokeWidth:body.borderTopWidth),r:parseFloat(body.borderRadius)||0,
          font:text.fontWeight+' '+text.fontSize+' '+text.fontFamily,ink:text.color}
        styles.set(key,p)
      }
      if(p.bg==='none'||p.bg==='rgba(0, 0, 0, 0)'||!p.lw)continue
      c.font=p.font
      const label=title.textContent||''
      if(editing){
        // Native caret, selection and IME stay visible over the canvas focus ring.
        c.strokeStyle=p.line;c.lineWidth=2/s
        c.beginPath();c.roundRect(a-4/s,b-4/s,w+8/s,h+8/s,p.r+4/s);c.stroke()
        continue
      }
      if(c.measureText(label).width>w-(rel?20:12))continue
      c.fillStyle=p.bg;c.strokeStyle=p.line;c.lineWidth=p.lw
      c.beginPath()
      if(rel){
        c.moveTo(a+w/2,b+6);c.lineTo(a+w*154/160,b+h/2)
        c.lineTo(a+w/2,b+h-6);c.lineTo(a+w*6/160,b+h/2);c.closePath()
      }else c.roundRect(a+p.lw/2,b+p.lw/2,w-p.lw,h-p.lw,p.r)
      c.fill();c.stroke()
      if(n.classList.contains('weak')){
        c.beginPath()
        c.roundRect(a+4,b+4,w-8,h-8,Math.max(0,p.r-4))
        c.lineWidth=1.4;c.stroke()
      }
      c.fillStyle=p.ink;c.fillText(label,a+w/2,b+h/2)
      grid.add({el:n,x:a,y:b,w,h,kind:rel?'diamond':'box'})
      next.add(n)
    }
    attrs?.draw(c,x,y,s,width,height,next,grid.add)
    for(const n of painted)if(!next.has(n))n.removeAttribute('data-raster')
    for(const n of next)if(!painted.has(n))n.setAttribute('data-raster','')
    painted=next
    sheet.hidden=false
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(()=>{try{draw()}catch{clear()}})}
  function invalidate(){attrs?.reset();dirty=true;schedule()}
  const observer=new MutationObserver(records=>{
    // A drag only changes translation. Keep geometry for unrelated nodes.
    const moved=new Set<HTMLElement>()
    for(const r of records){
      if(r.target===edges)continue
      if(r.target===document.documentElement)return invalidate()
      if(r.attributeName==='class')continue
      if(r.type==='attributes'&&r.target instanceof HTMLElement&&r.target.parentNode===nodes){
        moved.add(r.target)
        continue
      }
      return invalidate()
    }
    for(const target of moved){
      const shape=index.get(target)
      if(!shape)continue
      const m=translation(target.style.transform)
      const {w,h}=elementSize(target)
      shape.x=m.e;shape.y=m.f;shape.w=w;shape.h=h
      index.set(target,shape)
    }
    schedule()
  })
  const edges=host.querySelector('#erEdges')
  if(edges)observer.observe(edges,{childList:true})
  observer.observe(nodes,{subtree:true,attributes:true,attributeFilter:['class','style','contenteditable'],childList:true,characterData:true})
  observer.observe(document.documentElement,{attributes:true,attributeFilter:['class','data-theme','style']})
  const size=new ResizeObserver(invalidate)
  size.observe(host)
  document.fonts.addEventListener('loadingdone',invalidate)
  host.addEventListener('transitionend',schedule)
  for(const event of ['pointerover','pointerout','focusin','focusout'])nodes.addEventListener(event,schedule)
  return {view:schedule,setScene:(...args:Parameters<typeof grid.setScene>)=>{grid.setScene(...args);schedule()},destroy(){
    attrs?.destroy();observer.disconnect();size.disconnect();cancelAnimationFrame(frame)
    document.fonts.removeEventListener('loadingdone',invalidate)
    host.removeEventListener('transitionend',schedule)
    for(const event of ['pointerover','pointerout','focusin','focusout'])nodes.removeEventListener(event,schedule)
    clear();grid.destroy();sheet.remove();css.remove()
  }}
}
Object.assign(window,{nkNodeCanvas:nodeCanvas})
