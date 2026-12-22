declare const __EXAM__:boolean
import {rangeEditor} from './er-range'
declare const WS:{t:Translate}
const t:Translate=(...args)=>WS.t(...args)
import {morphEditorMenu} from './editor-micro'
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
function hide(menu:Menu,animate:boolean|undefined,_ui:UI,_options:unknown){
  if(!menu||menu.hidden||(animate!==false&&menu.dataset.nkOrigin==='close'))return
  const valid=token(menu)
  menu.onkeydown=null
  if(menu.contains(document.activeElement)){
    const back=menu._popAnchor instanceof HTMLElement?menu._popAnchor:menu._anchor
    if(back?.isConnected){
      const temporary=!back.hasAttribute('tabindex')&&back.tabIndex<0
      if(temporary)back.tabIndex=-1
      back.focus({preventScroll:true})
      if(temporary)back.removeAttribute('tabindex')
    }
  }
  menu.classList.remove('closing','open')
  if(animate===false){menu.hidden=true;return}
  return morphEditorMenu(menu,menu._popAnchor||menu._anchor||null,true,()=>{if(valid())menu.hidden=true})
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
function open(menu:Menu,items:VNode[],anchor:Anchor|null,_ui:UI,_options:unknown,canvas?:HTMLElement){
  if(menu.hidden&&document.activeElement instanceof HTMLElement)menu._anchor=document.activeElement
  token(menu)
  render(h(Fragment,null,items),menu)
  menu._popAnchor=anchor
  menu.hidden=false
  menu.classList.remove('closing','open')
  place(menu,anchor instanceof Element?anchor.getBoundingClientRect():anchor||undefined,canvas)
  morphEditorMenu(menu,anchor,false)
  const buttons=()=>Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
  const first=buttons().find(b=>b.matches('.on,.active,.current,[aria-pressed=true],[aria-selected=true]'))||buttons()[0]
  first?.focus({preventScroll:true})
  menu.onkeydown=e=>{
    const items=buttons(),i=items.indexOf(document.activeElement as HTMLButtonElement)
    if(!['Home','End','ArrowUp','ArrowDown','Escape','Tab'].includes(e.key))return
    e.preventDefault();e.stopPropagation()
    if(e.key==='Escape')return hide(menu,true,_ui,_options)
    const next=e.key==='Home'?0:e.key==='End'?items.length-1:i+(e.key==='ArrowUp'||e.shiftKey?-1:1)
    items[(next+items.length)%items.length]?.focus()
  }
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
  const items=[button('menu-rename',t("Rename","Rinomina","改名"),data)]
  if(kind==='entity')items.push(button('menu-link-isa',t("Link (ISA)","Collega (ISA)","链接（ISA）"),{'data-id':id}))
  if(kind==='relationship')items.push(button('menu-link-part',t("Link (participant)","Collega (partecipante)","链接（参与端）"),{'data-rel-id':id}))
  items.push(button('menu-del',t("Delete","Elimina","删除"),data,'node-menu-item danger'))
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
    h('div',{class:'edge-menu-head'},[t("Cardinality","Cardinalità","基数")+ ' ',h('b',['(',h('span',String(p.min)),',',h('span',String(p.max)),')'])]),
    row('min',t("Min","Min","最少"),['0','1']),row('max',t("Max","Max","最多"),['1','N']),
    rangeEditor(t,p.min,p.max,data),
    h('div',{class:'edge-menu-foot'},[button('del-part',t("Remove participant","Rimuovi partecipante","删除该参与端"),data,'node-menu-item danger')])
  ]
}
function card(c:Context,relId:string,pid:string,rect:DOMRect,p?:Bounds){
  if(p)edge(c,'card',{relId,pid},cardItems(relId,pid,p),rect)
}
// Patch the open menu without restarting its transition or moving keyboard focus.
function syncCard(menu:Menu,relId:string,pid:string,p:Bounds){
  const digits=Array.from(menu.querySelectorAll<HTMLElement>('.edge-menu-head b span'))
  const old=digits.map(el=>el.textContent)
  const prior=Array.from(menu.querySelectorAll<HTMLElement>('.edge-menu-opt.on')).map(el=>el.offsetLeft)
  render(h(Fragment,null,cardItems(relId,pid,p)),menu)
  if(!window.nkMotion?.enabled('hover'))return
  const selected=menu.querySelectorAll<HTMLElement>('.edge-menu-opt.on')
  digits.forEach((el,i)=>{
    if(!el.isConnected||old[i]===el.textContent)return
    const sign=String(old[i])<String(el.textContent)?1:-1
    el.getAnimations().forEach(a=>a.cancel())
    el.animate([{translate:'0 '+sign*8+'px',opacity:.25},{}],window.nkMotion!.ms(175))
    const target=selected[i]
    if(target&&Number.isFinite(prior[i]))target.style.setProperty('--from',(prior[i]-target.offsetLeft)+'px')
  })
}
function isa(c:Context,id:string,rect:DOMRect,current:string){
  const options=[['t,e',t("Total · disjoint (t, e)","Totale · esclusiva (t, e)","全参与 · 排他（t, e）")],['t,o',t("Total · overlapping (t, o)","Totale · sovrapposta (t, o)","全参与 · 重叠（t, o）")],['p,e',t("Partial · disjoint (p, e)","Parziale · esclusiva (p, e)","部分参与 · 排他（p, e）")],['p,o',t("Partial · overlapping (p, o)","Parziale · sovrapposta (p, o)","部分参与 · 重叠（p, o）")]]
  edge(c,'isa',{id},[
    h('div',{class:'edge-menu-head'},[t("Generalization","Generalizzazione","泛化类别")+ ' ',h('b','('+current+')')]),
    ...options.map(([v,label])=>button('set-isa',label,{'data-v':v,'data-id':id},'node-menu-item'+(current===v?' on':''))),
    h('div',{class:'edge-menu-foot'},[button('del-isa',t("Remove generalization","Rimuovi generalizzazione","删除泛化"),{'data-id':id},'node-menu-item danger')])
  ],rect)
}
type Field={name:string,pk:boolean,fk:boolean,_fkGroup:string}
function chip(menu:Menu,table:{attrs:Field[]},a:Field,anchor:HTMLElement,ui:UI,options:unknown,t:Translate){
  const item=(act:string,label:string,on=false)=>h('button',{type:'button',class:'tr-menu-item'+(on?' on':'')+(act==='del'?' danger':''),'data-chip-act':act},label)
  const items=[h('div',{class:'tr-chip-menu-head'},a.name),
    item('pk',a.pk?t('Unset PK','Rimuovi PK','取消主键'):t('Set PK','Imposta PK','设为主键'),a.pk),
    item('fk',a.fk?t('Unset FK','Rimuovi FK','取消外键'):t('Set FK','Imposta FK','设为外键'),a.fk)]
  if(!__EXAM__)items.push(item('dependencies',t('Dependencies','Dipendenze','函数依赖')))
  items.push(item('field-design',t('Column settings','Opzioni colonna','字段设置')))
  if(a.fk)items.push(item('bind-fk',t('Edit reference','Modifica riferimento','编辑外键引用')))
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
const nkMenus={closeKey:(pop:Menu,done:()=>void)=>morphEditorMenu(pop,pop._popAnchor||null,true,done),hide,place,node,card,syncCard,isa,chip,keys}
export type { nkMenus }
Object.assign(window,{nkMenus})
