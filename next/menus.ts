declare const __EXAM__:boolean
import {rangeEditor} from './er-range'
declare const WS:{t:Translate}
const t:Translate=(...args)=>WS.t(...args)
import {morphEditorMenu} from './editor-micro'
import {reactElement,mount as mountRoot,Fragment,type UIElement} from './react-ui'
type Translate=(en:string,it:string,zh:string)=>string
type Anchor=HTMLElement|DOMRect|SVGElement
type Menu=HTMLElement&{_anchor?:HTMLElement,_popAnchor?:Anchor|null}
type UI={popFrom?:(menu:Menu,anchor:Anchor|null,mode:'open'|'close',done:(()=>void)|null,options:unknown)=>void}
type Context={canvasEl:HTMLElement,edgeMenuEl:Menu,menuEl:Menu,ui:UI,EDGE_POP:unknown,
  hideNodeMenu:(animate:boolean)=>void,hideEdgeMenu:(animate:boolean)=>void}
const sizes=new WeakMap<Menu,ResizeObserver>()
const epochs=new WeakMap<Menu,number>()
function token(menu:Menu){
  const n=(epochs.get(menu)||0)+1
  epochs.set(menu,n)
  return ()=>epochs.get(menu)===n
}
function trigger(menu:Menu){
  const cached=menu._popAnchor instanceof HTMLElement?menu._popAnchor:menu._anchor
  if(menu.id!=='erEdgeMenu')return cached
  const {kind,id,relId,pid}=menu.dataset
  const selector=kind==='isa'&&id?'.isa-label[data-node="'+CSS.escape(id)+'"]':
    relId&&pid?'[data-act=edit-card][data-rel-id="'+CSS.escape(relId)+'"][data-pid="'+CSS.escape(pid)+'"]':''
  return (selector&&menu.parentElement?.querySelector<HTMLElement>(selector))||cached
}
function hide(menu:Menu,animate:boolean|undefined,_ui:UI,_options:unknown){
  if(!menu||menu.hidden||(animate!==false&&menu.dataset.nkOrigin==='close'))return
  const valid=token(menu)
  sizes.get(menu)?.disconnect();sizes.delete(menu)
  menu.onkeydown=null
  if(menu.contains(document.activeElement)){
    const back=trigger(menu)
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
function revealFocus(menu:Menu){
  const el=document.activeElement
  if(!(el instanceof HTMLElement)||!menu.contains(el)||menu.scrollHeight<=menu.clientHeight)return
  const box=menu.getBoundingClientRect(),row=el.getBoundingClientRect()
  if(row.top<box.top+8)menu.scrollTop-=box.top+8-row.top
  else if(row.bottom>box.bottom-8)menu.scrollTop+=row.bottom-box.bottom+8
}
function navigate(menu:Menu,key:string,shift:boolean){
  const items=Array.from(menu.querySelectorAll<HTMLElement>('button:enabled,input:enabled,summary')).filter(el=>{
    const closed=el.closest('details:not([open])')
    return (!closed||el===closed.querySelector(':scope > summary'))&&el.getClientRects().length
  })
  const step=key==='ArrowUp'||key==='End'||(key==='Tab'&&shift)?-1:1
  const i=items.indexOf(document.activeElement as HTMLElement)
  let next=key==='Home'?0:key==='End'?items.length-1:i+step
  for(let n=0;n<items.length;n++,next+=step){
    const target=items[(next+items.length)%items.length]
    target.focus({preventScroll:true})
    if(document.activeElement===target){revealFocus(menu);break}
  }
}
function open(menu:Menu,items:UIElement[],anchor:Anchor|null,_ui:UI,_options:unknown,canvas?:HTMLElement){
  if(menu.hidden&&document.activeElement instanceof HTMLElement)menu._anchor=document.activeElement
  token(menu)
  mountRoot(reactElement(Fragment,null,items),menu)
  menu._popAnchor=anchor
  menu.hidden=false
  menu.scrollTop=0
  menu.classList.remove('closing','open')
  place(menu,anchor instanceof Element?anchor.getBoundingClientRect():anchor||undefined,canvas)
  sizes.get(menu)?.disconnect()
  if(canvas){
    let width=canvas.clientWidth,height=canvas.clientHeight
    // Clamp only the overflow while expanding. Don't flip sides as the
    // animated content height passes the available-space threshold.
    const size=new ResizeObserver(()=>{
      if(menu.hidden||!menu.isConnected)return
      if(width!==canvas.clientWidth||height!==canvas.clientHeight){
        width=canvas.clientWidth;height=canvas.clientHeight
        const source=trigger(menu)
        const rect=source?.isConnected&&canvas.contains(source)?source.getBoundingClientRect():menu._popAnchor
        place(menu,rect instanceof DOMRect?rect:undefined,canvas)
        if(rect instanceof DOMRect&&menu._popAnchor instanceof DOMRect)menu._popAnchor=rect
        revealFocus(menu)
        return
      }
      const top=parseFloat(menu.style.top)
      const limit=Math.max(8,canvas.clientHeight-menu.offsetHeight-8)
      if(top>limit)menu.style.top=limit+'px'
    })
    size.observe(menu);size.observe(canvas);sizes.set(menu,size)
  }
  morphEditorMenu(menu,anchor,false,()=>revealFocus(menu))
  const buttons=()=>Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
  const first=buttons().find(b=>b.matches('.on,.active,.current,[aria-pressed=true],[aria-selected=true]'))||buttons()[0]
  first?.focus({preventScroll:true})
  if(!menu.dataset.nkOrigin)revealFocus(menu)
  menu.onkeydown=e=>{
    if(e.isComposing)return
    if(e.target instanceof HTMLInputElement&&e.key!=='Tab'&&e.key!=='Escape')return
    if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();e.stopPropagation();return}
    if(!['Home','End','ArrowUp','ArrowDown','Escape','Tab'].includes(e.key))return
    e.preventDefault();e.stopPropagation()
    if(e.key==='Escape')return hide(menu,true,_ui,_options)
    navigate(menu,e.key,e.shiftKey)
  }
}
const button=(act:string,text:string,attrs:Record<string,string>,cls='node-menu-item')=>
  reactElement('button',{type:'button',className:cls,'data-act':act,...attrs},text)
function node(c:Context,kind:string,id:string,anchor:HTMLElement|null,exists:boolean){
  const menu=c.menuEl
  if(!exists)return c.hideNodeMenu(false)
  if(!menu.hidden&&menu.dataset.nkOrigin!=='close'&&menu.dataset.ntype===kind&&menu.dataset.node===id)return c.hideNodeMenu(true)
  c.hideEdgeMenu(false)
  Object.assign(menu.dataset,{ntype:kind,node:id})
  const data={'data-ntype':kind,'data-id':id}
  const items=[button('menu-rename',t("Rename","Rinomina","改名"),data)]
  if(kind==='entity')items.push(button('menu-link-isa',t("Link (ISA)","Collega (ISA)","链接（ISA）"),{'data-id':id}))
  if(kind==='relationship')items.push(button('menu-link-part',t("Link (participant)","Collega (partecipante)","链接（参与端）"),{'data-rel-id':id}))
  items.push(button('menu-del',t("Delete","Elimina","删除"),data,'node-menu-item danger'))
  open(menu,items,anchor,c.ui,c.EDGE_POP,c.canvasEl)
}
function edge(c:Context,kind:'card'|'isa',key:Record<string,string>,items:UIElement[],rect:DOMRect){
  const menu=c.edgeMenuEl
  c.hideNodeMenu(false)
  if(!menu.hidden&&menu.dataset.nkOrigin!=='close'&&menu.dataset.kind===kind&&Object.entries(key).every(([k,v])=>menu.dataset[k]===v))
    return c.hideEdgeMenu(true)
  Object.assign(menu.dataset,{kind,...key})
  open(menu,items,rect,c.ui,c.EDGE_POP,c.canvasEl)
}
type Bounds={min:number,max:string}
function cardItems(relId:string,pid:string,p:Bounds){
  const data={'data-rel-id':relId,'data-pid':pid}
  const row=(field:'min'|'max',label:string,values:string[])=>reactElement('div',{className:'edge-menu-row'},[
    reactElement('span',null,label),...values.map(v=>button('set-'+field,v,{...data,'data-v':v,'aria-pressed':String(String(p[field])===v)},'edge-menu-opt'+(String(p[field])===v?' on':'')))])
  return [
    reactElement('div',{className:'edge-menu-head'},[t("Cardinality","Cardinalità","基数")+ ' ',reactElement('b',null,['(',reactElement('span',null,String(p.min)),',',reactElement('span',null,String(p.max)),')'])]),
    row('min',t("Min","Min","最少"),['0','1']),row('max',t("Max","Max","最多"),['1','N']),
    rangeEditor(t,p.min,p.max,data),
    reactElement('div',{className:'edge-menu-foot'},[button('del-part',t("Remove participant","Rimuovi partecipante","删除该参与端"),data,'node-menu-item danger')])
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
  mountRoot(reactElement(Fragment,null,cardItems(relId,pid,p)),menu)
  if(!window.nkMotion?.enabled('hover'))return
  const selected=menu.querySelectorAll<HTMLElement>('.edge-menu-opt.on')
  digits.forEach((el,i)=>{
    if(!el.isConnected||old[i]===el.textContent)return
    const sign=String(old[i])<String(el.textContent)?1:-1
    el.getAnimations().forEach(a=>a.cancel())
    window.nkMotion!.track(el.animate([{translate:'0 '+sign*8+'px',opacity:.25},{}],window.nkMotion!.ms(175)))
    const target=selected[i]
    if(target&&Number.isFinite(prior[i]))target.style.setProperty('--from',(prior[i]-target.offsetLeft)+'px')
  })
}
function isaItems(id:string,current:string){
  const options=[['t,e',t("Total · disjoint (t, e)","Totale · esclusiva (t, e)","全参与 · 排他（t, e）")],['t,o',t("Total · overlapping (t, o)","Totale · sovrapposta (t, o)","全参与 · 重叠（t, o）")],['p,e',t("Partial · disjoint (p, e)","Parziale · esclusiva (p, e)","部分参与 · 排他（p, e）")],['p,o',t("Partial · overlapping (p, o)","Parziale · sovrapposta (p, o)","部分参与 · 重叠（p, o）")]]
  return [
    reactElement('div',{className:'edge-menu-head'},[t("Generalization","Generalizzazione","泛化类别")+ ' ',reactElement('b',null,'('+current+')')]),
    ...options.map(([v,label])=>button('set-isa',label,{'data-v':v,'data-id':id,'aria-pressed':String(current===v)},'node-menu-item'+(current===v?' on':''))),
    reactElement('div',{className:'edge-menu-foot'},[button('del-isa',t("Remove generalization","Rimuovi generalizzazione","删除泛化"),{'data-id':id},'node-menu-item danger')])
  ]
}
function isa(c:Context,id:string,rect:DOMRect,current:string){
  edge(c,'isa',{id},isaItems(id,current),rect)
}
function syncIsa(menu:Menu,id:string,current:string){
  const active=menu.querySelector<HTMLElement>('[data-act=set-isa].on')
  if(active?.dataset.v===current)return
  const follow=document.activeElement===active
  mountRoot(reactElement(Fragment,null,isaItems(id,current)),menu)
  if(follow){
    menu.querySelector<HTMLElement>('[data-act=set-isa].on')?.focus({preventScroll:true})
    revealFocus(menu)
  }
}
type Field={name:string,pk:boolean,fk:boolean,_fkGroup:string}
function chip(menu:Menu,table:{attrs:Field[]},a:Field,anchor:HTMLElement,ui:UI,options:unknown,t:Translate){
  const item=(act:string,label:string,on=false)=>reactElement('button',{type:'button',className:'tr-menu-item'+(on?' on':'')+(act==='del'?' danger':''),'data-chip-act':act},label)
  const items=[reactElement('div',{className:'tr-chip-menu-head'},a.name),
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
  open(pop,[reactElement('div',{className:'cpk-pop-head'},[reactElement('span',{className:'cpk-pop-title'},info.title),reactElement('span',{className:'cpk-pop-count'},info.count)]),
    reactElement('ul',{className:'cpk-pop-list'},names.map((name,i)=>reactElement('li',null,[reactElement('span',{className:'cpk-pop-idx'},String(i+1)),reactElement('span',{className:'cpk-pop-name'},String(name))])))],anchor instanceof HTMLElement?anchor:anchor.rect,ui,options)
  return {chip,pop}
}
const nkMenus={closeKey:(pop:Menu,done:()=>void)=>morphEditorMenu(pop,pop._popAnchor||null,true,done),hide,place,node,card,syncCard,isa,syncIsa,chip,keys}
export { nkMenus }
