import {springOpen,springClose} from './container-motion'
// Only geometry crosses an interaction boundary. Never copy a form or canvas.
export const shared=()=>!!window.nkMotion?.enabled('shared')&&!document.documentElement.hasAttribute('data-room-static')&&!matchMedia('(prefers-reduced-motion:reduce)').matches
const borders=new WeakMap<HTMLElement,HTMLElement>()
const flights=new WeakMap<HTMLElement,Animation>()
export function flip(el:HTMLElement,from:DOMRect,to:DOMRect,kind:string,reverse=false){
  if(!shared()||!from.width||!from.height||!to.width||!to.height||!el.animate)return
  const dx=from.x-to.x,dy=from.y-to.y
  if(Math.abs(dx)+Math.abs(dy)+Math.abs(from.width-to.width)+Math.abs(from.height-to.height)<1)return
  flights.get(el)?.cancel()
  const a={transformOrigin:'0 0',transform:'translate('+dx+'px,'+dy+'px) scale('+from.width/to.width+','+from.height/to.height+')',opacity:kind==='cards'?1:.45}
  const b={transformOrigin:'0 0',transform:'none',opacity:1}
  const m=window.nkMotion!
  const flight=m.track(el.animate(reverse?[b,a]:[a,b],{duration:m.ms(reverse?205:310),easing:reverse?springClose:springOpen}))
  flight.id='nk-'+kind
  flights.set(el,flight)
  const done=()=>{if(flights.get(el)===flight)flights.delete(el)}
  flight.finished.then(done,done)
  return flight
}
export function stopFlip(el:HTMLElement){flights.get(el)?.cancel()}
export function stopFrame(el:HTMLElement){
  const old=borders.get(el)
  if(old){stopFlip(old);old.remove();borders.delete(el)}
  stopFlip(el)
}
export function frame(el:HTMLElement,from:DOMRect,kind:string){
  if(!shared()||!el.isConnected)return
  stopFrame(el)
  const to=el.getBoundingClientRect()
  if(!to.width||!to.height)return
  // The minimap already has its own rim, including in its circular state.
  if(kind==='minimap'){
    flip(el,from,to,kind+'-surface')
    return
  }
  const layer=document.createElement('i')
  layer.inert=true
  layer.ariaHidden='true'
  layer.className='nk-shared-frame'
  Object.assign(layer.style,{left:to.x+'px',top:to.y+'px',width:to.width+'px',height:to.height+'px'})
  borders.set(el,layer)
  document.body.append(layer)
  const a=flip(layer,from,to,kind)
  if(!a)return layer.remove()
  // Carry the actual panel with the border; its layout is already final.
  // Leave the editor world and the underlying canvas hit coordinates untouched.
  flip(el,from,to,kind+'-surface')
  const done=()=>{layer.remove();if(borders.get(el)===layer)borders.delete(el)}
  a.finished.then(done,done)
}

export function rearrange(root:Element,attribute:string){
  const m=window.nkMotion
  if(!m?.enabled('layout')||!shared()||document.documentElement.hasAttribute('data-nk-economy'))return ()=>{}
  const visible=()=>{
    const all=root.querySelectorAll<HTMLElement>('['+attribute+']')
    if(all.length>120)return []
    return Array.from(all,el=>({el,id:el.getAttribute(attribute)!,rect:el.getBoundingClientRect()}))
      .filter(x=>x.rect.bottom>0&&x.rect.top<innerHeight)
  }
  const old=new Map(visible().map(x=>[x.id,x.rect]))
  return ()=>{
    if(!old.size||!root.isConnected)return
    for(const {el,id,rect} of visible()){
      const from=old.get(id)
      if(from)flip(el,from,rect,'reorder')
      else m.enter(el,'row')
    }
  }
}
