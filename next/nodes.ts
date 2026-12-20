import {deferPose,clearPose} from './marker-position'
import {size} from './dimensions'
import {h, render, Fragment, type VNode} from 'vue'
type Node={id:string,name:string,x:number,y:number,weak?:boolean}
type Translate=(en:string,it:string,zh:string)=>string
function layer(host:HTMLElement, children:VNode[]){
  const motion=window.nkMotion
  const animate=host.id!=='erNodes'&&host.id!=='erAttrNodes'&&children.length<100&&motion?.enabled('nodes')
  const old=animate?new Set(host.children):null
  render(h(Fragment,null,children),host)
  if(old&&motion&&host.isConnected){
    let budget=10
    for(const child of host.children){
      if(!budget)break
      if(child instanceof HTMLElement&&!old.has(child)){
        motion.enter(child,'node')
        budget--
      }
    }
  }
}
type NodeBounds={model:Node,x:number,y:number,w:number,h:number,rel:boolean,label:string}
export type NodeShape=NodeBounds&{node:HTMLElement,title:HTMLElement,diamond?:HTMLElement}
type Overlay=NodeBounds&{key:string,name:string,weak:boolean,vnode:VNode,title:VNode,diamond?:VNode}
const layers=new WeakMap<HTMLElement,Overlay[]>()
function er(host:HTMLElement,model:{entities:Node[],relationships:Node[]},clip:(s:string,n:number)=>string,targets:Map<string,HTMLElement>,defer=false){
  const initial=defer&&!layers.has(host)
  const scene:Overlay[]=[],before=layers.get(host)??[]
  let changed=false
  // Inserting entities shifts every following relationship. Match the old
  // suffix by ID on the first mismatch, then use the same scalar guards.
  let shifted:Map<string,Overlay>|undefined
  const node=(n:Node,entity:boolean)=>{
    const label=clip(n.name,14)
    const {w,h:height}=size(entity?'entity':'relationship',label)
    const x=Math.round(n.x),y=Math.round(n.y),weak=!!n.weak
    let old:Overlay|undefined=before[scene.length]
    if(old&&old.key!==n.id){
      changed=true
      if(!shifted){
        shifted=new Map()
        for(let i=scene.length;i<before.length;i++)shifted.set(before[i].key,before[i])
      }
    }
    if(shifted){
      old=shifted.get(n.id)
      shifted.delete(n.id)
    }
    // Preserve native edit targets on remote object replacement. Compare
    // scalar snapshots since a drag mutates its model row in place.
    if(old&&old.key===n.id&&old.name===n.name&&old.weak===weak&&old.rel!==entity&&
       old.x===x&&old.y===y&&old.w===w&&old.h===height&&old.label===label){
      old.model=n
      scene.push(old)
      return
    }
    changed=true
    const title=h(entity?'span':'div',{title:n.name,'data-edit-name':'',class:entity?'er-entity-name':'er-rel-title'},label)
    const diamond=entity?undefined:h('span',{class:'er-diamond nk-diamond','aria-hidden':'true'})
    const vnode=h('div',{key:n.id,'data-node':n.id,'data-ntype':entity?'entity':'relationship',
      class:entity?'er-node er-entity'+(n.weak?' weak':''):'er-node er-rel',
      style:initial?undefined:{transform:'translate('+x+'px,'+y+'px)',width:w+'px',height:height+'px'}
    },diamond?[diamond,title]:[h('div',{class:'er-entity-head'},[title])])
    scene.push({key:n.id,name:n.name,weak,vnode,model:n,x,y,w,h:height,rel:!entity,label,title,diamond})
  }
  for(const item of model.entities)node(item,true)
  for(const item of model.relationships)node(item,false)
  if(changed||scene.length!==before.length){
    layer(host,scene.map(item=>item.vnode))
    layers.set(host,scene)
    targets.clear()
    for(const item of scene){
      const el=item.vnode.el as HTMLElement
      if(initial)deferPose(el,item.x,item.y,item.w,item.h)
      else if(item.vnode.props?.style)clearPose(el)
      targets.set(item.key,el)
    }
  }
  return scene.map(({model,x,y,w,h,rel,label,vnode,title,diamond})=>({model,x,y,w,h,rel,label,
    node:vnode.el as HTMLElement,title:title.el as HTMLElement,diamond:diamond?.el as HTMLElement|undefined}))
}
type Attribute={id:string,name:string,nocard?:boolean,multi?:boolean,min?:number}
function attribute(a:Attribute,cls:string[],kind:string,owner:string,rootKind:string,root:string){
  return h('div',{key:a.id,class:cls.join(' '),'data-attr-node':'','data-attr-id':a.id,
    'data-owner-kind':kind,'data-owner-id':owner,'data-nid':root,'data-nk':rootKind,'data-dir':'up'},[
    h('span',{class:'er-attr-name'},a.name),
    a.nocard?null:h('span',{class:'er-attr-card'},'('+(a.multi?String(a.min||0)+',N':'0,1')+')')
  ])
}
function fieldFeedback(v:VNode){
  const el=v.el
  if(el instanceof HTMLElement&&el.isConnected&&el.parentElement!.childElementCount<=60)window.nkMotion?.enter(el,'row')
}
type Field={id:string,name:string,type:string,itemType?:string,ref?:string,required?:boolean,unique?:boolean,key?:boolean,children?:Field[]}
type Collection=Node&{fields:Field[]}
function collections(host:HTMLElement,items:Collection[],sel:{cid:string,fid?:string,chid?:string}|null,
                     nested:(f:Field)=>boolean,ref:(c:string,f:string)=>Collection|undefined,t:Translate){
  const byId=new Map(items.map(c=>[c.id,c]))
  layer(host,items.map(c=>{
    const current=sel?.cid===c.id
    const rows:VNode[]=[]
    function field(f:Field,child?:Field){
      const d=child||f
      const selected=current&&sel?.fid===f.id&&(child?child.id===sel.chid:!sel.chid)
      const target=d.type==='ref'?(child?byId.get(d.ref||''):ref(c.id,f.id)):null
      const type=d.type==='array'?'array<'+(d.itemType||'mixed')+'>':d.type
      rows.push(h('div',{key:d.id,onVnodeMounted:fieldFeedback,class:['noer-field',child?'nested':'',selected?'f-sel':''],
        'data-col':c.id,'data-field':f.id,'data-child':child?.id||''},[
        d.required?h('span',{class:'flag',title:t('Required','Obbligatorio','必填')}):null,
        d.unique?h('span',{class:'flag uniq',title:t('Unique','Unico','唯一')}):null,
        h('span',{class:'fn'},d.name+(d.key?' 🔑':'')),
        h('span',{class:d.type==='ref'?'ft fref':'ft'},d.type==='ref'?'→ '+(target?.name||'?'):type)
      ]))
    }
    for(const f of c.fields){
      field(f)
      if(nested(f))for(const child of f.children||[])field(f,child)
    }
    const count=rows.length-c.fields.length
    if(!rows.length)rows.push(h('div',{class:'noer-empty'},t('Add your first field','Aggiungi il primo campo','请添加字段')))
    rows.push(h('div',{class:'noer-field-add','data-act':'add-field','data-col':c.id},t('＋ Field','＋ Campo','＋ 字段')))
    return h('div',{key:c.id,class:'noer-node','data-col':c.id,style:{left:c.x+'px',top:c.y+'px'}},[
      h('div',{class:['noer-card',current&&!sel?.fid?'selected':'']},[
        h('div',{class:'noer-head','data-col':c.id,'data-head':'1'},[
          h('span',{class:'dot'}),h('span',{class:'nm','data-edit-name':c.id},c.name),
          h('span',{class:'kind'},c.fields.length+t(' fields',' campi',' 个字段')+(count?' · '+count+t(' nested',' annidati',' 个嵌套'):''))
        ]),h('div',{class:'noer-fields'},rows)
      ])
    ])
  }))
}
type Table={id:string,name:string,attrs:{name:string,id:string,pk?:boolean,fk?:boolean}[]}
function tables(host:HTMLElement,items:Table[],match:(name:string)=>Node|undefined,t:Translate){
  if(!items.length){
    layer(host,[h('div',{class:'tr-empty tr-empty-editor'},[
      h('b',t('No tables yet','Nessuna tabella','暂无表')),
      h('span',t('Add a table and enter its name.','Aggiungi una tabella e inserisci il nome.','添加表后输入表名。'))
    ])])
    return
  }
  layer(host,items.map((item,i)=>{
    const linked=match(item.name)
    return h('div',{key:item.id,class:'tr-table','data-table':item.id},[
      h('div',{class:'tr-table-head'},[
        h('span',{class:'tr-table-idx'},i+1),
        h('input',{class:'tr-table-name','data-table-name':item.id,value:item.name,placeholder:t('Table name','Nome tabella','表名'),spellcheck:false}),
        linked?h('span',{class:'tr-match'},'= '+linked.name):null,
        h('button',{class:'btn btn--sm tr-del-table','data-del-table':item.id},t('Delete','Elimina','删除'))
      ]),
      h('div',{class:'tr-paren'},['(',h('div',{class:'tr-chips','data-chips':item.id},[
        ...item.attrs.map(a=>h('button',{key:a.id,type:'button',onVnodeMounted:fieldFeedback,class:['tr-chip',a.pk?'pk':'',a.fk?'fk':''],'data-chip':a.id,'data-table':item.id},[a.name,a.fk?h('i','(FK)'):null])),
        h('span',{class:'tr-pk-line'})
      ]),h('input',{class:'tr-attr-input','data-attr-input':item.id,placeholder:t('Attributes separated by commas, Enter to add','Attributi separati da virgole, Invio per aggiungere','逗号分隔，回车添加属性'),spellcheck:false}),')'])
    ])
  }))
}
function algebra(n:{id:string,kind:string},def:{sym:string,label:string,rel?:boolean},lines:{dim:boolean,t:string}[],names:string[]|null){
  return h('div',{class:'ra-node',key:n.id,'data-node':n.id},[n.kind==='slot'?
    h('div',{class:'ra-slot'},['＋ 占位符',h('br'),'点击左侧操作填充']):
    h('div',{class:['ra-card',def.rel?'ra-rel':'']},[
      h('div',{class:'ra-sym'},[h('span',{class:'s'},def.sym),h('span',def.label)]),
      lines.length?h('div',{class:'ra-info'},lines.map(l=>h('div',{class:l.dim?'ln dim':'ln'},l.t))):null,
      names?.length?h('div',{class:'ra-cols'},[...names.slice(0,10).map(x=>h('span',x)),names.length>10?h('span','…'):null]):null
    ])])
}
const nkNodes={layer,er,attribute,collections,tables,algebra}
export type { nkNodes }
Object.assign(window,{nkNodes})
