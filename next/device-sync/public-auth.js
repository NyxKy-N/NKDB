import {endpoint,publishable} from './public-config.js'
import {store,identity,bytes,sign,ensure} from './vault.js'
import {selectService,forgetService,serviceHint} from './account.js'

export const publicOrigin=endpoint
const key='nkdb:oauth:pending',storageKey='nkdb:public:auth'
let instance,loading
const companion=!!document.querySelector('[data-companion]')
export function pendingAuth(){
 try{return JSON.parse(localStorage.getItem(key))}catch{return null}
}
const ownKey=key+':owner'
export function ownPending(){
 const p=pendingAuth()
 if(!p?.id)return null
 if(window.NKCompanion||window.__TAURI_INTERNALS__)return p
 try{return sessionStorage.getItem(ownKey)===p.id?p:null}catch{return null}
}
function removePending(id){
 if(!id||pendingAuth()?.id!==id)return
 localStorage.removeItem(storageKey+'-code-verifier')
 localStorage.removeItem(key)
 try{if(sessionStorage.getItem(ownKey)===id)sessionStorage.removeItem(ownKey)}catch{}
}
export function cancelAuth(id=ownPending()?.id){
 if(!id)return
 return navigator.locks.request(key,()=>{if(ownPending()?.id===id)removePending(id)})
}
// Keep long-lived sessions encrypted with a non-exportable key, as in the private adapter.
// Supabase's transient PKCE verifier must remain accessible across the browser redirect.
async function sessionStorageAdapter(){
 const db=await store('login:'+endpoint)
 const wrap=await navigator.locks.request('nkdb-device-login:'+endpoint,async()=>{
   let key=await db.get('wrap')
   if(!key){
     key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
     await db.put('wrap',key)
   }
   return key
 })
 const aad=bytes(endpoint+':'+storageKey)
 const adapter={
   async setItem(k,v){
     if(k!==storageKey)return localStorage.setItem(k,v)
     const iv=crypto.getRandomValues(new Uint8Array(12))
     const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},wrap,bytes(v))
     await db.put('public-session',{iv,cipher})
     localStorage.removeItem(storageKey)
   },
   async getItem(k){
     if(k!==storageKey)return localStorage.getItem(k)
     const record=await db.get('public-session')
     if(!record){
       const previous=localStorage.getItem(storageKey)
       if(previous)await adapter.setItem(k,previous)
       return previous
     }
     return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv,additionalData:aad},wrap,record.cipher))
   },
   async removeItem(k){
     localStorage.removeItem(k)
     if(k===storageKey)await db.del('public-session')
   }
 }
 return adapter
}
async function sdk(){
 if(instance)return instance
 if(!window.supabase){
   if(!loading)loading=new Promise((ok,no)=>{
     const script=document.createElement('script')
     script.src=companion?'./supabase.js':'assets/js/supabase.js'
     script.onload=ok
     script.onerror=()=>{loading=null;script.remove();no(Error('PUBLIC'))}
     document.head.append(script)
   })
   await loading
 }
 if(!instance){
   const storage=await sessionStorageAdapter()
   if(instance)return instance
   instance=window.supabase.createClient(endpoint,publishable,{
     auth:{storage,storageKey,flowType:'pkce',detectSessionInUrl:false,persistSession:true,autoRefreshToken:true},
     global:{fetch:(url,opts={})=>fetch(url,{...opts,signal:AbortSignal.timeout(12000),referrerPolicy:'no-referrer'})}
   })
   instance.auth.onAuthStateChange((event,session)=>{
     if(event==='SIGNED_OUT'||event==='SIGNED_IN')queueMicrotask(()=>window.dispatchEvent(new CustomEvent('nk:public-user',{detail:session?.user.id})))
   })
 }
 return instance
}
function checked(result){
 if(result.error)throw Error(result.error.status===429?'429':result.error.status===401?'401':'PUBLIC')
 return result.data
}
function redirect(){
 if(window.NKCompanion?.isFixture?.()===true)return 'app.nkdb.companion.fixture://auth/callback'
 return window.NKCompanion?'app.nkdb.companion://auth/callback':window.__TAURI_INTERNALS__?'http://127.0.0.1:47831/auth/callback':location.origin+location.pathname
}
export async function beginPublic(provider,target,link=false){
 ensure(navigator.onLine,'PUBLIC')
 const client=await sdk()
 return navigator.locks.request(key,async()=>{
   const old=pendingAuth()
   ensure(!(old?.until>Date.now()),'PENDING')
   if(old)removePending(old.id)
   const previous=serviceHint()
   const owner=link?checked(await client.auth.getSession()).session?.user.id:null
   ensure(!link||owner,'401')
   const record={owner,previous:previous!==endpoint?previous:null,id:crypto.randomUUID(),redirect:redirect(),until:Date.now()+300000,provider,target,link}
   const options={redirectTo:record.redirect,skipBrowserRedirect:true}
   const data=checked(await (link?client.auth.linkIdentity({provider,options}):client.auth.signInWithOAuth({provider,options})))
   const u=new URL(data.url)
   if(link){
     const path=provider==='google'?'https://accounts.google.com/o/oauth2/v2/auth':'https://github.com/login/oauth/authorize'
     ensure(u.origin+u.pathname===path&&u.searchParams.get('state')&&u.searchParams.get('redirect_uri')===endpoint+'/auth/v1/callback','PUBLIC')
   }else ensure(u.origin===endpoint&&u.pathname==='/auth/v1/authorize'&&u.searchParams.get('code_challenge'),'PUBLIC')
   if(!window.NKCompanion&&!window.__TAURI_INTERNALS__)sessionStorage.setItem(ownKey,record.id)
   localStorage.setItem(key,JSON.stringify(record))
   return u.href
 })
}
export async function completePublic({code,id}){
 return navigator.locks.request(key,async()=>{
   const p=pendingAuth()
   if(p&&p.id===id&&p.until<=Date.now())removePending(id)
   ensure(p&&ownPending()?.id===id&&p.id===id&&p.redirect===redirect()&&p.until>Date.now(),'EXPIRED')
   try{
     ensure(code&&code.length<2048,'CANCELLED')
     const client=await sdk()
     const result=checked(await client.auth.exchangeCodeForSession(code))
     ensure(result.session?.user?.id,'PUBLIC')
     if(p.link)ensure(result.session.user.id===p.owner&&result.session.user.identities?.some(i=>i.provider===p.provider),'PUBLIC')
     if(p.previous)localStorage.setItem('nkdb:previous-origin',p.previous)
     await selectService(endpoint)
     return p
   }finally{removePending(id)}
 })
}
export async function publicClient(){
 const client=await sdk(),db=await store('login:'+endpoint)
 const who=await identity(db)
 const get=async()=>checked(await client.auth.getSession()).session
 const initial=await get()
 if(!initial)return null
 const user=initial.user,meta=user.user_metadata||{}
 const ticket=user.id+':'+who.id
 const session={account:user.id,device:who.id,ticket,profile:{name:meta.full_name||meta.name||meta.user_name,email:user.email},provider:user.app_metadata?.provider}
 const providers=u=>[...new Set((u.identities||[]).map(i=>i.provider).filter(p=>['google','github'].includes(p)))]
 let bound=providers(user)
 async function api(op,fields={}){
   const current=await get()
   ensure(current?.user.id===user.id,'signed-out')
   if(op==='unlink'){
     const identities=checked(await client.auth.getUserIdentities()).identities
     ensure(providers({identities}).length>1,'409')
     const identity=identities.find(i=>i.provider===fields.provider)
     ensure(identity,'409')
     checked(await client.auth.unlinkIdentity(identity))
     bound=providers(checked(await client.auth.getUser()).user)
     return {}
   }
   const body={...fields,op,at:Date.now(),nonce:crypto.randomUUID(),pub:who.pub,account:user.id}
   if(op==='poll'&&!registered){body.name=navigator.platform||'NKDB';body.os=navigator.userAgentData?.platform||navigator.platform}
   const sig=await sign(who.key,body)
   const response=await fetch(endpoint+'/functions/v1/nkdb-device',{method:'POST',credentials:'omit',redirect:'error',
     headers:{apikey:publishable,Authorization:'Bearer '+current.access_token,'Content-Type':'application/json'},
     body:JSON.stringify({body,sig}),signal:AbortSignal.timeout(12000),referrerPolicy:'no-referrer'})
   if(response.ok&&op==='erase')await client.auth.signOut({scope:'local'})
   if(!response.ok)throw Error(response.status===404?'COORD':String(response.status))
   const data=await response.json()
   if(op==='poll'){
     ensure(Array.isArray(data.devices)&&Array.isArray(data.signals),'COORD')
     registered=true
     data.bound=bound
   }
   return data
 }
 let registered=false
 return {public:true,db,who,session,endpoint,api,get bound(){return bound},
   async current(){return (await get())?.user.id===user.id?session:null},
   async logout(){
     try{checked(await client.auth.signOut({scope:'local'}))}
     finally{await forgetService(endpoint)}
   }
 }
}
