import {fields,parentField} from './field-tree'
type Uid=(kind:string)=>string
type Label={labelX?:number,labelY?:number,labelDir?:string}
type Attr=Label&{derived?:{expression:string,sources:string[],stored:boolean},id:string,name:string,type:string,key?:boolean,partial?:boolean,multi:boolean,min?:number,nocard:boolean,composite?:boolean,x?:number|null,y?:number|null,ox?:number|null,oy?:number|null,children?:Attr[]}
type RecordNode={id:string,name:string,x:number,y:number,attributes:Attr[]}
type Entity=RecordNode&{candidateKeys?:{id:string,name:string,members:string[]}[],weak:boolean,fks:{id:string,refEntityId:string,refAttrId:string,relId:string,inPk:boolean|null}[]}
type Relationship=RecordNode&{participants:(Label&{id:string,bendX:number,bendY:number,entityId:string,min:number,max:string,role:string})[]}
type SemanticConstraint={id:string,name:string,kind:string,targets:string[],note?:string,logical?:boolean}
type SubdiagramRef={id:string,name:string,nodeIds:string[]}
type ER={name?:string,locked?:{id:string}[],annotations?:{id:string,name:string,author:string,owner?:string,fieldId?:string,edited?:number,at:number,parentId:string,target:string,x:number,y:number,color:string,region:boolean,resolved:boolean}[],
  entities?:Entity[],relationships?:Relationship[],isas?:{id:string,name:string,x:number,y:number,parentId:string|null,childIds:string[],totality:string,exclusivity:string,strategy?:string}[],
  constraints?:SemanticConstraint[],subdiagrams?:SubdiagramRef[]}
const ISA_STRATEGIES=new Set(['parent-child','single-table','concrete-subtypes'])
const CONSTRAINT_KINDS=new Set(['inclusion','exclusion','equality','xor','total','identifying'])
function numOrNull(v:unknown){return typeof v==='number'&&Number.isFinite(v)?v:null}
function minimum(n:unknown){
  const value=Number(n)
  return Number.isSafeInteger(value)&&value>=0?value:0
}
function normalizeER(value:ER,uid:Uid){
  function extension(a:Attr){
    if(a.derived===undefined)return {}
    const d=a.derived
    if(!d||typeof d.expression!=='string'||!Array.isArray(d.sources)||!d.sources.every(id=>typeof id==='string'))
      throw new Error('Invalid derived attribute')
    return {derived:{...d,stored:!!d.stored,sources:d.sources.slice()}}
  }
  function labelStyle(a:Label) {
    return { labelX:numOrNull(a.labelX)||0,labelY:numOrNull(a.labelY)||0,
      labelDir:['up','down','left','right'].includes(a.labelDir||'')?a.labelDir:'' };
  }
  const objList=<T>(v:unknown):T[]=>Array.isArray(v)?v.filter((x):x is T=>!!x&&typeof x==='object'&&!Array.isArray(x)):[]
  function normalizeChild(c:Attr):Attr {
    const kids=objList<Attr>(c.children)
    const out:Attr={ ...c,...extension(c),...labelStyle(c), id:c.id||uid('c'),name:c.name||'child',type:c.type||'AUTO',
      key:!!c.key,partial:!!c.partial,multi:!!c.multi,min:minimum(c.min),nocard:c.nocard!==false,
      composite:!!kids.length,
      x:numOrNull(c.x),y:numOrNull(c.y),
      ox:numOrNull(c.ox),oy:numOrNull(c.oy) }
    if(kids.length)out.children=kids.map(normalizeChild)
    else delete out.children
    return out
  }
  function normalizeAttr(a:Attr) {
    return {
      ...a,...extension(a),...labelStyle(a), id: a.id || uid('a'),
      name: a.name || 'attr',
      type: a.type || 'AUTO',
      key: !!a.key,
      partial: !!a.partial,
      multi: !!a.multi,
      min: minimum(a.min),
      nocard: !!a.nocard,
      composite: !!a.composite,
      x: numOrNull(a.x),
      y: numOrNull(a.y),
      ox: numOrNull(a.ox),
      oy: numOrNull(a.oy),
      children: objList<Attr>(a.children).map(normalizeChild)
    };
  }
  function normalize(m:ER) {
    const model:ER = (m && typeof m === 'object' && !Array.isArray(m)) ? m : {};
    const normalized = {
      ...model,version: 1,
      name: model.name || 'Untitled ER model',
      locked:objList<{id:string}>(model.locked).map(l=>({...l,id:l.id})),
      ...(model.annotations===undefined?{}:{annotations:objList<NonNullable<ER['annotations']>[number]>(model.annotations).map(a=>({...a,id:a.id,name:String(a.name),...(typeof a.owner==='string'&&a.owner?{owner:a.owner}:{}),...(typeof a.fieldId==='string'&&a.fieldId?{fieldId:a.fieldId}:{}),...(a.edited?{edited:numOrNull(a.edited)||0}:{}),author:String(a.author||''),at:numOrNull(a.at)||0,parentId:a.parentId||'',target:a.target||'',x:numOrNull(a.x)||0,y:numOrNull(a.y)||0,color:String(a.color||''),region:!!a.region,resolved:!!a.resolved}))}),
      entities: objList<Entity>(model.entities).map(function (e) {
        if(e.candidateKeys!==undefined&&!Array.isArray(e.candidateKeys))throw new Error('Invalid candidate key')
        return {
          ...e,...(e.candidateKeys!==undefined?{candidateKeys:e.candidateKeys.map(k=>{
            if(!k||typeof k!=='object'||!Array.isArray(k.members)||!k.members.every(id=>typeof id==='string'))throw new Error('Invalid candidate key')
            return {...k,id:k.id||uid('key'),name:k.name||'',members:k.members.slice()}
          })}:{}),id: e.id || uid('ent'), type: 'entity', name: e.name || 'Entity',
          x: Number(e.x) || 0, y: Number(e.y) || 0, weak: !!e.weak,
          attributes: objList<Attr>(e.attributes).map(normalizeAttr),
          fks: objList<Entity['fks'][number]>(e.fks).map(function (f) {
            return {
              ...f,id: f.id || uid('fk'),
              refEntityId: f.refEntityId || '',
              refAttrId: f.refAttrId || '',
              relId: f.relId || '',
              inPk: typeof f.inPk === 'boolean' ? f.inPk : null
            };
          })
        };
      }),
      relationships: objList<Relationship>(model.relationships).map(function (r) {
        return {
          ...r,id: r.id || uid('rel'), type: 'relationship', name: r.name || 'Relationship',
          x: Number(r.x) || 0, y: Number(r.y) || 0,
          participants: objList<Relationship['participants'][number]>(r.participants).map(function (p) {
            return {
              ...p,...labelStyle(p), bendX:numOrNull(p.bendX)||0, bendY:numOrNull(p.bendY)||0, id: p.id || uid('p'), entityId: p.entityId || '',
              min: minimum(p.min),
              max: String(p.max) === 'N' ? 'N' : /^0+$/.test(String(p.max))?'0':String(minimum(p.max)||1),
              role: p.role || ''
            };
          }),
          attributes: objList<Attr>(r.attributes).map(normalizeAttr)
        };
      }),
      isas: objList<NonNullable<ER['isas']>[number]>(model.isas).map(function (i) {
        const strat = typeof i.strategy === 'string' && ISA_STRATEGIES.has(i.strategy) ? i.strategy : undefined
        const out:Record<string,unknown> = {
          ...i,id: i.id || uid('isa'), type: 'isa', name: i.name || 'ISA',
          x: Number(i.x) || 0, y: Number(i.y) || 0,
          parentId: i.parentId || null,
          childIds: Array.isArray(i.childIds) ? i.childIds.filter(id => typeof id === 'string') : [],
          totality: i.totality === 'p' ? 'p' : 't',
          exclusivity: i.exclusivity === 'o' ? 'o' : 'e'
        };
        if (strat) out.strategy = strat;
        else delete out.strategy;
        return out as typeof i;
      }),
      ...(model.constraints !== undefined ? {
        constraints: (Array.isArray(model.constraints) ? model.constraints : [])
          .filter(c => c && typeof c === 'object')
          .map(c => ({
            ...c,
            id: typeof c.id === 'string' && c.id ? c.id : uid('con'),
            name: String(c.name || ''),
            kind: typeof c.kind === 'string' && CONSTRAINT_KINDS.has(c.kind) ? c.kind : 'inclusion',
            targets: Array.isArray(c.targets) ? c.targets.filter(id => typeof id === 'string') : [],
            ...(typeof c.note === 'string' && c.note ? { note: c.note } : {}),
            ...(typeof c.logical === 'boolean' ? { logical: c.logical } : {})
          }))
      } : {})
    };
    return normalized;
  }
  return normalize(value)
}
type Field={id:string,name:string,type:string,required:boolean,unique:boolean,key:boolean,ref:string,itemType:string,children:Field[]}
type DocumentModel={name:string,collections:{id:string,name:string,x:number,y:number,fields:Field[]}[],subdiagrams?:SubdiagramRef[]}
function documentModel(model:DocumentModel,empty:()=>DocumentModel,uid:Uid){
  const m=model&&typeof model==='object'&&!Array.isArray(model)?model:empty()
  m.collections=Array.isArray(m.collections)?m.collections.filter(c=>!!c&&typeof c==='object'&&!Array.isArray(c)):[]
  for(const col of m.collections){
    col.id ||= uid('col')
    col.name ||= 'collection'
    col.x=Number(col.x)||0;col.y=Number(col.y)||0
    col.fields=Array.isArray(col.fields)?col.fields.filter(f=>!!f&&typeof f==='object'&&!Array.isArray(f)):[]
    const roots=new Set(col.fields)
    const pending=col.fields.slice().reverse()
    const seen=new Set<Field>()
    while(pending.length){
      const f=pending.pop()!
      if(seen.has(f))throw new Error('Invalid document field tree')
      seen.add(f)
      const nested=!roots.has(f)
      f.id ||= uid(nested?'chd':'fld')
      f.name ||= nested?'child':'field'
      f.type ||= 'string'
      f.required=!!f.required;f.unique=!!f.unique;f.key=!!f.key
      // Reopening a scalar field must not add an empty reference to its draft.
      if(f.type==='ref'||(f.type==='array'&&f.itemType==='ref'))f.ref ||= ''
      if(f.type==='array')f.itemType ||= 'string'
      if(f.children!=null&&!Array.isArray(f.children))throw new Error('Invalid document fields')
      if(Array.isArray(f.children))f.children=f.children.filter(ch=>!!ch&&typeof ch==='object'&&!Array.isArray(ch))
      if(f.type==='array'||f.type==='object')f.children ||= []
      for(let i=(f.children?.length||0)-1;i>=0;i--)pending.push(f.children[i])
    }
  }
  m.name ||= 'Untitled document model'
  return m
}
type Node={id:string,kind:string,name:string,cols:string,pred:string,map:string,cond:string,groupBy:string,aggs:string,ox:number,oy:number,children:Node[]}
type Algebra={name:string,root:Node}
function algebra(model:Algebra,empty:()=>Algebra,uid:Uid,mkNode:(kind:string)=>Node,kinds:Record<string,{arity:number}>){
  const out={...empty(),...model}
  out.name=model?.name||'Untitled expression'
  function norm(n:Node|undefined):Node{
    if(!n||typeof n!=='object')return mkNode('slot')
    const kind=Object.hasOwn(kinds,n.kind)?n.kind:'slot'
    const kids=Array.isArray(n.children)?n.children:[]
    return {...n,id:n.id||uid('ra'),kind,name:n.name||'',cols:n.cols||'',pred:n.pred||'',map:n.map||'',cond:n.cond||'',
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
export const nkModels={er:normalizeER,noer:documentModel,ra:algebra,source}
if(typeof window!=='undefined')Object.assign(window,{nkModels})
export {normalizeER}
type Graph=Required<Pick<ER,'entities'|'relationships'|'isas'|'locked'>>&Pick<ER,'constraints'|'subdiagrams'>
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
  if(m.constraints?.length){
    m.constraints=m.constraints
      .map(c=>({...c,targets:c.targets.filter(tid=>!removed.has(tid))}))
      .filter(c=>c.targets.length>0)
  }
  if(Array.isArray(m.subdiagrams)){
    for(const sub of m.subdiagrams)if(sub&&Array.isArray(sub.nodeIds))sub.nodeIds=sub.nodeIds.filter(nid=>!removed.has(nid))
  }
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
export { nkMutations }
if(typeof window!=='undefined')Object.assign(window,{nkMutations})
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
  function pruneAttrRefs(removedAttr:Attr|undefined){
    if(!removedAttr||!owner)return
    const ids=new Set(fields([removedAttr]).map(v=>v.id))
    if(kind==='entity'&&'candidateKeys' in owner&&owner.candidateKeys?.length){
      owner.candidateKeys=owner.candidateKeys.filter(k=>!k.members.some(id=>ids.has(id)))
    }
    for(const item of fields(owner.attributes)){
      if(item.derived?.sources?.length){
        item.derived.sources=item.derived.sources.filter(id=>!ids.has(id))
      }
    }
  }
  if(!add&&!childId){
    const parent=parentField(items,a.id)
    if(parent){
      parent.children=parent.children?.filter(v=>v!==a)
      parent.composite=!!parent.children?.length
      if(!parent.composite&&a.key&&kind==='entity'&&!parent.multi&&!(parent.derived&&!parent.derived.stored)){
        parent.key=true
        if(a.partial)parent.partial=true
      }
    }else owner.attributes=items.filter(v=>v!==a)
    pruneAttrRefs(a)
    return {selected:null}
  }
  const children=a.children??=[]
  const first=add&&!children.length
  if(add){
    const migrateKey=first&&!!a.key&&kind==='entity'&&!a.multi&&!(a.derived&&!a.derived.stored)
    const created:Attr={id:uid('c'),nocard:true,min:1,multi:false,name:unique('child'+suffix,children.map(x=>x.name)),type:'AUTO'}
    if(migrateKey){
      created.key=true
      if(a.partial)created.partial=true
    }
    if(first&&a.key){a.key=false;a.partial=false}
    if(first&&kind==='entity'){
      if('candidateKeys' in owner&&owner.candidateKeys?.length){
        owner.candidateKeys=owner.candidateKeys.map(k=>({
          ...k,
          members:k.members.map(id=>id===a.id?created.id:id)
        }))
      }
      for(const ent of model.entities){
        for(const fk of ent.fks||[]){
          if(fk.refEntityId===ownerId&&fk.refAttrId===a.id)fk.refAttrId=created.id
        }
      }
    }
    children.push(created)
  }else{
    const removed=children.find(x=>x.id===childId)
    a.children=children.filter(x=>x.id!==childId)
    if(!a.children.length&&removed?.key&&kind==='entity'&&!a.multi&&!(a.derived&&!a.derived.stored)){
      a.key=true
      if(removed.partial)a.partial=true
    }
    pruneAttrRefs(removed)
  }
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
  for(const col of model.collections)for(const f of fields(col.fields)){
    if(f.ref===id)f.ref=''
  }
  if(Array.isArray(model.subdiagrams)){
    for(const sub of model.subdiagrams)if(sub&&Array.isArray(sub.nodeIds))sub.nodeIds=sub.nodeIds.filter(nid=>nid!==id)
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
  const field=fields(c?.fields||[]).find(f=>f.id===fid)
  if(!c||!field)return
  if(chid)field.children=(field.children||[]).filter(f=>f.id!==chid)
  else if(!c.fields.includes(field)){
    const parent=parentField(c.fields,fid)
    if(!parent)return false
    parent.children=parent.children.filter(v=>v!==field)
  }else{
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
export { nkFields }
if(typeof window!=='undefined')Object.assign(window,{nkFields})
