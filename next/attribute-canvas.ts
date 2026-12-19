import {translation} from './translation'
import {ViewportIndex} from './viewport-index'
import {elementSize,captionAnchor,textWidth} from './dimensions'
type Mark={el:HTMLElement,x:number,y:number,w:number,h:number}
type Caption={underline:string,offset:number,x:number,y:number,w:number,h:number,text:string,font:string,ink:string,bg:string}
function captions({el,w,h}:Mark,border:number){
  const labels:Caption[]=[]
  for(const label of el.children){
    if(!(label instanceof HTMLElement))return []
    const badge=label.classList.contains('er-attr-card')
    if(!badge&&!label.classList.contains('er-attr-name'))return []
    const style=getComputedStyle(label)
    if(style.display==='none')continue
    const font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily
    const text=label.textContent||''
    const horizontal=parseFloat(style.paddingLeft)+parseFloat(style.borderLeftWidth)
    const vertical=parseFloat(style.paddingTop)+parseFloat(style.borderTopWidth)
    const width=textWidth(text,font)+2*horizontal
    const height=parseFloat(style.lineHeight)+2*vertical
    if(!Number.isFinite(width+height)||!['none','underline'].includes(style.textDecorationLine))return []
    const anchor=captionAnchor(el.dataset.dir||'up',w,h,badge,height,border)
    const [dx,dy]=label.style.translate.split(/\s+/).map(parseFloat)
    const x=w/2+anchor.x+(dx||0)-(anchor.align==='end'?width:anchor.align==='middle'?width/2:0)
    const y=h/2+anchor.y+(dy||0)-height/2
    labels.push({underline:style.textDecorationLine==='underline'?style.textDecorationStyle:'',
      offset:parseFloat(style.textUnderlineOffset)||2,text,font,ink:style.color,bg:style.backgroundColor,
      x,y,w:width,h:height})
  }
  return labels
}
export function attributes(host:HTMLElement,schedule:()=>void){
  const marks=new ViewportIndex<HTMLElement,Mark>()
  let cache=new WeakMap<HTMLElement,Caption[]>()
  function update(el:HTMLElement){
    if(el.parentElement!==host||!el.hasAttribute('data-attr-node'))return
    const m=translation(el.style.transform)
    marks.set(el,{el,x:m.e,y:m.f,...elementSize(el)})
  }
  const observer=new MutationObserver(records=>{
    const updates=new Set<HTMLElement>()
    for(const r of records){
      if(r.target===host){
        for(const n of r.removedNodes)if(n instanceof HTMLElement)marks.delete(n)
        for(const n of r.addedNodes)if(n instanceof HTMLElement)updates.add(n)
      }else{
        const target=r.target instanceof Element?r.target:r.target.parentElement
        const n=target instanceof HTMLElement&&target.parentElement===host&&target.hasAttribute('data-attr-node')
          ?target:target?.closest<HTMLElement>('[data-attr-node]')
        if(!n)continue
        if(r.attributeName!=='style'||n!==target)cache.delete(n)
        updates.add(n)
      }
    }
    for(const n of updates)update(n)
    schedule()
  })
  observer.observe(host,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class','style','data-dir','contenteditable']})
  for(const n of host.children)if(n instanceof HTMLElement)update(n)
  for(const type of ['pointerover','pointerout','focusin','focusout'])host.addEventListener(type,schedule)
  return {
    reset(){cache=new WeakMap()},
    destroy(){
      observer.disconnect()
      for(const type of ['pointerover','pointerout','focusin','focusout'])host.removeEventListener(type,schedule)
    },
    draw(c:CanvasRenderingContext2D,x:number,y:number,s:number,width:number,height:number,next:Set<HTMLElement>,add:(s:{kind:"pill",el:HTMLElement,x:number,y:number,w:number,h:number})=>void){
      const palette=new Map<string,{line:string,bg:string,border:number}>()
      for(const mark of marks.near(-x/s-220,-y/s-90,(width-x)/s+220,(height-y)/s+90)){
        const {el,x:a,y:b}=mark
        if((a+220)*s+x<0||(a-220)*s+x>width||(b+90)*s+y<0||(b-90)*s+y>height)continue
        if(![...el.classList].every(k=>['er-attr-node','is-composite','is-key','is-key-white','is-partial','is-multi','selected','dragging'].includes(k))||el.matches(':hover,:focus-within')||el.querySelector('[contenteditable=true]'))continue
        const kind=el.className+el.dataset.ownerKind
        let paint=palette.get(kind)
        if(!paint){
          const style=getComputedStyle(el)
          paint={line:style.borderColor,bg:style.backgroundColor,border:parseFloat(style.borderWidth)}
          palette.set(kind,paint)
        }
        const {w,h}=mark
        if(!paint.border||w< h||h<=paint.border)continue
        let labels=cache.get(el)
        if(!labels){labels=captions(mark,paint.border);cache.set(el,labels)}
        if(!labels.length)continue
        const d=paint.border/2
        c.beginPath();c.roundRect(a+d,b+d,w-2*d,h-2*d,h/2)
        c.fillStyle=paint.bg;c.strokeStyle=paint.line;c.lineWidth=paint.border;c.fill();c.stroke()
        if(el.classList.contains('is-multi')&&h>8){
          c.beginPath();c.roundRect(a+3,b+3,w-6,h-6,h/2-3)
          c.strokeStyle=el.matches('.is-key,.is-partial')?getComputedStyle(host).getPropertyValue('--panel').trim()||'#fff':paint.line
          c.lineWidth=1;c.stroke()
        }
        for(const l of labels){
          c.font=l.font;c.fillStyle=l.bg;c.fillRect(a+l.x,b+l.y,l.w,l.h)
          c.fillStyle=l.ink;c.fillText(l.text,a+l.x+l.w/2,b+l.y+l.h/2,l.w)
          if(l.underline){
            const m=c.measureText(l.text),half=Math.min(m.width,l.w)/2
            const mid=a+l.x+l.w/2,base=b+l.y+l.h/2+m.actualBoundingBoxDescent+l.offset
            c.strokeStyle=l.ink;c.lineWidth=1
            if(l.underline==='dashed')c.setLineDash([3,2])
            c.beginPath();c.moveTo(mid-half,base);c.lineTo(mid+half,base);c.stroke()
            c.setLineDash([])
          }
        }
        add({kind:'pill',el,x:a,y:b,w,h})
        next.add(el)
      }
    }
  }
}
