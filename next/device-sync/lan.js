import {bytes,un64,b64,ensure} from './vault.js'

export const nativeLan=!!(window.NKCompanion?.discovery||window.__TAURI_INTERNALS__)
async function io(packet){
 if(window.NKCompanion)return JSON.parse(NKCompanion.discovery(packet))
 return window.__TAURI_INTERNALS__.invoke('device_lan',{packet})
}

// No clear-text identifiers, offer metadata or stable multicast tokens.
export async function discovery(secret,account,me,send=io){
 const key=await crypto.subtle.importKey('raw',un64(secret),'AES-GCM',false,['encrypt','decrypt'])
 const seen=new Map(),near=new Map()
 let closed=false
 async function post(data){
   const iv=crypto.getRandomValues(new Uint8Array(12))
   const plain=bytes(JSON.stringify({...data,from:me,account,at:Date.now()}))
   const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain)
   const packet=b64(new Uint8Array([...iv,...new Uint8Array(cipher)]))
   ensure(!closed&&packet.length<=16384&&Array.isArray(await send(packet)),'LAN')
 }
 async function poll(){
   const now=Date.now(),signals=[]
   for(const [id,t] of seen)if(now-t>90000)seen.delete(id)
   for(const [id,t] of near)if(now-t>32000)near.delete(id)
   const list=await send('')
   ensure(Array.isArray(list),'LAN')
   for(const packet of list){
     if(seen.has(packet)||packet.length>16384)continue
     try{
       const raw=un64(packet)
       const msg=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12)},key,raw.slice(12))))
       if(msg.from===me||msg.account!==account||!Number.isSafeInteger(msg.at)||Math.abs(now-msg.at)>40000)continue
       seen.set(packet,now)
       if(msg.type==='hello')near.set(msg.from,now)
       else if(msg.target===me&&['offer','answer'].includes(msg.type))signals.push(msg)
     }catch{/* Traffic from other accounts is expected on shared networks. */}
   }
   await post({type:'hello'})
   return {signals,near}
 }
 return {poll,post,close(){closed=true;send('stop').catch(()=>{})}}
}
