import {store,identity,sign,ensure,hash,bytes} from './vault.js'

export function serviceOrigin(value){
 if(!/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(value))return null
 try{
   const url=new URL(value)
   if(url.protocol==='https:'||url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname))return url.origin
 }catch{}
 return null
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
     try{if(session)await call('logout')}finally{session=null;await db.del('session')}
   }
 }
}
