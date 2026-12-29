import {deferPose,clearPose,mountContent} from './marker-position'
import {size} from './dimensions'
import {hostFor,reactElement,nativeRef,newMountKey,classNames,mount as mountRoot,Fragment,type UIElement} from './react-ui'
type Node={id:string,name:string,x:number,y:number,weak?:boolean,identifying?:boolean,participants?:{entityId:string,min:number,max:string}[]}
type Translate=(en:string,it:string,zh:string)=>string
function layer(host:HTMLElement, children:UIElement[]){
  const motion=window.nkMotion
  // Restoring the initial scene is not a user insertion. The route scope
  // becomes active only after the editor has finished mounting.
  const animate=!!motion?.signal?.()&&host.id!=='erNodes'&&host.id!=='erAttrNodes'&&children.length<100&&motion?.enabled('nodes')
  const old=animate?new Set(host.children):null
  mountRoot(reactElement(Fragment,null,children),host)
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
type Overlay=NodeBounds&{page?:number,key:string,name:string,weak:boolean,identifying:boolean,vnode:UIElement,title?:UIElement,diamond?:UIElement,lazy:boolean,prepared?:boolean,shape?:NodeShape}
function identifyingRelIds(model:{entities:Node[],relationships:Node[]}){
  const ids=new Set<string>()
  const weakIds=new Set<string>()
  for(const e of model.entities)if(e.weak)weakIds.add(e.id)
  const explicitWeak=new Set<string>()
  for(const r of model.relationships){
    if(r.identifying===true){
      ids.add(r.id)
      for(const p of r.participants||[])if(weakIds.has(p.entityId))explicitWeak.add(p.entityId)
    }
  }
  for(const wid of weakIds){
    if(explicitWeak.has(wid))continue
    let best:string|null=null
    for(const r of model.relationships){
      if(r.identifying===false)continue
      const parts=r.participants||[]
      const mine=parts.find(p=>p.entityId===wid)
      if(!mine||mine.max!=='1')continue
      const others=parts.filter(p=>p.entityId!==wid)
      if(others.length!==1)continue
      if(mine.min>=1){best=r.id;break}
      if(!best)best=r.id
    }
    if(best)ids.add(best)
  }
  return ids
}
function content(entity:boolean,name:string,label:string,identifying=false){
  const title=reactElement(entity?'span':'div',{title:name,'data-edit-name':'',className:entity?'er-entity-name':'er-rel-title',ref:nativeRef()},label)
  const diamond=entity?undefined:reactElement('span',{className:'er-diamond nk-diamond','aria-hidden':'true',ref:nativeRef()},
    identifying?[reactElement('span',{className:'nk-diamond-inner','aria-hidden':'true',ref:nativeRef()})]:undefined)
  return {title,diamond,children:diamond?[diamond,title]:[reactElement('div',{className:'er-entity-head',ref:nativeRef()},[title])]}
}
// Initial room mounts need a keyed anchor for every row, but only visible
// anchors need an editor. The nested React root owns its children throughout
// the anchor lifetime, including subsequent label edits.
function prepareEditor(item:Overlay){
  const el=hostFor(item.vnode) as HTMLElement & {nkMountContent?:()=>void}
  item.prepared=true
  el.nkMountContent=()=>{
    const body=content(!item.rel,item.name,item.label,item.identifying)
    mountRoot(reactElement(Fragment,null,body.children),el)
    item.title=body.title
    item.diamond=body.diamond
  }
  if(item.vnode.props?.style)mountContent(el)
}
const layers=new WeakMap<HTMLElement,Overlay[]>()
function er(host:HTMLElement,model:{entities:Node[],relationships:Node[]},clip:(s:string,n:number)=>string,targets:Map<string,HTMLElement>,defer=false){
  const initial=defer&&!layers.has(host)
  const scene:Overlay[]=[],before=layers.get(host)??[]
  const identifyingSet=identifyingRelIds(model)
  // Keep the original page on each anchor. An insertion must not move
  // thousands of live React children (including the active name editor).
  const paged=initial?model.entities.length+model.relationships.length>1000:before[0]?.page!==undefined
  let page=0
  let changed=false
  // Inserting entities shifts every following relationship. Match the old
  // suffix by ID on the first mismatch, then use the same scalar guards.
  let shifted:Map<string,Overlay>|undefined
  const node=(n:Node,entity:boolean)=>{
    const x=Math.round(n.x),y=Math.round(n.y),weak=!!n.weak,identifying=!entity&&identifyingSet.has(n.id)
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
    if(paged){
      if(initial)page=Math.floor(scene.length/96)
      else if(old?.page!==undefined){
        // A model reorder can cross an existing page boundary. Recreate
        // just the crossing anchor so its editor and pose refs stay valid.
        if(old.page<page)old=undefined
        else page=old.page
      }
    }
    const sameName=old&&old.key===n.id&&old.name===n.name&&old.rel!==entity
    const label=sameName&&old?old.label:clip(n.name,14)
    const {w,h:height}=size(entity?'entity':'relationship',label)
    // Preserve native edit targets on remote object replacement. Compare
    // scalar snapshots since a drag mutates its model row in place.
    if(old&&old.key===n.id&&old.name===n.name&&old.weak===weak&&old.identifying===identifying&&old.rel!==entity&&
       old.x===x&&old.y===y&&old.w===w&&old.h===height&&old.label===label){
      old.model=n
      scene.push(old)
      return
    }
    changed=true
    const lazy=initial||!!(old?.lazy&&old.key===n.id)
    const body=lazy?undefined:content(entity,n.name,label,identifying)
    const vnode=reactElement('div',{key:n.id,'data-node':n.id,'data-ntype':entity?'entity':'relationship',
      className:entity?'er-node er-entity'+(n.weak?' weak':''):'er-node er-rel'+(identifying?' is-identifying':''),
      style:initial?undefined:{transform:'translate('+x+'px,'+y+'px)',width:w+'px',height:height+'px'},ref:nativeRef()
    },body?.children)
    scene.push({page:paged?page:undefined,key:n.id,name:n.name,weak,identifying,vnode,model:n,x,y,w,h:height,rel:!entity,label,lazy,title:body?.title,diamond:body?.diamond})
  }
  for(const item of model.entities)node(item,true)
  for(const item of model.relationships)node(item,false)
  if(changed||scene.length!==before.length){
    if(paged){
      const pages:UIElement[]=[]
      for(let i=0;i<scene.length;){
        const key=scene[i].page!
        const children:UIElement[]=[]
        while(i<scene.length&&scene[i].page===key)children.push(scene[i++].vnode)
        pages.push(reactElement('div',{key,className:'nk-field-page',ref:nativeRef()},children))
      }
      layer(host,pages)
    }else layer(host,scene.map(item=>item.vnode))
    layers.set(host,scene)
    targets.clear()
    for(const item of scene){
      const el=hostFor(item.vnode) as HTMLElement
      if(item.lazy&&!item.prepared)prepareEditor(item)
      if(initial)deferPose(el,item.x,item.y,item.w,item.h)
      else if(item.vnode.props?.style)clearPose(el)
      targets.set(item.key,el)
    }
  }
  return scene.map(item=>{
    const {model,x,y,w,h,rel,label,vnode}=item
    const node=hostFor(vnode) as HTMLElement
    if(!item.lazy)return {model,x,y,w,h,rel,label,node,title:hostFor(item.title) as HTMLElement,diamond:hostFor(item.diamond) as HTMLElement|undefined}
    if(item.shape&&item.shape.node===node){
      Object.assign(item.shape,{model,x,y,w,h})
      return item.shape
    }
    return item.shape={model,x,y,w,h,rel,label,node,
      get title(){mountContent(node);return hostFor(item.title) as HTMLElement},
      get diamond(){mountContent(node);return hostFor(item.diamond) as HTMLElement|undefined}}
  })
}
type Attribute={id:string,name:string,type?:string,nocard?:boolean,multi?:boolean,min?:number,max?:string,derived?:unknown}
function captions(name:string,card:string,ak=false,type?:string){
  return [reactElement('span',{className:'er-attr-name',ref:nativeRef()},[name,type?reactElement('small',{className:'nk-data-type',ref:nativeRef()},' · '+type):null]),ak?reactElement('span',{className:'er-attr-ak','aria-hidden':'true',ref:nativeRef()},'AK'):null,card?reactElement('span',{className:'er-attr-card',ref:nativeRef()},card):null]
}
function attribute(a:Attribute,cls:string[],kind:string,owner:string,rootKind:string,root:string,defer=false){
  if(defer)return reactElement('div',{key:newMountKey(a.id),className:cls.join(' '),'data-attr-node':'','data-attr-id':a.id,
    'data-nid':root,'data-owner-kind':kind,ref:nativeRef()})
  const card=a.nocard?'':'('+(a.max!==undefined?String(a.min||0)+','+a.max:a.multi?String(a.min||0)+',N':'0,1')+')'
  // A deferred marker owns an independent child root. Replace the anchor
  // on a later content change so React never diffs against untracked children.
  return reactElement('div',{key:a.id,className:cls.join(' '),'data-attr-node':'','data-attr-id':a.id,
    'data-owner-kind':kind,'data-owner-id':owner,'data-nid':root,'data-nk':rootKind,'data-dir':'up',ref:nativeRef()},
    captions((a.derived?'ƒ ':'')+a.name,card,cls.includes('is-ak'),a.type))
}
function fieldPages(host:HTMLElement,items:UIElement[]){
  const pages:UIElement[]=[]
  for(let i=0;i<items.length;i+=96){
    pages.push(reactElement('div',{key:i,className:'nk-field-page',ref:nativeRef()},items.slice(i,i+96)))
  }
  layer(host,pages)
}
function prepareAttribute(el:HTMLElement & {nkMountContent?:()=>void,nkDirection?:string},name:string,card:string,owner:string,kind:string,type?:string){
  el.nkMountContent=()=>{
    el.dataset.ownerId=owner
    el.dataset.nk=kind
    el.dataset.dir=el.nkDirection||'up'
    el.nkDirection=undefined
    mountRoot(reactElement(Fragment,null,captions(name,card,el.classList.contains('is-ak'),type)),el)
  }
}
function fieldFeedback(el:Element){
  if(window.nkMotion?.signal?.()&&el instanceof HTMLElement&&el.isConnected&&el.parentElement!.childElementCount<=60)window.nkMotion?.enter(el,'row')
}
type Field={id:string,name:string,type:string,itemType?:string,ref?:string,required?:boolean,unique?:boolean,key?:boolean,children?:Field[]}
type Collection=Node&{fields:Field[]}
// Resolve only freshly mounted React card roots. Nested fields may also
// carry data-col; they are never gesture targets in this registry.
function cards(host:HTMLElement,children:UIElement[]){
  layer(host,children)
  const mounted=new Map<string,HTMLElement>()
  for(const node of children){
    const el=hostFor(node)
    if(typeof node.key==='string'&&el instanceof HTMLElement)mounted.set(node.key,el)
  }
  return mounted
}
function collections(host:HTMLElement,items:Collection[],sel:{cid:string,fid?:string,chid?:string}|null,
                     nested:(f:Field)=>boolean,ref:(c:string,f:string)=>Collection|undefined,t:Translate){
  const byId=new Map(items.map(c=>[c.id,c]))
  return cards(host,items.map(c=>{
    const current=sel?.cid===c.id
    const rows:UIElement[]=[]
    function field(f:Field,child?:Field,depth=0){
      const d=child||f
      const selected=current&&sel?.fid===f.id&&(child?child.id===sel.chid:!sel.chid)
      const isArrRef=d.type==='array'&&d.itemType==='ref'
      const isRef=d.type==='ref'||isArrRef
      const target=isRef?(child?byId.get(d.ref||''):ref(c.id,f.id)):null
      const type=d.type==='array'?'array<'+(d.itemType||'mixed')+'>':d.type
      rows.push(reactElement('div',{key:d.id,style:depth>1?{paddingInlineStart:Math.min(8,depth)*12+'px'}:undefined,className:classNames(['noer-field',child?'nested':'',selected?'f-sel':'']),
        'data-col':c.id,'data-field':f.id,'data-child':child?.id||'',ref:nativeRef({onHostMounted:fieldFeedback})},[
        d.required?reactElement('span',{className:'flag',title:t('Required','Obbligatorio','必填'),ref:nativeRef()}):null,
        d.unique?reactElement('span',{className:'flag uniq',title:t('Unique','Unico','唯一'),ref:nativeRef()}):null,
        reactElement('span',{className:'fn',ref:nativeRef()},d.name+(d.key?' 🔑':'')),
        reactElement('span',{className:isRef?'ft fref':'ft',ref:nativeRef()},isRef?'→ '+(target?.name||'?')+(isArrRef?'[]':''):type)
      ]))
    }
    for(const f of c.fields){
      field(f)
      const stack=nested(f)?(f.children||[]).map(d=>({d,depth:1})).reverse():[]
      while(stack.length){
        const {d,depth}=stack.pop()!
        field(f,d,depth)
        if(nested(d)&&d.children)for(let i=d.children.length-1;i>=0;i--)stack.push({d:d.children[i],depth:depth+1})
      }
    }
    const count=rows.length-c.fields.length
    if(!rows.length)rows.push(reactElement('div',{className:'noer-empty',ref:nativeRef()},t('Add your first field','Aggiungi il primo campo','请添加字段')))
    rows.push(reactElement('div',{className:'noer-field-add','data-act':'add-field','data-col':c.id,ref:nativeRef()},t('＋ Field','＋ Campo','＋ 字段')))
    return reactElement('div',{key:c.id,className:'noer-node','data-col':c.id,style:{left:c.x+'px',top:c.y+'px'},ref:nativeRef()},[
      reactElement('div',{className:classNames(['noer-card',current&&!sel?.fid?'selected':'']),ref:nativeRef()},[
        reactElement('div',{className:'noer-head','data-col':c.id,'data-head':'1',ref:nativeRef()},[
          reactElement('span',{className:'dot',ref:nativeRef()}),reactElement('span',{className:'nm','data-edit-name':c.id,ref:nativeRef()},c.name),
          reactElement('span',{className:'kind',ref:nativeRef()},c.fields.length+(c.fields.length===1?t(' field',' campo',' 个字段'):t(' fields',' campi',' 个字段'))+(count?' · '+count+(count===1?t(' nested',' annidato',' 个嵌套'):t(' nested',' annidati',' 个嵌套')):''))
        ]),reactElement('div',{className:'noer-fields',ref:nativeRef()},rows)
      ])
    ])
  }))
}
type Table={id:string,name:string,_indexes?:unknown[],_uniqueGroups?:unknown[],_checks?:unknown[],foreignKeys?:unknown[],_comment?:string,attrs:{name:string,id:string,pk?:boolean,fk?:boolean,_type?:string,_nn?:boolean,_uniq?:boolean,_fk?:{table:string,column:string}}[]}
function tables(host:HTMLElement,items:Table[],match:(name:string)=>Node|undefined,t:Translate,inputs?:Map<string,HTMLInputElement>,showFds=false){
  if(!items.length){
    layer(host,[reactElement('div',{className:'tr-empty tr-empty-editor',ref:nativeRef()},[
      reactElement('b',null,t('No tables yet','Nessuna tabella','暂无表')),
      reactElement('span',null,t('Add a table and enter its name.','Aggiungi una tabella e inserisci il nome.','添加表后输入表名。'))
    ])])
    return ()=>{}
  }
  const fields=new Map<string,UIElement>()
  const detailed=host.hasAttribute("data-column-view")
  const keys:{box:UIElement,line:UIElement,first?:UIElement,last?:UIElement}[]=[]
  layer(host,items.map((item,i)=>{
    const linked=match(item.name)
    const constraints=(item._indexes?.length||0)+(item._uniqueGroups?.length||0)+(item._checks?.length||0)
      +(item.foreignKeys?.length||0)+(item._comment?.trim()?1:0)
    const field=reactElement('input',{className:'tr-attr-input','data-attr-input':item.id,placeholder:t('+ Add attributes (comma-separated, Enter)','+ Aggiungi attributi separati da virgola, Invio','＋ 输入属性（逗号分隔，回车添加）'),spellCheck:false,ref:nativeRef()})
    fields.set(item.id,field)
    const chips=item.attrs.map(a=>reactElement('button',{key:a.id,type:'button',className:classNames(['tr-chip',a.pk?'pk':'',a.fk?'fk':'',a._uniq?'uq':'']),'data-chip':a.id,'data-table':item.id,ref:nativeRef({onHostMounted:fieldFeedback})},[a.name,a.fk?reactElement('i',null,'FK'):null,a._uniq&&!a.pk?reactElement('i',null,'UQ'):null]))
    const line=reactElement('span',{className:'tr-pk-line',ref:nativeRef()})
    const box=reactElement('div',{className:'tr-chips','data-chips':item.id,ref:nativeRef()},[...chips,line])
    const pk=chips.filter((_,index)=>item.attrs[index].pk)
    if(!detailed)keys.push({box,line,first:pk[0],last:pk[pk.length-1]})
    return reactElement('div',{key:item.id,className:'tr-table','data-table':item.id,ref:nativeRef()},[
      reactElement('div',{className:'tr-table-head',ref:nativeRef()},[
        reactElement('span',{className:'tr-table-idx',ref:nativeRef()},i+1),
        reactElement('input',{className:'tr-table-name','data-table-name':item.id,placeholder:t('Table name','Nome tabella','表名'),spellCheck:false,ref:nativeRef({value:item.name})}),
        linked?reactElement('span',{className:'tr-match',ref:nativeRef()},'= '+linked.name):null,
        reactElement('button',{type:'button',className:'btn btn--sm tr-constraints-btn','data-tr-constraints':item.id},
          t('Constraints & Indexes','Vincoli e indici','约束与索引'),constraints?reactElement('span',{className:'tr-con-badge'},String(constraints)):null),
        showFds?reactElement('button',{type:'button',className:'btn btn--sm tr-fds-btn','data-tr-fds':item.id,ref:nativeRef()},t('FDs / BCNF','FD / BCNF','依赖 / BCNF')):null,
        reactElement('button',{type:'button',className:'btn btn--sm tr-del-table','data-del-table':item.id,ref:nativeRef()},t('Delete','Elimina','删除'))
      ]),
      detailed?reactElement('div',{className:'nk-table-scroll',ref:nativeRef()},[
        reactElement('table',{className:'nk-columns',ref:nativeRef()},[
          reactElement('thead',null,[reactElement('tr',null,[t('Column','Colonna','字段'),t('Type','Tipo','类型'),t('Constraints','Vincoli','约束'),t('Reference','Riferimento','引用')].map(label=>reactElement('th',{scope:'col',ref:nativeRef()},label)))]),
          reactElement('tbody',null,item.attrs.map((a,index)=>reactElement('tr',{key:a.id,ref:nativeRef()},[
            reactElement('td',null,[chips[index]]),reactElement('td',null,a._type||'AUTO'),
            reactElement('td',null,[a.pk?'PK':'',a._nn||a.pk?'NOT NULL':'',a._uniq?'UNIQUE':''].filter(Boolean).join(' · ')||'—'),
            reactElement('td',null,a.fk?(a._fk?.table&&a._fk.column?a._fk.table+'.'+a._fk.column:t('Unbound','Non collegata','未绑定')):'—')
          ])))
        ]),field
      ]):reactElement('div',{className:'tr-paren',ref:nativeRef()},[box,field])
    ])
  }))
  if(inputs)for(const [id,field] of fields){const input=hostFor(field);if(input instanceof HTMLInputElement)inputs.set(id,input)}
  // Read every row before writing styles to avoid repeated forced layout.
  return ()=>{
    const updates=keys.map(({box,line,first,last})=>{
      const group=hostFor(box) as HTMLElement, bar=hostFor(line) as HTMLElement
      const start=hostFor(first),end=first===last?start:hostFor(last)
      // React can reuse the previous underline when the last PK is removed.
      // Clear it in the write pass, without measuring a row that has no key.
      if(!start||!end)return ()=>{
        group.classList.remove('is-pk-wrapped')
        bar.style.display='none'
      }
      const f=start.getBoundingClientRect(),l=start===end?f:end.getBoundingClientRect()
      const rect=group.getBoundingClientRect()
      return ()=>{
        const wrap=Math.abs(l.top-f.top)>6
        group.classList.toggle('is-pk-wrapped',wrap)
        if(wrap){bar.style.display='none';return}
        Object.assign(bar.style,{display:'block',left:f.left-rect.left+'px',
          width:Math.max(10,l.right-f.left)+'px',top:f.bottom-rect.top+3+'px'})
      }
    })
    for(const apply of updates)apply()
  }
}
function algebra(n:{id:string,kind:string},def:{sym:string,label:string,rel?:boolean},lines:{dim:boolean,t:string}[],names:string[]|null,t?:Translate){
  const tr:Translate=t||((en,it,zh)=>{
    const w=window as unknown as {WS?:{t?:Translate}}
    return w.WS?.t?w.WS.t(en,it,zh):en
  })
  return reactElement('div',{className:'ra-node',key:n.id,'data-node':n.id,ref:nativeRef()},[n.kind==='slot'?
    reactElement('div',{className:'ra-slot',ref:nativeRef()},[tr('＋ Placeholder','＋ Segnaposto','＋ 占位符'),reactElement('br',null),tr('Pick an operator on the left','Scegli un operatore a sinistra','点击左侧操作填充')]):
    reactElement('div',{className:classNames(['ra-card',def.rel?'ra-rel':'']),ref:nativeRef()},[
      reactElement('div',{className:'ra-sym',ref:nativeRef()},[reactElement('span',{className:'s',ref:nativeRef()},def.sym),reactElement('span',null,def.label)]),
      lines.length?reactElement('div',{className:'ra-info',ref:nativeRef()},lines.map(l=>reactElement('div',{className:l.dim?'ln dim':'ln',ref:nativeRef()},l.t))):null,
      names?.length?reactElement('div',{className:'ra-cols',ref:nativeRef()},[...names.slice(0,10).map(x=>reactElement('span',null,x)),names.length>10?reactElement('span',null,'…'):null]):null
    ])])
}
// Resolve the React title only on edit, including deferred guest mounts.
function editableTitle(host:HTMLElement,anchor:HTMLElement){
  mountContent(anchor)
  if(anchor.hasAttribute('data-attr-node'))return anchor.firstElementChild
  return hostFor(layers.get(host)?.find(view=>hostFor(view.vnode)===anchor)?.title)
}
const nkNodes={editableTitle,layer,cards,er,attribute,prepareAttribute,fieldPages,collections,tables,algebra}
export { nkNodes }
