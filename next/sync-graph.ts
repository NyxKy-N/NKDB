import type {Field,Model} from './er-types'

// A well-formed JSON merge can still orphan an edge when the other side
// deletes its target. Check the *result* before entering the write transaction.
// Older drafts may lack optional arrays and assigned IDs, or contain open slots.
export type GraphProblem='structure'|'duplicate'|'reference'|'cycle'
function conflict(reason:GraphProblem='structure',at=''):never{
  throw Object.assign(Error('Invalid ER references'),{status:412,reason,at})
}
function list<T>(value:T[]|undefined):T[]{
  if(value==null)return []
  if(!Array.isArray(value))return conflict()
  return value
}
export function checkSyncGraph(draft:unknown){
  const stats={fields:0,unassigned:0}
  if(draft==null)return stats
  const model=(draft as {model?:Model}).model
  if(!model||!Array.isArray(model.entities)||!Array.isArray(model.relationships))conflict()
  const nodes=new Set<string>(),owners=new Map<string,string>(),relations=new Set<string>()
  const entities=new Set<string>()
  function unique(set:Set<string>,id:string){
    if(!id){stats.unassigned++;return}
    if(typeof id!=='string')conflict()
    if(set.has(id))conflict('duplicate',id)
    set.add(id)
  }
  function visit(id:string,fields:Field[]){
    const stack=[list(fields)]
    while(stack.length){
      for(const field of stack.pop()!){
        if(!field||typeof field!=='object'||Array.isArray(field))conflict('structure',id)
        stats.fields++
        if(field.id){
          if(typeof field.id!=='string')conflict('structure',id)
          if(owners.has(field.id))conflict('duplicate',field.id)
          owners.set(field.id,id)
        }else stats.unassigned++
        if(field.children)stack.push(list(field.children))
      }
    }
  }
  for(const node of [...model.entities,...model.relationships]){
    if(!node||typeof node!=='object'||Array.isArray(node))conflict()
    unique(nodes,node.id)
    visit(node.id,node.attributes)
  }
  for(const e of model.entities)if(e.id)entities.add(e.id)
  for(const link of model.relationships){
    if(link.id)relations.add(link.id)
    const ends=new Set<string>()
    for(const end of list(link.participants)){
      if(!end||typeof end!=='object'||(end.entityId&&!entities.has(end.entityId)))conflict('reference',link.name||link.id)
      unique(ends,end.id)
    }
  }
  for(const entity of model.entities)for(const fk of list(entity.fks)){
    if(!fk||typeof fk!=='object'||(fk.refEntityId&&!entities.has(fk.refEntityId))||
      (fk.relId&&!relations.has(fk.relId))||
      (fk.refAttrId&&fk.refEntityId&&owners.get(fk.refAttrId)!==fk.refEntityId))conflict('reference',entity.name||entity.id)
  }
  // Iterative cycle detection keeps a long hierarchy off the JS call stack.
  const children=new Map<string,string[]>(),incoming=new Map<string,number>()
  for(const isa of list(model.isas)){
    if(!isa||typeof isa!=='object')conflict()
    unique(nodes,isa.id)
    const parent=isa.parentId
    if(parent&&!entities.has(parent))conflict('reference',isa.id)
    const seen=new Set<string>()
    for(const child of list(isa.childIds)){
      if(!entities.has(child))conflict('reference',isa.id)
      unique(seen,child)
      if(!parent)continue
      const group=children.get(parent)
      if(group)group.push(child)
      else children.set(parent,[child])
      incoming.set(child,(incoming.get(child)||0)+1)
    }
  }
  const queue=[...entities].filter(id=>!incoming.has(id))
  for(let i=0;i<queue.length;i++)for(const child of children.get(queue[i])||[]){
    const count=incoming.get(child)!-1
    incoming.set(child,count)
    if(!count)queue.push(child)
  }
  if(queue.length!==entities.size)conflict('cycle')
  return stats
}
