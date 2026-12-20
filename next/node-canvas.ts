import {textWidth} from './dimensions'
import {nodeFeedback,outline} from './er-motion'
import type {NodeShape} from './nodes'
import {ViewportIndex} from './viewport-index'
import {attach} from './hits'
// Vue owns hit targets and editable text. Draw active shapes last so selection stays above its neighbours.
import {attributes} from './attribute-canvas'
type View={x:number,y:number,s:number}
export function nodeCanvas(host:HTMLElement,nodes:HTMLElement,view:()=>View){
  const sheet=document.createElement('canvas')
  const ctx=sheet.getContext('2d')
  const grid=attach(host,view)
  // A CSS diamond also covers native editing, peer focus and Canvas failure.
  const fallback=document.createElement('style')
  fallback.textContent=`
    #erNodes .nk-diamond{--weight:1.9px;clip-path:polygon(50% 5px,97.1% 50%,50% calc(100% - 5px),2.9% 50%);background:color-mix(in srgb,var(--ink) 78%,transparent);color:var(--panel)}
    #erNodes .nk-diamond::before{content:'';position:absolute;inset:calc(1.2 * var(--weight)) calc(2 * var(--weight));clip-path:inherit;background:currentColor}
    #erNodes .er-rel:hover .nk-diamond,#erNodes .er-rel.selected .nk-diamond{background:var(--accent)}
    #erNodes .er-rel.selected .nk-diamond{--weight:2.6px;color:color-mix(in srgb,var(--accent) 6%,var(--panel))}
    html:not(.hide-peers) #erNodes .er-rel.peer-selected .nk-diamond{--weight:3px;background:var(--peer-color)}
  `
  host.append(fallback)
  const skipField=(_el:HTMLElement,_x:number,_y:number,_w:number,_h:number,_translationOnly=false)=>{}
  if(!ctx||!ctx.roundRect){
    return {mark:skipField,view:grid.rebuild,setNodes:(_rows:NodeShape[])=>{},destroy(){fallback.remove();grid.destroy()},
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
    /* The Canvas still draws the attributes; suppress the matching native
       text layer during a dense zoom. Keep keyboard and peer focus visible. */
    #erCanvas[data-zooming] #erAttrNodes:not(:focus-within),
    #erCanvas[data-zooming] #erOverlay:not(:focus-within){display:none!important}
    #erCanvas[data-zooming] #erNodes:not(:focus-within){opacity:0}
    /* These elements supply a palette shared by class across the Canvas.
       Sampling a transitioning border from the first just-deselected node
       briefly paints every ordinary node in its selection color. */
    #erCanvas #erNodes > .er-node,#erCanvas #erNodes .nk-diamond,
    #erCanvas #erAttrNodes > .er-attr-node{transition:none!important}
    #erNodes > [data-raster],#erAttrNodes > [data-raster]{opacity:0!important}
    #erNodes > [data-er-culled],#erAttrNodes > [data-er-culled],#erOverlay > :is(.er-card,.isa-label)[data-er-culled]:not(:focus){display:none!important}
  }`
  host.append(css)
  let painted=new Set<HTMLElement>(),frame=0
  type Shape=NodeShape
  const attrHost=host.querySelector<HTMLElement>('#erAttrNodes')
  const attrs=attrHost?attributes(attrHost,schedule):undefined
  const index=new ViewportIndex<HTMLElement,Shape>()
  const feedback=nodeFeedback()
  function setNodes(rows:Shape[]){
    if(rows.length<=160)feedback.update(rows.map(row=>row.model.id))
    else feedback.reset()
    index.clear()
    for(const shape of rows)index.set(shape.node,shape)
    invalidate()
  }
  function clear(){
    host.removeAttribute("data-zooming")
    feedback.reset()
    for(const n of painted)n.removeAttribute('data-raster')
    painted.clear()
    grid.clear()
    sheet.hidden=true
  }
  // Geometry-only moves do not change the palette or viewport. Avoid
  // synchronous style and layout queries after each pointer translation.
  const styles=new Map<string,{bg:string,line:string,lw:number,r:number,font:string,ink:string}>()
  let width=0,height=0
  let lost=false
  function onLost(){lost=true;clear()}
  function onRestored(){lost=false;invalidate()}
  sheet.addEventListener('contextlost',onLost)
  sheet.addEventListener('contextrestored',onRestored)
  function draw(){
    frame=0
    if(lost||ctx!.isContextLost?.())return clear()
    if(!width||!height){width=host.clientWidth;height=host.clientHeight}
    if(!width||!height)return clear()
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

    const fast=host.hasAttribute('data-zooming')
    const visible:Shape[]=[],active:Shape[]=[]
    for(const shape of index.near(-x/s-340,-y/s-92,(width-x)/s,(height-y)/s)){
      const {node:n,x:a,y:b,w,h}=shape
      if(a*s+x>width||(a+w)*s+x<0||b*s+y>height||(b+h)*s+y<0)continue
      if(n.classList.length===2)visible.push(shape)
      else if([...n.classList].every(k=>['er-node','er-entity','er-rel','weak','selected','dragging','ws-selected'].includes(k)))active.push(shape)
    }
    const count=visible.length+active.length
    let font:string|undefined
    for(let i=0;i<count;i++){
      const shape=i<visible.length?visible[i]:active[i-visible.length]
      const {node:n,x:a,y:b,w,h,rel,label}=shape
      const title=shape.title
      if(!title||!w||!h)continue
      const editing=title.isContentEditable
      const key=n.className+(n.matches(':hover')?' hover':'')
      let p=styles.get(key)
      if(!p){
        const body=getComputedStyle(shape.diamond??n)
        const text=getComputedStyle(title)
        p={bg:rel?body.color:body.backgroundColor,line:rel?body.backgroundColor:body.borderColor,
          lw:parseFloat(rel?body.getPropertyValue("--weight"):body.borderTopWidth),r:parseFloat(body.borderRadius)||0,
          font:text.fontWeight+' '+text.fontSize+' '+text.fontFamily,ink:text.color}
        if(styles.size>=64)styles.clear()
        styles.set(key,p)
      }
      if(p.bg==='none'||p.bg==='rgba(0, 0, 0, 0)'||!p.lw)continue
      if(editing){
        // Native caret, selection and IME stay visible over the canvas focus ring.
        c.strokeStyle=p.line;c.lineWidth=2/s
        c.beginPath();c.roundRect(a-4/s,b-4/s,w+8/s,h+8/s,p.r+4/s);c.stroke()
        continue
      }
      if(!fast&&textWidth(label,p.font)>w-(rel?20:12))continue
      c.fillStyle=p.bg;c.strokeStyle=p.line;c.lineWidth=p.lw
      outline(c,shape,p.lw/2,p.r)
      if(count<=160)
        feedback.mark(shape.model.id,shape,p.r,p.line,n.classList.contains('selected'))
      c.fill();c.stroke()
      if(n.classList.contains('weak')){
        c.beginPath()
        c.roundRect(a+4,b+4,w-8,h-8,Math.max(0,p.r-4))
        c.lineWidth=1.4;c.stroke()
      }
      c.fillStyle=p.ink
      if(font!==p.font)c.font=font=p.font
      if(fast)c.fillText(label,a+w/2,b+h/2,w-(rel?20:12))
      else c.fillText(label,a+w/2,b+h/2)
      grid.add({el:n,x:a,y:b,w,h,kind:rel?'diamond':'box'})
      next.add(n)
    }
    if(feedback.paint(c,performance.now(),s))schedule()
    attrs?.draw(c,x,y,s,width,height,next,grid.add)
    if(host.hasAttribute('data-zooming')){
      // Keep native hit target geometry frozen until the overlay returns.
      sheet.hidden=false
      return
    }
    for(const n of painted)if(!next.has(n))n.removeAttribute('data-raster')
    for(const n of next)if(!painted.has(n))n.setAttribute('data-raster','')
    painted=next
    sheet.hidden=false
  }
  host.addEventListener('nk:zoom-settled',schedule)
  function schedule(){if(!frame)frame=requestAnimationFrame(()=>{try{draw()}catch{clear()}})}
  function invalidate(){styles.clear();attrs?.reset();schedule()}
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
      shape.x=Math.round(shape.model.x)
      shape.y=Math.round(shape.model.y)
      index.set(target,shape)
    }
    schedule()
  })
  const edges=host.querySelector('#erEdges')
  if(edges)observer.observe(edges,{childList:true})
  observer.observe(nodes,{subtree:true,attributes:true,attributeFilter:['class','style','contenteditable'],childList:true,characterData:true})
  observer.observe(document.documentElement,{attributes:true,attributeFilter:['class','data-theme','data-accent','style','data-motion']})
  const size=new ResizeObserver(()=>{
    width=host.clientWidth;height=host.clientHeight
    invalidate()
  })
  size.observe(host)
  document.fonts.addEventListener('loadingdone',invalidate)
  host.addEventListener('transitionend',invalidate)
  for(const event of ['pointerover','pointerout','focusin','focusout'])nodes.addEventListener(event,schedule)
  return {mark:attrs?.mark??skipField,view:schedule,setNodes,setScene:(...args:Parameters<typeof grid.setScene>)=>{grid.setScene(...args);schedule()},destroy(){
    host.removeEventListener('nk:zoom-settled',schedule)
    attrs?.destroy();observer.disconnect();size.disconnect();cancelAnimationFrame(frame)
    document.fonts.removeEventListener('loadingdone',invalidate)
    host.removeEventListener('transitionend',invalidate)
    for(const event of ['pointerover','pointerout','focusin','focusout'])nodes.removeEventListener(event,schedule)
    sheet.removeEventListener('contextlost',onLost)
    sheet.removeEventListener('contextrestored',onRestored)
    clear();index.clear();grid.destroy();sheet.remove();css.remove();fallback.remove()
  }}
}
Object.assign(window,{nkNodeCanvas:nodeCanvas})
