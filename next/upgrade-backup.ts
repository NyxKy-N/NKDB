import {namedArchive,protectLibrary,readLibrary} from './library-mirror'
import {invoke} from '@tauri-apps/api/core'
import {decodeRows} from './history-decode'
import {listMirrors,readMirror,type ProtectedHistory} from './history-mirror'
import {checksum,draftData} from './draft-port'
import {isIdbSentinel} from './idb-drafts'
import {lockedCatalogue} from './workspace-state'
import type {Archive,HistoryRow,Project} from './project-services'

type Summary={at:number,projects:{id:string,name:string}[]}
type Payload={
  project:Project,drafts:Record<string,string>,database:string,history:HistoryRow[],
  recovery:[string,unknown][]
}
type Stored={payload:Payload,check:string}
type Source={
  storage:Storage,kinds:string[],list:()=>Project[],original:(kind:string)=>string,
  db:()=>Promise<IDBDatabase>,base64:(bytes:Uint8Array)=>string,
  t:(en:string,it:string,zh:string)=>string,
  publicHistory:(rows:HistoryRow[])=>HistoryRow[],expandHistory:(rows:HistoryRow[])=>HistoryRow[]
}
type Copy=Archive&{history:HistoryRow[],name:string,metadata?:Pick<Project,'tags'|'description'|'folder'>}
function copyMetadata(project:Project){
  return {tags:typeof project.tags==='string'?project.tags:undefined,
    description:typeof project.description==='string'?project.description:undefined,
    folder:typeof project.folder==='string'?project.folder:undefined}
}
type Restore={
  create:(name:string,archive:Copy,recovery:Map<string,unknown>,verify:(id:string)=>Promise<void>)=>Promise<string|undefined>,
  readProject:(id:string)=>Promise<{data:Record<string,unknown>,database:string,history?:unknown}>
}

async function recoverCopy({create,readProject}:Restore,id:string,archive:Copy,history:HistoryRow[],recovery:Map<string,unknown>,suffix:string){
  const verify=async(pid:string)=>{
    if(pid===id)throw Error('Recovery ID collision')
    const restored=await readProject(pid)
    const versions=restored.history
    if(restored.database!==archive.database||Object.keys(restored.data).length!==Object.keys(archive.data).length||
       Object.keys(archive.data).some(k=>JSON.stringify(restored.data[k])!==JSON.stringify(archive.data[k]))||
       !Array.isArray(versions)||versions.length!==archive.history.length||
       versions.some((r,i)=>JSON.stringify(r)!==JSON.stringify(archive.history[i])))throw Error('Recovery copy verification failed')
  }
  const copy=await create(archive.name+' · '+suffix,{...archive,history},recovery,verify)
  if(!copy)throw Error('No recovery copy created')
  return copy
}

// Keep the old editor's changes in place. Restoring a saved 5.x timeline
// always creates a new local project, even in a linked workspace.
export function rollbackHistory(source:Pick<Source,'storage'|'db'|'list'|'publicHistory'|'expandHistory'|'t'>&{projectDrafts:(pid:string)=>Record<string,unknown>},native:boolean,restore:Restore){
  const {t}=source
  const list=async(unavailable?:(id:string)=>void)=>{
    const entries=native?await invoke<ProtectedHistory[]>('workspace_history_backups')
      :await listMirrors(await source.db(),source.list(),source.projectDrafts,unavailable)
    if(!native){
      try{entries.push(...await protectLibrary(await source.db(),source.storage,undefined,true))}
      catch(error){if(!unavailable)throw error;unavailable(t('Model library','Libreria modelli','模型库'))}
    }
    return entries.sort((a,b)=>b.at-a.at)
  }
  async function unpack(id:string){
    const loadNative=async()=>{
      const saved=JSON.parse(await invoke<string>('workspace_history_backup',{id}))
      const raw=saved.current
      const current=raw?{name:raw.name||saved.project?.name,data:Object.fromEntries(
        Object.entries(raw.drafts).map(([key,v])=>[key,draftData(String(v),t)])),database:String(raw.database??'')}:undefined
      return {rows:decodeRows(saved),current,project:saved.project}
    }
    const result=native?await loadNative():namedArchive(id)?await readLibrary(await source.db(),id):await readMirror(await source.db(),id)
    const {rows,current}=result
    const project='project' in result?result.project:undefined
    const history=source.publicHistory(rows)
    const expanded=source.expandHistory(history.map(entry=>entry.obj?{...entry,obj:{...entry.obj}}:entry))
    const last=current??expanded[0]?.obj
    const database=typeof last?.database==='object'?last.database?.value:last?.database
    if(!last?.data||typeof last.data!=='object'||Array.isArray(last.data)||
      database!=null&&typeof database!=='string')throw Error('Unreadable rollback history')
    const archive:Copy={format:'deepDB/2',name:current?.name||project?.name||last.name||expanded[0]?.obj?.name||'NKDB',data:last.data as Copy['data'],
      database:database??'',history:expanded}
    if(project)archive.metadata=copyMetadata(project)
    return {archive,history}
  }
  return {list,archive:async(id:string)=>(await unpack(id)).archive,
    restore:(id:string)=>lockedCatalogue(async()=>{
      const {archive,history}=await unpack(id)
      return recoverCopy(restore,id,archive,history,new Map(),t('Before rollback','Prima del ripristino','回退前'))
    })}
}

// Keep this independent of both legacy databases. No schema bump, store
// deletion, credential copy or in-place conversion on either side of 5.0.
const table='projects',manifest='manifest'
const projectKey=(id:string)=>'project/'+id
async function vault<T>(run:(db:IDBDatabase)=>Promise<T>){
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('nkdb-upgrade-5',1)
    req.onupgradeneeded=()=>req.result.createObjectStore(table)
    req.onblocked=()=>reject(Error('Upgrade snapshot blocked'))
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>resolve(req.result)
  })
  try{return await run(db)}finally{db.close()}
}
function read<T>(db:IDBDatabase,key:string){
  return new Promise<T|undefined>((resolve,reject)=>{
    const tx=db.transaction(table)
    const request=tx.objectStore(table).get(key)
    tx.oncomplete=()=>resolve(request.result)
    tx.onabort=()=>reject(tx.error)
  })
}
function attachments(db:IDBDatabase){
  return new Promise<Map<string,unknown>>((resolve,reject)=>{
    const tx=db.transaction('files')
    const store=tx.objectStore('files'),files=new Map<string,unknown>()
    const keys=store.getAllKeys()
    keys.onsuccess=()=>{
      for(const path of keys.result){
        if(typeof path!=='string'||!/^([^/]+)\/(?:history$|db$|unsaved\/)/.test(path))continue
        const request=store.get(path)
        request.onsuccess=()=>files.set(path,request.result)
      }
    }
    tx.oncomplete=()=>resolve(files)
    tx.onabort=()=>reject(tx.error)
  })
}

// An accidental change or incomplete payload must never produce a partial
// restore. This is the same local corruption check as compressed drafts.
function check(payload:Payload){
  // Keep the structured clone intact. History often shares one large
  // database between dozens of revisions, so checksum that string once.
  const pool=new Map<string,number>()
  const text=JSON.stringify(payload,(key,value)=>{
    if((key==='database'||key==='value')&&typeof value==='string'&&value.length>1024){
      const index=pool.get(value)
      if(index!==undefined)return {pooled:index}
      pool.set(value,pool.size)
    }
    return value
  })
  return checksum(new TextEncoder().encode(text))
}
function write(db:IDBDatabase,summary:Summary,rows:Map<string,Stored>){
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(table,'readwrite',{durability:'strict'})
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error||Error('Snapshot aborted'))
    try{
      const store=tx.objectStore(table)
      for(const [id,payload] of rows)store.add(payload,projectKey(id))
      store.add(summary,manifest)
    }catch(error){tx.abort();reject(error)}
  })
}
export function browserUpgrade(source:Source){
  const {storage,kinds,original,t}=source
  const status=async()=>vault(async db=>{
    const snapshot=await read<Summary>(db,manifest)
    return snapshot?.projects.length?snapshot:null
  })
  async function capture(db:IDBDatabase){
    const before=storage.getItem('deepdb:2:projects')
    const projects=source.list()
    const rows=new Map<string,Stored>()
    const drafts=new Map<string,string|null>()
    const slots=(id:string)=>kinds.map(k=>[k,original(k)+(id==='local'?'':':'+id)] as const)
    for(const {id} of projects)for(const [,slot] of slots(id))drafts.set(slot,storage.getItem(slot))
    const files=await attachments(await source.db())
    const summary:Summary={at:Date.now(),projects:[]}
    for(const project of projects){
      const {id,name}=project
      if(rows.has(id)||typeof id!=='string'||id.includes('/'))throw Error('Invalid project identifier')
      const prefix=id+'/'
      const bytes=files.get(prefix+'db')
      if(bytes!==undefined&&!(bytes instanceof Uint8Array||bytes instanceof ArrayBuffer))throw Error('Invalid database')
      const raw:Payload={
        project,drafts:{},database:bytes?source.base64(new Uint8Array(bytes)):'',
        history:(files.get(prefix+'history')??[]) as HistoryRow[],recovery:[]
      }
      for(const [kind,slot] of slots(id)){
        const value=drafts.get(slot)
        if(isIdbSentinel(value))throw Error('Missing oversized draft')
        if(value!=null)raw.drafts[kind]=value
      }
      for(const [key,value] of files)if(key.startsWith(prefix+'unsaved/'))
        raw.recovery.push([key.slice(prefix.length),value])
      // The implicit blank workspace of a new profile is not user content.
      if(before===null&&!Object.keys(raw.drafts).length&&!bytes&&!raw.history.length&&!raw.recovery.length)continue
      rows.set(id,{payload:raw,check:check(raw)})
      summary.projects.push({id,name})
    }
    if(storage.getItem('deepdb:2:projects')!==before||
      [...drafts].some(([slot,value])=>storage.getItem(slot)!==value))throw Error('Projects changed during backup')
    if(!rows.size)return
    try{await write(db,summary,rows)}
    catch(error){
      // Browsers without Web Locks can race another first launch. add()
      // guarantees a single complete winning snapshot or no changes at all.
      if(!(error instanceof DOMException&&error.name==='ConstraintError'&&await read(db,manifest)))throw error
    }
  }
  async function prepare(){
    // An empty visit is not a migration. A returning 4.x tab can still
    // create the first real project on this origin. Even when IndexedDB is
    // denied, a blank profile may use the editor and export its work.
    if(!storage.getItem('deepdb:2:projects')&&!kinds.some(k=>storage.getItem(original(k))!==null)){
      const db=await source.db().catch(()=>null)
      if(!db)return
      const found=await new Promise<boolean>((resolve,reject)=>{
        const tx=db.transaction('files')
        const keys=tx.objectStore('files').getAllKeys(IDBKeyRange.bound('local/','local/\uffff'))
        tx.oncomplete=()=>resolve(keys.result.some(k=>/^local\/(?:history$|db$|unsaved\/)/.test(String(k))))
        tx.onabort=()=>reject(tx.error)
      })
      if(!found)return
    }
    return vault(async db=>{
      if(await read(db,manifest))return
      await lockedCatalogue(async()=>{if(!await read(db,manifest))await capture(db)})
    })
  }
  async function unpack(id:string){
    const stored=await vault(db=>read<Stored>(db,projectKey(id)))
    if(!stored||check(stored.payload)!==stored.check)throw Error('Upgrade snapshot unavailable or damaged')
    const row=stored.payload
    if(row.project.id!==id||!Array.isArray(row.history))throw Error('Invalid upgrade snapshot')
    const data=Object.fromEntries(Object.entries(row.drafts).map(([kind,raw])=>[kind,draftData(raw,t)]))
    if(Object.keys(data).some(kind=>!kinds.includes(kind)))throw Error('Unsupported draft')
    // Export interoperable base64 strings, but keep the original wrapper
    // metadata for local recovery. expandHistory mutates obj.database.
    const history=source.publicHistory(row.history)
    const expanded=source.expandHistory(history.map(entry=>entry.obj?{...entry,obj:{...entry.obj}}:entry))
    const archive:Copy={format:'deepDB/2',name:row.project.name,data,database:row.database,history:expanded}
    return {archive,history,recovery:new Map(row.recovery),metadata:copyMetadata(row.project)}
  }
  function actions({create,readProject}:Restore){
    return {status,exportProject:async(id:string)=>(await unpack(id)).archive,
      restore:async(id:string)=>lockedCatalogue(async()=>{
        const {archive,history,recovery,metadata}=await unpack(id)
        return recoverCopy({create,readProject},id,{...archive,metadata},history,recovery,t('Before 5.0','Prima di 5.0','升级至 5.0 前'))
      })}
  }
  return {prepare,actions}
}

export function backupFailure(t:Source['t']){
  const host=document.getElementById('view')??document.body
  const reason=document.createElement('p'),retry=document.createElement('button')
  reason.setAttribute('role','alert')
  reason.textContent=t('Could not back up local projects before the upgrade. Close other tabs and check free space. Do not clear site data.',
    'Backup dei progetti locali non riuscito. Chiudi le altre schede e controlla lo spazio libero. Non cancellare i dati del sito.',
    '无法完成升级前备份。请关闭其他标签页，检查可用空间后重试。请勿清除站点数据。')
  retry.textContent=t('Retry','Riprova','重试')
  retry.onclick=()=>location.reload()
  retry.dataset.upgradeRetry=''
  host.replaceChildren(reason,retry)
}
