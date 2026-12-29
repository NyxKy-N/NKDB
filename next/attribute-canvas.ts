import {mountContent} from './marker-position'
import {spritePass} from './node-pass'
import {ViewportIndex} from './viewport-index'
import {captionAnchor,textWidth} from './dimensions'
type Mark={el:HTMLElement,x:number,y:number,w:number,h:number}
type Caption={metrics?:{half:number,descent:number},underline:string,offset:number,x:number,y:number,w:number,h:number,text:string,font:string,ink:string,bg:string,pill?:boolean,border?:string}
type TextPaint=Pick<Caption,'font'|'underline'|'offset'|'ink'|'bg'|'h'|'pill'|'border'>&{pad:number}
function captions({el,w,h}:Mark,border:number,styles:Map<string,TextPaint>){
  const labels:Caption[]=[]
  for(const label of el.children){
    if(!(label instanceof HTMLElement))return []
    const badge=label.classList.contains('er-attr-card')
    const isAk=label.classList.contains('er-attr-ak')
    if(!badge&&!isAk&&!label.classList.contains('er-attr-name'))return []
    const key=el.className+'|'+el.dataset.ownerKind+'|'+label.className
    let paint=styles.get(key)
    if(!paint){
      const style=getComputedStyle(label)
      if(style.display==='none')continue
      const font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily
      const pad=parseFloat(style.paddingLeft)+parseFloat(style.borderLeftWidth)
      const vertical=parseFloat(style.paddingTop)+parseFloat(style.borderTopWidth)
      const height=parseFloat(style.lineHeight)+2*vertical
      if(!Number.isFinite(pad+height)||!['none','underline'].includes(style.textDecorationLine))return []
      paint={font,pad,h:height,underline:style.textDecorationLine==='underline'?style.textDecorationStyle:'',
        offset:parseFloat(style.textUnderlineOffset)||2,ink:style.color,bg:style.backgroundColor,
        ...(isAk?{pill:true,border:style.borderColor}:{})}
      if(styles.size>=128)styles.clear()
      styles.set(key,paint)
    }
    const simple=label.lastElementChild?.classList.contains('nk-data-type')&&!label.closest('[data-density=detail]')
    const text=(simple?label.firstChild:label)?.textContent||'',height=paint.h
    const width=textWidth(text,paint.font)+2*paint.pad
    const dir=el.dataset.dir||'up'
    if(isAk){
      const side=dir==='left'||dir==='right'
      const x=side?w/2-width/2:w+4
      const y=side?-height-3:h/2-height/2
      labels.push({...paint,text,x,y,w:width})
      continue
    }
    const anchor=captionAnchor(dir,w,h,badge,height,border)
    const [dx,dy]=label.style.translate.split(/\s+/).map(parseFloat)
    const x=w/2+anchor.x+(dx||0)-(anchor.align==='end'?width:anchor.align==='middle'?width/2:0)
    const y=h/2+anchor.y+(dy||0)-height/2
    labels.push({...paint,text,x,y,w:width})
  }
  return labels
}
type Palette={line:string,bg:string,border:number,dashed?:boolean}
const noCaptions:Caption[]=[]
function paintField(c:CanvasRenderingContext2D,a:number,b:number,w:number,h:number,paint:Palette,labels:Caption[],inner:string){
  const d=paint.border/2
  c.beginPath();c.roundRect(a+d,b+d,w-2*d,h-2*d,h/2)
  c.fillStyle=paint.bg;c.strokeStyle=paint.line;c.lineWidth=paint.border;c.fill()
  if(paint.dashed)c.setLineDash([3.5,2.5])
  c.stroke()
  if(paint.dashed)c.setLineDash([])
  if(inner){
    c.beginPath();c.roundRect(a+3,b+3,w-6,h-6,h/2-3)
    c.strokeStyle=inner
    c.lineWidth=1;c.stroke()
  }
  for(const l of labels){
    if(c.font!==l.font)c.font=l.font
    if(l.pill){
      c.beginPath();c.roundRect(a+l.x,b+l.y,l.w,l.h,4)
      c.fillStyle=l.bg;c.fill()
      if(l.border&&l.border!=='rgba(0, 0, 0, 0)'){c.strokeStyle=l.border;c.lineWidth=1;c.stroke()}
    }else if(l.bg!=='rgba(0, 0, 0, 0)'&&l.bg!=='transparent'){
      c.fillStyle=l.bg;c.fillRect(a+l.x,b+l.y,l.w,l.h)
    }
    c.fillStyle=l.ink;c.fillText(l.text,a+l.x+l.w/2,b+l.y+l.h/2,l.w)
    if(l.underline){
      // The cache already follows text, theme, font and size changes.
      // Descent and width are in world units, independent of pan/zoom.
      if(!l.metrics){
        const m=c.measureText(l.text)
        l.metrics={half:Math.min(m.width,l.w)/2,descent:m.actualBoundingBoxDescent}
      }
      const {half,descent}=l.metrics
      const mid=a+l.x+l.w/2,base=b+l.y+l.h/2+descent+l.offset
      c.strokeStyle=l.ink;c.lineWidth=1
      if(l.underline==='dashed')c.setLineDash([3,2])
      c.beginPath();c.moveTo(mid-half,base);c.lineTo(mid+half,base);c.stroke()
      if(l.underline==='dashed')c.setLineDash([])
    }
  }
}
// Keep the pill, displaced name, underline and cardinality in one sprite.
// Repeated captions at the same offsets share a texture regardless of owner.
function sprite(labels:Caption[],w:number,h:number,paint:Palette,inner:string){
  let dx=0,dy=0,right=w,bottom=h
  for(const l of labels){
    dx=Math.min(dx,l.x-2);dy=Math.min(dy,l.y-2)
    right=Math.max(right,l.x+l.w+2)
    bottom=Math.max(bottom,l.y+l.h+Math.max(0,l.offset)+3)
  }
  const key=JSON.stringify([w,h,paint,inner,labels],(k,v)=>k==='metrics'?undefined:v)
  return {key,dx,dy,width:right-dx,height:bottom-dy,w,h,labels,paint,inner}
}
type Field={tile:ReturnType<typeof sprite>,card:{x:number,y:number,w:number,h:number}}
function fieldPass(){
  return spritePass<Field>(item=>item.tile.key,(brush,{tile:t})=>{
    paintField(brush,-t.dx,-t.dy,t.w,t.h,t.paint,t.labels,t.inner)
  },1024)
}
export function attributes(host:HTMLElement,schedule:()=>void){
  let pass:ReturnType<typeof fieldPass>|undefined
  let tiles=new WeakMap<Caption[],ReturnType<typeof sprite>>()
  function release(){pass?.dispose();pass=undefined;tiles=new WeakMap()}
  const marks=new ViewportIndex<HTMLElement,Mark>()
  const palette=new Map<string,Palette>()
  const styles=new Map<string,TextPaint>()
  let cache=new WeakMap<HTMLElement,Caption[]>()
  let detail=false
  // Positions and hit sizes come from the same world rows used by the edge
  // router. Ignore transform writes and retain the spatial index across pans.
  function mark(el:HTMLElement,x:number,y:number,w:number,h:number,translationOnly=false){
    const old=marks.get(el)
    if(!translationOnly||old?.w!==w||old.h!==h)cache.delete(el)
    if(!old)marks.set(el,{el,x,y,w,h})
    else if(old.x!==x||old.y!==y||old.w!==w||old.h!==h){
      old.x=x;old.y=y;old.w=w;old.h=h
      marks.set(el,old)
    }else if(translationOnly)return
    schedule()
  }
  const observer=new MutationObserver(records=>{
    for(const r of records){
      if(r.target===host||(r.target instanceof HTMLElement&&r.target.classList.contains('nk-field-page'))){
        // React may move a keyed child within this host without a fresh layout.
        for(const n of r.removedNodes)if(n instanceof HTMLElement&&!host.contains(n)){
          marks.delete(n)
          if(n.classList.contains('nk-field-page'))for(const child of n.children)if(child instanceof HTMLElement)marks.delete(child)
        }
      }else{
        const target=r.target instanceof Element?r.target:r.target.parentElement
        const n=target?.closest<HTMLElement>('[data-attr-node]')
        if(n)cache.delete(n)
      }
    }
    schedule()
  })
  observer.observe(host,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class','data-dir','contenteditable','data-owner-kind']})
  for(const type of ['pointerover','pointerout','focusin','focusout'])host.addEventListener(type,schedule)
  return {
    mark,release,reset(){pass?.reset();palette.clear();styles.clear();cache=new WeakMap()},
    destroy(){
      release();observer.disconnect();marks.clear()
      for(const type of ['pointerover','pointerout','focusin','focusout'])host.removeEventListener(type,schedule)
    },
    draw(c:CanvasRenderingContext2D,x:number,y:number,s:number,width:number,height:number,next:Set<HTMLElement>,add:(s:{kind:"pill",el:HTMLElement,x:number,y:number,w:number,h:number})=>void,zoom:number,fast:boolean){

      // Type badges are part of the detail view only. Invalidate once at
      // the boundary, while keeping cached positions for ordinary pans.
      const showTypes=!!host.closest('[data-density=detail]')
      if(detail!==showTypes){
        detail=showTypes
        cache=new WeakMap()
      }
      let panel:string|undefined
      const batch:Field[]|undefined=zoom&&pass!==null?[]:undefined
      // During a dense overview zoom the native layer is hidden. Retain all
      // field shapes and hit targets, but avoid resolving and drawing thousands
      // of sub-5px captions. The settled frame restores the full text layer.
      const overview=fast&&s<.4&&marks.size>1000
      for(const mark of marks.near(-x/s-220,-y/s-90,(width-x)/s+220,(height-y)/s+90)){
        const {el,x:a,y:b}=mark
        if((a+220)*s+x<0||(a-220)*s+x>width||(b+90)*s+y<0||(b-90)*s+y>height)continue
        if(!overview&&el.matches(':hover,:focus-within'))continue
        if(!overview)mountContent(el)
        let labels=cache.get(el)
        // Class, caption and editor mutations invalidate this entry. A pure
        // translation leaves relative caption geometry and eligibility intact.
        if(!overview&&!labels&&(![...el.classList].every(k=>['er-attr-node','is-composite','is-key','is-key-white','is-partial','is-multi','is-derived','is-ak','selected','dragging'].includes(k))||el.querySelector('[contenteditable=true]')))continue
        const kind=el.className+el.dataset.ownerKind
        let paint=palette.get(kind)
        if(!paint){
          const style=getComputedStyle(el)
          const dashed=el.classList.contains('is-derived')||el.classList.contains('is-partial')||style.borderTopStyle==='dashed'
          paint={line:style.borderColor,bg:style.backgroundColor,border:parseFloat(style.borderWidth),...(dashed?{dashed:true}:{})}
          if(palette.size>=64)palette.clear()
          palette.set(kind,paint)
        }
        const {w,h}=mark
        if(!paint.border||w< h||h<=paint.border)continue
        if(overview)labels=noCaptions
        else{
          if(!labels){labels=captions(mark,paint.border,styles);cache.set(el,labels)}
          if(!labels.length)continue
        }
        const inner=el.classList.contains('is-multi')&&h>8?
          el.matches('.is-key')?(panel??=getComputedStyle(host).getPropertyValue('--panel').trim()||'#fff'):paint.line:''
        if(batch){
          let tile=tiles.get(labels)
          if(!tile||tile.inner!==inner||tile.paint!==paint){
            tile=sprite(labels,w,h,paint,inner)
            tiles.set(labels,tile)
          }
          batch.push({tile,card:{x:a+tile.dx,y:b+tile.dy,w:tile.width,h:tile.height}})
        }else paintField(c,a,b,w,h,paint,labels,inner)
        add({kind:'pill',el,x:a,y:b,w,h})
        next.add(el)
      }
      if(batch?.length){
        if(batch.length>=128){
          try{
            if(pass===undefined)pass=fieldPass()
            const matrix=c.getTransform()
            if(pass?.draw(c,batch,zoom,matrix.e,matrix.f))return true
          }catch{release();pass=null}
        }
        for(const {card,tile:t} of batch)
          paintField(c,card.x-t.dx,card.y-t.dy,t.w,t.h,t.paint,t.labels,t.inner)
      }
      return false
    }
  }
}
