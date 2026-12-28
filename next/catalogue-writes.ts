import type {Project} from './projects'

type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>
type Change={before:string|null,after:string|null}

// Callers hold the catalogue lock across apply, durable flush and verification.
// Older tabs may ignore that lock. Never roll back over their newer values.
export function catalogueWrites(storage:Store,conflict:()=>Error){
  const writes=new Map<string,Change>()
  const applied=new Set<string>()
  const replace=(k:string,v:string|null)=>v===null?storage.removeItem(k):storage.setItem(k,v)
  function stage(key:string,before:string|null,after:string|null){
    if(writes.has(key))throw conflict()
    writes.set(key,{before,after})
  }
  function stageJSON(key:string,before:string|null,value:unknown){
    const text=JSON.stringify(value)
    if(text===undefined)throw conflict()
    stage(key,before,text)
  }
  function apply(){
    for(const [key,{before,after}] of writes){
      if(storage.getItem(key)!==before)throw conflict()
      replace(key,after)
      applied.add(key)
      if(storage.getItem(key)!==after)throw conflict()
    }
  }
  function verify(){
    for(const [key,{after}] of writes)if(storage.getItem(key)!==after)throw conflict()
  }
  function rollback(){
    const failures:unknown[]=[]
    for(const key of Array.from(applied).reverse()){
      const {before,after}=writes.get(key)!
      try{
        if(storage.getItem(key)!==after)throw conflict()
        replace(key,before)
        if(storage.getItem(key)!==before)throw conflict()
      }catch(error){failures.push(error)}
    }
    return failures
  }
  return {stage,stageJSON,apply,verify,rollback,applied:(key:string)=>applied.has(key),get size(){return writes.size}}
}

export async function commitProjects(storage:Storage,flush:()=>Promise<void>,changed:()=>Error,before:Project[],after:Project[]){
  const key='deepdb:2:projects',raw=storage.getItem(key)
  if(raw===null||JSON.stringify(JSON.parse(raw))!==JSON.stringify(before))throw changed()
  for(const rows of [before,after]){
    if(rows.some(row=>!row.id)||new Set(rows.map(row=>row.id)).size!==rows.length)throw changed()
  }
  const tx=catalogueWrites(storage,changed)
  tx.stageJSON(key,raw,after)
  try{
    tx.apply()
    await flush()
    tx.verify()
  }catch(error){
    const failures=tx.rollback()
    if(tx.applied(key)){
      try{await flush()}catch(problem){failures.push(problem)}
    }
    if(failures.length)throw new AggregateError(failures,changed().message,{cause:error})
    throw error
  }
}
