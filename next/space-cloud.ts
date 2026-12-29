import {lockedCatalogue, type Catalogue,type Move,owner} from './workspace-state'
import {credentials,forget,loadAccess,remember,remote,unique,type Binding,type Entry,type FileStore,type Input} from './space-transport'
import {createRecoveryMerge,problem} from './recovery-merge'
import {syncError} from './recovery-policy'
import {checkSyncGraph} from './sync-graph'
import {question} from './save-controls'
import type {Project,Translate} from './projects'

type Version={at:number,manual?:boolean,label?:string,recovery?:boolean,pinned?:boolean,milestone?:string,obj:{data:Record<string,unknown>,database?:string}}
type Info=Required<Pick<Project,'folder'|'tags'|'description'|'star'|'pinned'>>
type Pack={format:'deepDB/2',name:string,data:Record<string,unknown>,database:string,history:Version[],meta:Info}
type Local=Project&{migration?:string}
type Link={pid:string,rid:string,rev?:string,tag?:string,deleted?:boolean}
type Mode='sync'|'save'|'auto'|'download'|'review'
declare const WS:{
  id:string,t:Translate,kinds:string[],check:(v:unknown)=>void,registry:Catalogue,file:FileStore,
  list:()=>Local[],hasUnsaved:()=>boolean,writeFailed:boolean,autoSaveEnabled:()=>boolean,
  readProject:(pid:string,history?:boolean)=>Promise<Pack>,flushDisk:()=>Promise<void>,
  meta:(meta:Partial<Project>,pid:string)=>void,mergeVersions:(pid:string,list:Version[])=>Promise<void>,
  replaceVersion:(pid:string,next:Pack,expected:Pack,guard:()=>boolean)=>Promise<void>,
  create:(name:string,archive:Pack,route:false,migration:string,opts:{workspaceId:string})=>Promise<string>
}
declare const DDB:{room?:{active:boolean,guest:boolean}}
declare global { interface Window {nkSpaces?: ReturnType<typeof createSpaceCloud>} }
type Server=ReturnType<typeof remote>
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
const info=(p:Partial<Project>):Info=>({folder:p.folder||'',tags:p.tags||'',description:p.description||'',star:!!p.star,pinned:!!p.pinned})
const union=(a:Version[],b:Version[])=>{
  const seen=new Set<string>()
  const merged=[...a,...b].filter(v=>{
    const k=JSON.stringify([v.at,v.obj])
    if(seen.has(k))return false
    seen.add(k);return true
  }).sort((x,y)=>y.at-x.at)
  const pinned=merged.filter(v=>v.pinned).slice(0,50)
  const unpinned=merged.filter(v=>!v.pinned).slice(0,30)
  const kept=new Set<Version>([...pinned,...unpinned])
  return merged.filter(v=>kept.has(v))
}
function validate(raw:unknown):Pack{
  const p=raw as Pack
  const verify=(o:Version['obj'])=>{
    if(!o?.data||typeof o.data!=='object'||Array.isArray(o.data)||
        Object.entries(o.data).some(([k,v])=>!WS.kinds.includes(k)||!v||typeof v!=='object')||
        typeof (o.database??'')!=='string')throw problem(422)
    if(o.database)atob(o.database)
    checkSyncGraph(o.data.er)
  }
  try{
    if(p?.format!=='deepDB/2'||typeof p.name!=='string'||!p.name.trim()||typeof p.database!=='string'||
        !Array.isArray(p.history)||p.history.length>80||!p.meta||
        ['folder','tags','description'].some(k=>typeof p.meta[k as keyof Info]!=='string')||
        Object.keys(p.meta).some(k=>!Object.hasOwn(info({}),k))||
        typeof p.meta.star!=='boolean'||typeof p.meta.pinned!=='boolean')throw problem(422)
    WS.check(p);verify(p)
    let pinnedCount=0,unpinnedCount=0
    for(const v of p.history){
      if(!Number.isFinite(v.at)||'outgoing' in v||'unconfirmed' in v||v.recovery||
         v.label!==undefined&&typeof v.label!=='string'||v.manual!==undefined&&typeof v.manual!=='boolean'||
         v.pinned!==undefined&&typeof v.pinned!=='boolean'||
         v.milestone!==undefined&&(typeof v.milestone!=='string'||v.milestone.length>120))throw problem(422)
      if(v.pinned)pinnedCount++; else unpinnedCount++
      verify(v.obj)
    }
    if(pinnedCount>50||unpinnedCount>30)throw problem(422)
  }catch{throw problem(422)}
  // Never spread untrusted keys into the local catalogue (id, deleted,
  // workspaceId and migration are exclusively controlled by this device).
  return {format:p.format,name:p.name,data:p.data,database:p.database,history:p.history,meta:info(p.meta)}
}
const visible=(p:Pack,b:Binding)=>({...p,history:historyFor(p.history,b)})
const content=({name,data,database}:Pack)=>[name,data,database]
const historyFor=(h:Version[],b:Binding)=>b.history==='local'?[]:
  h.filter(v=>!v.recovery&&(b.history==='all'||(v.manual??v.label!=='Auto')))
function combine(base:Pack,local:Pack,other:Pack,b:Binding){
  const merged=createRecoveryMerge(WS).mergeProject(base,local,other)
  const meta={...local.meta}
  for(const key of Object.keys(meta) as (keyof Info)[]){
    if(other.meta[key]===base.meta[key])continue
    if(local.meta[key]!==base.meta[key]&&local.meta[key]!==other.meta[key])throw problem(412)
    Object.assign(meta,{[key]:other.meta[key]})
  }
  return {...merged,meta,history:union(local.history,other.history.filter(v=>
    !historyFor([v],b).length||!base.history.some(old=>equal(old,v))))}
}

export function createSpaceCloud(){
  const {registry:r,t,file}=WS
  const messages=new Map<string,string>()
  const get=(sid:string)=>r.spaces().find(s=>s.id===sid&&!s.archived&&!s.deleted)
  const bound=(id:string)=>(window as Window&{NKStorage?:{boundProject:(id:string)=>boolean}}).NKStorage?.boundProject(id)??true
  const safe=()=>!WS.writeFailed&&!WS.hasUnsaved()&&!DDB.room?.guest&&!DDB.room?.active
  const pending=(sid:string)=>r.plans().some(m=>m.from===sid||m.to===sid)
  const status=(sid:string,msg:string)=>{
    messages.set(sid,msg)
    document.querySelectorAll<HTMLElement>('[data-space-status]').forEach(el=>{
      if(el.dataset.spaceStatus===sid)el.textContent=msg
    })
  }
  const inFlight=new Set<string>()
  async function run(sid:string,task:()=>Promise<void>){
    if(inFlight.has(sid))throw problem(409)
    inFlight.add(sid)
    status(sid,t('Syncing…','Sincronizzazione…','正在同步…'))
    try{
      await lockedCatalogue(task)
      status(sid,t('Synced','Sincronizzato','已同步')+' · '+new Date().toLocaleTimeString())
    }catch(error){
      const code=(error as {status:number})?.status||0
      const msg=syncError(code,t)
      status(sid,msg)
      throw Object.assign(Error(msg),{status:code})
    }finally{inFlight.delete(sid)}
  }
  async function session(sid:string){
    const b=get(sid)?.cloud
    if(!b||!safe())throw problem(409)
    const server=remote(b,await loadAccess(file,b))
    const {entries,tag}=await server.read()
    const prefix='space-index/'+sid+'/'+b.uid+'/'
    const links=(await file(prefix+'links')||[]) as Link[]
    if(!Array.isArray(links)||new Set(links.map(l=>l.pid)).size!==links.length||
       new Set(links.map(l=>l.rid)).size!==links.length)throw problem(409)
    // A project part is immutable. If the manifest no longer identifies
    // the same part under the same tag, stop before touching any local data.
    for(const l of links){
      const e=entries.get(l.rid)
      if(l.rev&&(!e||e.rev===l.rev&&l.tag&&l.tag!==e.tag))throw problem(412)
    }
    const valid=()=>safe()&&equal(b,get(sid)?.cloud)
    const guard=()=>{if(!valid())throw problem(409)}
    const base=(l:Link)=>file(prefix+l.rid) as Promise<Pack|undefined>
    const save=()=>file(prefix+'links',links)
    async function reserve(pid:string,rid=unique()){
      const l:Link={pid,rid}
      links.push(l)
      await save()
      return l
    }
    const staged=new Map<Link,{e:Entry,p?:Pack}>()
    async function stage(l:Link,p:Pack){
      guard()
      const e=await server.put(l.rid,validate(p))
      entries.set(e.id,e);staged.set(l,{e,p})
    }
    function remove(l:Link,e:Entry){
      if(e.deleted)return
      const dead={...e,deleted:true}
      entries.set(l.rid,dead);staged.set(l,{e:dead})
    }
    async function ack(l:Link,e:Entry,p?:Pack){
      if(p)await file(prefix+l.rid,p)
      Object.assign(l,{rev:e.rev,tag:e.tag,deleted:!!e.deleted})
    }
    async function publish(){
      guard()
      if(staged.size){
        await server.publish(entries,tag)
        for(const [l,{e,p}] of staged)await ack(l,e,p)
      }
      await save()
    }
    return {b,server,entries,links,guard,base,reserve,stage,remove,ack,publish,valid,save}
  }
  async function pack(p:Project,b:Binding){
    const v=await WS.readProject(p.id,b.history!=='local')
    return {format:'deepDB/2' as const,name:p.name,data:v.data,database:v.database||'',
      history:historyFor(v.history||[],b),meta:info(p)}
  }
  async function download(server:Server,e:Entry){return validate(await server.get(e))}
  async function synchronize(sid:string,mode:Mode){
    const s=await session(sid),{b,entries,links,server}=s
    let refresh=false
    if(pending(sid))throw problem(409)
    const store=(window as Window&{nkDisk?:{storage?:Storage}}).nkDisk?.storage||localStorage
    if(sid==='local'&&store.getItem('deepdb:2:projects')===null)
      store.setItem('deepdb:2:projects',JSON.stringify(WS.list()))
    const valid=(p:Project)=>s.valid()&&!pending(sid)&&!bound(p.id)&&
      WS.list().some(row=>row.id===p.id&&owner(row)===sid&&row.updated===p.updated&&row.name===p.name&&!!row.deleted===!!p.deleted)
    const writable=mode!=='download'
    if(b.policy==='manual'&&(mode==='auto'||mode==='save')){
      const seen=new Map(links.map(l=>[l.rid,l]))
      for(const e of entries.values()){
        const l=seen.get(e.id)
        if((!l&&!e.deleted)||l&&(l.rev!==e.rev||!!l.deleted!==!!e.deleted))throw problem(412)
      }
    }
    const projects=r.projects(sid)
    const localIds=new Set(projects.map(p=>p.id))
    // Validate changed parts before applying the first project. Limit the
    // short-lived cache; larger batches can reread older parts by strong tag.
    const cache=new Map<string,Pack>()
    let bytes=0
    const knownRevs=new Map(links.map(l=>[l.rid,l.rev]))
    for(const e of entries.values()){
      if(e.deleted||knownRevs.get(e.id)===e.rev)continue
      s.guard()
      const v=await download(server,e)
      bytes+=JSON.stringify(v).length
      if(bytes<=16*1024*1024)cache.set(e.id,v)
    }
    const fetchProject=(e:Entry)=>cache.get(e.id)??download(server,e)
    const byId=new Map(links.map(l=>[l.pid,l]))
    for(const p of projects){
      if(p.temporary)continue
      if(!valid(p))throw problem(409)
      let l=byId.get(p.id)
      if(!l){
        // A crash between publishing a downloaded project and persisting its
        // mapping must not republish that project under a new ID.
        const token=(p as Local).migration
        const rid=token?.startsWith('space:'+b.uid+':')?token.split(':')[2]:''
        if(rid&&entries.has(rid)&&!links.some(x=>x.rid===rid))l=await s.reserve(p.id,rid)
      }
      if(!l){
        if(p.deleted||!writable)continue
        l=await s.reserve(p.id)
      }
      const e=entries.get(l.rid)
      if(p.deleted){
        if(e&&!e.deleted&&writable){
          if(e.rev!==l.rev)throw problem(412)
          s.remove(l,e)
        }
        continue
      }
      const local=await pack(p,b)
      if(!valid(p))throw problem(409)
      if(!e){if(writable)await s.stage(l,local);continue}
      const ancestor=await s.base(l)
      const base=ancestor&&visible(ancestor,b)
      if(e.deleted){
        if(!l.deleted&&p.id===WS.id&&mode==='review'){
          const choice=await question(t,t('Removed in cloud. Upload as a new project?','Rimosso dal cloud. Caricare come nuovo progetto?','云端已移除此项目。以新项目重新上传？')+' '+p.name,
            [t('Upload copy','Carica copia','上传副本'),t('Cancel','Annulla','取消')])
          if(choice!==0||!valid(p))throw problem(412)
          l.rid=unique();delete l.rev;delete l.tag
          await s.save()
          await s.stage(l,local)
          continue
        }
        if(l.deleted){if(writable)await s.stage(l,local);continue}
        if(!base||!equal(local,base)||e.rev!==l.rev||!valid(p)||p.id===WS.id)throw problem(412)
        refresh=true
        WS.meta({deleted:true,deletedAt:Date.now(),updated:Date.now()},p.id)
        await s.ack(l,e);continue
      }
      if(e.rev===l.rev&&base&&!l.deleted){
        if(writable&&!equal(local,base)){
          const hidden=ancestor!.history.filter(v=>!historyFor([v],b).length)
          await s.stage(l,{...local,history:hidden.length?union(local.history,hidden):local.history})
        }
        continue
      }
      refresh=true
      const incoming=await fetchProject(e)
      const other=visible(incoming,b)
      let next=other
      if(!equal(local,other)&&(!base||!equal(local,base))){
        try{
          if(!base||!writable)throw problem(412)
          next=combine(base,local,incoming,b)
        }catch{
          if(mode!=='review')throw problem(412)
          const choice=await question(t,p.name+' · '+syncError(412,t),[
            t('Keep local','Tieni locale','保留本地'),t('Use cloud','Usa cloud','使用云端'),t('Cancel','Annulla','取消')])
          if(choice!==0&&choice!==1)throw problem(412)
          if(!valid(p))throw problem(409)
          if(choice===0){
            await WS.create(other.name+' (cloud)',other,false,'',{workspaceId:sid})
            next=local
          }
        }
      }
      if(!valid(p))throw problem(409)
      if(!equal(content(local),content(next))){
        if(p.id===WS.id&&!['home','projects'].includes(document.body.dataset.route||''))throw problem(409)
        await WS.replaceVersion(p.id,next,local,()=>valid(p))
      }
      if(!equal(local.meta,next.meta))WS.meta({...next.meta,updated:Date.now()},p.id)
      if(!equal(local.history,other.history))await WS.mergeVersions(p.id,other.history)
      if(writable&&!equal(next,other)&&!equal(next,incoming))await s.stage(l,next)
      else await s.ack(l,e,incoming)
    }
    const known=new Map(links.map(l=>[l.rid,l]))
    for(const e of entries.values()){
      if(e.deleted)continue
      const l=known.get(e.id)
      if(l&&localIds.has(l.pid))continue
      s.guard()
      if(l&&!l.deleted)throw problem(412)
      refresh=true
      const snapshot=await fetchProject(e)
      const p=visible(snapshot,b)
      const marker='space:'+b.uid+':'+e.id
      s.guard()
      const existing=WS.list().find(row=>row.migration===marker&&owner(row)===sid&&!row.deleted)
      const pid=existing?.id||await WS.create(p.name,p,false,marker,{workspaceId:sid})
      WS.meta({...p.meta,updated:Date.now()},pid)
      const link=l||await s.reserve(pid,e.id)
      link.pid=pid
      await s.ack(link,e,snapshot)
    }
    await WS.flushDisk()
    if(pending(sid))throw problem(409)
    await s.publish()
    if(document.body.dataset.route==='projects'&&mode!=='save'&&
        refresh)
      document.querySelector('.view-tool')?.dispatchEvent(new Event('ws:refresh'))
  }

  async function transfer(moves:Move[],finish:boolean,stillValid:()=>boolean=()=>true){
    // Called inside the catalogue lock. A retry reuses the destination ID even
    // after losing the response to the manifest update or restarting the app.
    const sessions=new Map<string,Awaited<ReturnType<typeof session>>>()
    for(const sid of new Set(moves.flatMap(m=>[m.from,m.to]))){
      if(get(sid)?.cloud)sessions.set(sid,await session(sid))
    }
    for(const m of moves){
      const p=WS.list().find(row=>row.id===m.id)
      if(!p||p.deleted||p.updated!==m.updated||bound(p.id))throw problem(409)
      const src=sessions.get(m.from),dest=sessions.get(m.to)
      const prior=src?.links.find(l=>l.pid===p.id)
      const orig=prior&&src?.entries.get(prior.rid)
      if(prior?.rev&&orig?.rev!==prior.rev||orig&&!prior?.rev)throw problem(412)
      if(dest){
        const l=dest.links.find(l=>l.pid===p.id)||await dest.reserve(p.id)
        const found=dest.entries.get(l.rid)
        const local=await pack(p,dest.b)
        if(found&&!found.deleted){
          if(!equal(await download(dest.server,found),local))throw problem(412)
          await dest.ack(l,found,local)
        }else{
          if(finish||found&&l.rev!==found.rev)throw problem(412)
          await dest.stage(l,local)
        }
      }
      if(finish&&src&&prior&&orig){
        if(!stillValid())throw problem(409)
        src.remove(prior,orig)
      }
    }
    for(const s of sessions.values()){
      if(!stillValid())throw problem(409)
      await s.publish()
    }
  }
  const uploadKey=(sid:string,uid:string)=>'nkdb:space-upload:'+JSON.stringify([sid,uid,WS.id])
  function uploadState(sid:string){
    const uid=get(sid)?.cloud?.uid
    if(!uid)return
    const value=localStorage.getItem(uploadKey(sid,uid))?.split('/')[0]
    return value==='pending'||value==='failed'||value==='conflict'?value:undefined
  }
  async function sync(sid:string,mode:Mode='sync'){
    const uid=get(sid)?.cloud?.uid
    if(!uid||mode==='download'||mode==='review')return run(sid,()=>synchronize(sid,mode))
    const key=uploadKey(sid,uid)
    if(inFlight.has(sid))throw problem(409)
    const token='pending/'+unique()
    localStorage.setItem(key,token)
    try{
      await run(sid,async()=>{
        if(uid!==get(sid)?.cloud?.uid)throw problem(409)
        await synchronize(sid,mode)
        if(uid!==get(sid)?.cloud?.uid||!safe())throw problem(409)
      })
      if(localStorage.getItem(key)===token)localStorage.removeItem(key)
    }catch(error){
      const code=(error as {status?:number}).status
      if(localStorage.getItem(key)===token&&code&&code>=400)
        localStorage.setItem(key,code===412?'conflict':'failed')
      throw error
    }finally{window.dispatchEvent(new Event('nkdb:save-state'))}
  }
  async function connect(sid:string,form:Input,create:boolean){
    const access=await credentials(form,t)
    const {provider,policy,name,history,temporary}=form
    if(!['manual','smart'].includes(policy)||!['private','dav'].includes(provider)||!['local','manual','all'].includes(history))throw problem(400)
    const b:Binding={uid:create?unique():'',provider,name,history,policy,temporary:temporary||!crypto.subtle}
    const api=remote(b,access)
    if(!safe())throw problem(409)
    const previous=get(sid)?.cloud
    let target=sid
    await lockedCatalogue(async()=>{
      if(!safe()||!get(sid)||pending(sid)&&(create||!previous))throw problem(409)
      if(create){
        if(get(sid)?.cloud||r.projects(sid).some(p=>!p.deleted&&bound(p.id)))throw problem(409)
        // An existing workspace must survive even a provider that ignores
        // If-None-Match. Still send the conditional write for creation races.
        let exists=true
        try{await remote({...b,uid:''},access).read()}
        catch(error){if((error as {status:number})?.status!==404)throw error;exists=false}
        if(exists)throw problem(412)
        await api.publish(new Map())
      }else{
        b.uid=(await api.read()).uid
        if(previous&&previous.uid!==b.uid)throw problem(409)
        const local=r.spaces().find(s=>s.cloud?.uid===b.uid)
        if(local){
          if(!get(local.id)||pending(local.id)&&local.id!==sid||local.cloud?.name!==name||local.cloud.provider!==provider)throw problem(409)
          target=local.id
        }else{
          const names=new Set(r.spaces().map(s=>s.name.toLowerCase()))
          let label=name
          for(let n=2;names.has(label.toLowerCase());n++)label=name+' ('+n+')'
          target=r.add(label)
        }
      }
      if(get(target)?.cloud&&get(target)?.cloud?.uid!==b.uid)throw problem(409)
      await remember(file,b,access)
      r.change(target,{cloud:b})
      await WS.flushDisk()
    })
    // Restoring session credentials must remain possible while a move
    // journal blocks ordinary cloud synchronization.
    if(!pending(target))await sync(target,create?'sync':'download')
    return target
  }
  async function disconnect(sid:string){
    await lockedCatalogue(async()=>{
      const b=get(sid)?.cloud
      if(!b||pending(sid))throw problem(409)
      await forget(file,b)
      r.change(sid,{cloud:undefined})
      messages.delete(sid)
      await WS.flushDisk()
    })
  }
  let timer=0,stopped=false,failures=0
  function schedule(delay=20000){
    clearTimeout(timer)
    if(!stopped&&!document.hidden)timer=window.setTimeout(tick,delay)
  }
  async function tick(){
    try{
      const sid=r.current()
      if(!document.hidden&&navigator.onLine&&get(sid)?.cloud&&(WS.autoSaveEnabled()||get(sid)?.cloud?.policy==='smart')&&safe()&&
         !pending(sid)&&!inFlight.has(sid)&&!document.querySelector('dialog[open]')){
        await sync(sid,WS.autoSaveEnabled()?'auto':'download')
        failures=0
      }
    }catch{failures=Math.min(4,failures+1)}
    finally{schedule(20000*2**failures)}
  }
  for(const name of ['nkdb:local-committed','nkdb:changed','online','focus','visibilitychange']){
    addEventListener(name,()=>schedule(1600))
  }
  addEventListener('pagehide',()=>{stopped=true;clearTimeout(timer)})
  addEventListener('pageshow',()=>{stopped=false;schedule(2200)})
  schedule(3000)
  return {connect,disconnect,sync,transfer,uploadState,message:(sid:string)=>messages.get(sid)}
}
