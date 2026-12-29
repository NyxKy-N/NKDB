import type {ProtectedHistory} from './history-mirror'

// The model library is shared between projects. Its keys can contain slash,
// colon and non-ASCII names. Never interpret them as project paths.
const slot=/^designerdb:v1:(er|noer|ra|translater):([\s\S]+)$/
const head='nkdb:named5:head:',saved='nkdb:named5:saved:'
const range=(prefix:string)=>IDBKeyRange.bound(prefix,prefix+'\uffff')
type Record5=ProtectedHistory&{raw:string}
export const namedArchive=(id:string)=>id.startsWith(saved)
type Change={key:string,previous:string|null,next:string|null}

export function protectLibrary(db:IDBDatabase,storage:Storage,change?:Change,includeSaved=false){
  return new Promise<ProtectedHistory[]>((resolve,reject)=>{
    const tx=db.transaction('files','readwrite',{durability:'strict'})
    const store=tx.objectStore('files')
    const rows:ProtectedHistory[]=[]
    const request=store.getAll(change?head+change.key:range(head))
    request.onsuccess=()=>{
      try{
        const before=new Map<string,Record5>()
        for(const row of request.result){
          if(!slot.test(row.projectId)||!namedArchive(row.id)||typeof row.raw!=='string')throw Error('Invalid library mirror')
          before.set(row.projectId,row)
        }
        const keys=change?[change.key]:new Set([...before.keys(),...Object.keys(storage).filter(key=>slot.test(key))])
        for(const key of keys){
          const match=slot.exec(key)
          if(!match)continue
          const [,kind,name]=match
          const old=before.get(key)
          const next=change?change.next:storage.getItem(key)
          // Compare the pre-write value on explicit replacements. An accepted
          // delete must retire the head without recreating a deleted model.
          let indexed=true
          if(!change&&next!==null){
            try{
              const index=JSON.parse(storage.getItem('designerdb:v1:index:'+kind)??'[]')
              indexed=Array.isArray(index)&&index.some(item=>item?.name===name)
            }catch{indexed=false}
          }
          if(old&&(old.raw!==(change?change.previous:next)||!indexed))store.add(old,old.id)
          if(next===null||!indexed){
            if(old)store.delete(head+key)
          }else if(!old||old.raw!==next){
            const at=Date.now(),id=saved+at+'-'+(crypto.randomUUID?.()??Math.random().toString(36).slice(2))
            store.put({id,at,name,projectId:key,raw:next},head+key)
          }
        }
        if(includeSaved){
          const frozen=store.openCursor(range(saved))
          frozen.onsuccess=()=>{
            const cursor=frozen.result
            if(!cursor)return
            const {id,at,name,projectId}=cursor.value
            rows.push({id,at,name,projectId})
            cursor.continue()
          }
        }
      }catch{tx.abort()}
    }
    tx.oncomplete=()=>resolve(rows)
    tx.onabort=()=>reject(tx.error??Error('Library protection unavailable'))
  })
}

export function readLibrary(db:IDBDatabase,id:string){
  return new Promise<{rows:[],current:{name:string,data:Record<string,unknown>,database:string}}>((resolve,reject)=>{
    if(!namedArchive(id))throw Error('Invalid archive')
    const tx=db.transaction('files')
    const req=tx.objectStore('files').get(id)
    tx.oncomplete=()=>{
      try{
        const entry:Record5=req.result
        const parts=slot.exec(entry.projectId)
        const record=JSON.parse(entry.raw)
        if(!parts||entry.id!==id||record?.kind!==parts[1]||record?.name!==parts[2]||
          !record.model||typeof record.model!=='object'||Array.isArray(record.model))throw Error('Invalid saved model')
        resolve({rows:[],current:{name:parts[2],data:{[parts[1]]:{model:record.model}},database:''}})
      }catch(error){reject(error)}
    }
    tx.onabort=()=>reject(tx.error)
  })
}
