import {resolveTableFk,targetOf,type RefTable,type RefAttr} from './reference-model'

export function columnKey(table:string,column:string){
  return JSON.stringify([table,column])
}

// Capture the original targets only once. Intermediate IME text or a partial
// name may coincide with an unrelated, unresolved legacy reference.
export function beginTableRename(tables:RefTable[],table:RefTable){
  const uniqueId=!!table.id&&tables.filter(t=>t.id===table.id).length===1
  const uniqueName=!!table.name&&tables.filter(t=>t.name===table.name).length===1
  const refers=(id:string|undefined,name:string)=>id?uniqueId&&id===table.id:uniqueName&&name===table.name
  const updates:((name:string)=>void)[]=[]
  for(const owner of tables){
    for(const attr of owner.attrs){
      const fk=attr._fk
      if(attr.fk&&fk&&refers(fk.tableId,fk.table)){
        updates.push(name=>{
          fk.table=name
          if(uniqueId)fk.tableId=table.id
        })
      }
    }
    for(const fk of owner.foreignKeys??[]){
      if(refers(fk.refTableId,fk.refTable)){
        updates.push(name=>{
          fk.refTable=name
          if(uniqueId)fk.refTableId=table.id
        })
      }
    }
  }
  return (name:string)=>{
    if(name===table.name)return
    table.name=name
    for(const update of updates)update(name)
  }
}

// Build once per validation. Never cache across edits or undo/redo.
export function validationLinks<T extends RefTable>(tables:T[]){
  const byId=new Map<string,T[]>(),byName=new Map<string,T[]>()
  const links=new Map<T,{incoming:Set<T>,outgoing:Map<T,Set<RefAttr>>,sources:Set<RefAttr>}>()
  function index(map:Map<string,T[]>,key:string,t:T){
    const list=map.get(key)
    if(list)list.push(t)
    else map.set(key,[t])
  }
  for(const t of tables){
    if(t.id)index(byId,t.id,t)
    index(byName,t.name,t)
    links.set(t,{incoming:new Set(),outgoing:new Map(),sources:new Set()})
  }
  // Keep ambiguous candidates so the shared resolvers reject them.
  const candidates=(id:string|undefined,name:string)=>(id?byId.get(id):byName.get(name))??[]
  for(const t of tables){
    const row=links.get(t)!
    function connect(target:T,source:RefAttr,column:RefAttr){
      links.get(target)!.incoming.add(t)
      row.sources.add(source)
      let columns=row.outgoing.get(target)
      if(!columns)row.outgoing.set(target,columns=new Set())
      columns.add(column)
    }
    for(const a of t.attrs){
      if(!a.fk||!a._fk)continue
      const options=candidates(a._fk.tableId,a._fk.table)
      const resolved=targetOf(options,a._fk)
      if(resolved.t&&resolved.a)connect(options[0],a,resolved.a)
    }
    for(const fk of t.foreignKeys??[]){
      const options=candidates(fk.refTableId,fk.refTable)
      const {target,sourceCols,targetCols}=resolveTableFk(options,t,fk)
      if(!target||sourceCols.length!==targetCols.length||sourceCols.includes(undefined)||targetCols.includes(undefined))continue
      sourceCols.forEach((source,i)=>connect(options[0],source!,targetCols[i]!))
    }
  }
  return links
}
