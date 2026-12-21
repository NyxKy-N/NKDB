import {deflateSync,inflateSync} from 'fflate'

// Older projects may omit kind/savedAt. Only the data envelope is required.
export function draftData(raw:string|null,t:(en:string,it:string,zh:string)=>string){
  if(raw===null)return null
  const rec=JSON.parse(raw)
  if(!rec || typeof rec!=='object' || !Object.hasOwn(rec,'data') || !rec.data || typeof rec.data!=='object')
    throw Error(t('Unreadable draft','Bozza illeggibile','草稿无法读取'))
  return rec.data
}
export function draftRecord(kind:string,data:unknown){
  if(!data || typeof data!=='object')throw Error('Invalid draft')
  return JSON.stringify({kind,data,savedAt:Date.now()})
}

// The project interchange format stays plain JSON. This encoding is local
// to the browser draft slot, only after an oversized plain write fails.
const prefix='NKDB-DRAFT-1:'
const limit=64*1024*1024
// Quota is shared across workspaces. A large draft can fail below 5 MiB.
const large=1024*1024
function checksum(bytes:Uint8Array){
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
export function draftPort(raw:Storage){
  const found=cache.get(raw)
  if(found)return found
  let last='',value=''
  function get(k:string){
    const stored=raw.getItem(k)
    if(!k.startsWith('designerdb:v1:draft:')||!stored?.startsWith(prefix))return stored
    if(last!==stored){
      value=decode(stored)
      last=stored
    }
    return value
  }
  function put(k:string,v:string){
    if(!k.startsWith('designerdb:v1:draft:'))return raw.setItem(k,v)
    // Refuse to overwrite a corrupt compressed slot, even after a failed load.
    if(raw.getItem(k)?.startsWith(prefix))get(k)
    try{
      raw.setItem(k,v)
      last=value=''
    }catch(error){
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
      raw.removeItem(k)
      if(k.startsWith('designerdb:v1:draft:'))last=value=''
    }
    const v=Reflect.get(target,key,target)
    return typeof v==='function'?v.bind(target):v
  }})
  cache.set(raw,port)
  return port
}
