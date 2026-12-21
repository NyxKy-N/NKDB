import {h,render,Fragment,type VNode} from 'vue'
type Translate=(en:string,it:string,zh:string)=>string
type Anchor=HTMLElement|DOMRect|SVGElement
type Menu=HTMLElement&{_anchor?:HTMLElement,_popAnchor?:Anchor|null}
type UI={popFrom?:(menu:Menu,anchor:Anchor|null,mode:'open'|'close',done:(()=>void)|null,options:unknown)=>void}
type Context={canvasEl:HTMLElement,edgeMenuEl:Menu,menuEl:Menu,ui:UI,EDGE_POP:unknown,
  hideNodeMenu:(animate:boolean)=>void,hideEdgeMenu:(animate:boolean)=>void}
const epochs=new WeakMap<Menu,number>()
function token(menu:Menu){
  const n=(epochs.get(menu)||0)+1
  epochs.set(menu,n)
  return ()=>epochs.get(menu)===n
}
function hide(menu:Menu,animate:boolean|undefined,ui:UI,options:unknown){
  if(!menu||menu.hidden)return
  const valid=token(menu)
  menu.classList.remove('closing','open')
  if(animate===false||!ui.popFrom){menu.hidden=true;return}
  ui.popFrom(menu,menu._popAnchor||menu._anchor||null,'close',()=>{if(valid())menu.hidden=true},options)
}
function place(menu:Menu,rect:DOMRect|undefined,canvas?:HTMLElement){
  const box=canvas?.getBoundingClientRect()
  const width=box?.width??innerWidth,height=box?.height??innerHeight
  const w=menu.offsetWidth||190,h=menu.offsetHeight||110
  const x=rect?rect.left-(box?.left||0)+(box?(rect.width-w)/2:-6):40
  const y=rect?rect.bottom-(box?.top||0)+8:40
  const above=rect?rect.top-(box?.top||0)-h-8:0
  menu.style.left=Math.round(Math.max(8,Math.min(x,width-w-8)))+'px'
  menu.style.top=Math.round(Math.max(8,Math.min(y+h>height-8&&above>=8?above:y,height-h-8)))+'px'
}
function open(menu:Menu,items:VNode[],anchor:Anchor|null,ui:UI,options:unknown,canvas?:HTMLElement){
  token(menu)
  render(h(Fragment,null,items),menu)
  menu._popAnchor=anchor
  menu.hidden=false
  menu.classList.remove('closing','open')
  place(menu,anchor instanceof Element?anchor.getBoundingClientRect():anchor||undefined,canvas)
  ui.popFrom?.(menu,anchor,'open',null,options)
}
const button=(act:string,text:string,attrs:Record<string,string>,cls='node-menu-item')=>
  h('button',{type:'button',class:cls,'data-act':act,...attrs},text)
function node(c:Context,kind:string,id:string,anchor:HTMLElement|null,exists:boolean){
  const menu=c.menuEl
  if(!exists)return c.hideNodeMenu(false)
  if(!menu.hidden&&menu.dataset.ntype===kind&&menu.dataset.node===id)return c.hideNodeMenu(true)
  c.hideEdgeMenu(false)
  Object.assign(menu.dataset,{ntype:kind,node:id})
  const data={'data-ntype':kind,'data-id':id}
  const items=[button('menu-rename','改名',data)]
  if(kind==='entity')items.push(button('menu-link-isa','链接（ISA）',{'data-id':id}))
  if(kind==='relationship')items.push(button('menu-link-part','链接（参与端）',{'data-rel-id':id}))
  items.push(button('menu-del','删除',data,'node-menu-item danger'))
  open(menu,items,anchor,c.ui,c.EDGE_POP,c.canvasEl)
}
function edge(c:Context,kind:'card'|'isa',key:Record<string,string>,items:VNode[],rect:DOMRect){
  const menu=c.edgeMenuEl
  c.hideNodeMenu(false)
  if(!menu.hidden&&menu.dataset.kind===kind&&Object.entries(key).every(([k,v])=>menu.dataset[k]===v))
    return c.hideEdgeMenu(true)
  Object.assign(menu.dataset,{kind,...key})
  open(menu,items,rect,c.ui,c.EDGE_POP,c.canvasEl)
}
type Bounds={min:number,max:string}
function cardItems(relId:string,pid:string,p:Bounds){
  const data={'data-rel-id':relId,'data-pid':pid}
  const row=(field:'min'|'max',label:string,values:string[])=>h('div',{class:'edge-menu-row'},[
    h('span',label),...values.map(v=>button('set-'+field,v,{...data,'data-v':v,'aria-pressed':String(String(p[field])===v)},'edge-menu-opt'+(String(p[field])===v?' on':'')))])
  return [
    h('div',{class:'edge-menu-head'},['基数 ',h('b','('+p.min+','+p.max+')')]),
    row('min','最少',['0','1']),row('max','最多',['1','N']),
    h('div',{class:'edge-menu-foot'},[button('del-part','删除该参与端',data,'node-menu-item danger')])
  ]
}
function card(c:Context,relId:string,pid:string,rect:DOMRect,p?:Bounds){
  if(p)edge(c,'card',{relId,pid},cardItems(relId,pid,p),rect)
}
// Patch the open menu without restarting its transition or moving keyboard focus.
function syncCard(menu:Menu,relId:string,pid:string,p:Bounds){
  render(h(Fragment,null,cardItems(relId,pid,p)),menu)
}
function isa(c:Context,id:string,rect:DOMRect,current:string){
  const options=[['t,e','全参与 · 排他（t, e）'],['t,o','全参与 · 重叠（t, o）'],['p,e','部分参与 · 排他（p, e）'],['p,o','部分参与 · 重叠（p, o）']]
  edge(c,'isa',{id},[
    h('div',{class:'edge-menu-head'},['泛化类别 ',h('b','('+current+')')]),
    ...options.map(([v,label])=>button('set-isa',label,{'data-v':v,'data-id':id},'node-menu-item'+(current===v?' on':''))),
    h('div',{class:'edge-menu-foot'},[button('del-isa','删除泛化',{'data-id':id},'node-menu-item danger')])
  ],rect)
}
type Field={name:string,pk:boolean,fk:boolean,_fkGroup:string}
function chip(menu:Menu,table:{attrs:Field[]},a:Field,anchor:HTMLElement,ui:UI,options:unknown,t:Translate){
  const item=(act:string,label:string,on=false)=>h('button',{type:'button',class:'tr-menu-item'+(on?' on':'')+(act==='del'?' danger':''),'data-chip-act':act},label)
  const items=[h('div',{class:'tr-chip-menu-head'},a.name),
    item('pk',a.pk?t('Unset PK','Rimuovi PK','取消主键'):t('Set PK','Imposta PK','设为主键'),a.pk),
    item('fk',a.fk?t('Unset FK','Rimuovi FK','取消外键'):t('Set FK','Imposta FK','设为外键'),a.fk)]
  if(a.fk&&table.attrs.filter(x=>x.fk).length>1)
    items.push(item('fk-group',a._fkGroup?t('Ungroup FK','Separa FK','解除外键分组')+' ('+a._fkGroup+')':t('Group FK','Raggruppa FK','外键分组'),!!a._fkGroup))
  items.push(item('del',t('Delete attribute','Elimina attributo','删除属性')))
  menu._anchor=anchor
  open(menu,items,anchor,ui,options)
}
function keys(anchor:HTMLElement|import('./hits').LocatedKey,describe:(multi:boolean,n:number)=>{title:string,count:string},ui:UI,options:unknown){
  let names:unknown
  const chip=anchor instanceof HTMLElement?anchor:anchor.source
  if(anchor instanceof HTMLElement){
    try{names=JSON.parse(anchor.dataset.keys||'[]')}catch{return null}
  }else names=anchor.source.names
  if(!Array.isArray(names)||!names.length)return null
  const multi=anchor instanceof HTMLElement?anchor.classList.contains('er-cpk')||anchor.dataset.composite==='1':anchor.source.composite
  const info=describe(multi,names.length)
  const pop=document.createElement('div')
  pop.className='cpk-pop';pop.id='cpkPop'
  pop.setAttribute('role','dialog');pop.setAttribute('aria-label',info.title)
  document.body.appendChild(pop)
  open(pop,[h('div',{class:'cpk-pop-head'},[h('span',{class:'cpk-pop-title'},info.title),h('span',{class:'cpk-pop-count'},info.count)]),
    h('ul',{class:'cpk-pop-list'},names.map((name,i)=>h('li',[h('span',{class:'cpk-pop-idx'},String(i+1)),h('span',{class:'cpk-pop-name'},String(name))])))],anchor instanceof HTMLElement?anchor:anchor.rect,ui,options)
  return {chip,pop}
}
const nkMenus={hide,place,node,card,syncCard,isa,chip,keys}
export type { nkMenus }
Object.assign(window,{nkMenus})
