import {draftPort} from './draft-port'
import {protectDesktopClose} from './desktop-close'
import {imported,mergeWorkspaces} from './import-workspaces'
import {nativeStorage,type Entry} from './platform-storage'
const raw=window.localStorage
const isProject=(k:string)=>['deepdb:2:projects','deepdb:2:spaces','deepdb:2:moves'].includes(k)||/^designerdb:v1:(draft|index|er|noer|ra|translater|sql|nf|documents|study|notes|layout|report):/.test(k)
const isFile=(k:IDBValidKey):k is string=>typeof k==='string'&&/^[^/]+\/(history|db)$/.test(k)
function openDB(name:string){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open(name,1)
    req.onupgradeneeded=()=>req.result.createObjectStore('files')
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>resolve(req.result)
  })
}
function files(db:IDBDatabase,keys?:string[]){
  return new Promise<Map<string,unknown>>((resolve,reject)=>{
    const tx=db.transaction('files')
    const store=tx.objectStore('files')
    const result=new Map<string,unknown>()
    function read(ids:IDBValidKey[]){
      for(const key of ids.filter(isFile)){
        const q=store.get(key)
        q.onsuccess=()=>result.set(key,q.result)
      }
    }
    if(keys)read(keys)
    else{
      const req=store.getAllKeys()
      req.onsuccess=()=>read(req.result)
    }
    tx.oncomplete=()=>resolve(result)
    tx.onabort=()=>reject(tx.error)
  })
}
function encode(k:string,v:unknown){
  if(v==null)return null
  if(k.endsWith('/history')){
    if(!Array.isArray(v))throw Error('Invalid project history')
    const pool:string[]=[]
    const positions=new Map<string,number>()
    const rows=v.map(row=>{
      const db=row?.obj?.database
      if(typeof db?.value!=='string')return row
      let i=positions.get(db.value)
      if(i===undefined){i=pool.push(db.value)-1;positions.set(db.value,i)}
      // Intern the payload only. Database metadata belongs to each version.
      const {value,...metadata}=db
      return {...row,obj:{...row.obj,database:{...metadata,pool:i}}}
    })
    return JSON.stringify({pool,rows})
  }
  if(!(v instanceof Uint8Array||v instanceof ArrayBuffer))throw Error('Unsupported project database')
  const bytes=new Uint8Array(v)
  const chunks=[]
  for(let i=0;i<bytes.length;i+=16000)chunks.push(String.fromCharCode(...bytes.subarray(i,i+16000)))
  return btoa(chunks.join(''))
}
function decode(key:string,value:string){
  if(key.endsWith('/db'))return Uint8Array.from(atob(value),c=>c.charCodeAt(0))
  const {pool,rows}=JSON.parse(value)
  if(!Array.isArray(pool)||!Array.isArray(rows))throw Error('Invalid project history')
  for(const row of rows){
    const i=row.obj?.database?.pool
    if(i!==undefined){
      if(!Number.isInteger(i)||typeof pool[i]!=='string')throw Error('Invalid history reference')
      const {pool:reference,...metadata}=row.obj.database
      row.obj.database={...metadata,value:pool[reference]}
    }
  }
  return rows
}
async function hydrate(db:IDBDatabase,rows:Entry[]){
  const values=rows.filter(r=>r.key.startsWith('file:')&&r.value!==null)
    .map(r=>[r.key.slice(5),decode(r.key,r.value!)] as const)
  return new Promise<void>((ok,no)=>{
    const tx=db.transaction('files','readwrite')
    const store=tx.objectStore('files')
    store.clear()
    for(const [key,value] of values)store.put(value,key)
    tx.oncomplete=()=>ok()
    tx.onabort=()=>no(tx.error)
  })
}
// Each window has its own draft cache. Only rebase the project list when
// the two windows edited different rows. Never rebase a draft or a file.
const catalogKey='deepdb:2:projects'
function mergeCatalog(base:Entry|undefined,local:Entry,remote:Entry){
  const conflict=()=>{throw Error('revision conflict')}
  if(!base?.value||!local.value||!remote.value)return conflict()
  const [before,mine,theirs]=[base.value,local.value,remote.value].map(text=>JSON.parse(text))
  if(![before,mine,theirs].every(Array.isArray)||before.length!==mine.length||before.length!==theirs.length)return conflict()
  const seen=new Set<string>()
  for(let i=0;i<before.length;i++){
    const row=before[i],a=mine[i],b=theirs[i]
    if(!row?.id||seen.has(row.id)||[a,b].some(item=>item?.id!==row.id||
      item.workspaceId!==row.workspaceId||item.deleted!==row.deleted))return conflict()
    seen.add(row.id)
    const old=JSON.stringify(row)
    if(JSON.stringify(a)===old)continue
    if(JSON.stringify(b)!==old)return conflict()
    theirs[i]=a
  }
  return {...remote,value:JSON.stringify(theirs)}
}
async function init(backend:NonNullable<typeof nativeStorage>){
  const load=backend.load
  let rows=await load()
  if(!rows.some(r=>r.key===imported)){
    const changes:Entry[]=[]
    if(!rows.length){
      const legacy=await openDB('deepDB-studio')
      try{
        for(const k of Object.keys(raw).filter(isProject))changes.push({key:k,revision:0,value:draftPort(raw).getItem(k)})
        for(const [k,v] of await files(legacy))changes.push({key:'file:'+k,revision:0,value:encode(k,v)})
      }finally{legacy.close()}
    }
    const sources=await backend.legacy()
    for(const source of sources)for(const row of source){
      if(row.revision!==0||row.value===null)throw Error('Invalid Electron data')
      if(row.key.startsWith('file:')&&isFile(row.key.slice(5)))decode(row.key,row.value)
      else if(!isProject(row.key))throw Error('Unknown Electron entry')
    }
    if(sources.length){
      const merged=mergeWorkspaces([...rows,...changes],sources)
      const overridden=new Set(merged.map(r=>r.key))
      changes.splice(0,changes.length,...changes.filter(r=>!overridden.has(r.key)),...merged)
    }
    if(changes.length){
      await backend.commit(changes,!rows.length)
      rows=await load()
      const check=new Map(rows.map(r=>[r.key,r.value]))
      if(changes.some(c=>check.get(c.key)!==c.value))throw Error('Migration verification failed')
    }
  }
  // A private cache per WebView keeps simultaneous tabs from clearing each
  // other's pending writes. The deletion request completes when the view closes.
  const nativeDB=await openDB('nkdb-project-cache-'+crypto.randomUUID())
  indexedDB.deleteDatabase(nativeDB.name)
  await hydrate(nativeDB,rows)
  const records=new Map(rows.map(r=>[r.key,r]))
  // A queued A -> B -> A sequence may finish the first A while B is
  // still waiting. Only acknowledge the exact edit captured by this flush.
  const dirty=new Map<string,{value:string|null}>()
  const retryFiles=new Set<string>()
  // The actual committed catalog can include other windows' rows that
  // this window has never seen. Keep those separate even for queued edits.
  // Revision hints only. A peer can never supply model data or trigger a write.
  const peers=typeof BroadcastChannel==='function'?new BroadcastChannel('nkdb:desktop-revisions:1'):null
  if(peers){
    peers.onmessage=({data})=>{
      if(!Array.isArray(data))return
      const keys=data.filter(row=>typeof row?.key==='string'&&row.key.startsWith('designerdb:v1:draft:')&&
        Number.isSafeInteger(row.revision)&&row.revision>(records.get(row.key)?.revision??0)).map(row=>row.key)
      if(keys.length)window.dispatchEvent(new CustomEvent('nkdb:peer-drafts',{detail:keys}))
    }
    window.addEventListener('pagehide',event=>{if(!event.persisted)peers.close()})
  }
  let committedCatalog:Entry|undefined
  let conflict=false
  async function commitBatch(changes:Entry[]){
    const local=changes.find(row=>row.key===catalogKey)
    if(!local)return backend.flush(changes,records)
    const base=records.get(catalogKey)
    let candidate=committedCatalog?mergeCatalog(base,local,committedCatalog):local
    const submit=()=>backend.flush(changes.map(row=>row===local?candidate:row),records)
    try{await submit()}catch(error){
      if(!String(error).includes('revision conflict'))throw error
      const remote=(await load()).find(row=>row.key===catalogKey)
      if(!remote||remote.revision<=candidate.revision)throw error
      candidate=mergeCatalog(base,local,remote)
      await submit()
    }
    local.revision=candidate.revision
    committedCatalog=candidate.value===local.value?undefined:{...candidate,revision:candidate.revision+1}
  }
  let failed=false
  let running=Promise.resolve(),timer=0,pending=0,deadline=0
  function flush(keys:string[]=[]){
    clearTimeout(timer)
    deadline=0
    const snapshot=new Map(dirty)
    pending++
    const run=running.then(async()=>{
      for(const key of keys)retryFiles.add(key)
      if(retryFiles.size)for(const [k,v] of await files(nativeDB,[...retryFiles]))snapshot.set('file:'+k,{value:encode(k,v)})
      const changes:Entry[]=[]
      for(const [key,{value}] of snapshot){
        const prev=records.get(key)
        if((prev?.value??null)!==value)changes.push({key,value,revision:prev?.revision??0})
      }
      if(changes.length)await commitBatch(changes)
      retryFiles.clear()
      for(const row of changes)records.set(row.key,{...row,revision:row.revision+1})
      const hints=changes.filter(row=>row.key.startsWith('designerdb:v1:draft:'))
        .map(row=>({key:row.key,revision:row.revision+1}))
      if(hints.length)try{peers?.postMessage(hints)}catch{/* The closing view already released its channel. */}
      for(const [key,edit] of snapshot)if(dirty.get(key)===edit)dirty.delete(key)
      failed=false
      conflict=false
    }).catch(error=>{
      conflict=String(error).includes('revision conflict')
      if(!failed){
        failed=true
        window.dispatchEvent(new Event('nkdb:write-failed'))
      }
      throw error
    }).finally(()=>{pending--})
    running=run.catch(()=>{})
    return run
  }
  const warn=()=>conflict?(
    document.documentElement.lang.startsWith('zh')?'其他窗口已修改此项目。请先导出本窗口的副本，再重新打开项目。':
    document.documentElement.lang.startsWith('it')?'Progetto modificato in un’altra finestra. Esporta una copia prima di riaprirlo.':
    'Another window changed this project. Export a copy from this window before reopening it.'
  ):document.documentElement.lang.startsWith('zh')?'本机存储写入失败。请先导出项目副本。':
    document.documentElement.lang.startsWith('it')?'Salvataggio non riuscito. Esporta una copia.':'Local save failed. Export a copy.'
  const write=(key:string,value:string|null)=>{
    if(!isProject(key))return value===null?raw.removeItem(key):raw.setItem(key,value)
    dirty.set(key,{value})
    // Debounce bursts, but don't postpone a continuously edited draft forever.
    const now=performance.now()
    if(!deadline)deadline=now+1200
    clearTimeout(timer)
    timer=window.setTimeout(()=>flush().catch(()=>alert(warn())),Math.max(0,Math.min(180,deadline-now)))
  }
  const storage=new Proxy(raw,{get(target,key){
    if(key==='getItem')return (k:string)=>isProject(k)?dirty.has(k)?dirty.get(k)!.value:records.get(k)?.value??null:target.getItem(k)
    if(key==='setItem')return (k:string,v:string)=>write(k,String(v))
    if(key==='removeItem')return (k:string)=>write(k,null)
    const v=Reflect.get(target,key,target)
    return typeof v==='function'?v.bind(target):v
  }})
  const nkDisk={
    storage,db:nativeDB,flush,
    async committedDrafts(){
      return new Map((await load()).filter(row=>row.key.startsWith('designerdb:v1:draft:'))
        .map(row=>[row.key,row.value] as const))
    },
    get failed(){return failed},
    get needsFlush(){return !!(dirty.size||pending||retryFiles.size)}
  }
  Object.assign(window,{nkDisk})
  // Let capture listeners finish committing debounced drafts before draining IPC.
  function checkpoint(){
    queueMicrotask(()=>{
      if(dirty.size||retryFiles.size)void flush().catch(()=>alert(warn()))
    })
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)checkpoint()})
  document.addEventListener('freeze',checkpoint)
  window.addEventListener('pagehide',checkpoint)
  window.addEventListener('beforeunload',event=>{
    if(!dirty.size&&!pending&&!retryFiles.size)return
    event.preventDefault()
    event.returnValue=true
    void flush().catch(()=>alert(warn()))
  })
  await protectDesktopClose(nkDisk,warn)
}
if(nativeStorage)Object.assign(window,{nkReady:init(nativeStorage)})
