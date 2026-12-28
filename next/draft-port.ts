import {deflateSync,inflateSync} from 'fflate'
import {defaultIdbDraftStore,isIdbSentinel,makeIdbSentinel,utf8ByteLength,type IdbDraftStore} from './idb-drafts'

// Older projects may omit kind/savedAt. Only the data envelope is required.
export function draftData(raw:string|null,t:(en:string,it:string,zh:string)=>string){
  if(raw===null)return null
  const rec=JSON.parse(raw.startsWith(prefix)?decode(raw):raw)
  if(!rec || typeof rec!=='object' || !Object.hasOwn(rec,'data') || !rec.data || typeof rec.data!=='object')
    throw Error(t('Unreadable draft','Bozza illeggibile','草稿无法读取'))
  return rec.data
}
export function draftRecord(kind:string,data:unknown){
  if(!data || typeof data!=='object')throw Error('Invalid draft')
  return JSON.stringify({kind,data,savedAt:Date.now()})
}

// Keep both sides of a downgrade. Never replace the draft edited in 4.x.
// The existing recovery dialog supports comparison, export and copy creation.
export async function recoverDisplacedDrafts(storage:Storage,db:()=>Promise<IDBDatabase>,
    list:()=>{id:string,name:string}[],kinds:string[],t:(en:string,it:string,zh:string)=>string){
  await defaultIdbDraftStore.reconcile(storage,async(key,token,raw)=>{
    const match=/^designerdb:v1:draft:([^:]+)(?::([^/]+))?$/.exec(key)
    const marker=isIdbSentinel(token)
    if(!match||!marker?.rev||!/^[-\w.]+$/.test(marker.rev)||!kinds.includes(match[1]))return false
    const [,kind,id='local']=match
    const project=list().find(p=>p.id===id)
    if(!project)return false
    const record=JSON.parse(raw)
    if(record?.kind&&record.kind!==kind)throw Error('Mismatched draft')
    if(!record?.data||typeof record.data!=='object'||utf8ByteLength(raw)!==marker.bytes)
      throw Error('Invalid rollback draft')
    const draft=record.kind?raw:JSON.stringify({...record,kind})
    const path=id+'/unsaved/rollback-'+marker.rev+'/'+kind
    const name=project.name+' · '+t('Before version change','Prima del cambio di versione','切换版本前')
    const target=await db()
    // The source is retired only after this transaction commits. A crash
    // between databases must not duplicate or overwrite a recovery entry.
    await new Promise<void>((ok,no)=>{
      const tx=target.transaction('files','readwrite',{durability:'strict'})
      const files=tx.objectStore('files')
      const prior=files.get(path)
      prior.onsuccess=()=>{
        if(prior.result===undefined)files.add({name,at:marker.updatedAt,raw:draft},path)
        else if(prior.result?.raw!==draft)tx.abort()
      }
      tx.oncomplete=()=>ok()
      tx.onabort=()=>no(tx.error??Error('Recovery copy conflict'))
    })
    return true
  })
}

// The project interchange format stays plain JSON. This encoding is local
// to the browser draft slot, only after an oversized plain write fails.
const prefix='NKDB-DRAFT-1:'
const limit=64*1024*1024
// Quota is shared across workspaces. A large draft can fail below 5 MiB.
const large=1024*1024
export function checksum(bytes:Uint8Array){
  let a=1,b=0
  // Adler-32 can reduce both sums once per bounded block. Preserve
  // the existing unsigned checksum and compressed slot format.
  for(let i=0;i<bytes.length;){
    const end=Math.min(i+5552,bytes.length)
    for(;i<end;i++){a+=bytes[i];b+=a}
    a%=65521;b%=65521
  }
  return (b*65536+a).toString(16)
}
function encode(text:string){
  const bytes=new TextEncoder().encode(text)
  if(bytes.length>limit)throw Error('Draft too large')
  const data=deflateSync(bytes,{level:1})
  const native=data as Uint8Array & {toBase64?:()=>string}
  let base=native.toBase64?.()??''
  // Chunks are multiples of three so only the last may contain padding.
  if(!base)for(let i=0;i<data.length;i+=24576)
    base+=btoa(String.fromCharCode(...data.subarray(i,i+24576)))
  return prefix+bytes.length+':'+checksum(bytes)+':'+base
}
function decode(raw:string){
  const [length,hash,data,extra]=raw.slice(prefix.length).split(':')
  const n=Number(length)
  if(!Number.isSafeInteger(n)||n<=0||n>limit||!data||extra!==undefined)throw Error('Invalid compressed draft')
  const native=Uint8Array as typeof Uint8Array & {fromBase64?:(value:string)=>Uint8Array}
  let input:Uint8Array
  if(native.fromBase64)input=native.fromBase64(data)
  else{
    const binary=atob(data)
    input=new Uint8Array(binary.length)
    for(let i=0;i<input.length;i++)input[i]=binary.charCodeAt(i)
  }
  const bytes=inflateSync(input,{out:new Uint8Array(n+1)})
  if(bytes.length!==n||checksum(bytes)!==hash)throw Error('Damaged draft')
  return new TextDecoder('utf-8',{fatal:true}).decode(bytes)
}
const cache=new WeakMap<Storage,Storage>()
export type DraftPortOptions={idb?:IdbDraftStore|false,threshold?:number}
export function draftPort(raw:Storage,opts?:DraftPortOptions){
  const useCache=!opts
  if(useCache){
    const found=cache.get(raw)
    if(found)return found
  }
  const idbStore=opts?.idb===false?null:(opts?.idb??defaultIdbDraftStore)
  const rawShadow=new Map<string,string|null>()
  let last='',value=''
  function get(k:string){
    const stored=raw.getItem(k)
    if(!k.startsWith('designerdb:v1:draft:'))return stored
    if(idbStore){
      if(rawShadow.has(k)&&stored===rawShadow.get(k))return idbStore.getSync(k)??stored
      if(isIdbSentinel(stored)){
        const known=idbStore.getSentinel(k)
        if(idbStore.hasSync(k)&&known===stored)return idbStore.getSync(k)??stored
        // Unhydrated sentinel on boot or updated sentinel from another tab:
        // return the sentinel raw so callers detect conflict or unreadable state
        // instead of silently treating the draft as empty or stale-equal.
        return stored
      }
      if(stored===null&&!idbStore.getSentinel(k)&&!rawShadow.has(k)&&idbStore.hasSync(k))return idbStore.getSync(k)??null
    }
    if(!stored?.startsWith(prefix))return stored
    if(last!==stored){
      value=decode(stored)
      last=stored
    }
    return value
  }
  function writeViaIdb(k:string,v:string){
    if(!idbStore)return false
    const token=makeIdbSentinel(utf8ByteLength(v),Date.now(),true)
    const base=raw.getItem(k)
    rawShadow.set(k,base)
    idbStore.setSync(k,v,()=>rawShadow.delete(k),()=>{
      rawShadow.delete(k)
      if(typeof dispatchEvent==='function'&&typeof CustomEvent==='function'){
        dispatchEvent(new CustomEvent('nkdb:idb-write-failed',{detail:{key:k}}))
      }
    },{storage:raw,base,token})
    last=value=''
    return true
  }
  function put(k:string,v:string){
    if(!k.startsWith('designerdb:v1:draft:'))return raw.setItem(k,v)
    // Refuse to overwrite a corrupt compressed slot, even after a failed load.
    const existing=raw.getItem(k)
    if(existing?.startsWith(prefix)&&!(idbStore?.isOwnedSync(k)&&rawShadow.has(k)&&existing===rawShadow.get(k)))get(k)
    const canIdb=!!idbStore&&idbStore.available()
    const threshold=opts?.threshold??idbStore?.threshold??256*1024
    if(canIdb&&utf8ByteLength(v)>threshold){
      writeViaIdb(k,v)
      return
    }
    try{
      raw.setItem(k,v)
      last=value=''
      rawShadow.delete(k)
      // Never delete the backing IndexedDB entry if caller explicitly wrote an IDB sentinel
      if(!isIdbSentinel(v)&&idbStore)idbStore.deleteSync(k,isIdbSentinel(existing)?existing!:undefined)
    }catch(error){
      const isQuota=(error instanceof DOMException||(!!error&&typeof error==='object'&&'name' in error))&&(error as {name?:string}).name==='QuotaExceededError'
      if(isQuota&&canIdb){
        writeViaIdb(k,v)
        return
      }
      if(v.length<large||!(error instanceof DOMException)||error.name!=='QuotaExceededError')throw error
      const packed=encode(v)
      if(decode(packed)!==v)throw Error('Draft verification failed')
      // One atomic replacement. Never remove the previous slot to make room.
      raw.setItem(k,packed)
      last=packed
      value=v
    }
  }
  const port=new Proxy(raw,{get(target,key){
    if(key==='getItem')return get
    if(key==='setItem')return put
    if(key==='removeItem')return (k:string)=>{
      const prior=raw.getItem(k)
      raw.removeItem(k)
      if(k.startsWith('designerdb:v1:draft:')){
        last=value=''
        rawShadow.delete(k)
        if(idbStore)idbStore.deleteSync(k,prior??undefined)
      }
    }
    const v=Reflect.get(target,key,target)
    return typeof v==='function'?v.bind(target):v
  }})
  if(useCache)cache.set(raw,port)
  return port
}
