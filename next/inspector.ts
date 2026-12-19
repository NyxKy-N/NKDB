import {h,render,Fragment,type VNode,type VNodeChild} from 'vue'
import {inspectER} from './inspect-er'

import {show,bind,hint,field,check,actions,button,options,section,input,danger,type Named,type T,type Choice} from './controls'
type DocField=Named&{type:string,itemType?:string,ref?:string,required?:boolean,unique?:boolean,key?:boolean,children?:DocField[]}
type Collection=Named&{fields:DocField[]}
type Sel={cid:string,fid?:string,chid?:string}
function inspectDoc(host:HTMLElement,items:Collection[],sel:Sel|null,linking:boolean,types:{id:string,label:string}[],
                    arrayTypes:string[],nested:(f:DocField)=>boolean,refs:{cid:string,target:string,name:string}[],t:T){
  const c=items.find(c=>c.id===sel?.cid)
  if(!sel||!c)return show(host,'none',[h('div',{class:'insp-empty'},linking?
    '引用模式已开启：先点击包含引用字段的集合，再点击被引用的集合。':'在画布中选择一个集合查看并编辑它的文档结构。')])
  const cid=c.id,byId=new Map(items.map(item=>[item.id,item]))
  const fieldTypes:Choice[]=types.map(item=>[item.id,item.label])
  const foreign:Choice[]=[['','（请选择）']]
  for(const item of items)if(item.id!==cid)foreign.push([item.id,item.name])
  function row(parent:DocField,child?:DocField):VNode{
    const f=child||parent,fid=parent.id
    const selected=sel?.fid===fid&&(child?child.id===sel.chid:!sel.chid)
    const key=(k:string)=>({t:child?'child':'field',cid,fid,chid:child?.id,k})
    return h('div',{key:f.id,class:['attr-row',selected?'sel':'']},[
      h('div',{class:'attr-row-top'},[
        h('input',{class:'nm',placeholder:'字段名',value:f.name,...bind(key('name'))}),
        options(fieldTypes,f.type,{class:'ty',...bind(key('type'))}),
        button(child?'del-child':'del-field','✕',{'data-col':cid,'data-fid':fid,'data-chid':child?.id,title:'删除'},'icon-x')
      ]),
      h('div',{class:'attr-row-flags'},[
        check('必填',key('required'),f.required),
        child?null:check('唯一',key('unique'),f.unique),
        child?null:check('主键',key('key'),f.key)
      ]),
      !child&&f.type==='ref'?field('引用集合',options(foreign,f.ref,bind(key('ref')))):null,
      !child&&f.type==='array'?field('数组元素类型',options(arrayTypes,f.itemType||arrayTypes[0],bind(key('itemType')))):null,
      !child&&nested(f)?h('div',{class:'attr-children'},[
        ...(f.children||[]).map(d=>row(f,d)),
        button('add-child','＋ 嵌套字段',{'data-col':cid,'data-fid':fid})
      ]):null
    ])
  }
  const sources=refs.filter(r=>r.target===cid)
  show(host,cid,[
    section('集合 Collection',[
      field('集合名',input({t:'collection',cid,k:'name'},c.name)),
      actions(button('add-field','＋ 字段',{'data-col':cid}),button('locate','定位',{'data-id':cid}),button('del-col','删除集合',{'data-id':cid},danger))
    ]),
    section('字段',c.fields.length?c.fields.map(f=>row(f)):[hint('还没有字段，点「＋ 字段」添加。')],c.fields.length),
    sources.length?section(t('Referenced by','Riferimenti in entrata','被引用'),[
      hint(sources.map(r=>(byId.get(r.cid)?.name||'?')+'.'+r.name).join('、'))
    ],sources.length):null
  ])
}

type Op={kind:string,id:string,children:Op[],name?:string,cols?:string,pred?:string,map?:string,cond?:string,groupBy?:string,aggs?:string}
function inspectTree(host:HTMLElement,n:Op|null,defs:Record<string,{sym:string,label:string}>,expr?:string,names?:string[]){
  if(!n)return show(host,'none',[
    h('div',{class:'insp-empty'},'在画布中选中一个节点，编辑它的参数。'),
    expr!==undefined?section('表达式',[h('pre',{class:'code ra-expr'},expr)]):null
  ])
  const def=defs[n.kind]||defs.slot
  const cols=(ph:string)=>field('字段（逗号分隔）',input('cols',n.cols,ph))
  function params(n:Op){
    switch(n.kind){
      case 'slot':return section('填充占位符',[hint('选择左侧操作；「▤ 关系」填写基表名与字段。')])
      case 'relation':return section('基表',[field('表名',input('name',n.name,'Student')),cols('sid, sname, dept, score')])
      case 'select':return section('选择条件 σ',[field('条件表达式',input('pred',n.pred,"age > 20 AND dept = 'CS'"))])
      case 'project':return section('投影字段 π',[cols('sname, dept')])
      case 'rename':return section('重命名 ρ',[field('重命名规则',input('map',n.map,'S(sid, sname)'))])
      case 'join':return section('连接条件 ⋈',[field('条件表达式',input('cond',n.cond,'Student.sid = Enrolls.sid'))])
      case 'group':return section('分组聚合 γ',[field('分组字段',input('groupBy',n.groupBy,'dept')),field('聚合函数',input('aggs',n.aggs,'COUNT(*) as cnt, AVG(score) as avg_score'))])
      default:return section(def.label+' '+def.sym,[hint('该运算没有额外参数。')])
    }
  }
  show(host,n.id+':'+n.kind,[
    section('节点 · '+def.sym+' '+def.label,[]),params(n),
    names?section('输出字段（推断）',[h('div',{class:'ra-cols',style:'padding:0'},names.map(x=>h('span',x)))]):null,
    n.children.length?section('子表达式',n.children.map((ch,i)=>{
      const d=defs[ch.kind]||defs.slot
      return h('div',{key:ch.id,class:'participant-card'},[h('div',{class:'participant-top'},[
        h('span',(i+1)+'. '+d.sym+' '+d.label),button('locate','定位',{'data-id':ch.id},'icon-x')
      ])])
    })):null,
    actions(button('delete-node','删除该节点',{'data-id':n.id},danger))
  ])
}

type Source=Named&{attributes?:Array<Named&{key?:boolean}>,participants?:{entityId:string,min:number,max:string}[]}
function inspectSource(host:HTMLElement,model:{entities:Source[],relationships:Source[]}|null,t:T){
  const blocks:VNode[]=[]
  if(!model)blocks.push(h('div',{class:'tr-empty'},[
    h('b',t('No model loaded yet','Nessun modello caricato','尚未加载模型')),
    h('span',t('Open an ER model from File or add a table.', 'Apri un modello ER dal menu File o aggiungi una tabella.', '从文件菜单打开 ER 模型，或直接新建一张表。'))
  ]))
  else{
    const entities=new Map(model.entities.map(e=>[e.id,e.name]))
    function block(item:Source,rel:boolean){
      const attrs=(item.attributes||[]).map(a=>h('span',{class:['tr-src-attr',!rel&&a.key?'pk':''],key:a.id},[a.name,!rel&&a.key?h('i','PK'):null]))
      const parts=(item.participants||[]).map(p=>h('span',{class:'tr-src-attr'},(entities.get(p.entityId)||'?')+'('+p.min+','+p.max+')'))
      if(rel&&!parts.length)parts.push(h('span',{class:'tr-dim'},t('no participants','nessun partecipante','无参与实体')))
      if(!rel&&!attrs.length)attrs.push(h('span',{class:'tr-dim'},t('no attributes','nessun attributo','无属性')))
      return h('div',{class:'tr-src-block',key:item.id},[
        h('div',{class:'tr-src-head'},[h('span',{class:rel?'tr-src-kind rel':'tr-src-kind'},rel?t('Relationship','Associazione','关系'):t('Entity','Entità','实体')),h('b',item.name||'—')]),
        h('div',{class:'tr-src-attrs'},[...parts,...attrs])
      ])
    }
    blocks.push(...model.entities.map(e=>block(e,false)),...model.relationships.map(r=>block(r,true)))
    if(!blocks.length)blocks.push(h('div',{class:'tr-empty'},[h('b',t('The model is empty','Il modello è vuoto','模型为空'))]))
  }
  render(h(Fragment,null,blocks),host)
}
const nkInspector={er:inspectER,noer:inspectDoc,ra:inspectTree,source:inspectSource}
export type { nkInspector }
Object.assign(window,{nkInspector})
