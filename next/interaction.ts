import {resolve} from './hits'
type Point={x:number,y:number}
type Drag={model:Point,sx:number,sy:number,ox:number,oy:number,moved:boolean,el:HTMLElement}
type Item=Drag&{ntype:string,id:string}
type Attribute=Omit<Drag,"model">&{model:Position}&{attrId:string,ax:number,ay:number,hw:number,hh:number}
type Selection={selected:{id:string,ntype:string,attrOnly?:boolean}|null,selectedAttr:string|null}
type Elements=Map<string,HTMLElement>
const active=new WeakMap<Element,[HTMLElement|undefined,HTMLElement|undefined]>()
function paint(state:Selection,nodes:Elements,attrs:Elements,overlay:HTMLElement,isaLabels:ReadonlyMap<string,HTMLElement>){
  const sel=state.selected
  const node=sel&&!sel.attrOnly?(sel.ntype==='isa'?isaLabels:nodes).get(sel.id):undefined
  const attr=sel&&state.selectedAttr?attrs.get(state.selectedAttr):undefined
  const [prev,child]=active.get(overlay)||[]
  if(prev!==node)prev?.classList.remove('selected')
  if(child!==attr)child?.classList.remove('selected')
  node?.classList.toggle('selected',node.dataset.ntype===sel?.ntype)
  attr?.classList.toggle('selected',attr.dataset.nid===sel?.id)
  active.set(overlay,[node,attr])
}
function select(state:Selection,ntype:string|null,id?:string,attrId?:string|null){
  state.selected=ntype&&id?{ntype,id,attrOnly:!!attrId}:null
  state.selectedAttr=state.selected&&attrId||null
}
type Cache={delete(el:HTMLElement):unknown}
function move(e:PointerEvent,view:Point&{s:number},drag:Item|null,attr:Attribute|null,
  pan:{vx:number,vy:number,sx:number,sy:number,moved:boolean}|null,
  drawn:Cache,applyView:()=>void,guides:import('./er-guides').Snap){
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
  const model=d.model
  if(!model)return false
  const unit=!child&&!e.ctrlKey&&!e.metaKey&&document.documentElement.classList.contains('ws-grid')?16:1
  const raw={x:d.ox+dx/view.s,y:d.oy+dy/view.s}
  const target=guides.project(e,d,raw,child?{field:d.attrId,anchor:{x:d.ax,y:d.ay}}:{moving:new Set([d.id])})
  const x=Math.round(target.x===raw.x?raw.x/unit:target.x)*(target.x===raw.x?unit:1)
  const y=Math.round(target.y===raw.y?raw.y/unit:target.y)*(target.y===raw.y?unit:1)
  if(model.x===x&&model.y===y)return false
  model.x=x
  model.y=y
  if(child){
    Object.assign(model,{ox:d.ax,oy:d.ay})
    drawn.delete(d.el)
  }
  d.el.style.transform='translate('+(x-(child?d.hw:0))+'px,'+(y-(child?d.hh:0))+'px)'
  return true
}
function rename(span:HTMLElement|null,old:string,apply:(v:string)=>void,
  live:{active:boolean,update:(immediate:boolean)=>void},save:()=>void){
  if(!span||span.isContentEditable)return
  span.contentEditable='true'
  span.textContent=old
  span.focus()
  window.getSelection()?.selectAllChildren(span)
  const controller=new AbortController()
  const signal=controller.signal
  const text=()=>span.textContent?.trim()||''
  let streamed=old,composing=false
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
    if(!composing&&!e.isComposing&&e.keyCode!==229&&(e.key==='Enter'||e.key==='Escape')){
      e.preventDefault()
      finish(e.key==='Enter')
    }
  },{signal})
  span.addEventListener('compositionstart',()=>{composing=true},{signal})
  span.addEventListener('input',e=>{if(!composing&&!(e as InputEvent).isComposing)publish(text())},{signal})
  span.addEventListener('compositionend',()=>{composing=false;publish(text())},{signal})
  span.addEventListener('blur',()=>finish(true),{signal})
}
const nkInteraction={paint,select,move,rename}
export { nkInteraction }
export {}
type Pan={sx:number,sy:number,vx:number,vy:number,moved:boolean}
type Pin={pointerId:number}
type ShapeDrag=Item&Pin
type FieldDrag=Attribute&Pin&{nk:string,nid:string,original:Position}
type Position={x?:number|null,y?:number|null}&{ox?:number,oy?:number}
type Menu=HTMLElement&{_toggleIntent?:string|null}
type Start={
  menuEl:Menu,edgeMenuEl:HTMLElement|null,canvasEl:HTMLElement,
  state:{linking:unknown,view:Point},hideNodeMenu:(animate:boolean)=>void,hideEdgeMenu:(animate:boolean)=>void,
  resolveLink:(kind:string,id:string)=>void,cancelLink:()=>void,
  toast:(message:string,level?:string)=>void,t:(en:string,it:string,zh:string)=>string,
  findAttrModel:(id:string)=>Position|undefined,getNode:(kind:string,id:string)=>Point|undefined,
  fieldBox:(id:string)=>(Point&{w:number,h:number})|undefined,ownerCentre:(kind:string,id:string)=>Point,
  live:{lease:(id:string)=>boolean}
}
function down(e:PointerEvent,c:Start):{drag?:ShapeDrag,attrDrag?:FieldDrag,pan?:Pan&Pin}|undefined{
  if(e.button!==0&&e.button!==1||!(e.target instanceof Element))return
  const target=e.target
  // A disclosure, its labels and its empty padding belong to the popup,
  // even when a canvas edge is visible underneath the pointer.
  if(target.closest('#erEdgeMenu,#erMenu'))return
  const hit=resolve(c.canvasEl,e)
  if(!c.state.linking&&(hit?.kind==='key'||hit?.kind==='isa'))return
  const owner=hit?.el||target
  const node=owner.closest<HTMLElement>('[data-node]'),attr=owner.closest<HTMLElement>('[data-attr-node]')
  const menu=c.menuEl
  menu._toggleIntent=null
  if(!menu.hidden&&!target.closest('#erMenu, [data-attr-node], .isa-label')){
    if(node&&menu.dataset.ntype===node.dataset.ntype&&menu.dataset.node===node.dataset.node)
      menu._toggleIntent=node.dataset.ntype+'|'+node.dataset.node
    else c.hideNodeMenu(!node)
  }
  if(c.edgeMenuEl&&!c.edgeMenuEl.hidden&&!target.closest('#erEdgeMenu,[data-act="edit-card"],.isa-label'))c.hideEdgeMenu(!node)
  if(e.button===0&&!c.state.linking&&target.closest('.er-cpk,.er-fk'))return
  if(target.closest('[contenteditable],[data-act],button,a,input,select,textarea'))return
  const kind=node?.dataset.ntype,id=node?.dataset.node
  if(c.state.linking&&e.button===0){
    if(kind&&id)c.resolveLink(kind,id)
    else if(attr)c.toast(c.t('Choose an entity or relationship','Scegli un’entità o una relazione','请点击实体或关系本身来建立链接'),'warn')
    else {c.cancelLink();c.toast(c.t('Link cancelled','Collegamento annullato','已取消链接'))}
    return
  }
  const start={pointerId:e.pointerId,sx:e.clientX,sy:e.clientY,moved:false}
  const lease=(key:string)=>{
    if(c.live.lease(key))return true
    c.toast(c.t('In use','In uso','其他成员正在拖动'))
    return false
  }
  if(attr){
    const {attrId,ownerKind,ownerId,nk,nid}=attr.dataset
    if(e.button!==0||!attrId||!ownerKind||!ownerId||!nk||!nid)return
    const a=c.findAttrModel(attrId),box=c.fieldBox(attrId)
    if(!a||!box)return
    const hw=box.w/2,hh=box.h/2,anchor=c.ownerCentre(ownerKind,ownerId)
    if(!lease(attrId))return
    const original={x:a.x,y:a.y,ox:a.ox,oy:a.oy}
    return {attrDrag:{...start,model:a,el:attr,attrId,original,ox:Math.round(box.x),oy:Math.round(box.y),ax:anchor.x,ay:anchor.y,hw,hh,nk,nid}}
  }
  if(e.button===1||!node){
    c.canvasEl.classList.add('panning')
    e.preventDefault()
    return {pan:{...start,vx:c.state.view.x,vy:c.state.view.y}}
  }
  if(!kind||!id)return
  const n=c.getNode(kind,id)
  if(n&&lease(id))return {drag:{...start,model:n,el:node,ntype:kind,id,ox:n.x,oy:n.y}}
}
type End=Pick<Start,'canvasEl'|'menuEl'|'state'|'hideNodeMenu'|'hideEdgeMenu'|'getNode'|'findAttrModel'|'live'>&{
  select:(kind:string|null,id?:string,attr?:string)=>void,showNodeMenu:(kind:string,id:string)=>void,
  save:()=>void,drawEdges:()=>void,renderNodes:()=>void,applyView:()=>void
}
function up(e:Event,d:ShapeDrag|null,a:FieldDrag|null,p:(Pan&Pin)|null,c:End){
  if(d||a)c.live.lease('')
  if(p)c.canvasEl.classList.remove('panning')
  if(e.type!=='pointerup'){
    if(p){Object.assign(c.state.view,{x:p.vx,y:p.vy});c.applyView()}
    if(d?.moved){
      d.el.style.transform='translate('+Math.round(d.ox)+'px,'+Math.round(d.oy)+'px)'
      const n=c.getNode(d.ntype,d.id)
      if(n)Object.assign(n,{x:d.ox,y:d.oy})
    }
    if(a?.moved){
      a.el.style.transform='translate('+(a.ox-a.hw)+'px,'+(a.oy-a.hh)+'px)'
      const field=c.findAttrModel(a.attrId)
      if(field)Object.assign(field,a.original)
    }
    if(d?.moved||a?.moved){c.renderNodes();c.drawEdges()}
    return
  }
  if(a){
    c.select(a.nk,a.nid,a.attrId)
    if(a.moved)c.save()
    c.drawEdges()
  }else if(d){
    // The outline, SQL and validation depend on names and structure, never
    // on diagram coordinates. Keep their existing edit-driven invalidation.
    if(d.moved){c.save();c.drawEdges();return}
    const close=c.menuEl._toggleIntent===d.ntype+'|'+d.id
    c.menuEl._toggleIntent=null
    if(close)c.hideNodeMenu(true)
    c.select(d.ntype,d.id)
    if(!close)c.showNodeMenu(d.ntype,d.id)
  }else if(p&&!p.moved){
    c.hideNodeMenu(true);c.hideEdgeMenu(true);c.select(null)
  }
}
function owns(e:Event,current:Pin|null){
  return !!current&&(e.type==='blur'||(e as PointerEvent).pointerId===current.pointerId)
}
const nkPointer={down,up,owns}
export { nkPointer }

export type {ShapeDrag,FieldDrag,Pan,Pin}
