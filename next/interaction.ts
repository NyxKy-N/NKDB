type Point={x:number,y:number}
type Drag={sx:number,sy:number,ox:number,oy:number,moved:boolean,el:HTMLElement}
type Item=Drag&{ntype:string,id:string}
type Attribute=Drag&{attrId:string,ax:number,ay:number,hw:number,hh:number}
type Selection={selected:{id:string,ntype:string,attrOnly:boolean}|null,selectedAttr:string|null}
type Elements=Map<string,HTMLElement>
const active=new WeakMap<Element,[HTMLElement|undefined,HTMLElement|undefined]>()
function paint(state:Selection,nodes:Elements,attrs:Elements,overlay:HTMLElement){
  const sel=state.selected
  const node=sel&&!sel.attrOnly?nodes.get(sel.id):undefined
  const attr=sel&&state.selectedAttr?attrs.get(state.selectedAttr):undefined
  const [prev,child]=active.get(overlay)||[]
  if(prev!==node)prev?.classList.remove('selected')
  if(child!==attr)child?.classList.remove('selected')
  node?.classList.toggle('selected',node.dataset.ntype===sel?.ntype)
  attr?.classList.toggle('selected',attr.dataset.nid===sel?.id)
  active.set(overlay,[node,attr])
  for(const label of overlay.querySelectorAll<HTMLElement>('.isa-label'))
    label.classList.toggle('selected',sel?.ntype==='isa'&&label.dataset.node===sel.id)
}
function select(state:Selection,ntype:string,id:string,attrId?:string){
  state.selected=ntype&&id?{ntype,id,attrOnly:!!attrId}:null
  state.selectedAttr=state.selected&&attrId||null
}
type Cache={delete(el:HTMLElement):unknown}
function move(e:PointerEvent,view:Point&{s:number},drag:Item|null,attr:Attribute|null,
  pan:{vx:number,vy:number,sx:number,sy:number,moved:boolean}|null,
  getNode:(type:string,id:string)=>Point|undefined,findAttr:(id:string)=>Point|undefined,
  markup:Cache,drawn:Cache,applyView:()=>void){
  const d=attr||drag
  if(!d){
    if(pan){
      view.x=pan.vx+e.clientX-pan.sx
      view.y=pan.vy+e.clientY-pan.sy
      pan.moved=true
      applyView()
    }
    return false
  }
  const dx=e.clientX-d.sx,dy=e.clientY-d.sy
  if(!d.moved&&Math.max(Math.abs(dx),Math.abs(dy))<=3)return false
  d.moved=true
  const child='attrId' in d
  const model=child?findAttr(d.attrId):getNode(d.ntype,d.id)
  if(!model)return false
  const unit=!child&&document.documentElement.classList.contains('ws-grid')?16:1
  const x=Math.round((d.ox+dx/view.s)/unit)*unit,y=Math.round((d.oy+dy/view.s)/unit)*unit
  if(model.x===x&&model.y===y)return false
  model.x=x
  model.y=y
  if(child){
    Object.assign(model,{ox:d.ax,oy:d.ay})
    drawn.delete(d.el)
  }else markup.delete(d.el)
  d.el.style.transform='translate('+(x-(child?d.hw:0))+'px,'+(y-(child?d.hh:0))+'px)'
  return true
}
function rename(span:HTMLElement|null,old:string,apply:(v:string)=>void,markup:Cache,
  live:{active:boolean,update:(immediate:boolean)=>void},save:()=>void){
  if(!span||span.isContentEditable)return
  const owner=span.closest<HTMLElement>('[data-node],[data-attr-node]')
  if(owner)markup.delete(owner)
  span.contentEditable='true'
  span.textContent=old
  span.focus()
  window.getSelection()?.selectAllChildren(span)
  const controller=new AbortController()
  const signal=controller.signal
  const text=()=>span.textContent?.trim()||''
  let streamed=old
  function publish(value:string){
    if(live.active&&value&&value!==streamed){
      streamed=value
      apply(value)
      live.update(true)
    }
  }
  function finish(commit:boolean){
    if(signal.aborted||!span)return
    controller.abort()
    const value=commit&&text()||old
    span.removeAttribute('contenteditable')
    span.textContent=value
    if(value!==old){
      apply(value)
      save()
    }else publish(old)
  }
  document.addEventListener('pointerdown',e=>{
    if(!span.contains(e.target as Node))finish(true)
  },{capture:true,signal})
  span.addEventListener('keydown',e=>{
    e.stopPropagation()
    if(!e.isComposing&&(e.key==='Enter'||e.key==='Escape')){
      e.preventDefault()
      finish(e.key==='Enter')
    }
  },{signal})
  span.addEventListener('input',e=>{if(!(e as InputEvent).isComposing)publish(text())},{signal})
  span.addEventListener('compositionend',()=>publish(text()),{signal})
  span.addEventListener('blur',()=>finish(true),{signal})
}
Object.assign(window,{nkInteraction:{paint,select,move,rename}})
export {}
