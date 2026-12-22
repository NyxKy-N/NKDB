import {confirmAction} from './dialog-motion'
import {draftData} from './draft-port'
import {checkSyncGraph} from './sync-graph'
type HistoryRow={at?:number,author?:string,manual?:boolean,label?:string,recovery?:boolean,unconfirmed?:boolean,outgoing?:{uid:string,id:string},obj?:{name?:string,data?:Record<string,unknown>,database?:string|{value:string}}}
type Disk={db:IDBDatabase,readonly failed?:boolean,readonly needsFlush?:boolean,flush:(keys?:string[])=>Promise<void>}
type Translate=(en:string,it:string,zh:string)=>string
type Project={name:string,id:string,workspaceId?:string,temporary?:boolean,deleted?:boolean,deletedAt?:number}
type Archive={name?:string,data:Record<string,{model?:{entities?:{name:string}[]}}>,database?:string,format:string}
type RestoreHooks={manual:boolean,busy:()=>boolean,flush:()=>void,failed:()=>boolean,replacing:(value:boolean)=>void,complete:()=>void,
  retryNative:(write:()=>Promise<void>,before:unknown,after:Archive)=>Promise<void>}
type Services={key:string,author:()=>string,meta:(value:{updated:number,preview?:string[],name?:string,migration?:string,workspaceId?:string,temporary?:boolean},id:string)=>void,disk?:Disk,storage:Storage,id:string,original:(kind:string)=>string,kinds:string[],
  list:()=>Project[],current:()=>{name:string},data:()=>Record<string,unknown>,t:Translate}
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
  while(history.length>30){
    let i=history.length-1
    while(i>0&&(history[i].outgoing||history[i].unconfirmed||history[i].recovery||(history[i].manual??history[i].label!=='Auto')))i--
    if(!i&&!history[0].unconfirmed&&!history[0].outgoing&&history[0].manual===false&&!history[0].recovery)return history.slice(1)
    if(!i)i=history.length-1
    while(i>0&&(history[i].outgoing||history[i].unconfirmed))i--
    if(!i){
      if(!history[0].manual&&!history[0].recovery&&!history[0].unconfirmed&&!history[0].outgoing)return history.slice(1)
      throw Error('Pending history is full')
    }
    history.splice(i,1)
  }
  return history
}
function base64(bytes:Uint8Array){
  const parts:string[]=[]
  for(let i=0;i<bytes.length;i+=16000)parts.push(String.fromCharCode(...bytes.slice(i,i+16000)))
  return btoa(parts.join(''))
}
function services({key,author,meta,disk,storage,id,original,kinds,list,current,data,t}:Services){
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
  async function historyTx<T>(pid:string,change:(rows:HistoryRow[])=>{result?:T,write?:boolean}){
    const d=disk?.db||await db(),key=pid+'/history'
    const result=await new Promise<{result?:T,write?:boolean}>((ok,no)=>{
      const tx=d.transaction('files','readwrite'),store=tx.objectStore('files'),req=store.get(key)
      let update:{result?:T,write?:boolean},error:unknown
      req.onsuccess=()=>{
        try{
          const rows=expandHistory(req.result||[])
          update=change(rows)
          if(update.write)store.put(compactHistory(rows),key)
        }catch(e){error=e;tx.abort()}
      }
      tx.oncomplete=()=>ok(update)
      tx.onabort=()=>no(error||tx.error)
    })
    if(result.write&&disk)await disk.flush([key])
    return result.result
  }
  async function checkpoint(row:HistoryRow,automatic:boolean,interval:number,content:(value:unknown)=>string){
    // A previous IndexedDB checkpoint may be visible in the private cache
    // even though its SQLite transaction failed. Retry before de-duplicating.
    if(disk?.failed)await disk.flush()
    return historyTx<number>(id,rows=>{
      const prev=rows[0],obj=row.obj!
      if(prev&&(automatic||row.manual&&prev.manual&&row.label===prev.label&&!row.outgoing&&!prev.outgoing)){
        const old=prev.obj
        if(old?.data&&old.name===obj.name&&(old.database||'')===obj.database&&
          kinds.every(k=>content(old.data![k])===content(obj.data![k])))return {result:-1}
        const wait=interval-(Date.now()-(prev.at||0))
        if(automatic&&wait>0&&wait<=interval)return {result:wait}
      }
      row.at=Date.now()
      rows.unshift(row)
      if(retain(rows)[0]!==row)return {result:-1}
      return {write:true,result:0}
    })
  }
  function cleanLocal(pid:string,selected:HistoryRow[]){
    const keys=new Set(selected.map(v=>JSON.stringify(v)))
    return historyTx(pid,rows=>{
      let count=0
      for(let i=rows.length-1;i>=0;i--){
        if(!rows[i].outgoing&&keys.delete(JSON.stringify(publicHistory([rows[i]])[0]))){rows.splice(i,1);count++}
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
      const q=!write?store.get(k):value===null?store.delete(k):store.put(value,k)
      tx.oncomplete=()=>ok(q.result)
      tx.onabort=()=>no(tx.error)
    })
    if(native&&write)await disk.flush([k])
    return history&&!write?publicHistory(expandHistory(result as HistoryRow[])):result
  }
  async function snapshot(pid:string,includeHistory:boolean){
    const [bytes,history]=await Promise.all([file(pid+'/db'),includeHistory?file(pid+'/history'):undefined])
    return {database:bytes?base64(bytes as Uint8Array):'',...(includeHistory?{history:history||[]}:{})}
  }
  async function pack({includeHistory=true}={}){
    const saved=await snapshot(id,includeHistory)
    return {format:'deepDB/2',name:current().name,created:new Date().toISOString(),data:data(),...saved}
  }
  async function readProject(pid:string,includeHistory=true){
    if(pid===id)return pack({includeHistory})
    const content:Record<string,unknown>={}
    for(const k of kinds){
      const value=draftData(storage.getItem(original(k)+(pid==='local'?'':':'+pid)),t)
      if(value!==null)content[k]=value
    }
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
    const bytes = obj.database ? Uint8Array.from(atob(obj.database), c => c.charCodeAt(0)) : null;
    const d = disk?.db||await db();
    const prefix = pid === 'local' ? '' : ':' + pid;
    const keys = kinds.map(k => original(k) + prefix);
    const at = Date.now();
    const next = kinds.map(k => obj.data[k] ? JSON.stringify({kind:k,data:obj.data[k],savedAt:at}) : null);
    let previousProject:unknown
    const put = (k:string,v:string|null) => v == null ? storage.removeItem(k) : storage.setItem(k,v);
    await new Promise<void>((resolve,reject) => {
      const tx = d.transaction('files','readwrite'), store = tx.objectStore('files');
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
          const rollback = {at, manual:false, recovery:true, label:t('Before restore','Prima del ripristino','恢复前'),
            author:author(), obj:before};
          store.put(compactHistory(retain([rollback,...expandHistory(history.result || [])])),pid + '/history');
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
    if(pid===id)hooks.complete()
  }
  async function purge(pid:string){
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
        if(!disk)tx.objectStore('files').delete(IDBKeyRange.bound(pid+'/unsaved/',pid+'/unsaved/\uffff'))
        write(key+'projects',JSON.stringify(list().filter(p=>p.id!==pid)))
        for(const kind of kinds)write(original(kind)+(pid==='local'?'':':'+pid),null)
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
      const u = new URL(location.href);
      u.searchParams.set('project', pid);
      u.hash = '/tools/' + route;
      if (u.href === location.href) location.reload();
      else location.replace(u.href);
    }
    async function create(name:string,obj:Partial<Archive>&{history?:HistoryRow[]}={},route:string|false|null='er',migration?:string,opts:{workspaceId?:string,temporary?:boolean}={}) {
      if (!name?.trim()) return;
      check(obj);
      // A cancelled switch must not leave an empty draft in the destination.
      const firstOpen=!!route&&opts.temporary
      if(firstOpen&&!await canLeave())return
      const pid=uid('project'),at=Date.now()
      const drafts=new Map<string,string>(),attachments=new Map<string,unknown>()
      for(const kind of kinds)if(obj.data?.[kind]){
        drafts.set(original(kind)+':'+pid,JSON.stringify({kind,data:obj.data[kind],savedAt:at}))
      }
      if(obj.database)attachments.set(pid+'/db',Uint8Array.from(atob(obj.database),c=>c.charCodeAt(0)))
      if(Array.isArray(obj.history)){
        if(obj.history.length>30)throw Error('Too many history entries')
        attachments.set(pid+'/history',compactHistory(publicHistory(obj.history)))
      }
      // Do not publish a partial project or a migration ID before its files
      // have been staged. All native records share one SQLite transaction.
      const publish=()=>{
        if(list().some(p=>p.id===pid))throw Error('Project ID already exists')
        const written:string[]=[]
        try{
          for(const [target,value] of drafts){
            if(storage.getItem(target)!==null)throw Error('Draft already exists')
            storage.setItem(target,value)
            written.push(target)
          }
          meta({name:name.trim(),updated:at,...opts,...(migration?{migration}:{}),
            preview:obj.data?.er?.model?.entities?.slice(0,8).map(e=>e.name)},pid)
        }catch(error){
          for(const target of written)if(storage.getItem(target)===drafts.get(target))storage.removeItem(target)
          throw error
        }
      }
      if(attachments.size){
        const d=disk?.db||await db()
        await new Promise<void>((ok,no)=>{
          const tx=d.transaction('files','readwrite'),store=tx.objectStore('files')
          tx.onabort=()=>no(tx.error||Error('Project import failed'))
          tx.oncomplete=()=>ok()
          try{for(const [path,value] of attachments)store.add(value,path)}
          catch(error){tx.abort();no(error)}
        })
        try{publish()}catch(error){
          // All keys were newly inserted by the successful add-only transaction.
          const tx=d.transaction('files','readwrite'),store=tx.objectStore('files')
          for(const path of attachments.keys())store.delete(path)
          await new Promise<void>((ok,no)=>{tx.oncomplete=()=>ok();tx.onabort=()=>no(tx.error)})
          throw error
        }
      }else publish()
      if(disk)await disk.flush([...attachments.keys()])
      if (route) await (firstOpen?navigate:open)(pid, route);
      return pid;
    }
    function conflict(k:string,value:Draft|null) {
      const raw = stored(k);
      if (baseline.has(k) && baseline.get(k) === raw) return false;
      const currentData=draftData(raw,t)
      if (!baseline.has(k)) { baseline.set(k,raw); return false; }
      const next = JSON.stringify(value);
      if (next === JSON.stringify(currentData)) { baseline.set(k,raw); return false; }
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
      forks.set(k,{id:copy,content:next,raw:saved});
      return true;
    }
    return {open,create,conflict,canLeave,navigate}
  }
  return {controller,purge,restore:replaceVersion,db,historyTx,checkpoint,cleanLocal,file,readProject,pack,base64,compactHistory,expandHistory,publicHistory,retain,check}
}
export {services as nkProjectServices,type Archive,type Disk,type Project}
export {}
