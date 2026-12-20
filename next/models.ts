import {fields} from './field-tree'
type Uid=(kind:string)=>string
type Label={labelX?:number,labelY?:number,labelDir?:string}
type Attr=Label&{id:string,name:string,type:string,key?:boolean,partial?:boolean,multi:boolean,min?:number,nocard:boolean,composite?:boolean,x?:number|null,y?:number|null,ox?:number|null,oy?:number|null,children?:Attr[]}
type RecordNode={id:string,name:string,x:number,y:number,attributes:Attr[]}
type Entity=RecordNode&{weak:boolean,fks:{id:string,refEntityId:string,refAttrId:string,relId:string,inPk:boolean|null}[]}
type Relationship=RecordNode&{participants:(Label&{id:string,bendX:number,bendY:number,entityId:string,min:number,max:string,role:string})[]}
type ER={name?:string,locked?:{id:string}[],annotations?:{id:string,name:string,author:string,owner?:string,fieldId?:string,edited?:number,at:number,parentId:string,target:string,x:number,y:number,color:string,region:boolean,resolved:boolean}[],
  entities?:Entity[],relationships?:Relationship[],isas?:{id:string,name:string,x:number,y:number,parentId:string|null,childIds:string[],totality:string,exclusivity:string}[]}
function numOrNull(v:unknown){return typeof v==='number'&&Number.isFinite(v)?v:null}
function normalizeER(value:ER,uid:Uid){
  function labelStyle(a:Label) {
    return { labelX:numOrNull(a.labelX)||0,labelY:numOrNull(a.labelY)||0,
      labelDir:['up','down','left','right'].includes(a.labelDir||'')?a.labelDir:'' };
  }
  function normalizeChild(c:Attr):Attr {
    return { ...labelStyle(c), id:c.id||uid('c'),name:c.name||'child',type:c.type||'AUTO',
      key:!!c.key,partial:!!c.partial,multi:!!c.multi,min:Number(c.min)===1?1:0,nocard:c.nocard!==false,
      x:numOrNull(c.x),y:numOrNull(c.y),
      ox:numOrNull(c.ox),oy:numOrNull(c.oy),
      ...(c.children?.length?{children:c.children.map(normalizeChild),composite:true}:{}) }
  }
  function normalizeAttr(a:Attr) {
    return {
      ...labelStyle(a), id: a.id || uid('a'),
      name: a.name || 'attr',
      type: a.type || 'AUTO',
      key: !!a.key,
      partial: !!a.partial,
      multi: !!a.multi,
      min: Number(a.min) === 1 ? 1 : 0,
      nocard: !!a.nocard,
      composite: !!a.composite,
      x: numOrNull(a.x),
      y: numOrNull(a.y),
      ox: numOrNull(a.ox),
      oy: numOrNull(a.oy),
      children: (a.children || []).map(normalizeChild)
    };
  }
  function normalize(m:ER) {
    const model:ER = (m && typeof m === 'object') ? m : {};
    const normalized = {
      version: 1,
      name: model.name || 'Untitled ER model',
      locked:(model.locked||[]).map(l=>({id:l.id})),
      annotations:(model.annotations||[]).map(a=>({id:a.id,name:String(a.name),...(typeof a.owner==='string'&&a.owner?{owner:a.owner}:{}),...(typeof a.fieldId==='string'&&a.fieldId?{fieldId:a.fieldId}:{}),...(a.edited?{edited:numOrNull(a.edited)||0}:{}),author:String(a.author||''),at:numOrNull(a.at)||0,parentId:a.parentId||'',target:a.target||'',x:numOrNull(a.x)||0,y:numOrNull(a.y)||0,color:String(a.color||''),region:!!a.region,resolved:!!a.resolved})),
      entities: (model.entities || []).map(function (e) {
        return {
          id: e.id || uid('ent'), type: 'entity', name: e.name || 'Entity',
          x: Number(e.x) || 0, y: Number(e.y) || 0, weak: !!e.weak,
          attributes: (e.attributes || []).map(normalizeAttr),
          fks: (e.fks || []).map(function (f) {
            return {
              id: f.id || uid('fk'),
              refEntityId: f.refEntityId || '',
              refAttrId: f.refAttrId || '',
              relId: f.relId || '',
              inPk: typeof f.inPk === 'boolean' ? f.inPk : null
            };
          })
        };
      }),
      relationships: (model.relationships || []).map(function (r) {
        return {
          id: r.id || uid('rel'), type: 'relationship', name: r.name || 'Relationship',
          x: Number(r.x) || 0, y: Number(r.y) || 0,
          participants: (r.participants || []).map(function (p) {
            return {
              ...labelStyle(p), bendX:numOrNull(p.bendX)||0, bendY:numOrNull(p.bendY)||0, id: p.id || uid('p'), entityId: p.entityId || '',
              min: String(p.min) === '1' ? 1 : 0,
              max: String(p.max) === 'N' ? 'N' : '1',
              role: p.role || ''
            };
          }),
          attributes: (r.attributes || []).map(normalizeAttr)
        };
      }),
      isas: (model.isas || []).map(function (i) {
        return {
          id: i.id || uid('isa'), type: 'isa', name: i.name || 'ISA',
          x: Number(i.x) || 0, y: Number(i.y) || 0,
          parentId: i.parentId || null,
          childIds: (i.childIds || []).slice(),
          totality: i.totality === 'p' ? 'p' : 't',
          exclusivity: i.exclusivity === 'o' ? 'o' : 'e'
        };
      })
    };
    return normalized;
  }
  return normalize(value)
}
type Field={id:string,name:string,type:string,required:boolean,unique:boolean,key:boolean,ref:string,itemType:string,children:Field[]}
type DocumentModel={name:string,collections:{id:string,name:string,x:number,y:number,fields:Field[]}[]}
function documentModel(model:DocumentModel,empty:()=>DocumentModel,uid:Uid){
  const m=model&&typeof model==='object'?model:empty()
  if(!Array.isArray(m.collections))m.collections=[]
  for(const col of m.collections){
    col.id ||= uid('col')
    col.name ||= 'collection'
    col.x=Number(col.x)||0;col.y=Number(col.y)||0
    if(!Array.isArray(col.fields))col.fields=[]
    for(const f of col.fields){
      f.id ||= uid('fld');f.name ||= 'field';f.type ||= 'string'
      f.required=!!f.required;f.unique=!!f.unique;f.key=!!f.key;f.ref ||= ''
      if(f.type==='array')f.itemType ||= 'string'
      if((f.type==='array'||f.type==='object')&&!Array.isArray(f.children))f.children=[]
      for(const child of f.children||[]){
        child.id ||= uid('chd');child.name ||= 'child';child.type ||= 'string'
        child.required=!!child.required;child.ref ||= ''
      }
    }
  }
  m.name ||= 'Untitled document model'
  return m
}
type Node={id:string,kind:string,name:string,cols:string,pred:string,map:string,cond:string,groupBy:string,aggs:string,ox:number,oy:number,children:Node[]}
type Algebra={name:string,root:Node}
function algebra(model:Algebra,empty:()=>Algebra,uid:Uid,mkNode:(kind:string)=>Node,kinds:Record<string,{arity:number}>){
  const out=empty()
  out.name=model?.name||'Untitled expression'
  function norm(n:Node|undefined):Node{
    if(!n||typeof n!=='object')return mkNode('slot')
    const kind=Object.hasOwn(kinds,n.kind)?n.kind:'slot'
    const kids=Array.isArray(n.children)?n.children:[]
    return {id:n.id||uid('ra'),kind,name:n.name||'',cols:n.cols||'',pred:n.pred||'',map:n.map||'',cond:n.cond||'',
      groupBy:n.groupBy||'',aggs:n.aggs||'',ox:Number.isFinite(n.ox)?n.ox:0,oy:Number.isFinite(n.oy)?n.oy:0,
      children:Array.from({length:kinds[kind].arity},(_,i)=>norm(kids[i]))}
  }
  out.root=norm(model?.root)
  return out
}
function source(model:ER){
  if(!model||typeof model!=='object')return null
  const x=structuredClone(model)
  if(!Array.isArray(x.entities))x.entities=[]
  if(!Array.isArray(x.relationships))x.relationships=[]
  return x
}
Object.assign(window,{nkModels:{er:normalizeER,noer:documentModel,ra:algebra,source}})
export {}
type Graph=Required<Pick<ER,'entities'|'relationships'|'isas'|'locked'>>
function cycle(isas:Graph['isas'],child:string,parent:string){
  const up=new Map<string,string[]>()
  for(const branch of isas)for(const id of branch.childIds){
    if(!up.has(id))up.set(id,[])
    if(branch.parentId)up.get(id)!.push(branch.parentId)
  }
  const seen=new Set<string>(),stack=[parent]
  while(stack.length){
    const id=stack.pop()!
    if(id===child)return true
    if(seen.has(id))continue
    seen.add(id)
    for(const next of up.get(id)||[])stack.push(next)
  }
  return false
}
function remove(m:Graph,kind:string,id:string){
  const removed=new Set([id])
  if(kind==='entity'){
    m.entities=m.entities.filter(e=>e.id!==id)
    m.relationships=m.relationships.filter(r=>{
      if(!r.participants.some(p=>p.entityId===id))return true
      r.participants=r.participants.filter(p=>p.entityId!==id)
      if(!r.participants.length)removed.add(r.id)
      return !!r.participants.length
    })
    m.isas=m.isas.filter(i=>{
      const affected=i.childIds.includes(id)
      if(affected)i.childIds=i.childIds.filter(c=>c!==id)
      if(i.parentId!==id&&(!affected||i.childIds.length))return true
      removed.add(i.id)
      return false
    })
  }else if(kind==='relationship')m.relationships=m.relationships.filter(r=>r.id!==id)
  else if(kind==='isa')m.isas=m.isas.filter(i=>i.id!==id)
  for(const e of m.entities)if(e.fks?.length)e.fks=e.fks.filter(f=>!removed.has(f.refEntityId)&&!removed.has(f.relId))
  if(m.locked)m.locked=m.locked.filter(item=>!removed.has(item.id))
}
function insert(m:{entities:RecordNode[],relationships:RecordNode[]},type:'entity'|'relationship',pos:{x:number,y:number},uid:Uid,unique:(items:RecordNode[],base:string)=>string){
  const entity=type==='entity',items=entity?m.entities:m.relationships
  const node={id:uid(entity?'ent':'rel'),type,name:unique(items,entity?'Entity':'Relationship'),
    x:Math.round(pos.x-(entity?100:75)),y:Math.round(pos.y-(entity?60:54)),attributes:[],
    ...(entity?{weak:false}:{participants:[]})}
  items.push(node)
  return node
}
type Link={id:string,entityId:string,min:number,max:string,role:string}
function participate(entities:Entity[],rel:{participants:Link[]},uid:Uid){
  const counts=new Map<string,number>()
  for(const p of rel.participants)counts.set(p.entityId,(counts.get(p.entityId)||0)+1)
  const free=entities.find(e=>!counts.has(e.id))||entities.find(e=>counts.get(e.id)===1)
  if(!free)return -1
  rel.participants.push({id:uid('p'),entityId:free.id,min:0,max:'N',role:''})
  return counts.get(free.id)||0
}
const nkMutations={cycle,remove,insert,participate}
export type { nkMutations }
Object.assign(window,{nkMutations})
type Unique=(base:string,names:string[])=>string
function attribute(name:string,uid:Uid){
  return {id:uid('a'),name:name||'attr1',type:'AUTO',key:false,partial:false,multi:false,nocard:true,composite:false,x:null,y:null,children:[]}
}
function editAttribute(model:Graph,kind:string,ownerId:string,attrId:string|undefined,childId:string|undefined,add:boolean,suffix:string,uid:Uid,unique:Unique){
  const owner=(kind==='entity'?model.entities:model.relationships).find(n=>n.id===ownerId)
  if(!owner)return
  const items=owner.attributes
  if(!attrId){
    const a=attribute(unique('attr'+suffix,items.map(x=>x.name)),uid)
    items.push(a)
    return {selected:a.id}
  }
  const a=fields(items).find(v=>v.id===attrId)
  if(!a)return
  if(!add&&!childId){
    owner.attributes=items.filter(v=>v!==a)
    return {selected:null}
  }
  const children=a.children??=[]
  const first=add&&!children.length
  if(add)children.push({id:uid('c'),nocard:true,min:1,multi:false,name:unique('child'+suffix,children.map(x=>x.name)),type:'AUTO'})
  else a.children=children.filter(x=>x.id!==childId)
  a.composite=!!a.children?.length
  return {selected:a.id,first:first?a.name:undefined}
}
type Tree={model:Algebra,sel:string|null}
function operation(state:Tree,kind:string|null,id:string|null,mk:(k:string)=>Node,kinds:Record<string,{arity:number}>){
  if(kind&&!Object.hasOwn(kinds,kind))return
  const m=state.model
  m.root??=mk('slot')
  const stack=[{node:m.root,parent:null as Node|null}]
  let target:typeof stack[number]|undefined,slot:typeof stack[number]|undefined,slots=0
  while(stack.length){
    const item=stack.pop()!
    if(item.node.id===id){target=item;break}
    if(item.node.kind==='slot'){slots++;slot=item}
    for(const node of item.node.children)stack.push({node,parent:item.node})
  }
  if(!target){
    if(!kind)return
    if(slots!==1||!slot)return '先选中一个虚线占位符，再选择操作'
    target=slot
  }
  const {node,parent}=target
  const wrap=kind&&node.kind!=='slot'
  if(kind&&wrap&&!kinds[kind].arity)return '「关系」只能填入占位符：请先选中一个虚线占位符'
  const replacement=mk(kind||'slot')
  if(wrap)replacement.children[0]=node
  if(parent)parent.children[parent.children.indexOf(node)]=replacement
  else m.root=replacement
  state.sel=kind?replacement.id:parent?.id||null
  return true
}
function removeCollection(model:DocumentModel,id:string){
  model.collections=model.collections.filter(c=>c.id!==id)
  for(const col of model.collections)for(const f of col.fields){
    if(f.ref===id)f.ref=''
    if(f.children)f.children=f.children.filter(ch=>ch.ref!==id)
  }
}
function addField(items:Field[],create:(n:string,t:string)=>Field,unique:Unique,child:boolean,value?:Field){
  const f=value||create(unique(child?'child':'field',items.map(x=>x.name)),'string')
  items.push(f)
  return f
}
type DocumentState={model:DocumentModel,sel:{cid:string,fid:string|null,chid:string|null}|null}
function deleteField(state:DocumentState,cid:string,fid:string,chid?:string){
  const c=state.model.collections.find(v=>v.id===cid)
  const field=c?.fields.find(f=>f.id===fid)
  if(!c||!field)return
  if(chid)field.children=(field.children||[]).filter(f=>f.id!==chid)
  else{
    if(c.fields.length<=1)return false
    c.fields=c.fields.filter(f=>f!==field)
  }
  const sel=state.sel
  if(sel?.cid===cid&&sel.fid===fid&&(!chid||sel.chid===chid))sel.fid=sel.chid=null
  return true
}
function findNode(node:Node|undefined,id:string,parent:Node|null=null){
  if(!node)return null
  const queue:{node:Node,parent:Node|null}[]=[{node,parent}]
  while(queue.length){
    const entry=queue.pop()!
    if(entry.node.id===id)return entry
    const children=entry.node.children
    for(let i=children.length-1;i>=0;i--)queue.push({node:children[i],parent:entry.node})
  }
  return null
}
function collection(name:string,x:number,y:number,uid:Uid){
  return {id:uid('col'),name,x:x||0,y:y||0,fields:[]}
}
function field(name:string,type:string,child:boolean,uid:Uid){
  const base={id:uid(child?'chd':'fld'),name:name||(child?'child':'field'),type:type||'string',required:false}
  return child?base:{...base,unique:false,key:false,ref:''}
}
const nkFields={attribute,editAttribute,operation,removeCollection,addField,deleteField,findNode,collection,field}
export type { nkFields }
Object.assign(window,{nkFields})
