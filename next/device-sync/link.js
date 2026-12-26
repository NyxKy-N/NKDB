import {b64,un64,hash,sign,verify,ensure,ordered} from './vault.js'

export function exchange(channel,peer,ctx){
 const {vault,session}=ctx,db=vault.db
 let receiving=null,sending=null,queue=[],chain=Promise.resolve(),again=false,closed=false
 const headers=new Set()
 const allowed=()=>channel.readyState==='open'&&ctx.allowed(peer.id)
 async function send(packet){
   const data=JSON.stringify(packet)
   ensure(data.length<300000,'SIZE')
   for(let i=0;i<data.length;i+=12000){
     while(channel.bufferedAmount>256*1024&&allowed())await new Promise(r=>setTimeout(r,40))
     ensure(allowed(),'TRUST')
     channel.send((i+12000<data.length?'+':'!')+data.slice(i,i+12000))
   }
 }
 async function next(){
   sending=queue.shift()
   if(sending){
     const {id,proof,meta,compact}=sending
     await send({type:compact?'ancestor':'offer',rev:{id,proof,meta}})
   }
   else if(again){again=false;await push()}
 }
 async function push(){
   if(sending){again=true;return}
   const eligible=new Set()
   queue=ordered(await vault.all()).filter(r=>{
     if(!ctx.scope(r.meta.project,r.meta.origin)||ctx.paused(r.meta.project)||!ctx.trusted(r.meta.origin)||!r.meta.parents.every(id=>eligible.has(id)))return false
     eligible.add(r.id)
     return true
   })
   const receipts=new Set((await db.list('ack:'+peer.id+':')).filter(a=>a.session===session).map(a=>a.id))
   queue=queue.filter(r=>!receipts.has(r.id)&&!headers.has(r.id))
   await next()
 }
 async function need(){
   const {rev}=receiving
   const missing=[]
   for(const id of rev.meta.blocks.slice(receiving.cursor)){
     if(!await db.get('b:'+id))missing.push(id)
     receiving.cursor++
     if(missing.length===16)break
   }
   if(missing.length){
     ctx.progress?.((receiving.cursor-missing.length)+' / '+rev.meta.blocks.length)
     receiving.wait=new Set(missing)
     return send({type:'need',id:rev.id,missing:[...receiving.wait]})
   }
   ensure(allowed(),'TRUST')
   await vault.commit(rev)
   ctx.progress?.(null)
   receiving=null
   await send({type:'ack',id:rev.id})
   ctx.change()
 }
 async function handle(p){
   ensure(allowed(),'TRUST')
   if(p.type==='offer'||p.type==='ancestor'){
     ensure(!receiving)
     const rev=p.rev
     if(ctx.paused(rev.meta.project)||!ctx.accept())return send({type:'skip',id:rev.id})
     await vault.authenticate(rev,ctx.devices())
     const stored=await db.get('r:'+rev.id)
     if(p.type==='ancestor'||stored?.compact){
       if(!stored)await db.commit({...rev,compact:true})
       return send({type:'skip',id:rev.id})
     }
     if(stored){
       await vault.read(stored)
       return send({type:'ack',id:rev.id})
     }
     if(ctx.limit&&((await navigator.storage.estimate()).usage||0)+rev.meta.size>ctx.limit)throw Error('QUOTA')
     receiving={rev,cursor:0}
     await need()
   }else if(p.type==='need'){
     ensure(sending&&!sending.compact&&sending.id===p.id&&p.missing.length<=16)
     for(const id of p.missing){
       ensure(sending.meta.blocks.includes(id))
       const value=await db.get('b:'+id)
       ensure(value&&await hash(value)===id,'INTEGRITY')
       await send({type:'block',id,data:b64(value)})
       if(ctx.rate)await new Promise(r=>setTimeout(r,value.length/ctx.rate))
     }
   }else if(p.type==='block'){
     ensure(receiving?.wait.has(p.id)&&p.data.length<=11000)
     const data=un64(p.data)
     ensure(data.length<=8192&&await hash(data)===p.id,'INTEGRITY')
     await db.put('b:'+p.id,data)
     receiving.wait.delete(p.id)
     if(!receiving.wait.size)await need()
   }else if(p.type==='ack'||p.type==='skip'){
     ensure(sending&&sending.id===p.id)
     if(p.type==='skip'&&sending.compact)headers.add(p.id)
     if(p.type==='ack'){
       ensure(!sending.compact)
       await db.put('ack:'+peer.id+':'+p.id,{peer:peer.id,id:p.id,at:Date.now(),session})
       ctx.change()
     }
     await next()
   }else throw Error('PROTOCOL')
 }
 const enqueue=fn=>{return chain=chain.then(async()=>{if(!closed)await fn()}).catch(e=>{closed=true;channel.close();ctx.error(e)})}
 let buf=''
 channel.onmessage=({data})=>enqueue(async()=>{
   ensure(typeof data==='string'&&data.length<=12001&&buf.length<300000)
   buf+=data.slice(1)
   if(data[0]==='!'){const packet=JSON.parse(buf);buf='';await handle(packet)}
   else ensure(data[0]==='+')
 })
 channel.onopen=()=>enqueue(push)
 if(channel.readyState==='open')enqueue(push)
 return ()=>enqueue(push)
}
export function transport(ctx){
 let generation=0
 const links=new Map(),{who,account}=ctx
 // Keep only coarse failure categories, never addresses, credentials or SDP.
 const issues=new Map()
 function drop(id){
   const link=links.get(id)
   links.delete(id)
   link?.cancelGathering?.()
   link?.pc.close()
 }
 async function start(peer,offer){
   const id=peer.id,session=offer?.session||crypto.randomUUID()
   drop(id)
   const pc=new RTCPeerConnection({iceServers:ctx.ice(),iceTransportPolicy:'all'})
   const link={pc,session,at:Date.now(),path:'ICE'}
   links.set(id,link)
   try{
     await negotiate()
   }catch(error){
     if(links.get(id)!==link)return
     issues.set(id,'signaling')
     drop(id)
     throw error
   }
   async function negotiate(){
     const attach=ch=>{
       if(ch.label!=='nkdb-device-1'||link.push){ch.close();return}
       link.push=exchange(ch,peer,{...ctx,session,
         progress:value=>{if(links.get(id)===link){link.progress=value;ctx.change()}},
         allowed:key=>ctx.allowed(key)&&links.get(id)===link})
       ch.onclose=()=>{if(links.get(id)===link)drop(id)}
     }
     pc.onicecandidateerror=e=>{
       if(links.get(id)!==link||pc.connectionState==='connected')return
       if(e.errorCode===401||e.errorCode===438)link.issue='credentials'
       else if(e.errorCode===701&&!link.issue)link.issue='unreachable'
     }
     pc.onconnectionstatechange=async()=>{
       if(links.get(id)!==link)return
       if(pc.connectionState==='failed'||pc.connectionState==='closed'){
         if(pc.connectionState==='failed')issues.set(id,link.issue||'path')
         drop(id)
         ctx.change()
       }else if(pc.connectionState==='connected'){
         issues.delete(id)
         // Diagnostics must not interrupt an established channel.
         const stats=await pc.getStats().catch(()=>new Map())
         if(links.get(id)!==link)return
         stats.forEach(row=>{
           if(row.type==='candidate-pair'&&row.nominated&&row.state==='succeeded'){
             const paths=[stats.get(row.localCandidateId)?.candidateType,stats.get(row.remoteCandidateId)?.candidateType]
             link.path=paths.includes('relay')?'TURN':paths.every(p=>p==='host')?'Host':'P2P'
           }
         })
         ctx.change()
       }
     }
     if(offer){
       pc.ondatachannel=e=>attach(e.channel)
       await pc.setRemoteDescription(offer)
     }else attach(pc.createDataChannel('nkdb-device-1',{ordered:true}))
     await pc.setLocalDescription(await (offer?pc.createAnswer():pc.createOffer()))
     if(links.get(id)!==link)return
     if(pc.iceGatheringState!=='complete')await new Promise(resolve=>{
       const finish=()=>{
         clearTimeout(timer)
         pc.onicegatheringstatechange=null
         delete link.cancelGathering
         resolve()
       }
       link.cancelGathering=finish
       const done=()=>{if(pc.iceGatheringState==='complete')finish()}
       const timer=setTimeout(finish,7000)
       pc.onicegatheringstatechange=done
       done()
     })
     if(links.get(id)!==link||!ctx.allowed(id))return
     const {type,sdp}=pc.localDescription
     const proof=await sign(who.key,[1,account,who.id,id,session,type,sdp])
     if(links.get(id)!==link||!ctx.allowed(id))return
     await ctx.api('signal',{target:id,type,sdp,session,proof})
   }
 }
 async function update(signals){
   const now=Date.now(),current=generation
   for(const id of issues.keys())if(!ctx.allowed(id))issues.delete(id)
   for(const [id,l] of links){
     if(!ctx.allowed(id))drop(id)
     else if(l.pc.connectionState!=='connected'&&now-l.at>65000){
       issues.set(id,l.issue||'timeout')
       drop(id)
     }
   }
   // Keep each peer's signaling ordered, but don't serialize ICE across peers.
   const inbox=new Map()
   for(const m of signals){
     if(!ctx.allowed(m.from))continue
     if(!inbox.has(m.from))inbox.set(m.from,[])
     inbox.get(m.from).push(m)
   }
   const queue=ctx.devices().filter(peer=>ctx.allowed(peer.id)&&
     (inbox.has(peer.id)||(who.id<peer.id&&!links.has(peer.id)&&peer.online)))
   let failure
   async function worker(){
     while(current===generation&&queue.length){
       const peer=queue.shift()
       try{await processPeer(peer)}catch(e){failure??=e}
     }
   }
   async function processPeer(peer){
     for(const m of inbox.get(peer.id)||[]){
       if(!ctx.allowed(m.from))continue
       ensure(await hash(un64(peer.pub))===peer.id)
       await verify(peer.pub,[1,account,m.from,who.id,m.session,m.type,m.sdp],m.proof)
       if(current!==generation||!ctx.allowed(peer.id))return
       if(m.type==='offer'&&who.id>peer.id)await start(peer,m)
       else if(m.type==='answer'&&links.get(peer.id)?.session===m.session)await links.get(peer.id).pc.setRemoteDescription(m)
     }
     if(current===generation&&ctx.allowed(peer.id)&&who.id<peer.id&&!links.has(peer.id)&&peer.online)await start(peer)
   }
   await Promise.all(Array.from({length:Math.min(queue.length,3)},worker))
   if(failure)throw failure
 }
 return {update,links,issue:id=>issues.get(id),push:()=>{for(const l of links.values())if(l.pc.connectionState==='connected')l.push?.()},close:()=>{generation++;issues.clear();for(const id of links.keys())drop(id)}}
}
