import {boundedBody} from './response-body'
import {confirmAction} from './dialog-motion'
import {problem} from './recovery-merge'
import {
  genericRestAdapter,
  getSyncAdapter,
  gitRepoAdapter,
  listSyncAdapters,
  privateServerAdapter,
  registerSyncAdapter,
  s3CompatibleAdapter,
  unregisterSyncAdapter,
  webdavAdapter,
  type SyncAdapter,
  type SyncCredentials,
  type SyncGetResult,
  type SyncPutResult,
  type SyncTestResult
} from './sync-adapters'
import type {HistoryPolicy,Policy} from './recovery-policy'
import type {Translate} from './projects'

export type Binding={uid:string,provider:'dav'|'private',name:string,policy:Policy,history:HistoryPolicy,temporary:boolean}
export type Credentials={url:string,auth:string}
export type Input=Omit<Binding,'uid'> & {url:string,user:string,password:string}
export type FileStore=(path:string,data?:unknown)=>Promise<unknown>
export const unique=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
const utf8=new TextEncoder()
const keyFor=(uid:string)=>'nkdb:space-access:'+uid
const aad=(b:Binding,url:string)=>utf8.encode(JSON.stringify([b.uid,b.provider,b.name,url]))
const validId=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s)
export async function credentials(input:Input,t:Translate):Promise<Credentials>{
  const path=input.url.trim()
  if(!path||!input.password.trim()||!/^[-\w]{1,90}$/.test(input.name))throw problem(400)
  if(input.provider==='dav'&&!/^https?:\/\//i.test(path))throw problem(400)
  const url=new URL(path,location.href)
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw problem(400)
  if(url.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname)){
    if(location.protocol==='https:')throw problem(400)
    if(!(await confirmAction(t, t('HTTP exposes credentials and projects. Continue only on a trusted network.',
      'HTTP espone credenziali e progetti. Continua solo su una rete fidata.',
      'HTTP 会明文发送凭据和项目，仅在可信网络继续。')+'\n'+url.origin)))throw problem(400)
  }
  if(input.provider==='dav'&&(!input.user.trim()||input.user.includes(':')))throw problem(400)
  const auth=input.provider==='private'?'Bearer '+input.password.trim():
    'Basic '+btoa(String.fromCharCode(...utf8.encode(input.user.trim()+':'+input.password)))
  return {url:url.href.replace(/\/*$/,'/'),auth}
}
export async function remember(file:FileStore,b:Binding,access:Credentials){
  const k=keyFor(b.uid)
  if(b.temporary){
    sessionStorage.setItem(k,JSON.stringify(access))
    await file(k,null)
    return
  }
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['decrypt','encrypt'])
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(b,access.url)},key,utf8.encode(access.auth))
  await file(k,{key,iv,cipher,url:access.url})
  sessionStorage.removeItem(k)
}
export async function forget(file:FileStore,b:Binding){
  sessionStorage.removeItem(keyFor(b.uid))
  await file(keyFor(b.uid),null)
}
export async function loadAccess(file:FileStore,b:Binding):Promise<Credentials>{
  if(!validId(b.uid))throw problem(409)
  const k=keyFor(b.uid)
  if(b.temporary){
    const row=JSON.parse(sessionStorage.getItem(k)||'null')
    if(!row?.auth)throw problem(401)
    return row
  }
  const row=await file(k) as {key:CryptoKey,iv:Uint8Array<ArrayBuffer>,cipher:ArrayBuffer,url:string}|null
  if(!row)throw problem(401)
  const value=await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,additionalData:aad(b,row.url)},row.key,row.cipher)
  return {url:row.url,auth:new TextDecoder().decode(value)}
}
export type Entry={id:string,rev:string,tag:string,deleted?:boolean}
export type Index={uid:string,items:Entry[]}
type Envelope={format:string,data:Index|{uid:string,id:string,rev:string,project:unknown}}
const strong=(s:unknown):s is string=>typeof s==='string'&&/^"[^"\r\n]{1,512}"$/.test(s)
export function remote(binding:Binding,access:Credentials){
  const priv=binding.provider==='private'
  const {name,uid}=binding
  if(!/^[-\w]{1,90}$/.test(name)||uid&&!validId(uid))throw problem(409)
  const head='nkdbw_'+name+(priv?'':'.nkspace')
  const part=(rev:string)=>'nkdbp_'+rev+(priv?'':'.nkpart')
  async function request(path:string,write?:Envelope,match?:string){
    const limit=path===head?2097152:priv?33554432:67108864
    const headers:Record<string,string>={Authorization:access.auth}
    if(priv)headers['X-NKDB-Space']='1'
    const body=write&&JSON.stringify(write)
    if(match){if(!strong(match))throw problem(428);headers['If-Match']=match}
    if(body){
      if(new Blob([body]).size>limit)throw problem(413)
      headers['Content-Type']='application/json'
      if(!match)headers['If-None-Match']='*'
    }
    const res=await fetch(access.url+path,{method:write?priv?'POST':'PUT':'GET',headers,body,
      signal:AbortSignal.timeout(30000),cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'})
    if(!res.ok){await res.body?.cancel();throw problem(res.status)}
    const tag=res.headers.get('etag')
    if(priv&&res.headers.get('X-NKDB-Sync')!=='1'||!strong(tag)||!write&&match&&match!==tag){
      await res.body?.cancel();throw problem(428)
    }
    if(write){await res.body?.cancel();return {tag,value:write}}
    const blob=await boundedBody(res,limit,problem)
    let value:Envelope
    try{value=JSON.parse(await blob.text())}catch{throw problem(422)}
    return {tag,value}
  }
  async function read(match?:string){
    const {value,tag}=await request(head,undefined,match)
    const data=value?.data
    if(value?.format!=='NKDB/workspace1'||!data||typeof data!=='object'||!('items' in data)||!validId(data.uid)||uid&&uid!==data.uid||
        !Array.isArray(data.items)||data.items.length>5000)throw problem(422)
    const entries=new Map<string,Entry>(),revisions=new Set<string>()
    for(const e of data.items){
      if(!e||!validId(e.id)||!validId(e.rev)||!strong(e.tag)||entries.has(e.id)||revisions.has(e.rev)||
        e.deleted!==undefined&&typeof e.deleted!=='boolean')throw problem(422)
      revisions.add(e.rev)
      entries.set(e.id,e)
    }
    return {uid:data.uid,entries,tag}
  }
  async function publish(entries:Map<string,Entry>,match?:string){
    if(entries.size>5000)throw problem(413)
    const items=[...entries.values()]
    const {tag}=await request(head,{format:'NKDB/workspace1',data:{uid,items}},match)
    const checked=await read(tag)
    if(JSON.stringify([...checked.entries.values()])!==JSON.stringify(items))throw problem(412)
    return checked
  }
  async function get(e:Entry){
    const {value}=await request(part(e.rev),undefined,e.tag)
    const data=value?.data
    if(value?.format!=='NKDB/part1'||!data||typeof data!=='object'||!('project' in data)||data.uid!==uid||data.id!==e.id||data.rev!==e.rev)throw problem(422)
    return data.project
  }
  async function put(id:string,project:unknown){
    const rev=unique()
    const {tag}=await request(part(rev),{format:'NKDB/part1',data:{uid,id,rev,project}})
    const e={id,rev,tag}
    if(JSON.stringify(await get(e))!==JSON.stringify(project))throw problem(412)
    return e
  }
  return {read,publish,get,put}
}

export function remoteWithAdapter(adapterId:string,creds:SyncCredentials){
  const adapter=getSyncAdapter(adapterId)
  if(!adapter)throw problem(400)
  return {
    adapter,
    get:(path:string,match?:string)=>adapter.get(path,creds,match),
    put:(path:string,body:string,match?:string)=>adapter.put(path,body,creds,match),
    remove:(path:string,match?:string)=>adapter.remove(path,creds,match),
    test:()=>adapter.test(creds)
  }
}

export {
  genericRestAdapter,
  getSyncAdapter,
  gitRepoAdapter,
  listSyncAdapters,
  privateServerAdapter,
  registerSyncAdapter,
  s3CompatibleAdapter,
  unregisterSyncAdapter,
  webdavAdapter,
  type SyncAdapter,
  type SyncCredentials,
  type SyncGetResult,
  type SyncPutResult,
  type SyncTestResult
}