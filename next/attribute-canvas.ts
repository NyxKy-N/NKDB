import {ViewportIndex} from './viewport-index'
import {captionAnchor,textWidth} from './dimensions'
type Mark={el:HTMLElement,x:number,y:number,w:number,h:number}
type Caption={metrics?:{half:number,descent:number},underline:string,offset:number,x:number,y:number,w:number,h:number,text:string,font:string,ink:string,bg:string}
type TextPaint=Pick<Caption,'font'|'underline'|'offset'|'ink'|'bg'|'h'>&{pad:number}
function captions({el,w,h}:Mark,border:number,styles:Map<string,TextPaint>){
  const labels:Caption[]=[]
  for(const label of el.children){
    if(!(label instanceof HTMLElement))return []
    const badge=label.classList.contains('er-attr-card')
    if(!badge&&!label.classList.contains('er-attr-name'))return []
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
        offset:parseFloat(style.textUnderlineOffset)||2,ink:style.color,bg:style.backgroundColor}
      if(styles.size>=128)styles.clear()
      styles.set(key,paint)
    }
    const text=label.textContent||'',height=paint.h
    const width=textWidth(text,paint.font)+2*paint.pad
    const anchor=captionAnchor(el.dataset.dir||'up',w,h,badge,height,border)
    const [dx,dy]=label.style.translate.split(/\s+/).map(parseFloat)
    const x=w/2+anchor.x+(dx||0)-(anchor.align==='end'?width:anchor.align==='middle'?width/2:0)
    const y=h/2+anchor.y+(dy||0)-height/2
    labels.push({...paint,text,x,y,w:width})
  }
  return labels
}
export function attributes(host:HTMLElement,schedule:()=>void){
  const marks=new ViewportIndex<HTMLElement,Mark>()
  const palette=new Map<string,{line:string,bg:string,border:number}>()
  const styles=new Map<string,TextPaint>()
  let cache=new WeakMap<HTMLElement,Caption[]>()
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
      if(r.target===host){
        // Vue may move a keyed child within this host without a fresh layout.
        for(const n of r.removedNodes)if(n instanceof HTMLElement&&n.parentElement!==host)marks.delete(n)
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
    mark,reset(){palette.clear();styles.clear();cache=new WeakMap()},
    destroy(){
      observer.disconnect();marks.clear()
      for(const type of ['pointerover','pointerout','focusin','focusout'])host.removeEventListener(type,schedule)
    },
    draw(c:CanvasRenderingContext2D,x:number,y:number,s:number,width:number,height:number,next:Set<HTMLElement>,add:(s:{kind:"pill",el:HTMLElement,x:number,y:number,w:number,h:number})=>void){

      let panel:string|undefined,font:string|undefined
      for(const mark of marks.near(-x/s-220,-y/s-90,(width-x)/s+220,(height-y)/s+90)){
        const {el,x:a,y:b}=mark
        if((a+220)*s+x<0||(a-220)*s+x>width||(b+90)*s+y<0||(b-90)*s+y>height)continue
        if(el.matches(':hover,:focus-within'))continue
        let labels=cache.get(el)
        // Class, caption and editor mutations invalidate this entry. A pure
        // translation leaves relative caption geometry and eligibility intact.
        if(!labels&&(![...el.classList].every(k=>['er-attr-node','is-composite','is-key','is-key-white','is-partial','is-multi','selected','dragging'].includes(k))||el.querySelector('[contenteditable=true]')))continue
        const kind=el.className+el.dataset.ownerKind
        let paint=palette.get(kind)
        if(!paint){
          const style=getComputedStyle(el)
          paint={line:style.borderColor,bg:style.backgroundColor,border:parseFloat(style.borderWidth)}
          if(palette.size>=64)palette.clear()
          palette.set(kind,paint)
        }
        const {w,h}=mark
        if(!paint.border||w< h||h<=paint.border)continue
        if(!labels){labels=captions(mark,paint.border,styles);cache.set(el,labels)}
        if(!labels.length)continue
        const d=paint.border/2
        c.beginPath();c.roundRect(a+d,b+d,w-2*d,h-2*d,h/2)
        c.fillStyle=paint.bg;c.strokeStyle=paint.line;c.lineWidth=paint.border;c.fill();c.stroke()
        if(el.classList.contains('is-multi')&&h>8){
          c.beginPath();c.roundRect(a+3,b+3,w-6,h-6,h/2-3)
          c.strokeStyle=el.matches('.is-key,.is-partial')?(panel??=getComputedStyle(host).getPropertyValue('--panel').trim()||'#fff'):paint.line
          c.lineWidth=1;c.stroke()
        }
        for(const l of labels){
          if(font!==l.font)c.font=font=l.font
          c.fillStyle=l.bg;c.fillRect(a+l.x,b+l.y,l.w,l.h)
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
        add({kind:'pill',el,x:a,y:b,w,h})
        next.add(el)
      }
    }
  }
}
