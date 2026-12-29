import {beforeHistoryChange,mirrorHistory,clearMirrors} from './history-mirror'
import {retainVersions,pendingVersion,MAX_UNPINNED_VERSIONS} from './history-policy'
import {confirmAction} from './dialog-motion'
import {draftData} from './draft-port'
import {decodeBase64,encodeBase64 as base64} from './backup-file'
import {deleteDraftFromIdb,flushIdbDrafts,hydrateDraftsFromIdb,isIdbSentinel} from './idb-drafts'
import {checkSyncGraph} from './sync-graph'
import {transactHistory,type DatabaseCapture} from './history-transaction'
import {owner,type Space} from './workspace-state'
type HistoryRow={revisionId?:string,at?:number,author?:string,manual?:boolean,label?:string,recovery?:boolean,pinned?:boolean,milestone?:string,unconfirmed?:boolean,outgoing?:{uid:string,id:string},obj?:{name?:string,data?:Record<string,unknown>,database?:string|{value:string}}}
type Disk={db:IDBDatabase,readonly failed?:boolean,readonly needsFlush?:boolean,flush:(keys?:string[])=>Promise<void>}
type Translate=(en:string,it:string,zh:string)=>string
type Project={tags?:string,description?:string,folder?:string,branch?:{parent:string,revisionId:string},name:string,id:string,workspaceId?:string,temporary?:boolean,deleted?:boolean,deletedAt?:number}
type Archive={name?:string,data:Record<string,{model?:{entities?:{name:string}[]}}>,database?:string,format:string}
type RestoreHooks={manual:boolean,busy:()=>boolean,flush:()=>void,failed:()=>boolean,replacing:(value:boolean)=>void,complete:()=>void,
  retryNative:(write:()=>Promise<void>,before:unknown,after:Archive)=>Promise<void>}
type Services={key:string,author:()=>string,meta:(value:{updated:number,preview?:string[],name?:string,migration?:string,workspaceId?:string,temporary?:boolean},id:string)=>void,disk?:Disk,storage:Storage,rawStorage?:Storage,id:string,original:(kind:string)=>string,kinds:string[],
  list:()=>Project[],spaces:()=>Space[],current:()=>{name:string},data:()=>Record<string,unknown>,t:Translate}
// Old readers can attach version-specific metadata to database wrappers.
// The public API still exposes a base64 string, but a read-modify-write
// transaction must not discard those fields on unaffected rows.
const legacyDatabases=new WeakMap<HistoryRow,{value:string}>()
function compactHistory(rows:HistoryRow[]){
  const pool=new Map<string,{value:string}>()
  return rows.map(row=>{
    const db=row?.obj?.database
    const wrapper=legacyDatabases.get(row)
    if(wrapper&&wrapper.value===db)return {...row,obj:{...row.obj,database:wrapper}}
    if(!db||typeof db!=='string')return row
    if(!pool.has(db))pool.set(db,{value:db})
    return {...row,obj:{...row.obj,database:pool.get(db)}}
  })
}
function expandHistory(rows:HistoryRow[]){
  if(!Array.isArray(rows))return rows
  for(const row of rows){
    const value=row?.obj?.database
    if(row?.obj&&value&&typeof value==='object'&&typeof value.value==='string'){
      if(Object.keys(value).length>1)legacyDatabases.set(row,value)
      row.obj.database=value.value
    }
  }
  return rows
}
function publicHistory(rows:HistoryRow[]){
  return Array.isArray(rows)?rows.map(({outgoing,unconfirmed,...entry})=>entry):rows
}
function retain(history:HistoryRow[]){
  const next=retainVersions(history)
  history.splice(0,history.length,...next)
  return history
}
function services({key,author,meta,disk,storage,rawStorage,id,original,kinds,list,spaces,current,data,t}:Services){
  // Web runtime only: hydrate oversized IndexedDB drafts into the synchronous cache
  // on boot using the RAW localStorage (never the draftPort proxy!).
  const idbHydration=!disk?hydrateDraftsFromIdb(rawStorage??storage).catch(()=>0):Promise.resolve(0)
  let connection:Promise<IDBDatabase>|undefined
  function db(){
    if(!connection){
      const opening=new Promise<IDBDatabase>((resolve,reject)=>{
        const req=indexedDB.open('deepDB-studio',1)
        req.onupgradeneeded=()=>req.result.createObjectStore('files')
        req.onerror=()=>reject(req.error)
        req.onsuccess=()=>{
          const d=req.result
          d.onversionchange=()=>{d.close();connection=undefined}
          d.onclose=()=>{if(connection===opening)connection=undefined}
          resolve(d)
        }
      })
      connection=opening
      opening.catch(()=>{if(connection===opening)connection=undefined})
    }
    return connection
  }
  // Open the existing history connection alongside draft hydration. No
  // transaction, project read or checkpoint happens until the caller asks.
  // A denied or closed connection is discarded by db() and retried on use.
  if(!disk)void db().catch(()=>{})
  async function historyTx<T>(pid:string,change:(rows:HistoryRow[])=>{result?:T,write?:boolean},capture?:DatabaseCapture,saving=false){
    const d=disk?.db||await db()
    const result=await transactHistory<T,HistoryRow>(d,pid,stored=>{
      const rows=expandHistory(stored)
      const update=change(rows)
      return {result:update.result,next:update.write?compactHistory(rows):undefined}
    },capture,!disk,saving)
    if(result.write&&disk)await disk.flush([pid+'/history'])
    return result.result
  }
  async function checkpoint(row:HistoryRow,automatic:boolean,interval:number,content:(value:unknown)=>string,capture?:DatabaseCapture){
    // A previous IndexedDB checkpoint may be visible in the private cache
    // even though its SQLite transaction failed. Retry before de-duplicating.
    if(disk?.failed)await disk.flush()
    return historyTx<number>(id,rows=>{
      const prev=rows[0],obj=row.obj!
      if(prev&&(automatic||row.manual&&prev.manual&&row.label===prev.label&&row.outgoing?.uid===prev.outgoing?.uid)){
        const old=prev.obj
        if(old?.data&&old.name===obj.name&&(old.database||'')===obj.database&&
          kinds.every(k=>content(old.data![k])===content(obj.data![k])))return {result:-1}
        const wait=interval-(Date.now()-(prev.at||0))
        if(automatic&&wait>0&&wait<=interval)return {result:wait}
      }
      row.at=Date.now()
      row.revisionId=crypto.randomUUID?.()??[row.at,Math.random()].join('-')
      rows.unshift(row)
      if(retain(rows)[0]!==row)return {result:-1}
      return {write:true,result:0}
    },capture,true)
  }
  // Revision IDs survive reordering. Legacy archives must match exactly
  // once, including the snapshot, before a destructive operation is allowed.
  function locate(rows:HistoryRow[],expected:HistoryRow){
    const hits=rows.filter(row=>expected.revisionId?row.revisionId===expected.revisionId:
      !row.revisionId&&JSON.stringify(publicHistory([row])[0])===JSON.stringify(expected))
    if(hits.length!==1)throw Error('History changed')
    return hits[0]
  }
  function protectBranchBase(pid:string,row?:HistoryRow){
    if(list().some(p=>p.branch?.parent===pid&&(!row||p.branch.revisionId===row.revisionId)))
      throw Error(t('A branch still needs this milestone.','Un ramo richiede ancora questa milestone.','仍有分支依赖此里程碑。'))
  }
  function branchBase(pid:string,expected:HistoryRow){
    return historyTx(pid,rows=>{
      const row=locate(rows,expected)
      if(!row.obj?.data||!!row.pinned!==!!expected.pinned||
         JSON.stringify(row.obj)!==JSON.stringify(expected.obj))throw Error(t(
           'Version changed. Review again.','Versione modificata. Ricontrolla.','版本已变化，请重新核对。'))
      const write=!row.pinned||!row.revisionId
      row.pinned=true
      row.revisionId??=crypto.randomUUID?.()??[row.at,Math.random()].join('-')
      if(write)retain(rows)
      return {write,result:row.revisionId}
    })
  }
  function pinHistory(pid:string,updates:(HistoryRow & {previous?:HistoryRow})[]){
    return historyTx(pid,rows=>{
      for(const u of updates){
        const row=locate(rows,u.previous??u)
        if(u.previous&&(!!u.previous.pinned!==!!row.pinned||u.previous.milestone!==row.milestone))throw Error('History changed')
        if(u.pinned){
          row.pinned=true
          const tag=u.milestone?.trim().slice(0,120)
          if(tag)row.milestone=tag
          else delete row.milestone
        }else{
          protectBranchBase(pid,row)
          if(row.pinned&&rows.filter(r=>!r.pinned).length>=MAX_UNPINNED_VERSIONS)throw Error('History is full')
          delete row.pinned
          delete row.milestone
        }
      }
      retain(rows)
      return {write:!!updates.length}
    })
  }
  function cleanLocal(pid:string,selected:HistoryRow[]){
    return historyTx(pid,rows=>{
      let count=0
      for(const expected of selected){
        const row=locate(rows,expected)
        if(pendingVersion(row)||!!row.pinned!==!!expected.pinned||!!row.recovery!==!!expected.recovery)continue
        protectBranchBase(pid,row)
        rows.splice(rows.indexOf(row),1)
        count++
      }
      return {write:!!count,result:count}
    })
  }
  async function file(k:string,value?:unknown){
    const history=k.endsWith('/history'),write=value!==undefined
    if(history&&Array.isArray(value))value=compactHistory(publicHistory(value))
    const native=disk&&(history||k.endsWith('/db'))
    const d=native?disk.db:await db()
    const result=await new Promise<unknown>((ok,no)=>{
      const tx=d.transaction('files',write?'readwrite':'readonly'),store=tx.objectStore('files')
      if(write&&!disk&&(history||k.endsWith('/db'))){
        const project=k.slice(0,k.lastIndexOf('/'))
        const compare=beforeHistoryChange(store,project)
        const bytes=history?store.get(project+'/db'):undefined
        const prior=store.get(project+'/history')
        prior.onsuccess=()=>{
          try{
            compare(prior.result)
            const dbBytes=history?bytes?.result:value
            const data=projectDrafts(project)
            const name=list().find(p=>p.id===project)?.name
            mirrorHistory(store,project,history?(value??[]):(prior.result??[]),{
              name,data,database:dbBytes?base64(new Uint8Array(dbBytes as ArrayBuffer)):''
            })
          }catch{tx.abort()}
        }
      }
      const q=!write?store.get(k):value===null?store.delete(k):store.put(value,k)
      tx.oncomplete=()=>ok(q.result)
      tx.onabort=()=>no(tx.error)
    })
    if(native&&write)await disk.flush([k])
    if(!history||write)return result
    const rows=expandHistory(result as HistoryRow[])
    const visible=publicHistory(rows)
    // Let local cleanup count pending rows without exporting device IDs.
    if(Array.isArray(visible))visible.forEach((v,i)=>{
      if(pendingVersion(rows[i]))Object.defineProperty(v,'unconfirmed',{value:true,enumerable:false})
    })
    return visible
  }
  async function snapshot(pid:string,includeHistory:boolean){
    const [bytes,history]=await Promise.all([file(pid+'/db'),includeHistory?file(pid+'/history'):undefined])
    return {database:bytes?base64(bytes as Uint8Array):'',...(includeHistory?{history:history||[]}:{})}
  }
  async function pack({includeHistory=true}={}){
    const saved=await snapshot(id,includeHistory)
    return {format:'deepDB/2',name:current().name,created:new Date().toISOString(),data:data(),...saved}
  }
  function projectDrafts(pid:string){
    const content:Record<string,unknown>={}
    for(const k of kinds){
      const value=draftData(storage.getItem(original(k)+(pid==='local'?'':':'+pid)),t)
      if(value!==null)content[k]=value
    }
    return content
  }
  async function readProject(pid:string,includeHistory=true){
    if(pid===id)return pack({includeHistory})
    const content=projectDrafts(pid)
    return {format:'deepDB/2',name:list().find(p=>p.id===pid)?.name,data:content,...await snapshot(pid,includeHistory)}
  }
  function check(o:unknown,depth=0){
    if(depth>100)throw Error(t('Project nesting is too deep.','Troppi livelli nel progetto.','项目嵌套过深。'))
    if(!o||typeof o!=='object')return
    for(const [k,v] of Object.entries(o)){
      if(['__proto__','prototype','constructor'].includes(k))throw Error(t('Invalid project field.','Campo del progetto non valido.','项目字段无效。'))
      if(/^(id|\w+Id)$/.test(k)&&v&&(!/^[\w.:-]{1,160}$/.test(v)||v in Object.prototype))
        throw Error(t('Invalid element ID.','ID elemento non valido.','元素标识无效。'))
      check(v,depth+1)
    }
  }
  async function replaceVersion(pid:string, obj:Archive, expected:Archive|undefined, valid:()=>boolean, hooks:RestoreHooks) {
    if (hooks.busy()) throw Error(t('Leave the room before restoring.', 'Esci dalla stanza prima del ripristino.', '恢复前请先退出协作。'));
    if (!list().some(p => p.id === pid && !p.deleted) || obj?.format !== 'deepDB/2' ||
        !obj.data || Array.isArray(obj.data) || typeof obj.data !== 'object' ||
        Object.entries(obj.data).some(([k,v]) => !kinds.includes(k) || !v || typeof v !== 'object'))
      throw Error(t('Invalid version','Versione non valida','无效版本'));
    check(obj);
    if(expected&&!hooks.manual)checkSyncGraph(obj.data.er)
    hooks.flush();
    if (hooks.failed()) throw Error(t('Draft write failed','Bozza non salvata','草稿写入失败'));
    const bytes = obj.database ? decodeBase64(obj.database) : null;
    const d = disk?.db||await db();
    const prefix = pid === 'local' ? '' : ':' + pid;
    const keys = kinds.map(k => original(k) + prefix);
    const at = Date.now();
    const next = kinds.map(k => obj.data[k] ? JSON.stringify({kind:k,data:obj.data[k],savedAt:at}) : null);
    let previousProject:unknown
    const put = (k:string,v:string|null) => v == null ? storage.removeItem(k) : storage.setItem(k,v);
    await new Promise<void>((resolve,reject) => {
      const tx = d.transaction('files','readwrite'), store = tx.objectStore('files');
      const compare=disk?undefined:beforeHistoryChange(store,pid)
      const history = store.get(pid + '/history'), database = store.get(pid + '/db');
      const writes:[string,string|null,string|null][] = [];
      let error:unknown;
      database.onsuccess = () => {
        try {
          const old = keys.map(k => storage.getItem(k));
          const data:Record<string,unknown> = {};
          old.forEach((v,i) => { if (v!==null) data[kinds[i]] = draftData(v,t); });
          const project = list().find(p => p.id === pid && !p.deleted);
          if(!project || hooks.busy())throw Error('Project unavailable')
          const before = {format:'deepDB/2', name:project.name, data, created:new Date().toISOString(),
            database:database.result ? base64(database.result) : ''};
          previousProject=before
          if(expected && (!valid() || hooks.busy() || hooks.failed() ||
            (expected.name!==undefined&&expected.name!==before.name)||before.database!==expected.database || JSON.stringify(data)!==JSON.stringify(expected.data)))
            throw Object.assign(Error('Draft changed'),{status:412});
          // Never let an old editor's pagehide handler re-save its stale model.
          if(pid===id && expected && !['projects','home'].includes(document.body.dataset.route||'')) hooks.replacing(true);
          const rollback = {revisionId:crypto.randomUUID?.()??[at,Math.random()].join("-"),at, manual:false, recovery:true, label:t('Before restore','Prima del ripristino','恢复前'),
            author:author(), obj:before};
          compare?.(history.result)
          const updated=compactHistory(retain([rollback,...expandHistory(history.result || [])]))
          store.put(updated,pid+'/history')
          if(!disk)mirrorHistory(store,pid,updated,{name:obj.name,data:obj.data,database:obj.database})
          if (bytes) store.put(bytes,pid + '/db'); else store.delete(pid + '/db');
          keys.forEach((k,i) => {
            if (old[i] === next[i]) return;
            put(k,next[i]);
            writes.push([k,old[i],next[i]]);
          });
          const previous = storage.getItem(key+'projects');
          meta({updated:at,...(expected&&!hooks.manual&&typeof obj.name==='string'&&obj.name.trim()?{name:obj.name.trim()}:{}), preview:obj.data.er?.model?.entities?.slice(0,8).map(e => e.name) || []},pid);
          writes.push([key+'projects',previous,storage.getItem(key+'projects')]);
        } catch(e) { error=e; tx.abort(); }
      };
      tx.onabort = () => {
        hooks.replacing(false);
        try {
          for (const [k,v,written] of writes.reverse()) if (storage.getItem(k) === written) put(k,v);
        } finally { reject(error || tx.error); }
      };
      tx.oncomplete = ()=>resolve();
    });
    if(disk){
      // IndexedDB is already committed. Repeating the restore would create a
      // second rollback point. Retry only the atomic native mirror write.
      const persist=()=>disk.flush([pid+'/db',pid+'/history'])
      try{await persist()}catch{await hooks.retryNative(persist,previousProject,obj)}
    }
    if(!disk){
      await flushIdbDrafts()
      if(keys.some((k,i)=>storage.getItem(k)!==next[i]))throw Error('Draft changed during restore')
    }
    if(pid===id)hooks.complete()
  }
  async function purge(pid:string){
    protectBranchBase(pid)
    const expired=()=>list().some(p=>p.id===pid&&p.deleted&&p.deletedAt&&Date.now()-p.deletedAt>=30*86400000)
    if(pid===id||!expired())throw Error('Protected project')
    const d=disk?.db||await db()
    const files=['db','history','dav-v2','private-base'].map(name=>pid+'/'+name)
    await new Promise<void>((ok,no)=>{
      const tx=d.transaction('files','readwrite')
      const writes:[string,string|null,string|null][]=[]
      function write(k:string,v:string|null){
        const previous=storage.getItem(k)
        if(v===null)storage.removeItem(k)
        else storage.setItem(k,v)
        writes.push([k,previous,v])
      }
      let error:unknown
      tx.oncomplete=()=>ok()
      tx.onabort=()=>{
        try{
          for(const [k,v,after] of writes.reverse()){
            if(storage.getItem(k)!==after)continue
            if(v===null)storage.removeItem(k)
            else storage.setItem(k,v)
          }
        }finally{no(error||tx.error||Error('Project changed'))}
      }
      try{
        if(!expired())return tx.abort()
        for(const path of files)tx.objectStore('files').delete(path)
        if(!disk)clearMirrors(tx.objectStore('files'),pid)
        if(!disk)tx.objectStore('files').delete(IDBKeyRange.bound(pid+'/unsaved/',pid+'/unsaved/\uffff'))
        write(key+'projects',JSON.stringify(list().filter(p=>p.id!==pid)))
        for(const kind of kinds){
          const draftKey=original(kind)+(pid==='local'?'':':'+pid)
          write(draftKey,null)
          if(!disk)void deleteDraftFromIdb(draftKey)
        }
        write(key+'dav-active-'+pid,null)
      }catch(e){error=e;tx.abort()}
    })
    if(disk){
      await disk.flush(files.slice(0,2))
      await Promise.all(files.slice(2).map(k=>file(k,null)))
      const recoveryDB=await db()
      await new Promise<void>((ok,no)=>{
        const tx=recoveryDB.transaction('files','readwrite')
        tx.oncomplete=()=>ok()
        tx.onabort=()=>no(tx.error)
        tx.objectStore('files').delete(IDBKeyRange.bound(pid+'/unsaved/',pid+'/unsaved/\uffff'))
      })
    }
    window.dispatchEvent(new CustomEvent('nkdb:purged',{detail:pid}))
  }
  type Draft={model?:unknown,tables?:unknown}
  function controller({leave,flush,uid,hasTabs,set,tabs,toast,stored,baseline}:{
    leave:()=>Promise<boolean>,flush:()=>void,uid:(type:string)=>string,
    hasTabs:()=>boolean,set:(key:string,data:unknown)=>void,tabs:()=>Project[],toast:(msg:string,kind:string)=>void,
    stored:(k:string)=>string|null,baseline:Map<string,string|null>}){
    const forks=new Map<string,{id:string,content:string,raw:string}>()
    async function canLeave() {
      if (
        document.querySelector('[data-act=live][data-host]') &&
        !await confirmAction(t,t('Leave collaboration?', 'Uscire dalla collaborazione?', '离开协作房间？'))
      )
        return;
      flush();
      return leave()
    }
    async function open(pid:string, route = 'er') {
      if(await canLeave())await navigate(pid,route)
    }
    async function navigate(pid:string,route:string){
      if(!list().some(p=>p.id===pid&&!p.deleted))throw Error(t('Project unavailable','Progetto non disponibile','项目不可用'))
      sessionStorage.setItem(key + 'project', pid);
      set('current', pid);
      if(hasTabs())set('tabs',[...new Set([...tabs().map(p=>p.id),pid])].slice(-12));
      if(disk)await disk.flush();
      else await flushIdbDrafts();
      const u = new URL(location.href);
      u.searchParams.set('project', pid);
      u.hash = '/tools/' + route;
      if (u.href === location.href) location.reload();
      else location.replace(u.href);
    }
    async function create(name:string,obj:Partial<Archive>&{history?:HistoryRow[]}={},route:string|false|null='er',migration?:string,opts:{workspaceId?:string,temporary?:boolean,valid?:()=>boolean,recoveryDrafts?:Map<string,unknown>,recoveryMetadata?:Pick<Project,'tags'|'description'|'folder'>,verifyRecovery?:(pid:string)=>Promise<void>}={}) {
      if (!name?.trim()) return;
      // Copy callers hold the catalogue lock across read and create. Legacy
      // windows can still edit the source or retire the destination in flight.
      const {valid,temporary,workspaceId:explicit}=opts
      const changed=()=>Error(t('Workspace changed. Refresh and retry.','Workspace modificato. Aggiorna e riprova.','工作区已改变，请刷新后重试。'))
      const destination=(projects?:Project[])=>{
        if(explicit!==undefined)return explicit
        const active=(projects??list()).find(p=>p.id===id)
        if(!active||active.deleted)throw changed()
        return owner(active)
      }
      const workspaceId=destination()
      const review=()=>{
        const space=spaces().find(s=>s.id===workspaceId)
        if(!space||space.deleted||space.archived||valid&&!valid())throw changed()
        return JSON.stringify(space)
      }
      const expected=review()
      check(obj);
      // A cancelled switch must not leave an empty draft in the destination.
      const firstOpen=!!route&&temporary
      if(firstOpen&&!await canLeave())return
      const pid=uid('project'),at=Date.now()
      const verify=(recheck=true)=>{
        const projects=list()
        if(recheck&&(destination(projects)!==workspaceId||review()!==expected))throw changed()
        if(projects.some(p=>p.id===pid))throw Error('Project ID already exists')
      }
      verify(!!firstOpen)
      const drafts=new Map<string,string>(),attachments=new Map<string,unknown>()
      // Only local recovery copies carry their unsaved drafts. Publish them
      // in the attachment transaction, with the same rollback as history.
      if(opts.recoveryDrafts)for(const [path,value] of opts.recoveryDrafts){
        if(disk||!/^unsaved\/[\w.-]+\/[\w.-]+(?:\/@base)?$/.test(path))throw Error('Invalid recovery draft path')
        attachments.set(pid+'/'+path,value)
      }
      for(const kind of kinds)if(obj.data?.[kind]){
        drafts.set(original(kind)+':'+pid,JSON.stringify({kind,data:obj.data[kind],savedAt:at}))
      }
      if(obj.database)attachments.set(pid+'/db',decodeBase64(obj.database))
      if(Array.isArray(obj.history)){
        let pinnedCount=0,unpinnedCount=0
        for(const h of obj.history){if(h?.pinned)pinnedCount++; else unpinnedCount++}
        if(obj.history.length>80||pinnedCount>50||unpinnedCount>30)throw Error('Too many history entries')
        attachments.set(pid+'/history',compactHistory(publicHistory(obj.history)))
      }
      // Do not publish a partial project or a migration ID before its files
      // have been staged. All native records share one SQLite transaction.
      const publish=async()=>{
        if(attachments.size)verify()
        const written:string[]=[]
        try{
          for(const [target,value] of drafts){
            if(storage.getItem(target)!==null)throw Error('Draft already exists')
            storage.setItem(target,value)
            written.push(target)
          }
          if(!disk)await flushIdbDrafts()
          // Read the staged copy back before any catalogue entry is visible.
          // Failure follows both existing draft and attachment rollback paths.
          if(opts.verifyRecovery)await opts.verifyRecovery(pid)
          if(written.some(target=>storage.getItem(target)!==drafts.get(target)))throw Error('Project changed during import')
          verify()
          meta({...opts.recoveryMetadata,name:name.trim(),updated:at,workspaceId,temporary,...(migration?{migration}:{}),
            preview:obj.data?.er?.model?.entities?.slice(0,8).map(e=>e.name)},pid)
        }catch(error){
          const failures:unknown[]=[]
          for(const target of written){
            try{if(storage.getItem(target)===drafts.get(target))storage.removeItem(target)}
            catch(failure){failures.push(failure)}
          }
          if(!disk&&written.length)try{await flushIdbDrafts()}catch(failure){failures.push(failure)}
          if(failures.length)throw new AggregateError(failures,'Draft rollback incomplete',{cause:error})
          throw error
        }
      }
      const protectCurrent=!disk&&(!!obj.database||!!obj.data&&Object.keys(obj.data).length>0)
      if(attachments.size||protectCurrent){
        const d=disk?.db||await db()
        await new Promise<void>((ok,no)=>{
          const tx=d.transaction('files','readwrite'),store=tx.objectStore('files')
          tx.onabort=()=>no(tx.error||Error('Project import failed'))
          tx.oncomplete=()=>ok()
          try{
            for(const [path,value] of attachments)store.add(value,path)
            if(!disk&&(protectCurrent||attachments.has(pid+'/history')))mirrorHistory(store,pid,
              attachments.get(pid+'/history')??[],{name,data:obj.data??{},database:obj.database})
          }
          catch(error){tx.abort();no(error)}
        })
        try{await publish()}catch(error){
          // All keys were newly inserted by the successful add-only transaction.
          try{
            await new Promise<void>((ok,no)=>{
              const tx=d.transaction('files','readwrite'),store=tx.objectStore('files')
              tx.oncomplete=()=>ok()
              tx.onabort=()=>no(tx.error||Error('Attachment cleanup aborted'))
              try{for(const path of attachments.keys())store.delete(path);if(!disk)clearMirrors(store,pid)}
              catch(failure){tx.abort();no(failure)}
            })
          }catch(failure){
            throw new AggregateError([failure],'Attachment rollback incomplete',{cause:error})
          }
          throw error
        }
      }else await publish()
      if(disk)await disk.flush([...attachments.keys()])
      if (route) await (firstOpen?navigate:open)(pid, route);
      return pid;
    }
    function conflict(k:string,value:Draft|null) {
      const raw = stored(k);
      if (baseline.has(k) && baseline.get(k) === raw) return false;
      const staleIdb = !!isIdbSentinel(raw);
      if (!baseline.has(k)) {
        if (staleIdb) throw Error(t('Unreadable draft','Bozza illeggibile','草稿无法读取'));
        draftData(raw,t);
        baseline.set(k,raw);
        return false;
      }
      const currentData=staleIdb?null:draftData(raw,t)
      const next = JSON.stringify(value);
      if (!staleIdb && next === JSON.stringify(currentData)) { baseline.set(k,raw); return false; }
      // A stale tab that only changed its zoom must not replace a newer model.
      const base = JSON.parse(baseline.get(k)||"null")?.data ?? null;
      if (next === JSON.stringify(base) || (value?.model && k !== 'translater' &&
          JSON.stringify(base?.model) === JSON.stringify(value.model))) return true;
      if (value === null) {
        toast(t('Draft changed in another tab. Reload before deleting.', 'Bozza modificata in un’altra scheda. Ricarica prima di eliminare.', '其他标签页已更改草稿，请刷新后再删除。'),'warn');
        return true;
      }
      const previous = forks.get(k);

      const pid = previous?.id || uid('project');
      const target = original(k) + ':' + pid;
      const prior = storage.getItem(target);
      if (previous?.content===next && previous.raw===prior)return true;
      if (previous && previous.raw !== prior) forks.delete(k);
      const copy = forks.has(k) || !previous ? pid : uid('project');
      const saved = JSON.stringify({kind:k,data:value,savedAt:Date.now()});
      const label = t('Recovered edits','Modifiche recuperate','恢复的编辑');
      storage.setItem(original(k) + ':' + copy,saved);
      try {meta({name:current().name+' · '+label+' ('+k+')',updated:Date.now()},copy)}
      catch(e){
        const target=original(k)+':'+copy
        if(copy===pid&&prior!==null)storage.setItem(target,prior)
        else storage.removeItem(target)
        throw e
      }
      if (!forks.has(k)) toast(t(
        'Another tab changed this draft. Your edits are in Projects under Recovered edits. Reload before continuing.',
        'Un’altra scheda ha modificato la bozza. Trovi le tue modifiche in Progetti, sotto Modifiche recuperate. Ricarica prima di continuare.',
        '其他标签页已修改草稿。本页编辑已在项目中另存为“恢复的编辑”，请刷新后继续。'),'warn');
      // A tab-local pointer lets Projects compare the recovered tool only.
      // No model, account or credential data is copied into session storage.
      try{sessionStorage.setItem('nkdb:recovery-source:'+copy,JSON.stringify([id,k]))}catch{/* optional shortcut */}
      forks.set(k,{id:copy,content:next,raw:saved});
      return true;
    }
    return {open,create,conflict,canLeave,navigate}
  }
  return {controller,projectDrafts,purge,restore:replaceVersion,db,historyTx,branchBase,pinHistory,checkpoint,cleanLocal,file,readProject,pack,base64,compactHistory,expandHistory,publicHistory,retain,check,idbHydration,flushIdbDrafts}
}
export {services as nkProjectServices,type Archive,type Disk,type Project,type HistoryRow}
export {}
