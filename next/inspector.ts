import {rearrange} from './shared-frame'
declare const WS:{t:T}
const t:T=(...args)=>WS.t(...args)
import {reactElement,classNames,nativeRef,mount as mountRoot,Fragment,type UIElement} from './react-ui'
import {inspectER} from './inspect-er'

import {show,bind,hint,field,check,actions,button,options,section,input,danger,type Named,type T,type Choice} from './controls'
type DocField=Named&{type:string,itemType?:string,ref?:string,required?:boolean,unique?:boolean,key?:boolean,children?:DocField[]}
type Collection=Named&{fields:DocField[]}
type Sel={cid:string,fid?:string,chid?:string}
// Per-inspector state only. Search never mutates the document or field order.
const docViews=new WeakMap<HTMLElement,Map<string,{query:string,folded:Set<string>}>>()
function inspectDoc(host:HTMLElement,items:Collection[],sel:Sel|null,linking:boolean,types:{id:string,label:string}[],
                    arrayTypes:string[],nested:(f:DocField)=>boolean,refs:{cid:string,target:string,name:string}[],t:T,extra?:{badge:UIElement,actions:Map<string,UIElement>,panels:UIElement[]}){
  const c=items.find(c=>c.id===sel?.cid)
  if(!sel||!c)return show(host,'none',[reactElement('div',{className:'insp-empty'},linking?
    t("Reference mode is on: click the collection that contains the reference field first, then the referenced collection.","Modalità riferimento attiva: fai prima clic sulla collezione che contiene il campo di riferimento, poi su quella referenziata.","引用模式已开启：先点击包含引用字段的集合，再点击被引用的集合。"):t("Select a collection on the canvas to view and edit its document structure.","Seleziona una collezione sulla tela per vedere e modificare la sua struttura documentale.","在画布中选择一个集合查看并编辑它的文档结构。"))])
  const cid=c.id,byId=new Map(items.map(item=>[item.id,item]))
  let views=docViews.get(host)
  if(!views){views=new Map();docViews.set(host,views)}
  const view=views.get(cid)??{query:'',folded:new Set<string>()}
  views.set(cid,view)
  const searchLabel=t('Find nested fields','Cerca campi annidati','搜索嵌套字段')
  function filter(){
    const query=view.query.trim().toLowerCase()
    const matches=new Set<Element>()
    let total=0
    const rows=[...host.querySelectorAll<HTMLElement>('[data-list-field]')]
    for(const el of rows.reverse()){
      const name=el.querySelector<HTMLInputElement>('.nm')?.value||''
      if(query&&name.toLowerCase().includes(query)){matches.add(el);total++}
      el.hidden=!!query&&!matches.has(el)
      if(!el.hidden&&el.parentElement?.closest('[data-list-field]'))matches.add(el.parentElement.closest('[data-list-field]')!)
      const group=el.querySelector<HTMLElement>(':scope > .attr-children')
      const toggle=el.querySelector<HTMLButtonElement>(':scope > .nk-field-fold')
      if(group&&toggle){
        group.hidden=!query&&view.folded.has(el.dataset.listField!)
        toggle.hidden=!!query
        toggle.setAttribute('aria-expanded',String(!group.hidden))
      }
    }
    const status=host.querySelector<HTMLElement>('[data-field-count]')
    if(status)status.textContent=query?String(total)+' / '+rows.length:''
  }
  const fieldTypes:Choice[]=types.map(item=>[item.id,item.label])
  const foreign:Choice[]=[['',t("(select one)","(seleziona)","（请选择）")]]
  for(const item of items)foreign.push([item.id,item.id===cid?item.name+t(" (self)"," (sé stessa)","（自引用）"):item.name])
  function row(parent:DocField,child?:DocField,depth=0):UIElement{
    const f=child||parent,fid=parent.id
    const selected=sel?.fid===fid&&(child?child.id===sel.chid:!sel.chid)
    const key=(k:string)=>({t:child?'child':'field',cid,fid,chid:child?.id,k})
    return reactElement('div',{key:f.id,'data-list-field':f.id,className:classNames(['attr-row',selected?'sel':''])},[
      reactElement('div',{className:'attr-row-top'},[
        reactElement('input',{className:'nm',placeholder:t("Field name","Nome campo","字段名"),...bind(key('name')),ref:nativeRef({value:f.name})}),
        options(fieldTypes,f.type,{class:'ty',...bind(key('type'))}),
        button(child?'del-child':'del-field','✕',{'data-col':cid,'data-fid':fid,'data-chid':child?.id,title:t("Delete","Elimina","删除")},'icon-x')
      ]),
      reactElement('div',{className:'attr-row-flags'},[
        check(t("Required","Obbligatorio","必填"),key('required'),f.required),
        check(t("Unique","Univoco","唯一"),key('unique'),f.unique),
        child?null:check(t("Primary key","Chiave","主键"),key('key'),f.key)
      ]),
      (f.type==='ref'||f.type==='array'&&f.itemType==='ref')?field(t("Referenced collection","Collezione referenziata","引用集合"),options(foreign,f.ref,bind(key('ref')))):null,
      f.type==='array'?field(t("Array element type","Tipo degli elementi dell'array","数组元素类型"),options(arrayTypes,f.itemType||arrayTypes[0],bind(key('itemType')))):null,
      depth<32&&nested(f)&&f.children?.length?reactElement('button',{className:'btn btn--sm nk-field-fold',type:'button',
        onClick:()=>{if(view.folded.has(f.id))view.folded.delete(f.id);else view.folded.add(f.id);filter()}
      },t('Nested fields','Campi annidati','嵌套字段')+' · '+f.children.length):null,
      depth<32&&nested(f)?reactElement('div',{className:'attr-children',style:depth>1?{marginInlineStart:'0',paddingInlineStart:'2px'}:undefined},[
        ...(f.children||[]).map(d=>row(parent,d,depth+1)),
        button('add-child',t("＋ Nested field","＋ Campo annidato","＋ 嵌套字段"),{'data-col':cid,'data-fid':f.id})
      ]):null,extra?.actions.get(f.id)
    ])
  }
  const sources=refs.filter(r=>r.target===cid)
  const finish=rearrange(host,'data-list-field')
  show(host,cid,[
    section(t("Collection","Collezione","集合"),[
      field(t("Collection name","Nome della collezione","集合名"),input({t:'collection',cid,k:'name'},c.name)),
      actions(button('add-field',t("＋ Field","＋ Campo","＋ 字段"),{'data-col':cid}),button('locate',t("Locate","Vai all'elemento","定位"),{'data-id':cid}),button('del-col',t("Delete collection","Elimina collezione","删除集合"),{'data-id':cid},danger))
    ]),
    extra?.badge,
    section(t("Field","Campo","字段"),c.fields.length?[
      reactElement('input',{type:'search',className:'nk-field-search','aria-label':searchLabel,placeholder:searchLabel,ref:nativeRef({value:view.query,events:{
        onInput:(event:Event)=>{event.stopPropagation();view.query=(event.target as HTMLInputElement).value;filter()}}})}),
      reactElement('small',{'data-field-count':'',role:'status'}),...c.fields.map(f=>row(f))]:[hint(t("No fields yet; click 「＋ Field」 to add one.","Nessun campo: fai clic su 「＋ Campo」 per aggiungerne uno.","还没有字段，点「＋ 字段」添加。"))],c.fields.length),
    sources.length?section(t('Referenced by','Riferimenti in entrata','被引用'),[
      hint(sources.map(r=>(byId.get(r.cid)?.name||'?')+'.'+r.name).join(t(', ',', ','、')))
    ],sources.length):null,...(extra?.panels||[])
  ])
  filter()
  finish()
}

type Op={kind:string,id:string,children:Op[],name?:string,cols?:string,pred?:string,map?:string,cond?:string,groupBy?:string,aggs?:string}
function inspectTree(host:HTMLElement,n:Op|null,defs:Record<string,{sym:string,label:string}>,expr?:string,names?:string[],extra?:{param?:UIElement,column:(name:string,index:number)=>UIElement}){
  if(!n)return show(host,'none',[
    reactElement('div',{className:'insp-empty'},t("Select a node on the canvas to edit its parameters.","Seleziona un nodo sulla tela per modificarne i parametri.","在画布中选中一个节点，编辑它的参数。")),
    expr!==undefined?section(t("Expression","Espressione","表达式"),[reactElement('pre',{className:'code ra-expr'},expr)]):null
  ])
  const def=defs[n.kind]||defs.slot
  const cols=(ph:string)=>field(t("Fields (comma-separated)","Campi (separati da virgola)","字段（逗号分隔）"),input('cols',n.cols,ph))
  function params(n:Op){
    switch(n.kind){
      case 'slot':return section(t("Fill placeholder","Riempi segnaposto","填充占位符"),[hint(t("Choose an operation on the left; 「▤ Relation」 fills in a base table name and fields.","Scegli un'operazione a sinistra; con 「▤ Relazione」 indica il nome della tabella di base e i campi.","选择左侧操作；「▤ 关系」填写基表名与字段。"))])
      case 'relation':return section(t("Base table","Tabella di base","基表"),[field(t("Table name","Nome della tabella","表名"),input('name',n.name,'Student')),cols('sid, sname, dept, score')])
      case 'select':return section(t("Selection condition σ","Condizione di selezione σ","选择条件 σ"),[field(t("Condition expression","Espressione della condizione","条件表达式"),input('pred',n.pred,"age > 20 AND dept = 'CS'"))])
      case 'project':return section(t("Projection fields π","Campi di proiezione π","投影字段 π"),[cols('sname, dept')])
      case 'rename':return section(t("Rename ρ","Ridenominazione ρ","重命名 ρ"),[field(t("Rename rules","Regole di ridenominazione","重命名规则"),input('map',n.map,'S(sid, sname)'))])
      case 'join':return section(t("Join condition ⋈","Condizione di join ⋈","连接条件 ⋈"),[field(t("Condition expression","Espressione della condizione","条件表达式"),input('cond',n.cond,'Student.sid = Enrolls.sid'))])
      case 'group':return section(t("Group aggregate γ","Aggregazione con raggruppamento γ","分组聚合 γ"),[field(t("Group fields","Campi di raggruppamento","分组字段"),input('groupBy',n.groupBy,'dept')),field(t("Aggregate function","Funzioni di aggregazione","聚合函数"),input('aggs',n.aggs,'COUNT(*) as cnt, AVG(score) as avg_score'))])
      default:return section(def.label+' '+def.sym,[hint(t("This operation has no extra parameters.","Questa operazione non ha parametri aggiuntivi.","该运算没有额外参数。"))])
    }
  }
  show(host,n.id+':'+n.kind,[
    section(t("Node · ","Nodo ·","节点 ·")+ ' '+def.sym+' '+def.label,[]),extra?.param??params(n),
    names?section(t("Output fields (inferred)","Campi di output (inferiti)","输出字段（推断）"),[reactElement('div',{className:'ra-cols',ref:nativeRef({cssText:'padding:0'})},names.map(extra?.column??((x,i)=>reactElement('span',{key:i},x))))]):null,
    n.children.length?section(t("Subexpression","Sottoespressione","子表达式"),n.children.map((ch,i)=>{
      const d=defs[ch.kind]||defs.slot
      return reactElement('div',{key:ch.id,className:'participant-card'},[reactElement('div',{className:'participant-top'},[
        reactElement('span',{className:'ra-expression-label'},(i+1)+'. '+d.sym+' '+d.label),button('locate',t("Locate","Vai all'elemento","定位"),{'data-id':ch.id},'btn btn--sm ra-locate')
      ])])
    })):null,
    actions(button('delete-node',t("Delete this node","Elimina questo nodo","删除该节点"),{'data-id':n.id},danger))
  ])
}

type Source=Named&{attributes?:Array<Named&{key?:boolean}>,participants?:{entityId:string,min:number,max:string}[]}
function inspectSource(host:HTMLElement,model:{entities:Source[],relationships:Source[]}|null,t:T){
  const blocks:UIElement[]=[]
  if(!model)blocks.push(reactElement('div',{className:'tr-empty'},[
    reactElement('b',null,t('No model loaded yet','Nessun modello caricato','尚未加载模型')),
    reactElement('span',null,t('Open an ER model from File or add a table.', 'Apri un modello ER dal menu File o aggiungi una tabella.', '从文件菜单打开 ER 模型，或直接新建一张表。'))
  ]))
  else{
    const entities=new Map(model.entities.map(e=>[e.id,e.name]))
    function block(item:Source,rel:boolean){
      const attrs=(item.attributes||[]).map(a=>reactElement('span',{className:classNames(['tr-src-attr',!rel&&a.key?'pk':'']),key:a.id},[a.name,!rel&&a.key?reactElement('i',null,'PK'):null]))
      const parts=(item.participants||[]).map(p=>reactElement('span',{className:'tr-src-attr'},(entities.get(p.entityId)||'?')+'('+p.min+','+p.max+')'))
      if(rel&&!parts.length)parts.push(reactElement('span',{className:'tr-dim'},t('no participants','nessun partecipante','无参与实体')))
      if(!rel&&!attrs.length)attrs.push(reactElement('span',{className:'tr-dim'},t('no attributes','nessun attributo','无属性')))
      return reactElement('div',{className:classNames(['tr-src-block',rel?'is-rel':'is-ent']),key:item.id},[
        reactElement('div',{className:'tr-src-head'},[reactElement('span',{className:rel?'tr-src-kind rel':'tr-src-kind'},rel?t('Relationship','Associazione','关系'):t('Entity','Entità','实体')),reactElement('b',null,item.name||'—')]),
        reactElement('div',{className:'tr-src-attrs'},[...parts,...attrs])
      ])
    }
    blocks.push(...model.entities.map(e=>block(e,false)),...model.relationships.map(r=>block(r,true)))
    if(!blocks.length)blocks.push(reactElement('div',{className:'tr-empty'},[reactElement('b',null,t('The model is empty','Il modello è vuoto','模型为空'))]))
  }
  mountRoot(reactElement(Fragment,null,blocks),host)
}
const nkInspector={er:inspectER,noer:inspectDoc,ra:inspectTree,source:inspectSource}
export {nkInspector}
