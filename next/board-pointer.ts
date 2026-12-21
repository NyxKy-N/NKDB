import type {Snap} from './er-guides'
import {resolve} from './hits'
type Point={x:number,y:number}
type Shape=Point&{id:string}
type Label={id:string,labelX?:number,labelY?:number,bendX?:number,bendY?:number}
type Context={
 previousView:()=>void,
 track:(el:HTMLElement,x:number,y:number)=>void,nodeById:Map<string,HTMLElement>,
 guides:Snap,geometry:()=>Record<string,Point&{w:number,h:number}>,
 root:HTMLElement,canvas:HTMLElement,world:HTMLElement,state:{view:Point&{s:number},selected?:{id:string}|null,
 model:{relationships:{participants:Label[]}[]}},ids:Set<string>,live:{active:boolean,lease:(id:string|string[])=>boolean,cursor:(p:Point&{selected:string,view:Point,editing:boolean})=>void},
 locked:(id:string)=>boolean,select:(type:string,id:string)=>void,findAttr:(id:string)=>Label|null|undefined,
 selected:()=>Shape[],list:()=>Shape[],paint:()=>void,refresh:()=>void,applyView:()=>void,fitView:()=>void,
 edges:()=>void,changed:()=>void,copy:()=>void,paste:()=>void,lock:()=>void,panel:(search:boolean)=>void,
 jump:(x:number,y:number)=>void,inField:(e:KeyboardEvent)=>boolean,cancelFollow:()=>void,space:(active:boolean)=>void,
 busy:()=>void,occupied:()=>boolean
}
type Entry={n:Shape,x:number,y:number,el?:HTMLElement}
type Gesture={id:number,start:Point}&(
 {kind:'box',el:HTMLElement,original:string[],bounds:(Point&{id:string,w:number,h:number})[]}|
 {kind:'pan',origin:Point}|
 {kind:'label',a:Label,x:'bendX'|'labelX',y:'bendY'|'labelY',ox?:number,oy?:number}|
 {kind:'group',nodes:Entry[],origin:Point})
function point(canvas:HTMLElement,v:Point&{s:number},e:MouseEvent){
  const r=canvas.getBoundingClientRect()
  return {x:(e.clientX-r.left-canvas.clientLeft+canvas.scrollLeft-v.x)/v.s,
    y:(e.clientY-r.top-canvas.clientTop+canvas.scrollTop-v.y)/v.s}
}
function bind(c:Context){
  const {root,canvas,world,state,ids,live}=c
  const controller=new AbortController(),signal=controller.signal
  let gesture:Gesture|undefined,space=false,frame=0,last:Point|undefined
  const active=()=>root.isConnected&&document.body.dataset.route==='er'
  const stop=(e:Event)=>{e.preventDefault();e.stopImmediatePropagation()}
  function begin(e:PointerEvent){
    if(!(e.target instanceof Element)||e.button!==0||e.target.closest('.nk-map,[contenteditable=true],.ws-note'))return
    if(gesture||c.occupied()){stop(e);return}
    c.cancelFollow()
    const hit=resolve(canvas,e)
    if(hit?.kind==='isa'||hit?.kind==='key')return
    const owner=hit?.el||e.target
    const node=owner.closest<HTMLElement>('[data-node]'),attr=owner.closest<HTMLElement>('[data-attr-node]'),card=owner.closest<HTMLElement>('[data-pid]')
    const id=e.pointerId
    if(attr&&c.locked(attr.dataset.nid!)){stop(e);c.select(attr.dataset.nk!,attr.dataset.nid!);return}
    if(card&&e.altKey&&c.locked(card.dataset.relId!)){stop(e);return}
    if(e.altKey&&(attr||card)){
      const a=attr?c.findAttr(attr.dataset.attrId!):state.model.relationships.find(r=>r.participants.some(p=>p.id===card?.dataset.pid))?.participants.find(p=>p.id===card?.dataset.pid)
      if(a){
        stop(e)
        if(!live.lease(a.id))return c.busy()
        const bend=e.shiftKey&&card,x=bend?'bendX':'labelX',y=bend?'bendY':'labelY'
        gesture={id,kind:'label',start:point(canvas,state.view,e),a,x,y,ox:a[x],oy:a[y]}
        return
      }
    }
    if(e.target.closest('button,input,textarea,select,a'))return
    if(space){
      stop(e)
      gesture={id,kind:'pan',start:{x:e.clientX,y:e.clientY},origin:{x:state.view.x,y:state.view.y}}
      return
    }
    if(e.shiftKey){
      stop(e)
      if(node){
        const key=node.dataset.node!
        if(ids.has(key))ids.delete(key);else ids.add(key)
        c.paint()
        return
      }
      const el=document.createElement('div')
      el.className='ws-box';world.append(el)
      const geometry=c.geometry()
      const bounds=c.list().map(({x,y,id})=>{
        const {w,h}=geometry[id]||{w:156,h:48}
        return {x,y,id,w,h}
      })
      gesture={id,kind:'box',el,start:point(canvas,state.view,e),original:[...ids],bounds}
      return
    }
    if(node){
      const key=node.dataset.node!
      if(!ids.has(key)&&ids.size){ids.clear();c.paint()}
      if(c.locked(key)){stop(e);c.select(node.dataset.ntype!,key);return}
      if(e.altKey){stop(e);ids.add(key);c.copy();c.paste();return}
      if(ids.size>1){
        stop(e)
        const chosen=c.selected().filter(n=>!c.locked(n.id))
        if(!chosen.length||!live.lease(chosen.map(n=>n.id)))return c.busy()
        const map=c.nodeById
        gesture={id,kind:'group',origin:{x:Math.min(...chosen.map(n=>n.x)),y:Math.min(...chosen.map(n=>n.y))},start:point(canvas,state.view,e),nodes:chosen.map(n=>({n,x:n.x,y:n.y,el:map.get(n.id)}))}
      }
    }else if(!attr&&ids.size){ids.clear();c.paint()}
  }
  function publish(){
    frame=0
    if(!last||!live.active||!active())return
    live.cursor({...last,view:{...state.view},selected:state.selected?.id||'',editing:!!root.querySelector('[contenteditable=true]')})
  }
  function queue(e:MouseEvent){
    if(!live.active||!(e.target instanceof Node)||!canvas.contains(e.target))return
    last=point(canvas,state.view,e)
    if(!frame)frame=requestAnimationFrame(publish)
  }
  function group(nodes:Entry[],dx:number,dy:number){
    for(const {n,x,y,el} of nodes){
      n.x=dx?Math.round(x+dx):x;n.y=dy?Math.round(y+dy):y
      if(el){c.track(el,n.x,n.y);el.style.transform='translate('+n.x+'px,'+n.y+'px)'}
    }
    c.edges()
  }
  function move(e:PointerEvent){
    if(!active())return
    queue(e)
    const g=gesture
    if(!g||e.pointerId!==g.id)return
    if(g.kind==='pan'){
      state.view.x=g.origin.x+e.clientX-g.start.x
      state.view.y=g.origin.y+e.clientY-g.start.y
      c.applyView()
      return
    }
    const p=point(canvas,state.view,e),dx=p.x-g.start.x,dy=p.y-g.start.y
    if(g.kind==='group'){
      const q=c.guides.project(e,g,{x:g.origin.x+dx,y:g.origin.y+dy},{moving:ids})
      group(g.nodes,q.x-g.origin.x,q.y-g.origin.y)
    }
    else if(g.kind==='label'){
      const anchor={x:g.start.x-(g.ox||0),y:g.start.y-(g.oy||0)}
      const q=c.guides.project(e,g,p,{field:g.a.id,anchor})
      g.a[g.x]=Math.round(q.x-anchor.x);g.a[g.y]=Math.round(q.y-anchor.y)
      c.edges()
    }else{
      const x=Math.min(p.x,g.start.x),y=Math.min(p.y,g.start.y),w=Math.abs(dx),h=Math.abs(dy)
      Object.assign(g.el.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'})
      ids.clear()
      for(const b of g.bounds)if(b.x<=x+w&&b.y<=y+h&&b.x+b.w>=x&&b.y+b.h>=y)ids.add(b.id)
      c.paint()
    }
  }
  function finish(cancel:boolean,yielded=false){
    const g=gesture
    gesture=undefined
    if(!g)return
    c.guides.clear()
    if(g.kind==='box'){
      g.el.remove()
      if(cancel){ids.clear();g.original.forEach(id=>ids.add(id));c.paint()}
    }else if(g.kind==='pan'){
      if(cancel){Object.assign(state.view,g.origin);c.applyView()}
    }else{
      if(!yielded)live.lease('')
      if(!cancel){c.changed();return}
      if(g.kind==='group')group(g.nodes,0,0)
      else{
        if(g.ox===undefined)delete g.a[g.x];else g.a[g.x]=g.ox
        if(g.oy===undefined)delete g.a[g.y];else g.a[g.y]=g.oy
        c.edges()
      }
    }
  }
  function up(e:PointerEvent){if(gesture?.id===e.pointerId)finish(e.type==='pointercancel')}
  function releaseSpace(){if(space){space=false;c.space(false);c.paint()}}
  canvas.addEventListener('pointerdown',begin,{capture:true,signal})
  canvas.addEventListener('click',queue,{signal})
  window.addEventListener('pointermove',move,{signal})
  window.addEventListener('pointerup',up,{signal})
  window.addEventListener('pointercancel',up,{signal})
  window.addEventListener('blur',()=>{finish(true);releaseSpace()},{signal})
  window.addEventListener('keyup',e=>{if(e.code==='Space')releaseSpace()},{signal})
  document.addEventListener('keydown',e=>{
    if(!active()||c.root.inert||e.altKey||e.isComposing||e.keyCode===229||e.defaultPrevented||c.inField(e)||document.querySelector('dialog[open],#modalHost .modal-backdrop'))return
    const k=e.key.toLowerCase()
    if(e.code==='Space'){
      // Keep native keyboard activation on the dock controls above the board.
      if(e.target instanceof Element && e.target.closest('.side-toggle,#erEdgeMenu button'))return
      stop(e);space=true;c.space(true);c.paint();return
    }
    if(e.ctrlKey||e.metaKey){
      const fn=({c:c.copy,v:c.paste,l:c.lock,f:()=>c.panel(true)} as Record<string,()=>void>)[k]
      if(fn){stop(e);fn();return}
    }
    if(!e.ctrlKey&&!e.metaKey&&e.shiftKey&&e.code==='KeyV'){stop(e);if(!e.repeat&&!gesture&&!c.occupied())c.previousView()}
    if(e.shiftKey&&e.code==='Digit1'){stop(e);c.fitView()}
    if(e.shiftKey&&e.code==='Digit2'){stop(e);const n=c.selected()[0];if(n)c.jump(n.x+85,n.y+40)}
    if(k==='escape'){finish(true);ids.clear();c.cancelFollow();c.paint()}
  },{capture:true,signal})
  let hover:string|undefined
  canvas.addEventListener('pointerover',e=>{
    if(!(e.target instanceof Element))return
    const id=e.target.closest<HTMLElement>('[data-node]')?.dataset.node
    if(id===hover)return
    hover=id
    for(const path of canvas.querySelectorAll<SVGElement>('[data-from]'))
      path.classList.toggle('ws-hover',!!id&&(path.dataset.from===id||path.dataset.to===id))
  },{signal})
  return {
    busy:()=>!!gesture,cancel:()=>finish(true),
    yieldDrag(id:string|string[]){
      if((gesture?.kind==='group'&&Array.isArray(id))||(gesture?.kind==='label'&&gesture.a.id===id)){
        finish(true,true);return true
      }
      return false
    },
    destroy(){controller.abort();cancelAnimationFrame(frame);finish(true)}
  }
}
export {bind,point,type Context}
