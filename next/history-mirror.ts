import type {HistoryRow} from './project-services'
import {encodeBase64} from './backup-file'

// Use the existing files transaction. An old binary can replace /history but
// never needs a schema upgrade or a new connection to read the project.
export type ProtectedHistory={id:string,projectId:string,at:number,name?:string}
export type Current={name?:string,data?:Record<string,unknown>,database?:string|{value:string}}
type Mirror=ProtectedHistory&{rows:HistoryRow[],current?:Current}
const prefix=(pid:string)=>pid+'/rollback5/'
const head=(pid:string)=>prefix(pid)+'head'
const saved=(pid:string)=>prefix(pid)+'saved/'
const range=(key:string)=>IDBKeyRange.bound(key,key+'\uffff')
// An unrelated IDB error handler may call preventDefault. A failed backup
// must still abort the whole write, including the live history.
function strict<T>(request:IDBRequest<T>){
  request.onerror=()=>request.transaction?.abort()
  return request
}
export function clearMirrors(store:IDBObjectStore,pid:string){
  strict(store.delete(range(prefix(pid))))
}

// Compare stored values before expandHistory mutates the wrappers. IDs alone
// miss edits to old milestones, attachments, flags and rows without IDs.
function equal(a:unknown,b:unknown,seen=new WeakMap<object,object>()):boolean{
  if(a===b)return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
  if(seen.get(a)===b)return true
  seen.set(a,b)
  const keys=Object.keys(a)
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&
    equal((a as Record<string,unknown>)[k],(b as Record<string,unknown>)[k],seen))
}
export function mirrorHistory(store:IDBObjectStore,pid:string,next:unknown,current?:Current){
  if(!Array.isArray(next))throw Error('Invalid project history')
  if(!next.length&&!current){strict(store.delete(head(pid)));return}
  const at=Date.now()
  const id=saved(pid)+at+'-'+(crypto.randomUUID?.()??Math.random().toString(36).slice(2))
  strict(store.put({id,at,projectId:pid,rows:next,current},head(pid)))
}
export function beforeHistoryChange(store:IDBObjectStore,pid:string){
  const previous=strict(store.get(head(pid)))
  return (current:unknown,diverged?:(original:Current)=>boolean)=>{
    const mirror:Mirror|undefined=previous.result
    if(!mirror)return
    if(mirror.projectId!==pid||!mirror.id.startsWith(saved(pid))||!Array.isArray(mirror.rows))
      throw Error('Invalid rollback history')
    if(!equal(mirror.rows,current??[])||mirror.current&&diverged?.(mirror.current)){
      strict(store.add(mirror,mirror.id))
      strict(store.delete(head(pid)))
      return
    }
    return mirror.current
  }
}

type Drafts=(pid:string)=>Record<string,unknown>
function savedEntries(projectId:string,keys:IDBValidKey[]){
  return keys.map(String).map(id=>({id,projectId,at:Number(id.slice(saved(projectId).length).split('-')[0])}))
}
function frozen(db:IDBDatabase,projectId:string){
  return new Promise<ProtectedHistory[]>((resolve,reject)=>{
    const tx=db.transaction('files')
    const keys=strict(tx.objectStore('files').getAllKeys(range(saved(projectId))))
    tx.oncomplete=()=>resolve(savedEntries(projectId,keys.result))
    tx.onabort=()=>reject(tx.error)
  })
}
export async function protectOnOpen(db:IDBDatabase,projectId:string,drafts:Drafts,name?:string){
  const found=await new Promise<boolean>((resolve,reject)=>{
    const tx=db.transaction('files')
    const key=strict(tx.objectStore('files').getKey(head(projectId)))
    tx.oncomplete=()=>resolve(key.result!==undefined)
    tx.onabort=()=>reject(tx.error)
  })
  if(found)await listProject(db,projectId,drafts,name)
}
export async function listProject(db:IDBDatabase,projectId:string,drafts:Drafts,name?:string){
  return new Promise<ProtectedHistory[]>((resolve,reject)=>{
    const tx=db.transaction('files','readwrite')
    const store=tx.objectStore('files')
    const compare=beforeHistoryChange(store,projectId)
    const bytes=strict(store.get(projectId+'/db'))
    const current=strict(store.get(projectId+'/history'))
    let items:ProtectedHistory[]=[]
    current.onsuccess=()=>{
      try{
        compare(current.result,original=>{
          const database=typeof original.database==='object'?original.database.value:original.database
          return (name!==undefined&&original.name!==undefined&&name!==original.name)||!equal(original.data,drafts(projectId))||
            (database??'')!==(bytes.result?encodeBase64(new Uint8Array(bytes.result)):'')
        })
        const keys=strict(store.getAllKeys(range(saved(projectId))))
        keys.onsuccess=()=>{
          items=savedEntries(projectId,keys.result)
        }
      }catch{tx.abort()}
    }
    tx.oncomplete=()=>resolve(items)
    tx.onabort=()=>reject(tx.error??Error('Rollback history unavailable'))
  })
}
export async function listMirrors(db:IDBDatabase,projects:{id:string,name:string}[],drafts:Drafts,unavailable?:(id:string)=>void){
  const result:ProtectedHistory[]=[]
  for(const {id,name} of projects){
    try{result.push(...await listProject(db,id,drafts,name))}
    catch(error){
      // An unreadable current draft must not hide this project's previous
      // generations or prevent another project from being restored.
      if(!unavailable)throw error
      unavailable(id)
      result.push(...await frozen(db,id))
    }
  }
  return result
}
export function readMirror(db:IDBDatabase,id:string){
  return new Promise<Mirror>((resolve,reject)=>{
    if(!/^[^/]+\/rollback5\/saved\/\d+-[\w-]+$/.test(id))throw Error('Invalid history key')
    const tx=db.transaction('files')
    const req=tx.objectStore('files').get(id)
    tx.oncomplete=()=>{
      const entry:Mirror|undefined=req.result
      if(!entry||entry.id!==id||!id.startsWith(saved(entry.projectId))||!Array.isArray(entry.rows))
        reject(Error('Missing rollback history'))
      else resolve(entry)
    }
    tx.onabort=()=>reject(tx.error)
  })
}

// A catalogue rename does not always create a new history entry. Protect the
// renamed document even for inactive projects, without updating its timeline.
export function protectRename(db:IDBDatabase,pid:string,from:string,to:string,drafts:Drafts){
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('files','readwrite',{durability:'strict'})
    const store=tx.objectStore('files')
    const compare=beforeHistoryChange(store,pid)
    const bytes=strict(store.get(pid+'/db'))
    const rows=strict(store.get(pid+'/history'))
    rows.onsuccess=()=>{
      try{
        const data=drafts(pid)
        const database=bytes.result?encodeBase64(new Uint8Array(bytes.result)):''
        compare(rows.result,original=>original.name!==undefined&&original.name!==from||
          !equal(original.data,data)||(typeof original.database==='object'?original.database.value:original.database??'')!==database)
        mirrorHistory(store,pid,rows.result??[],{name:to,data,database})
      }catch{tx.abort()}
    }
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error??Error('Rename backup failed'))
  })
}
