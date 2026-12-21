import {index,nearest,type Shape} from './snap-index'
type XY={x:number,y:number}
type Branch={n:Partial<XY>&{id:string,bx?:number,by?:number,ox:number,oy:number},ox:number,oy:number}
type Origin={sx:number,sy:number,pointerId:number}
type Shift=Origin&{ox:number,oy:number}
type Card=Origin&{moved:boolean,el:HTMLElement,snap?:ReturnType<typeof alignment>}&(
  {cid:string,ox:number,oy:number}|{id:string,items:Branch[],elements:Map<string,HTMLElement>})
type Context={
  boxes:()=>Map<string,Shape>,
  root:HTMLElement,canvasEl:HTMLElement,state:{view:XY&{s:number}},applyView:()=>void,
  room:{lease:(id:string)=>boolean},busy:()=>void,
  elements?:Map<string,HTMLElement>,moveCard?:(id:string,col:XY,el:HTMLElement)=>void,
  getCol?:(id:string)=>XY|undefined,subtreeOf?:(id:string)=>Branch[],
  renderNodes?:()=>void,renderEdges:()=>void,pushNow:()=>void,finish?:(id:string)=>void
}
function start(e:PointerEvent,c:Context):{card?:Card,pan?:Shift}|undefined{
  if(e.button!==0||!(e.target instanceof Element))return
  if(e.target.closest('button,a,input,select,textarea,[contenteditable=true],[data-act],[data-bind],.zoom-chip'))return
  const origin={pointerId:e.pointerId,sx:e.clientX,sy:e.clientY}
  const el=e.target.closest<HTMLElement>(c.getCol?'.noer-node':'.ra-node')
  if(!el){
    if(e.target.closest('.noer-card'))return
    c.canvasEl.classList.add('panning')
    return {pan:{...origin,ox:c.state.view.x,oy:c.state.view.y}}
  }
  if(c.getCol){
    const cid=el.dataset.col
    const model=cid&&c.getCol(cid)
    if(!cid||!model)return
    if(!c.room.lease(cid)){c.busy();return}
    return {card:{...origin,cid,ox:model.x,oy:model.y,moved:false,el}}
  }
  const id=el.dataset.node
  if(!id||!c.subtreeOf||!c.elements)return
  if(!c.room.lease(id)){c.busy();return}
  const elements=c.elements
  el.classList.add('dragging')
  e.preventDefault()
  return {card:{...origin,id,items:c.subtreeOf(id),elements,moved:false,el}}
}
function offset(d:Card,dx:number,dy:number,c:Context){
  if('cid' in d){
    const col=c.getCol?.(d.cid)
    if(!col)return
    col.x=d.ox+dx;col.y=d.oy+dy
    if(c.moveCard)c.moveCard(d.cid,col,d.el)
    else c.renderNodes?.()
  }else for(const {n,ox,oy} of d.items){
    n.ox=ox+dx;n.oy=oy+dy
    n.x=(n.bx||0)+n.ox;n.y=(n.by||0)+n.oy
    const el=d.elements.get(n.id)
    if(el){el.style.left=n.x+'px';el.style.top=n.y+'px'}
  }
  c.renderEdges()
}
// Cache the sorted axes once per drag. Exclude every descendant in a
// moving subtree so that it cannot snap back to its own starting point.
function alignment(d:Card,boxes:Map<string,Shape>){
  const origin=boxes.get('cid' in d?d.cid:d.id)
  if(!origin)return (x:number,y:number)=>({x,y})
  if('cid' in d)boxes.delete(d.cid)
  else for(const {n} of d.items)boxes.delete(n.id)
  const axes=index([...boxes.values()],origin)
  return (x:number,y:number,scale:number)=>{
    const tolerance=4/scale
    const a=nearest(axes.x,origin.x+x,tolerance)
    const b=nearest(axes.y,origin.y+y,tolerance)
    return {x:a?a.value-origin.x:x,y:b?b.value-origin.y:y}
  }
}
function move(e:PointerEvent,d:Card|null,p:Shift|null,c:Context){
  const gesture=d||p
  if(!gesture||gesture.pointerId!==e.pointerId||!c.root.isConnected||!c.root.offsetParent)return
  const dx=e.clientX-gesture.sx,dy=e.clientY-gesture.sy,v=c.state.view
  if(d){
    if(!d.moved&&Math.abs(dx)+Math.abs(dy)<=3)return
    d.moved=true
    if(e.altKey)offset(d,dx/v.s,dy/v.s,c)
    else{
      d.snap??=alignment(d,c.boxes())
      const delta=d.snap(dx/v.s,dy/v.s,v.s)
      offset(d,delta.x,delta.y,c)
    }
  }else if(p){
    v.x=p.ox+dx;v.y=p.oy+dy
    c.applyView()
  }
}
function end(e:Event,d:Card|null,p:Shift|null,c:Context){
  const cancel=e.type!=='pointerup'
  if(p){
    c.canvasEl.classList.remove('panning')
    if(cancel){Object.assign(c.state.view,{x:p.ox,y:p.oy});c.applyView()}
  }
  if(!d)return
  d.el.classList.remove('dragging')
  c.room.lease('')
  if(!d.moved)return
  if(cancel)offset(d,0,0,c)
  else if('id' in d)c.finish?.(d.id)
  else {c.pushNow();c.renderNodes?.();c.renderEdges()}
}

export function bindCards(c:Context,signal:AbortSignal){
  let card:Card|null=null,pan:Shift|null=null
  function finish(e:Event){
    const owner=card||pan
    if(!owner||e.type.startsWith('pointer')&&(e as PointerEvent).pointerId!==owner.pointerId)return
    const d=card,p=pan
    card=pan=null
    end(e,d,p,c)
  }
  c.canvasEl.addEventListener('pointerdown',e=>{
    if(card||pan)return
    const gesture=start(e,c)
    card=gesture?.card??null
    pan=gesture?.pan??null
  },{signal})
  window.addEventListener('pointermove',e=>{if(card||pan)move(e,card,pan,c)},{signal})
  for(const name of ['pointerup','pointercancel','blur','pagehide'])window.addEventListener(name,finish,{signal})
  signal.addEventListener('abort',finish,{once:true})
  return {
    busy:()=>!!card,
    interrupt:()=>finish(new Event('cancel')),
    cancel(id:string){
      if(card&&('cid' in card?card.cid:card.id)===id)finish(new Event('cancel'))
    }
  }
}
