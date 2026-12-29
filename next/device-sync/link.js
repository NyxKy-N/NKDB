import {b64,un64,hash,sign,verify,ensure,ordered,verifyStored,validBlock} from './vault.js'

export function channelReady(link){
 return link?.pc.connectionState==='connected'&&link.channel?.readyState==='open'
}

// An open SCTP channel can survive a temporary ICE disconnect. The first
// channel open already scans the full journal, so only defer later changes.
export function scanPeer(link,changed=false){
 if(!link?.push||link.channel?.readyState!=='open')return
 if(changed)link.pendingScan=true
 if(!link.pendingScan||!channelReady(link))return
 link.pendingScan=false
 return link.push()
}

export function exchange(channel,peer,ctx){
 const {vault,session}=ctx,db=vault.db
 let receiving=null,sending=null,queue=[],chain=Promise.resolve(),again=false,closed=false
 const headers=new Set()
 const allowed=()=>!closed&&channel.readyState==='open'&&ctx.allowed(peer.id)
 // A relay and a revision author may be different devices. Policy can
 // change while hashing, waiting for storage, or draining the channel.
 function revisionAllowed(rev,incoming=false){
   const {origin,project}=rev.meta
   ensure(allowed()&&ctx.trusted(origin)&&!ctx.paused(project)&&
     (incoming?ctx.accept():ctx.scope(project,origin)),'TRUST')
 }
 const receivingAllowed=rev=>revisionAllowed(rev,true)
 async function send(packet,check){
   const data=JSON.stringify(packet)
   ensure(data.length<300000,'SIZE')
   for(let i=0;i<data.length;i+=12000){
     while(channel.bufferedAmount>256*1024&&allowed())await new Promise(r=>setTimeout(r,40))
     ensure(allowed(),'TRUST')
     check?.()
     channel.send((i+12000<data.length?'+':'!')+data.slice(i,i+12000))
   }
 }
 async function next(){
   sending=queue.shift()
   if(sending){
     const {id,proof,meta,compact}=sending
     await send({type:compact?'ancestor':'offer',rev:{id,proof,meta}},()=>revisionAllowed(sending))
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
   const receipts=new Set((await db.list('ack:'+peer.id+':')).filter(a=>a.peer===peer.id&&a.session===session).map(a=>a.id))
   queue=queue.filter(r=>!receipts.has(r.id)&&!headers.has(r.id))
   await next()
 }
 async function need(){
   const {rev}=receiving
   const missing=[]
   for(const id of rev.meta.blocks.slice(receiving.cursor)){
     if(!await validBlock(await db.get('b:'+id),id))missing.push(id)
     receiving.cursor++
     if(missing.length===16)break
   }
   if(missing.length){
     ctx.progress?.((receiving.cursor-missing.length)+' / '+rev.meta.blocks.length)
     receiving.wait=new Set(missing)
     return send({type:'need',id:rev.id,missing:[...receiving.wait]},()=>receivingAllowed(rev))
   }
   receivingAllowed(rev)
   await vault.commit(rev,undefined,()=>receivingAllowed(rev))
   receivingAllowed(rev)
   ctx.progress?.(null)
   receiving=null
   await send({type:'ack',id:rev.id},()=>receivingAllowed(rev))
   ctx.received?.(peer.id)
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
     receivingAllowed(rev)
     if(stored)verifyStored(stored,rev)
     if(p.type==='ancestor'||stored?.compact){
       if(!stored)await db.commit({...rev,compact:true},undefined,()=>receivingAllowed(rev))
       return send({type:'skip',id:rev.id})
     }
     if(stored){
       // A verified revision can outlive a block. Only request replacement
       // bytes for its authenticated hashes, never replace its metadata.
       let intact=true
       try{await vault.read(stored)}catch(error){
         if(error.message!=='INTEGRITY')throw error
         intact=false
       }
       receivingAllowed(rev)
       if(intact)return send({type:'ack',id:rev.id},()=>receivingAllowed(rev))
     }
     if(ctx.limit&&((await navigator.storage.estimate()).usage||0)+rev.meta.size>ctx.limit)throw Error('QUOTA')
     receiving={rev,cursor:0}
     await need()
   }else if(p.type==='need'){
     ensure(sending&&!sending.compact&&sending.id===p.id&&p.missing.length<=16)
     for(const id of p.missing){
       ensure(sending.meta.blocks.includes(id))
       const value=await db.get('b:'+id)
       ensure(await validBlock(value,id),'INTEGRITY')
       await send({type:'block',id,data:b64(value)},()=>revisionAllowed(sending))
       if(ctx.rate)await new Promise(r=>setTimeout(r,value.length/ctx.rate))
     }
   }else if(p.type==='block'){
     ensure(receiving?.wait.has(p.id)&&p.data.length<=11000)
     const data=un64(p.data)
     ensure(await validBlock(data,p.id),'INTEGRITY')
     receivingAllowed(receiving.rev)
     await db.put('b:'+p.id,data,()=>receivingAllowed(receiving.rev))
     receiving.wait.delete(p.id)
     if(!receiving.wait.size)await need()
   }else if(p.type==='ack'||p.type==='skip'){
     ensure(sending&&sending.id===p.id)
     if(p.type==='skip'&&sending.compact)headers.add(p.id)
     if(p.type==='ack'){
       ensure(!sending.compact)
       revisionAllowed(sending)
       await db.put('ack:'+peer.id+':'+p.id,{peer:peer.id,id:p.id,at:Date.now(),session},()=>revisionAllowed(sending))
       if(!allowed())return
       ctx.change()
     }
     await next()
   }else throw Error('PROTOCOL')
 }
 const enqueue=fn=>{return chain=chain.then(async()=>{if(!closed)await fn()}).catch(e=>{closed=true;channel.close();ctx.error(e)})}
 let buf=''
 channel.onmessage=({data})=>enqueue(async()=>{
   ensure(typeof data==='string'&&data.length>1&&data.length<=12001&&buf.length+data.length-1<300000,'SIZE')
   buf+=data.slice(1)
   if(data[0]==='!'){const packet=JSON.parse(buf);buf='';await handle(packet)}
   else ensure(data[0]==='+')
 })
 // Inbound WebRTC channels can be open at attachment time and still fire
 // an open event. The first scan includes changes made while connecting.
 let started=false
 function begin(){
   if(started||closed||channel.readyState!=='open')return chain
   started=true
   return enqueue(push)
 }
 channel.onopen=begin
 begin()
 return ()=>started&&channel.readyState==='open'?enqueue(push):begin()
}
// Inspect the candidate types in place. Never keep SDP, addresses or errors.
function hostOnly(description){
 const lines=description?.sdp?.match(/^a=candidate:[^\r\n]*/gm)
 return !!lines?.length&&lines.every(line=>/^a=candidate:\S+\s+\d+\s+\S+\s+\d+\s+\S+\s+\d+\s+typ host(?:\s|$)/.test(line))
}

export function visiblePeerIssue(run,id){
 const peer=run.devices.find(d=>d.id===id)
 if(!peer?.online||peer.status!=='trusted'||run.status!=='trusted'||!run.active||
    run.retrying||run.prefs.blocked.includes(id)||channelReady(run.peers.links.get(id)))return
 const issue=run.peers.issue(id)
 if(issue==='direct-stalled'&&(run.iceMode||run.offline||navigator.onLine===false))return
 return issue
}

export function transport(ctx){
 let generation=0
 const links=new Map(),{who,account}=ctx
 // Keep only coarse failure categories, never addresses, credentials or SDP.
 const issues=new Map()
 function failed(id,link,fallback){
   const pc=link.pc
   let reason=link.issue||fallback
   let direct=false
   if(!ctx.allowed(id)||!ctx.devices().some(d=>d.id===id&&d.online)){issues.delete(id);return}
   if(!link.issue){
     if(link.opened||link.channel?.readyState==='open')reason='interrupted'
     else if(!link.connected&&link.signaled&&!ctx.ice().length&&
       pc.signalingState==='stable'&&pc.iceGatheringState==='complete'&&
       ['new','checking','disconnected','failed'].includes(pc.iceConnectionState)&&
       hostOnly(pc.localDescription)&&hostOnly(pc.remoteDescription)){
       direct=true
       if(issues.get(id)?.direct)reason='direct-stalled'
     }
   }
   issues.set(id,{reason,direct})
 }
 function drop(id){
   const link=links.get(id)
   links.delete(id)
   link?.releaseMulticast?.()
   link?.cancelGathering?.()
   link?.pc.close()
 }
 // Only called after verifying the sender, signature and session. The
 // Android bridge receives no SDP, device identifiers or candidate names.
 async function setRemote(link,message){
   const bridge=globalThis.NKCompanion
   if(bridge?.beginIceMulticast&&bridge.endIceMulticast&&!link.releaseMulticast&&!link.connected&&
      /^a=candidate:\S+\s+\d+\s+\S+\s+\d+\s+[\w-]+\.local\.?\s+\d+\s+typ host(?:\s|$)/im.test(message.sdp)){
     try{
       const token=bridge.beginIceMulticast()
       if(token)link.releaseMulticast=()=>{
         delete link.releaseMulticast
         try{bridge.endIceMulticast(token)}catch{/* Native timeout also releases the lock. */}
       }
     }catch{/* Continue with platform defaults. */}
   }
   try{await link.pc.setRemoteDescription(message)}
   catch(error){link.releaseMulticast?.();throw error}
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
     issues.set(id,{reason:'signaling'})
     drop(id)
     throw error
   }
   async function negotiate(){
     const attach=ch=>{
       if(links.get(id)!==link||ch.label!=='nkdb-device-1'||link.push){ch.close();return}
       link.channel=ch
       link.push=exchange(ch,peer,{...ctx,session,
         progress:value=>{if(links.get(id)===link){link.progress=value;ctx.change()}},
         allowed:key=>ctx.allowed(key)&&links.get(id)===link})
       const opened=()=>{
         if(links.get(id)!==link)return
         link.opened=true
         link.releaseMulticast?.()
         issues.delete(id)
         ctx.change()
       }
       if(ch.readyState==='open')opened()
       else ch.addEventListener('open',opened,{once:true})
       ch.onclose=()=>{
         if(links.get(id)!==link)return
         if(pc.connectionState==='failed'||(link.opened&&pc.connectionState==='disconnected'))failed(id,link,'path')
         drop(id)
         ctx.change()
       }
     }
     pc.onicecandidateerror=e=>{
       if(links.get(id)!==link||pc.connectionState==='connected')return
       if(e.errorCode===401||e.errorCode===438)link.issue='credentials'
       else if(e.errorCode===701&&!link.issue)link.issue='unreachable'
     }
     pc.onconnectionstatechange=async()=>{
       if(links.get(id)!==link)return
       if(pc.connectionState==='failed'||pc.connectionState==='closed'){
         if(pc.connectionState==='failed')failed(id,link,'path')
         drop(id)
         ctx.change()
       }else if(pc.connectionState==='connected'){
         link.connected=true
         link.releaseMulticast?.()
         delete link.issue
         issues.delete(id)
         scanPeer(link)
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
       await setRemote(link,offer)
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
     link.signaled=true
   }
 }
 async function update(signals){
   const now=Date.now(),current=generation
   for(const id of issues.keys())if(!ctx.allowed(id)||!ctx.devices().some(d=>d.id===id&&d.online))issues.delete(id)
   for(const [id,l] of links){
     if(!ctx.allowed(id))drop(id)
     else if(channelReady(l)){
       l.at=now
       scanPeer(l)
     }else if(now-l.at>(l.pc.connectionState==='connected'?30000:65000)){
       failed(id,l,'timeout')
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
       else if(m.type==='answer'&&links.has(peer.id)&&links.get(peer.id).session===m.session)await setRemote(links.get(peer.id),m)
     }
     if(current===generation&&ctx.allowed(peer.id)&&who.id<peer.id&&!links.has(peer.id)&&peer.online)await start(peer)
   }
   await Promise.all(Array.from({length:Math.min(queue.length,3)},worker))
   if(failure)throw failure
 }
 return {update,links,issue:id=>issues.get(id)?.reason,push:except=>{for(const [id,l] of links)if(id!==except)scanPeer(l,true)},close:()=>{generation++;issues.clear();for(const id of links.keys())drop(id)}}
}
