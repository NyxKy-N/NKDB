import {discovery,nativeLan} from './lan.js'
import {transport} from './link.js'
import {vault,heads,lineage,bytes,hash,ensure} from './vault.js'

const defaults=()=>({enabled:false,lan:false,accept:false,history:false,trim:false,background:false,paused:[],blocked:[],wifi:false,battery:true,limit:256,rate:0,scope:'selected',existing:[]})
function eligible(p){return !p.deleted&&!p.temporary&&!p.guest}
function clean(archive,history){
 const {name,format,data,database}=archive
 const snapshot=structuredClone({name,format,data,database:database||''})
 for(const tool of ['er','translater','noer','ra']){
   if(snapshot.data[tool])delete snapshot.data[tool].view
 }
 if(history)snapshot.history=(archive.history||[]).map(({obj,label,at,manual,pinned})=>({obj,label,at,manual,pinned}))
 return snapshot
}
export async function engine(client,notify){
 const {who,session,api}=client,{account}=session
 const binding=await hash(bytes(session.ticket))
 const repo=await vault(account,who,client.endpoint),db=repo.db
 let prefs=await db.get('prefs')||defaults()
 let devices=[],bound=[],last=0,timer,busy=false,closed=false,retry=0,dirty=true,status='waiting',ice=[],battery
 let trimmedAt=0,lan,secret,near=new Map(),offline=false,release,wakePending=false
 const canLan=()=>nativeLan&&prefs.lan
 function disconnect(){
   peers.close()
   lan?.close();lan=null;near=new Map()
   release?.();release=null
 }
 async function lead(){
   if(release)return true
   return new Promise((ok,no)=>{
     navigator.locks.request('nkdb-net:'+account,{ifAvailable:true},lock=>{
       if(!lock||closed){ok(false);return}
       return new Promise(done=>{release=done;ok(true)})
     }).catch(no)
   })
 }
 const scope=(_project,origin)=>prefs.accept||origin===who.id
 const peers=transport({
   account,who,vault:repo,
   api:(op,msg)=>lan&&near.has(msg.target)?lan.post(msg):offline?Promise.reject(Error('LAN')):api(op,msg),
   devices:()=>devices,ice:()=>offline?[]:ice,
   trusted:id=>devices.some(d=>d.id===id&&d.status==='trusted'),
   allowed:id=>release&&active()&&(!offline||near.has(id))&&Date.now()-last<45000&&id!==who.id&&
     [id,who.id].every(key=>devices.some(d=>d.id===key&&d.status==='trusted'))&&!prefs.blocked.includes(id),
   paused:id=>prefs.paused.includes(id),
   scope,accept:()=>prefs.accept,
   get limit(){return prefs.limit*1024*1024},get rate(){return prefs.rate},
   change:notify,error:e=>{status=e.message;notify()}
 })
 const compatible=!!(window.RTCPeerConnection&&window.CompressionStream&&window.DecompressionStream)
 function active(){
   if(!compatible||closed||!prefs.enabled||window.DDB?.room?.active||window.DDB?.room?.guest||(!canLan()&&navigator.onLine===false))return false
   if(!prefs.background&&document.hidden)return false
   if(prefs.wifi&& !['wifi','ethernet'].includes(navigator.connection?.type))return false
   return !(battery&&prefs.battery&&!battery.charging&&battery.level<=0.15)
 }
 async function collect(){
   if(!window.WS||WS.hasUnsaved()||WS.isTemporary()||!active())return
   const projects=WS.list().filter(eligible)
   const links=await db.list('l:')
   for(const p of projects){
     if(!active()||WS.hasUnsaved())return
     let link=links.find(l=>l.local===p.id)
     if(!link){
       if(prefs.scope==='selected'||prefs.existing.includes(p.id))continue
       link={local:p.id,project:crypto.randomUUID(),base:null}
     }
     if(link.detached||prefs.paused.includes(link.project))continue
     const snap=clean(await WS.readProject(p.id,prefs.history),prefs.history)
     if(!active()||WS.hasUnsaved())return
     const stamp=await hash(bytes(JSON.stringify(snap)))
     if(link.stamp===stamp)continue
     if(link.base){
       const base=await db.get('r:'+link.base)
       if(!base||base.meta.deleted||stamp===base.meta.content)continue
     }
     const saved=await repo.publish(snap,link.project,link.base?[link.base]:[],false,p.id)
     await db.put('l:'+p.id,{...link,base:saved.id,stamp})
   }
 }
 function sharedBase(rows,group){
   const byId=new Map(rows.map(r=>[r.id,r]))
   function ancestors(r){
     const result=new Set(r.meta.parents)
     for(const id of result)for(const p of byId.get(id).meta.parents)result.add(p)
     return result
   }
   const [a,b]=group.map(ancestors)
   const common=[...a].filter(id=>b.has(id)).map(id=>byId.get(id))
   const parents=new Set(common.flatMap(r=>r.meta.parents))
   const bases=common.filter(r=>!parents.has(r.id))
   if(bases.length===1&&!bases[0].compact&&!bases[0].meta.deleted)return bases[0]
 }
 async function reconcile(){
   if(!window.nkDeviceModels||!active())return
   const rows=await repo.all(),tips=heads(rows)
   for(const project of new Set(tips.map(r=>r.meta.project))){
     const group=lineage(tips,project).sort((a,b)=>a.id<b.id?-1:1)
     // Only one origin may propose a join. Never advance an editor's local base here.
     if(group.length!==2||group[0].meta.origin!==who.id||prefs.paused.includes(project)||
       group.some(r=>r.meta.deleted||!devices.some(d=>d.id===r.meta.origin&&d.status==='trusted')))continue
     const base=sharedBase(rows,group)
     if(!base)continue
     const snapshots=await Promise.all([base,...group].map(repo.read))
     let merged
     try{merged=window.nkDeviceModels.merge(...snapshots)}catch{continue}
     if(merged&&active())await repo.publish(merged,project,group.map(r=>r.id))
   }
 }
 const locked=fn=>navigator.locks.request('nkdb-device-v1:'+account,fn)
 const awaitingApproval=()=>!document.hidden&&devices.some(d=>d.id===who.id&&d.status==='pending')
 async function tick(){
   if(closed)return
   if(busy){wakePending=true;return}
   clearTimeout(timer)
   if(client.public&&navigator.onLine===false&&!canLan()){status='offline';disconnect();notify();return}
   busy=true
   wakePending=false
   try{
     if(await client.current().then(s=>s?.ticket!==session.ticket)){status='signed-out';stop();return}
     prefs=await db.get('prefs')||defaults()
     if(!active())disconnect()
     const owner=active()&&await lead()
     let result
     try{
       if(client.public&&active()&&!owner&&last&&status==='trusted'&&Date.now()-last<60000)return
       result=await api('poll',{active:owner,lan:owner&&canLan(),observer:!owner})
       if(closed)return
       if(result.lan)await db.put('grant',{at:Date.now(),devices:result.devices,lan:result.lan,bound:result.bound,binding})
       offline=false
     }catch(e){
       if(['401','403'].includes(e.message)){await db.del('grant');disconnect();throw e}
       if(!owner||!canLan()||!['TypeError','TimeoutError'].includes(e.name)&&!/^5/.test(e.message))throw e
       const grant=await db.get('grant')
       if(!grant||grant.binding!==binding||Date.now()<grant.at||Date.now()-grant.at>=3600000)throw e
       result={...grant,signals:[]}
       offline=true
     }
     if(closed)return
     if(owner&&active()&&canLan()&&result.lan){
       try{
         if(!lan||secret!==result.lan){
           lan?.close();secret=result.lan
           lan=await discovery(secret,account,who.id)
         }
         const found=await lan.poll()
         near=found.near
         result.signals.push(...found.signals)
       }catch{
         lan?.close();lan=null;near=new Map()
         if(offline)throw Error('LAN')
       }
     }
     last=Date.now()
     devices=result.devices.map(d=>({...d,online:near.has(d.id)||(!offline&&result.now-d.seen<45000)}))
     bound=result.bound
     status=devices.find(d=>d.id===who.id)?.status
     if(status==='trusted'&&owner&&release&&active()){
       if(prefs.trim&&!peers.links.size&&Date.now()-trimmedAt>86400000){
         const others=devices.filter(d=>d.id!==who.id&&d.status==='trusted').map(d=>d.id)
         await locked(()=>repo.trim(others))
         trimmedAt=Date.now()
       }
       if(dirty){dirty=false;await locked(async()=>{await collect();await reconcile()});peers.push()}
       await peers.update(result.signals)
     }else disconnect()
     retry=0
   }catch(e){
     dirty=true;status=e.message;retry=Math.min(6,retry+1)
     if(['401','403'].includes(status)||Date.now()-last>=45000)peers.close()
   }finally{
     busy=false;notify()
     if(!closed){
       clearTimeout(timer)
       if(client.public&&!wakePending){
         if(!active()&&!awaitingApproval())return
         if(retry>=3){
           // Keep idle and revoked devices quiet. Probe transient failures
           // infrequently, rechecking policy at the time of the probe.
           if((active()||awaitingApproval())&&!['401','403','revoked'].includes(status))
             timer=setTimeout(()=>{if(!closed&&(active()||awaitingApproval()))tick()},900000+Math.random()*60000)
           return
         }
       }
       timer=setTimeout(tick,wakePending?600:(retry?Math.min(300000,3000*2**retry):active()?(client.public?20000:10000):status==='pending'?(client.public?15000:4000):60000)+Math.random()*800)
     }
   }
 }
 function wake(){
   dirty=true
   // A slow poll must not overwrite the wakeup for a newer commit or resume.
   if(busy){wakePending=true;return}
   clearTimeout(timer)
   if(!closed)timer=setTimeout(tick,600)
 }
 function stop(){
   closed=true
   clearTimeout(timer);clearInterval(scan)
   disconnect()
   events.abort()
 }
 const events=new AbortController()
 const scan=setInterval(()=>{
   if(Date.now()-last>45000)peers.close()
   if(active())dirty=true
 },30000)
 for(const evt of ['online','pageshow','nkdb:local-committed','storage','focus'])window.addEventListener(evt,wake,{signal:events.signal})
 window.addEventListener('offline',()=>{disconnect();wake()},{signal:events.signal})
 document.addEventListener('freeze',disconnect,{signal:events.signal})
 document.addEventListener('resume',wake,{signal:events.signal})
 document.addEventListener('visibilitychange',()=>{if(!active())disconnect();wake()},{signal:events.signal})
 navigator.connection?.addEventListener('change',()=>{peers.close();wake()},{signal:events.signal})
 navigator.getBattery?.().then(b=>{
   battery=b
   const changed=()=>{if(!active())disconnect();wake()}
   for(const event of ['levelchange','chargingchange'])b.addEventListener(event,changed,{signal:events.signal})
   changed()
 }).catch(()=>{})
 if(prefs.enabled)wake()
 return {repo,compatible,sharedBase,scope,peers,tick,wake,stop,get offline(){return offline},get retrying(){return client.public&&retry>=3&&(active()||awaitingApproval())&&!['401','403','revoked'].includes(status)},get status(){return status},get devices(){return devices},get bound(){return bound},get prefs(){return prefs},
   get active(){return active()},
   async clearCopies(){
     await navigator.locks.request('nkdb-net:'+account,{ifAvailable:true},async lock=>{
       ensure(lock,'BUSY')
       await locked(()=>db.clear())
     })
   },
   async pending(){
     if(!prefs.enabled||closed||!window.WS)return false
     const links=await db.list('l:')
     for(const p of WS.list().filter(eligible)){
       const link=links.find(l=>l.local===p.id)
       if(!link){if(prefs.scope!=='selected'&&!prefs.existing.includes(p.id))return true;continue}
       const {stamp,base,project}=link
       if(link.detached||prefs.paused.includes(project))continue
       if(!base||!stamp||stamp!==await hash(bytes(JSON.stringify(clean(await WS.readProject(p.id,prefs.history),prefs.history)))))return true
       const receipts=await db.list('ack:')
       if(!receipts.some(a=>a.id===base&&devices.some(d=>d.id===a.peer&&d.status==='trusted')))return true
     }
     return false
   },
   async configure(patch){
     prefs={...await db.get('prefs')||prefs,...patch}
     disconnect()
     if(!prefs.lan||!prefs.enabled)await db.del("grant")
     await db.put('prefs',prefs)
     wake()
   },
   get iceMode(){return ice.some(server=>/^turns?:/.test(server.urls))?'TURN':ice.length?'STUN':''},
   setIce(list){ice=list;peers.close();wake()},
   async select(local){
     ensure(window.WS&&WS.list().some(p=>p.id===local&&eligible(p))&&!DDB.room?.active&&!DDB.room?.guest)
     await locked(async()=>{
       const current=await db.get('l:'+local)
       if(!current||current.detached)await db.put('l:'+local,{local,project:crypto.randomUUID(),base:null})
     })
     wake()
   },
   async checkout(id){
     ensure(window.WS&&!WS.hasUnsaved()&&!DDB.room?.active&&!DDB.room?.guest,'BUSY')
     return locked(async()=>{
       const rev=await db.get('r:'+id)
       ensure(!rev.meta.deleted)
       const snapshot=await repo.read(rev)
       const local=await WS.create(snapshot.name,snapshot,false)
       ensure(local)
       const stamp=await hash(bytes(JSON.stringify(clean(await WS.readProject(local,prefs.history),prefs.history))))
       for(const old of await db.list('l:'))if(old.project===rev.meta.project)await db.put('l:'+old.local,{...old,detached:true})
       await db.put('l:'+local,{local,project:rev.meta.project,base:id,stamp})
       return local
     })
   },
   async resolve(id,deleted,expected,merged){
     await locked(async()=>{
       const r=await db.get('r:'+id),project=r.meta.project
       const tips=heads(lineage(await repo.all(),project))
       ensure(tips.some(x=>x.id===id)&&tips.length===expected.length&&tips.every(x=>expected.includes(x.id)),'409')
       if(merged)ensure(tips.length>=2&&!deleted&&tips.every(t=>!t.meta.deleted))
       const result=await repo.publish(merged||await repo.read(r),project,tips.map(x=>x.id),deleted)
       if(merged)return
       for(const link of await db.list('l:'))if(link.project===project&&link.base===id)await db.put('l:'+link.local,{...link,base:result.id})
     })
     wake()
   }
 }
}
