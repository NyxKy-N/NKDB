// Vue owns hit targets and editable text. Only idle, visible shapes are rasterized.
import {attributes} from './attribute-canvas'
type View={x:number,y:number,s:number}
export function nodeCanvas(host:HTMLElement,nodes:HTMLElement,view:()=>View){
  const sheet=document.createElement('canvas')
  const ctx=sheet.getContext('2d')
  if(!ctx||!ctx.roundRect)return
  sheet.setAttribute('aria-hidden','true')
  sheet.className='nk-node-sheet'
  sheet.style.cssText='position:absolute;left:0;top:0;pointer-events:none;z-index:2;transform-origin:0 0'
  nodes.before(sheet)
  const css=document.createElement('style')
  css.textContent='@media screen {#erNodes > [data-raster],#erAttrNodes > [data-raster]{opacity:0!important}}'
  host.append(css)
  let painted=new Set<HTMLElement>(),frame=0
  type Shape={node:HTMLElement,x:number,y:number,w:number,h:number,rel:boolean}
  const attrHost=host.querySelector<HTMLElement>('#erAttrNodes')
  const attrs=attrHost?attributes(attrHost,schedule):undefined
  let shapes:Shape[]=[]
  let dirty=true
  function measure(){
    shapes=[]
    for(const n of nodes.children){
      if(!(n instanceof HTMLElement)||!n.matches('.er-node'))continue
      const matrix=new DOMMatrixReadOnly(n.style.transform)
      shapes.push({node:n,x:matrix.e,y:matrix.f,w:n.offsetWidth,h:n.offsetHeight,rel:n.classList.contains('er-rel')})
    }
    dirty=false
  }
  function clear(){
    for(const n of painted)n.removeAttribute('data-raster')
    painted.clear()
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
    const next=new Set<HTMLElement>()
    const styles=new Map<boolean,{bg:string,line:string,lw:number,r:number,font:string,ink:string}>()
    for(const {node:n,x:a,y:b,w,h,rel} of shapes){
      if(a*s+x>width||(a+w)*s+x<0||b*s+y>height||(b+h)*s+y<0)continue
      if(n.classList.length!==2||n.matches(':hover,:focus-within')||n.querySelector('[contenteditable=true]'))continue
      const title=n.querySelector<HTMLElement>('[data-edit-name]')
      if(!title||!w||!h)continue
      let p=styles.get(rel)
      if(!p){
        const body=getComputedStyle(rel?n.querySelector('polygon')!:n)
        const text=getComputedStyle(title)
        p={bg:rel?body.fill:body.backgroundColor,line:rel?body.stroke:body.borderColor,
          lw:parseFloat(rel?body.strokeWidth:body.borderTopWidth),r:parseFloat(body.borderRadius)||0,
          font:text.fontWeight+' '+text.fontSize+' '+text.fontFamily,ink:text.color}
        styles.set(rel,p)
      }
      if(p.bg==='none'||p.bg==='rgba(0, 0, 0, 0)'||!p.lw)continue
      c.font=p.font
      const label=title.textContent||''
      if(c.measureText(label).width>w-(rel?20:12))continue
      c.fillStyle=p.bg;c.strokeStyle=p.line;c.lineWidth=p.lw
      c.beginPath()
      if(rel){
        c.moveTo(a+w/2,b+6);c.lineTo(a+w*154/160,b+h/2)
        c.lineTo(a+w/2,b+h-6);c.lineTo(a+w*6/160,b+h/2);c.closePath()
      }else c.roundRect(a+p.lw/2,b+p.lw/2,w-p.lw,h-p.lw,p.r)
      c.fill();c.stroke()
      c.fillStyle=p.ink;c.fillText(label,a+w/2,b+h/2)
      next.add(n)
    }
    attrs?.draw(c,x,y,s,width,height,next)
    for(const n of painted)if(!next.has(n))n.removeAttribute('data-raster')
    for(const n of next)if(!painted.has(n))n.setAttribute('data-raster','')
    painted=next
    sheet.hidden=false
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(()=>{try{draw()}catch{clear()}})}
  function invalidate(){attrs?.reset();dirty=true;schedule()}
  const observer=new MutationObserver(records=>{
    // A drag only changes translation. Keep geometry for unrelated nodes.
    if(!dirty&&records.every(r=>r.attributeName==='style'&&r.target.parentNode===nodes)){
      const moved=new Set(records.map(r=>r.target))
      for(const shape of shapes)if(moved.has(shape.node)){
        const m=new DOMMatrixReadOnly(shape.node.style.transform)
        shape.x=m.e;shape.y=m.f
      }
      schedule()
    }else if(records.every(r=>r.attributeName==='class'))schedule()
    else invalidate()
  })
  observer.observe(nodes,{subtree:true,attributes:true,attributeFilter:['class','style','contenteditable'],childList:true,characterData:true})
  observer.observe(document.documentElement,{attributes:true,attributeFilter:['class','data-theme','style']})
  const size=new ResizeObserver(invalidate)
  size.observe(host)
  document.fonts.addEventListener('loadingdone',invalidate)
  host.addEventListener('transitionend',schedule)
  for(const event of ['pointerover','pointerout','focusin','focusout'])nodes.addEventListener(event,schedule)
  return {view:schedule,destroy(){
    attrs?.destroy();observer.disconnect();size.disconnect();cancelAnimationFrame(frame)
    document.fonts.removeEventListener('loadingdone',invalidate)
    host.removeEventListener('transitionend',schedule)
    for(const event of ['pointerover','pointerout','focusin','focusout'])nodes.removeEventListener(event,schedule)
    clear();sheet.remove();css.remove()
  }}
}
Object.assign(window,{nkNodeCanvas:nodeCanvas})
