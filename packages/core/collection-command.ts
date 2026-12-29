type Item={id:string,name:string,x:number,y:number}
type DocumentModel<T extends Item>={name:string,collections:T[]}
export type GenerateCollections<T extends Item>={
  type:'append'|'replace'
  generated:DocumentModel<T>
}

// Keep domain validation independent of dialogs, history and storage. Build a
// detached patch first so that a failure on the last row cannot apply earlier
// rows. Existing collections retain their identities when appending.
export function planCollections<T extends Item>(
  current:DocumentModel<T>,command:GenerateCollections<T>,
  uniqueName:(name:string,taken:string[])=>string
){
  const {generated,type}=command
  const keep=type==='append'?current.collections:[]
  const names=keep.map(row=>row.name)
  const ids=new Set(keep.map(row=>row.id))
  const offset=keep.length?keep.reduce((x,row)=>Math.max(x,row.x),-Infinity)+360:0
  if(!generated.collections.length||ids.size!==keep.length||!Number.isFinite(offset))throw Error('COLLECTIONS')
  const added=generated.collections.map(row=>{
    if(!row.id||ids.has(row.id)||typeof row.name!=='string'||!Number.isFinite(row.x+offset)||!Number.isFinite(row.y))
      throw Error('COLLECTION')
    ids.add(row.id)
    if(type==='replace')return row
    const name=uniqueName(row.name,names)
    names.push(name)
    return {...row,name,x:row.x+offset}
  })
  return {
    patch:{name:type==='append'?current.name:generated.name,collections:keep.concat(added)},
    first:added[0].id,count:added.length
  }
}
