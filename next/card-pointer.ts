type XY={x:number,y:number}
type Branch={n:XY&{id:string,bx?:number,by?:number,ox:number,oy:number},ox:number,oy:number}
type Origin={sx:number,sy:number,pointerId:number}
type Shift=Origin&{ox:number,oy:number}
type Card=Origin&{moved:boolean,el:HTMLElement}&(
  {cid:string,ox:number,oy:number}|{id:string,items:Branch[],elements:Map<string,HTMLElement>})
type Context={
  root:HTMLElement,canvasEl:HTMLElement,state:{view:XY&{s:number}},applyView:()=>void,
  room:{lease:(id:string)=>boolean},busy:()=>void,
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
  if(!id||!c.subtreeOf)return
  if(!c.room.lease(id)){c.busy();return}
  const elements=new Map<string,HTMLElement>()
  for(const node of c.root.querySelectorAll<HTMLElement>('.ra-node[data-node]'))elements.set(node.dataset.node!,node)
  el.classList.add('dragging')
  e.preventDefault()
  return {card:{...origin,id,items:c.subtreeOf(id),elements,moved:false,el}}
}
function offset(d:Card,dx:number,dy:number,c:Context){
  if('cid' in d){
    const col=c.getCol?.(d.cid)
    if(!col)return
    col.x=d.ox+dx;col.y=d.oy+dy
    c.renderNodes?.()
  }else for(const {n,ox,oy} of d.items){
    n.ox=ox+dx;n.oy=oy+dy
    n.x=(n.bx||0)+n.ox;n.y=(n.by||0)+n.oy
    const el=d.elements.get(n.id)
    if(el){el.style.left=n.x+'px';el.style.top=n.y+'px'}
  }
  c.renderEdges()
}
function move(e:PointerEvent,d:Card|null,p:Shift|null,c:Context){
  const gesture=d||p
  if(!gesture||gesture.pointerId!==e.pointerId||!c.root.isConnected||!c.root.offsetParent)return
  const dx=e.clientX-gesture.sx,dy=e.clientY-gesture.sy,v=c.state.view
  if(d){
    if(!d.moved&&Math.abs(dx)+Math.abs(dy)<=3)return
    d.moved=true
    offset(d,dx/v.s,dy/v.s,c)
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
Object.assign(window,{nkCardPointer:{start,move,end}})
export {}
