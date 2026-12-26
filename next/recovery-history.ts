import {confirmRemoval} from './removal'
import {boundedBody} from './response-body'
import {confirmAction} from './dialog-motion'
import {readJson} from './json-reader'
import {exportReviewSnapshot,verifyAndImportReviewComments} from './review-snapshot'

declare const __EXAM__:boolean|undefined

import {retainVersions,MAX_PINNED_MILESTONES,MAX_TOTAL_VERSIONS,MAX_UNPINNED_VERSIONS} from './history-policy'
export {retainVersions,MAX_PINNED_MILESTONES,MAX_TOTAL_VERSIONS,MAX_UNPINNED_VERSIONS}
export interface VersionRecord {
  revisionId?:string
  at?:number
  author?:string
  label?:string
  manual?:boolean
  recovery?:boolean
  pinned?:boolean
  milestone?:string
  unconfirmed?:boolean
  outgoing?:{id:string,uid:string}
  obj?:Snapshot
}

export function togglePinVersion<T extends VersionRecord>(
  history:T[],
  index:number,
  opts:{pinned?:boolean,milestone?:string}={}
):T[]{
  if(index<0||index>=history.length)return history.slice()
  const next=history.map((item,i)=>{
    if(i!==index)return item
    const nextPinned=opts.pinned!==undefined?!!opts.pinned:!item.pinned
    const tag=(opts.milestone!==undefined?opts.milestone:item.milestone||'').trim().slice(0,120)
    const updated:T={...item}
    if(nextPinned){
      updated.pinned=true
      if(tag)updated.milestone=tag
      else delete updated.milestone
    }else{
      delete updated.pinned
      if(opts.milestone!==undefined&&tag)updated.milestone=tag
      else if(opts.milestone===undefined)delete updated.milestone
    }
    return updated
  })
  return retainVersions(next)
}

// Immutable version payloads share one conditional index per workspace.
// The getter keeps every asynchronous boundary tied to the live connection.
export interface HistoryBinding {
  history?:'local'|'manual'|'all'
  policy?:'manual'|'smart'
  uid:string
  url:string
  auth:string
  private?:boolean
  mode?:string
  busy?:boolean
  blocked?:boolean
  scan?:boolean
  historyBusy?:boolean
  historyError?:string
  historyRetry?:number
}
type Snapshot={format:string,name:string,data:Record<string,unknown>,history?:unknown}
export type Version={revisionId?:string,obj:Snapshot,at:number,label:string,manual?:boolean,recovery?:boolean,pinned?:boolean,milestone?:string}
type Pending=Version & {outgoing:{id:string,uid:string}}
type Row={id:string,at:number,label:string,auto?:boolean,size?:number,removing?:boolean,pinned?:boolean,milestone?:string}
type Index={rows:Row[],tag:string|null}
type Env={
  WS:{
    id:string
    json:(key:string,fallback:boolean)=>unknown
    set:(key:string,value:boolean)=>void
    check:(data:Record<string,unknown>)=>unknown
    file:(key:string,value?:unknown)=>Promise<unknown>
    nextVersion:(uid:string)=>Promise<Pending|null|undefined>
    ackVersion:(id:string)=>Promise<unknown>
    syncSnapshot?:()=>Promise<Snapshot>
    replaceVersion?:(pid:string,obj:Snapshot,expected:Snapshot,valid:()=>boolean)=>Promise<unknown>
  }
  held:()=>boolean
  readonly binding:HistoryBinding|null|undefined
  privateSession:()=>{uid?:string}|null|undefined
  privateSlot:(id:string)=>string
  slot:string
  problem:(status:number)=>Error
  strong:(tag:string|null)=>boolean
  bytes:(text:string)=>Uint8Array<ArrayBuffer>
  b64:(data:Uint8Array<ArrayBuffer>)=>string
  t:(en:string,it:string,zh:string)=>string
  paintStatus:()=>void
  restore:(obj:Snapshot)=>Promise<unknown>
  configure?:(prefs:{policy?:'manual'|'smart',history?:'local'|'manual'|'all'})=>Promise<void>
}
function normalizeTag(raw:string|null):string|null{
  if(!raw)return null
  let tag=raw.trim()
  if(/^W\//i.test(tag))tag=tag.slice(2).trim()
  const m=tag.match(/^"([^"\r\n]+)"$/)
  if(!m)return null
  const inner=m[1].replace(/-(?:gzip|br|deflate)$/i,'')
  return inner?'"'+inner+'"':null
}
function statusOf(error:unknown) {
  return error && typeof error==='object' && 'status' in error && typeof error.status==='number' ? error.status : 0
}

export function mountMilestonesPanel(
  body:HTMLElement,
  history:Version[],
  opts:{
    t:(en:string,it:string,zh:string)=>string
    persist?:(next:Version[],previous:Version,updated:Version)=>Promise<unknown>
    onExportReview?:(version:Version)=>Promise<void>
    onImportReview?:(file:File)=>Promise<string>
  }
){
  const {t}=opts
  const panel=document.createElement('details')
  panel.className='ws-fold ws-milestones'
  const summary=document.createElement('summary')
  const status=document.createElement('p')
  status.setAttribute('role','status')
  const listEl=document.createElement('div')
  listEl.style.cssText='display:grid;gap:6px;margin-top:6px'

  let current=history.slice()
  const isExam=typeof __EXAM__!=='undefined'&&__EXAM__

  let busy=false
  async function commit(idx:number,pinned:boolean,milestone:string){
    if(busy)return false
    busy=true
    try{
      if(!pinned&&current.filter(v=>!v.pinned).length>=MAX_UNPINNED_VERSIONS){
        status.textContent=t('Free a regular history slot first','Libera prima uno spazio nella cronologia','请先腾出一个普通版本名额')
        return false
      }
      const next=togglePinVersion(current,idx,{pinned,milestone})
      if(opts.persist)await opts.persist(next,current[idx],next[idx])
      current=next
      history.splice(0,history.length,...current)
      panel.dispatchEvent(new CustomEvent('nk:history-updated',{bubbles:true}))
      return true
    }catch{
      status.textContent=t('History not updated. Reopen to retry.','Cronologia non aggiornata. Riapri e riprova.','历史未更新，请重新打开后重试。')
      renderList()
      return false
    }finally{busy=false}
  }
  function renderList(){
    const pinnedCount=current.filter(v=>v.pinned).length
    summary.textContent=t('Pinned milestones','Milestone fissate','置顶里程碑')+` (${pinnedCount} / ${MAX_PINNED_MILESTONES})`
    listEl.replaceChildren()
    if(!panel.open)return
    if(!current.length){
      const empty=document.createElement('small')
      empty.textContent=t('No saved versions yet.','Nessuna versione salvata.','暂无已保存版本。')
      listEl.append(empty)
      return
    }
    const ordered=current.map((v,idx)=>({v,idx})).sort((a,b)=>Number(!!b.v.pinned)-Number(!!a.v.pinned)||b.v.at-a.v.at)
    for(const {v,idx} of ordered){
      const row=document.createElement('section')
      row.style.cssText='display:grid;gap:6px;padding:6px 8px;border:1px solid var(--border);border-radius:8px'
      const head=document.createElement('div')
      head.style.cssText='display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between'
      const title=document.createElement('b')
      title.textContent=(v.pinned?'★ ':'')+v.label+(v.milestone?' · '+v.milestone:'')
      const time=document.createElement('small')
      time.textContent=new Date(v.at).toLocaleString()
      head.append(title,time)

      const controls=document.createElement('div')
      controls.className='ws-row'
      const tagInput=document.createElement('input')
      tagInput.type='text'
      tagInput.maxLength=120
      tagInput.value=v.milestone||''
      tagInput.placeholder=t('Milestone tag (e.g. v1.0)','Etichetta milestone (es. v1.0)','里程碑标签（如 v1.0）')
      tagInput.setAttribute('aria-label',t('Milestone tag','Etichetta milestone','里程碑标签'))
      const pinBtn=document.createElement('button')
      pinBtn.type='button'
      pinBtn.className='btn btn--sm'
      pinBtn.textContent=v.pinned?t('Unpin milestone','Rimuovi blocco','取消置顶'):t('Pin milestone','Fissa milestone','置顶为里程碑')
      pinBtn.onclick=async e=>{
        e.stopPropagation()
        if(!v.pinned&&current.filter(x=>x.pinned).length>=MAX_PINNED_MILESTONES){
          status.textContent=t('Milestone limit reached','Limite milestone raggiunto','已达置顶里程碑上限')
          return
        }
        if(!await commit(idx,!v.pinned,tagInput.value))return
        status.textContent=!v.pinned?t('Milestone pinned','Milestone fissata','已置顶里程碑'):t('Milestone unpinned','Milestone rimossa','已取消置顶')
        renderList()
      }
      tagInput.onchange=async e=>{
        e.stopPropagation()
        if(!v.pinned)return
        if(!await commit(idx,true,tagInput.value))return
        status.textContent=t('Milestone tag updated','Etichetta aggiornata','已更新里程碑标签')
        renderList()
      }
      controls.append(tagInput,pinBtn)
      if(!isExam&&opts.onExportReview){
        const reviewBtn=document.createElement('button')
        reviewBtn.type='button'
        reviewBtn.className='btn btn--sm'
        reviewBtn.textContent=t('Export review snapshot','Esporta snapshot revisione','导出评审快照')
        reviewBtn.onclick=async e=>{
          e.stopPropagation()
          try{
            await opts.onExportReview!(v)
            status.textContent=t('Review snapshot exported','Snapshot di revisione esportato','已导出只读评审快照')
          }catch{
            status.textContent=t('Export failed','Esportazione non riuscita','导出失败')
          }
        }
        controls.append(reviewBtn)
      }
      row.append(head,controls)
      listEl.append(row)
    }
  }

  panel.append(summary,status)
  if(!isExam&&opts.onImportReview){
    const bar=document.createElement('div')
    bar.className='ws-row'
    const fileInput=document.createElement('input')
    fileInput.type='file'
    fileInput.accept='.nkreview.json,.json'
    fileInput.hidden=true
    const importBtn=document.createElement('button')
    importBtn.type='button'
    importBtn.className='btn btn--sm'
    importBtn.textContent=t('Import review comments','Importa commenti revisione','导入评审评论')
    importBtn.onclick=e=>{e.stopPropagation();fileInput.click()}
    fileInput.onchange=async()=>{
      const file=fileInput.files?.[0]
      fileInput.value=''
      if(!file)return
      try{
        status.textContent=await opts.onImportReview!(file)
      }catch{
        status.textContent=t('Invalid or tampered review snapshot','Snapshot revisione non valido o manomesso','评审快照无效或已被篡改')
      }
    }
    bar.append(importBtn,fileInput)
    panel.append(bar)
  }
  panel.append(listEl)
  panel.addEventListener("toggle",renderList)
  renderList()
  body.prepend(panel)
  return panel
}

export function createHistory(env:Env) {
  const {WS,privateSession,privateSlot,slot,problem,strong,bytes,b64,t,paintStatus,restore}=env
  function assertCurrent(job:HistoryBinding) {
    if(env.held()||env.binding!==job || (job.private && privateSession()?.uid!==job.uid))throw problem(409)
  }
  function limitFor(job:HistoryBinding,name:string){
    return name.startsWith('nkdbi_')?131072:job.private?33554432:67108864
  }
  async function versionRequest(job:HistoryBinding,name:string,body?:object,tag?:string|null){
    assertCurrent(job)
    const target=new URL(name+(job.private?'':'.nkversion'),job.url)
    const headers:Record<string,string>={Authorization:job.auth}
    let payload:string|undefined
    if(body){
      payload=JSON.stringify(body)
      if(bytes(payload).length>limitFor(job,name))throw problem(413)
      headers['Content-Type']='application/json'
      headers[tag?'If-Match':'If-None-Match']=tag||'*'
    }
    const res=await fetch(target,{method:body?(job.private?'POST':'PUT'):'GET',
      headers,body:payload,credentials:'omit',cache:'no-store',redirect:'error',
      referrerPolicy:'no-referrer',signal:AbortSignal.timeout(45000)})
    assertCurrent(job)
    if(!body && res.status===404 && name.startsWith('nkdbi_'))return null
    if(!res.ok || (job.private && res.headers.get('X-NKDB-Sync')!=='1'))throw problem(res.status)
    if(body)await res.body?.cancel()
    return res
  }
  async function readPayload(job:HistoryBinding,name:string,res:Response) {
    const obj:Snapshot & {workspace?:string,versions?:Row[],versionId?:string}=await readJson(await boundedBody(res,limitFor(job,name),problem),0)
    assertCurrent(job)
    if(obj?.format!=='deepDB/2'||obj.workspace!==new URL(job.url).pathname)throw problem(422)
    return obj
  }
  async function readVersion(job:HistoryBinding,id:string){
    const res=await versionRequest(job,id)
    if(!res)throw problem(404)
    const obj=await readPayload(job,id,res)
    if(obj.versionId!==id||obj.history!==undefined)throw problem(422)
    WS.check(obj.data)
    return {obj,tag:res.headers.get('etag')}
  }
  async function propfindTag(job:HistoryBinding,name:string):Promise<string|null>{
    if(job.private)return null
    try{
      assertCurrent(job)
      const target=new URL(name+'.nkversion',job.url)
      const res=await fetch(target,{method:'PROPFIND',
        headers:{Authorization:job.auth,Depth:'0','Content-Type':'application/xml'},
        body:'<propfind xmlns="DAV:"><prop><getetag/></prop></propfind>',
        credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
        signal:AbortSignal.timeout(15000)})
      assertCurrent(job)
      if(res.status!==207){await res.body?.cancel();return null}
      const xml=new DOMParser().parseFromString(await (await boundedBody(res,262144,problem)).text(),'application/xml')
      return normalizeTag(xml.getElementsByTagNameNS('DAV:','getetag')[0]?.textContent||null)
    }catch{return null}
  }
  async function readIndex(job:HistoryBinding,preferPropfind=false):Promise<Index>{
    const name=historyName(job)
    const res=await versionRequest(job,name)
    if(!res)return {rows:[],tag:null}
    const {versions:rows}=await readPayload(job,name,res)
    const rawTag=res.headers.get('etag')
    let etag=normalizeTag(rawTag)
    if(preferPropfind||!etag||(rawTag&&(/^W\//i.test(rawTag)||/-(?:gzip|br|deflate)"$/i.test(rawTag)))){
      const davTag=await propfindTag(job,name)
      if(davTag)etag=davTag
    }
    if(!strong(etag)||!Array.isArray(rows)||rows.length>100||rows.some(row=>
      typeof row?.id!=='string'||!/^nkdbv_[a-f0-9]{32}$/.test(row.id)||
      !Number.isSafeInteger(row.at)||typeof row.label!=='string'||row.label.length>160||
      (row.pinned!==undefined&&typeof row.pinned!=='boolean')||
      (row.milestone!==undefined&&(typeof row.milestone!=='string'||row.milestone.length>120))))throw problem(422)
    if(new Set(rows.map(r=>r.id)).size!==rows.length)throw problem(422)
    return {rows,tag:etag}
  }
  function historyName(job:HistoryBinding){
    const url=new URL(job.url);
    const key=b64(bytes(decodeURIComponent(url.pathname.split('/').pop() ?? ''))).replaceAll('/','_').replaceAll('+','-').replace(/=+$/,'');
    // Keep the storage ID within the Docker API's 120-character limit, even
    // over LAN HTTP without Web Crypto. The complete path is checked on read.
    const indexName='nkdbi_'+(key.length<=110?key:key.slice(0,55)+'__'+key.slice(-55));
    return indexName;
  }
  const newVersionId=()=> 'nkdbv_'+Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  const historyEnabled=()=>env.binding?.history!=='local'&&WS.json('sync-history-'+WS.id,true)!==false;
  function queueVersion(manual=true){
    const job=env.binding
    return job?.uid && (job.history!=='manual'||manual) && historyEnabled() ? {id:newVersionId(),uid:job.uid} : null
  }
  function saveIndex(job:HistoryBinding,index:Index,rows:Row[]){
    return versionRequest(job,historyName(job),{format:'deepDB/2',workspace:new URL(job.url).pathname,data:{},versions:rows},index.tag);
  }
  async function publishVersion(job:HistoryBinding,v:Version,id:string){
    if(!/^nkdbv_[a-f0-9]{32}$/.test(id))throw problem(422)
    const workspace=new URL(job.url).pathname;
    let index=await readIndex(job);
    if(index.rows.some(r=>r.id===id))return;
    if(index.rows.length>=100)throw problem(507);
    const {history:ignored,...snapshot}=v.obj;
    const payload={...snapshot,workspace,versionId:id};
    try{await versionRequest(job,id,payload);}
    catch(err){
      // A lost response after a successful create leaves the same immutable
      // payload on the server. Never adopt another writer's content.
      if(statusOf(err)!==412)throw err;
      const {obj:previous}=await readVersion(job,id);
      if(JSON.stringify(previous)!==JSON.stringify(payload))throw problem(409);
    }
    const row:Row={
      id,
      label:String(v.label).slice(0,160),
      at:v.at,
      auto:v.manual===false&&!v.recovery&&!v.pinned,
      size:bytes(JSON.stringify(payload)).length,
      ...(v.pinned?{pinned:true}:{}),
      ...(v.milestone?{milestone:String(v.milestone).slice(0,120)}:{})
    };
    for(let i=0;i<4;i++){
      if(index.rows.some(r=>r.id===id))return;
      if(index.rows.length>=100)throw problem(507);
      try{return await saveIndex(job,index,[row,...index.rows]);}
      catch(err){
        if(statusOf(err)!==412||i===3)throw err;
        index=await readIndex(job,true);
      }
    }
  }
  function historyNotice(job:HistoryBinding){
    if(job!==env.binding)return;
    for(const panel of document.querySelectorAll('.ws-remote-history'))panel.dispatchEvent(new Event('versions'));
    paintStatus();
  }
  async function drain(job:HistoryBinding){
    if(env.held()||job!==env.binding||job.historyBusy||job.blocked||job.mode!=='normal'||!historyEnabled()||!navigator.onLine)return;
    job.historyBusy=true;
    try{
      while(!env.held()&&job===env.binding && historyEnabled() && !job.blocked){
        job.scan=false;
        const v=await WS.nextVersion(job.uid);
        if(!v){if(job.scan)continue;break;}
        const key=job.private?privateSlot(WS.id):slot;
        const stored=await WS.file(key) as {uid?:string}|null|undefined;
        if(stored?.uid!==job.uid)throw problem(409)
        if(job.history==='manual'&&(v.manual===false||v.recovery)&&!v.pinned){
          job.historyError=t('Automatic snapshots paused','Versioni automatiche in pausa','自动版本已暂停同步')
          return
        }
        await publishVersion(job,v,v.outgoing.id);
        assertCurrent(job)
        await WS.ackVersion(v.outgoing.id);
        job.scan=true;
      }
      job.historyError='';job.historyRetry=0;
    }catch(err){
      job.scan=true;
      job.historyRetry=Date.now()+(statusOf(err)===507?60000:10000);
      job.historyError=statusOf(err)===507?t('Version storage full','Archivio versioni pieno','版本空间已满'):
        t('History upload pending','Cronologia in attesa','历史版本待上传')+(statusOf(err)?' · HTTP '+statusOf(err):'');
    }finally{
      job.historyBusy=false;
      historyNotice(job);
    }
  }
  addEventListener('nkdb:version',()=>{
    const job=env.binding
    if(!job)return
    job.scan=true
    if(job.policy!=='manual'&&!job.busy && (job.historyRetry??0)<=Date.now())void drain(job)
  });
  async function erasePayload(job:HistoryBinding,id:string){
    let info;
    try{info=await readVersion(job,id);}
    catch(err){if(statusOf(err)===404)return;throw err;}
    assertCurrent(job)
    if(!info.tag||!strong(info.tag))throw problem(412);
    const url=new URL(id+(job.private?'':'.nkversion'),job.url);
    const res=await fetch(url,{method:'DELETE',headers:{Authorization:job.auth,'If-Match':info.tag},
      cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(45000)});
    assertCurrent(job)
    if(![200,204,404].includes(res.status))throw problem(res.status);
  }
  async function removeVersions(job:HistoryBinding,selected:Row[]){
    if(!(await confirmRemoval(t,t('Delete shared versions on all devices? Local copies are kept.',
      'Eliminare le versioni condivise su tutti i dispositivi? Le copie locali restano.',
      '从所有设备的共享历史中删除这些版本？本地副本会保留。')+' · '+selected.length)))return;
    const ids=new Set(selected.map(r=>r.id));
    const index=await readIndex(job);
    // Keep retryable markers until the payloads are gone, even after a crash.
    const targets=index.rows.filter(r=>ids.has(r.id));
    if(!targets.length)return;
    if(targets.some(r=>!r.removing))await saveIndex(job,index,index.rows.map(r=>ids.has(r.id)?{...r,removing:true}:r));
    for(const row of targets)await erasePayload(job,row.id);
    for(let i=0;i<4;i++){
      const latest=await readIndex(job);
      try{
        await saveIndex(job,latest,latest.rows.filter(r=>!ids.has(r.id)||!r.removing));
        job.scan=true;drain(job);return;
      }catch(err){if(statusOf(err)!==412||i===3)throw err;}
    }
  }
  function remoteHistory(body:HTMLElement,history:Version[]){
    // Always mount local pinned milestones + review snapshot controls in version history dialog
    if(!body.querySelector('.ws-milestones')){
      mountMilestonesPanel(body,history,{
        t,
        persist:async (next,previous,updated)=>{
          const wsPin=(WS as unknown as {pinHistory?:(pid:string,updates:VersionRecord[])=>Promise<unknown>}).pinHistory
          if(wsPin)await wsPin(WS.id,[{...updated,previous} as VersionRecord])
          else await WS.file(WS.id+'/history',retainVersions(next))
        },
        onExportReview:async v=>{
          const pkg=await exportReviewSnapshot(v.obj,{title:v.milestone?`${v.obj.name} · ${v.milestone}`:`${v.obj.name} · ${v.label}`})
          const blob=new Blob([JSON.stringify(pkg,null,2)],{type:'application/json'})
          const link=document.createElement('a')
          link.href=URL.createObjectURL(blob)
          link.download=(v.obj.name||'project').replace(/[^\w.-]+/g,'_')+'.nkreview.json'
          link.click()
          setTimeout(()=>URL.revokeObjectURL(link.href),1000)
        },
        onImportReview:async file=>{
          if(file.size>64*1024*1024)throw new Error('File too large')
          if(!WS.syncSnapshot||!WS.replaceVersion)throw new Error('Unavailable')
          const currentProject=await WS.syncSnapshot()
          const text=await file.text()
          const merged=await verifyAndImportReviewComments(currentProject.data,text)
          await WS.replaceVersion(WS.id,{...currentProject,data:merged.data},currentProject,()=>body.isConnected)
          return t(
            `Imported review comments: +${merged.added} added, ${merged.updated} updated`,
            `Commenti importati: +${merged.added} aggiunti, ${merged.updated} aggiornati`,
            `已导入评审评论：新增 ${merged.added} 条，更新 ${merged.updated} 条`
          )
        }
      })
    }
    const job=env.binding;
    if(!job)return;
    const host=document.createElement('details'),head=document.createElement('summary');
    host.className='ws-remote-history';
    head.textContent=t('Shared versions','Versioni condivise','跨设备版本');
    const status=document.createElement('p'),rows=document.createElement('div');
    status.setAttribute('role','status');
    const select=document.createElement('select');
    select.setAttribute('aria-label',t('Local version','Versione locale','本地版本'));
    history.forEach((v,i)=>select.add(new Option((v.pinned?'★ ':'')+v.label+(v.milestone?' ['+v.milestone+']':'')+' · '+new Date(v.at).toLocaleString(),String(i))));
    const action=(parent:HTMLElement,text:string,fn:()=>Promise<string|undefined>)=>{
      const btn=document.createElement('button');
      btn.className='btn';btn.type='button';btn.textContent=text;
      btn.onclick=async e=>{
        e.stopPropagation();
        if(host.ariaBusy==='true')return;
        host.ariaBusy='true';btn.disabled=true;status.textContent='…';
        try{status.textContent=await fn()||'';}
        catch(err){status.textContent=t('Could not sync history. Refresh or reconnect.','Cronologia non sincronizzata. Aggiorna o ricollega.','历史同步未完成，请刷新或重新连接。')+(statusOf(err)?' · '+statusOf(err):'');}
        finally{host.ariaBusy='false';btn.disabled=false;}
      };
      parent.append(btn);
      return btn;
    };
    const refresh=async():Promise<string|undefined>=>{
      const {rows:list}=await readIndex(job);
      if(!host.isConnected || env.binding!==job)return;
      const signature=JSON.stringify(list);
      const unknown=list.some(r=>!Number.isSafeInteger(r.size));
      const total=list.reduce((n,r)=>n+(Number.isSafeInteger(r.size)&&(r.size??0)>=0?r.size??0:0),0);
      space.textContent=(unknown?'≥ ':'')+(total/1048576).toFixed(2)+' MiB · '+t('Shared files','File condivisi','共享版本文件');
      const count=list.length+' / 100';
      if(signature===lastList)return count;
      lastList=signature;
      rows.replaceChildren();
      // Never include pinned milestones in automatic autosave cleanup
      const auto=list.filter(r=>r.auto===true&&!r.pinned);
      if(auto.length)action(rows,t('Clear shared autosaves','Elimina salvataggi automatici condivisi','清理共享自动版本'),async()=>{
        await removeVersions(job,auto);return refresh();
      });
      for(const row of list){
        const line=document.createElement('section');
        line.textContent=(row.pinned?'★ ':'')+row.label+(row.milestone?' ['+row.milestone+']':'')+' · '+new Date(row.at).toLocaleString()+' ';
        if(Number.isSafeInteger(row.size))line.append(' · '+((row.size??0)/1048576).toFixed(2)+' MiB');
        if(!row.removing)action(line,t('Restore as copy','Ripristina copia','恢复为副本'),async()=>{
          const {obj}=await readVersion(job,row.id);
          assertCurrent(job)
          await restore(obj);
          body.closest('.view-tool')?.dispatchEvent(new Event('ws:refresh'));
          return t('Copy saved','Copia salvata','已保存副本');
        });
        action(line,row.removing?t('Retry deletion','Riprova eliminazione','重试删除'):
          t('Delete shared version','Elimina versione condivisa','删除共享版本'),async()=>{
            await removeVersions(job,[row]);return refresh();
          });
        rows.append(line);
      }
      return count;
    }
    let lastList='';
    const space=document.createElement('small'),toggle=document.createElement('input'),label=document.createElement('label');
    toggle.type='checkbox';toggle.checked=historyEnabled();
    label.append(toggle,t('Share versions in cloud','Condividi versioni sul cloud','在云端共享版本'));
    toggle.onchange=async e=>{
      e.stopPropagation();
      const on=toggle.checked;
      WS.set('sync-history-'+WS.id,on);
      if(!on){
        job.historyError='';job.historyRetry=0;job.scan=false;
        historyNotice(job);
      }
      if(env.configure&&job.history){
        try{
          await env.configure({policy:job.policy||'manual',history:on?(job.history==='all'?'all':'manual'):'local'});
        }catch{
          toggle.checked=historyEnabled();
          return;
        }
      }
      if(on)void drain(job);
    };
    host.append(head,label,status,space);
    const reload=action(host,t('Refresh list','Aggiorna elenco','刷新列表'),refresh);
    host.ontoggle=()=>{if(host.open)reload.click();};
    host.addEventListener('versions',()=>{
      toggle.checked=historyEnabled();
      head.textContent=t('Shared versions','Versioni condivise','跨设备版本')+(job.historyError?' · '+job.historyError:'');
      if(!rows.contains(document.activeElement)&&host.open&&!document.hidden)reload.click();
    });
    if(job.historyError)head.append(' · '+job.historyError);
    if(history.length){
      host.append(select);
      action(host,t('Share selected version','Condividi versione scelta','共享所选版本'),async()=>{
        const v=history[Number(select.value)];
        if(!(await confirmAction(t,t('Upload this snapshot as a separate file?','Caricare questa versione come file separato?','将此版本作为独立文件上传？'))))return;
        await publishVersion(job,v,newVersionId());
        return refresh();
      });
    }
    host.append(rows);body.prepend(host);
  }
  return {queueVersion,remoteHistory,drain,historyNotice}
}
