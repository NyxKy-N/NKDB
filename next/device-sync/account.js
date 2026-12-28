import {store,identity,sign,ensure,hash,bytes} from './vault.js'

export function serviceOrigin(value){
 if(!/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(value))return null
 try{
   const url=new URL(value)
   if(url.protocol==='https:'||url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname))return url.origin
 }catch{}
 return null
}
const pref='nkdb:account-origin:1'
// Android's committed choice remains authoritative even if the WebView
// cannot update its optional form hint (e.g. localStorage is already full).
let uncachedOrigin
function mirrorChoice(origin){
 try{localStorage.setItem(pref,origin);uncachedOrigin=undefined}
 catch{uncachedOrigin=origin}
}
export function serviceHint(){
 if(window.NKCompanion&&uncachedOrigin)return uncachedOrigin
 return localStorage.getItem(pref)
}
// Android WebView may lose a recent localStorage change on force-stop even
// after its encrypted IndexedDB login transaction has committed. Keep only
// the chosen origin here. Session material stays in its own origin-bound DB.
async function selection(action){
 return navigator.locks.request(pref,async()=>{
   const db=await store('android-service-selection')
   try{return await action(db)}finally{db.close()}
 })
}
export async function selectedService(){
 if(!window.NKCompanion)return localStorage.getItem(pref)
 return selection(async db=>{
   const saved=await db.get('current')
   // Pre-migration installs have no record. Never search for other sessions.
   uncachedOrigin=undefined
   if(saved===undefined)return localStorage.getItem(pref)
   if(saved?.version!==1||!saved.origin||serviceOrigin(saved.origin)!==saved.origin)return null
   mirrorChoice(saved.origin)
   return saved.origin
 })
}
export async function selectService(origin){
 ensure(!!origin&&serviceOrigin(origin)===origin,'HTTPS')
 if(!window.NKCompanion){localStorage.setItem(pref,origin);return}
 await selection(async db=>{
   await db.put('current',{version:1,origin})
   mirrorChoice(origin)
 })
}
export async function forgetService(origin){
 if(!window.NKCompanion)return
 await selection(async db=>{
   const saved=await db.get('current')
   if((saved===undefined?localStorage.getItem(pref):saved?.origin)!==origin)return
   // A tombstone prevents the pre-migration fallback from silently picking
   // up an older selection after logout. Keep the form's previous URL.
   await db.put('current',{version:1,origin:null})
 })
}
export async function accountClient(endpoint){
 ensure(!!endpoint&&serviceOrigin(endpoint)===endpoint,'HTTPS')
 const db=await store('login:'+endpoint)
 const who=await identity(db)
 const wrapping=await navigator.locks.request('nkdb-device-login:'+endpoint,async()=>{
   let key=await db.get('wrap')
   if(!key){
     key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
     await db.put('wrap',key)
   }
   return key
 })
 async function current(){
   const record=await db.get('session')
   if(!record)return null
   const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv,additionalData:bytes(endpoint)},wrapping,record.cipher)
   return JSON.parse(new TextDecoder().decode(raw))
 }
 let session
 try{session=await current()}catch{await db.del('session');session=null}
 async function call(op,fields={}){
   const body={op,v:1,at:Date.now(),aud:endpoint,nonce:crypto.randomUUID(),...fields}
   if(session)body.binding=await hash(bytes(session.ticket))
   const sig=await sign(who.key,body)
   const result=await fetch(endpoint+'/device',{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
     signal:AbortSignal.timeout(16000),headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket:session?.ticket,body,sig})})
   ensure(result.ok,String(result.status))
   return result.json()
 }
 return {who,endpoint,db,current,api:call,get session(){return session},
   async begin(provider){return (await call('begin',{provider,pub:who.pub})).url},
   async redeem(code,name){
     const result=await call('redeem',{code:code.trim(),name,os:navigator.userAgentData?.platform||navigator.platform,pub:who.pub})
     if(!result.linked){
       ensure(result.device===who.id)
       const iv=crypto.getRandomValues(new Uint8Array(12))
       const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes(endpoint)},wrapping,bytes(JSON.stringify(result)))
       await db.put('session',{iv,cipher})
       session=result
     }
     return result
   },
   async logout(){
     try{if(session)await call('logout')}finally{
       session=null
       try{await db.del('session')}finally{await forgetService(endpoint)}
     }
   }
 }
}
