// Resilient browser IndexedDB draft storage beyond the ~5MB localStorage limit.
// Uses a synchronous write-through memory cache + async IDB persistence so all
// synchronous localStorage / DDB.draft.load callers continue working with zero API changes.

export const IDB_DRAFT_DB = 'nkdb-drafts-v1'
export const IDB_DRAFT_STORE = 'drafts'
export const DEFAULT_IDB_THRESHOLD = 256 * 1024 // 256 KiB

export type IdbDraftSentinel = {
  __idbDraft: true
  bytes: number
  updatedAt: number
  rev?: string
  immutable?: true
}

export type IdbDraftStoreOptions = {
  dbName?: string
  storeName?: string
  threshold?: number
  idb?: IDBFactory | null
}


export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

// Each revision has a distinct payload. Stale transactions never touch
// another window's committed payload, even when both edits are identical.
function payloadKey(key:string, raw?:string|null){
  const token=isIdbSentinel(raw)
  return token?.immutable && token.rev ? key+'\0'+token.rev : key
}
// 4.0 can replace the pointer without touching IDB. 4.5 also deletes its
// previous string payload. Array keys are outside both writers' namespace.
const shadowKey=(key:string,token:string)=>['draft-rollback',key,token]

let sentinelSeq = 0

export function makeIdbSentinel(bytes: number, updatedAt = Date.now(), immutable = false): string {
  const rev = `${Date.now().toString(36)}-${(++sentinelSeq).toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const sentinel: IdbDraftSentinel = { __idbDraft: true, bytes, updatedAt, rev, ...(immutable ? {immutable:true} : {}) }
  return JSON.stringify(sentinel)
}

export function isIdbSentinel(raw: string | null | undefined): IdbDraftSentinel | null {
  if (!raw || raw.length > 256 || !raw.startsWith('{') || !raw.includes('"__idbDraft"')) return null
  try {
    const parsed = JSON.parse(raw) as Partial<IdbDraftSentinel>
    if (
      parsed &&
      typeof parsed === 'object' &&
      parsed.__idbDraft === true &&
      typeof parsed.bytes === 'number' &&
      Number.isFinite(parsed.bytes) &&
      typeof parsed.updatedAt === 'number' &&
      Number.isFinite(parsed.updatedAt)
    ) {
      return parsed as IdbDraftSentinel
    }
  } catch {
    return null
  }
  return null
}

export function isIdbAvailable(idb?: IDBFactory | null): boolean {
  const factory = idb !== undefined ? idb : (typeof indexedDB !== 'undefined' ? indexedDB : null)
  return !!factory && typeof factory.open === 'function'
}

export class IdbDraftStore {
  private readonly dbName: string
  private readonly storeName: string
  private readonly customIdb?: IDBFactory | null
  private _threshold: number
  private readonly durable = new Map<string,string>()
  private readonly revisions = new Map<string,symbol>()
  private readonly failures = new Map<string,unknown>()
  private readonly cache = new Map<string, string>()
  private readonly sentinels = new Map<string, string>()
  private readonly displaced:string[][]=[]
  private readonly unprotected=new Set<string>()
  private readonly owned = new Set<string>()
  private readonly pending = new Set<Promise<unknown>>()
  private readonly keyChains = new Map<string, Promise<void>>()
  private connection: Promise<IDBDatabase> | undefined

  constructor(options: IdbDraftStoreOptions = {}) {
    this.dbName = options.dbName ?? IDB_DRAFT_DB
    this.storeName = options.storeName ?? IDB_DRAFT_STORE
    this._threshold = options.threshold ?? DEFAULT_IDB_THRESHOLD
    this.customIdb = options.idb
  }

  get threshold(): number {
    return this._threshold
  }

  setThreshold(bytes: number): void {
    if (Number.isFinite(bytes) && bytes >= 0) this._threshold = bytes
  }

  private factory(): IDBFactory | null {
    if (this.customIdb !== undefined) return this.customIdb
    return typeof indexedDB !== 'undefined' ? indexedDB : null
  }

  available(): boolean {
    return isIdbAvailable(this.factory())
  }

  private open(): Promise<IDBDatabase> {
    if (this.connection) return this.connection
    const factory = this.factory()
    if (!factory) return Promise.reject(new Error('IndexedDB unavailable'))
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      let req: IDBOpenDBRequest
      try {
        req = factory.open(this.dbName, 1)
      } catch (err) {
        reject(err)
        return
      }
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(this.storeName)) {
          db.createObjectStore(this.storeName)
        }
      }
      req.onerror = () => {
        reject(req.error ?? new Error('IndexedDB open failed'))
      }
      req.onblocked = () => {
        reject(new Error('IndexedDB open blocked'))
      }
      req.onsuccess = () => {
        const db = req.result
        db.onversionchange = () => {
          db.close()
          if (this.connection === opening) this.connection = undefined
        }
        db.onclose = () => {
          if (this.connection === opening) this.connection = undefined
        }
        resolve(db)
      }
    })
    this.connection = opening
    opening.catch(() => {
      if (this.connection === opening) this.connection = undefined
    })
    return opening
  }

  private track<T>(task: Promise<T>): Promise<T> {
    this.pending.add(task)
    return task.finally(() => {
      this.pending.delete(task)
    })
  }

  private enqueueKey(key: string, fn: () => Promise<void>): Promise<void> {
    const prev = this.keyChains.get(key) ?? Promise.resolve()
    const next = prev.catch(() => {}).then(fn)
    const tracked = next.finally(() => {
      if (this.keyChains.get(key) === tracked) this.keyChains.delete(key)
    })
    this.keyChains.set(key, tracked)
    return tracked
  }

  hasSync(key: string): boolean {
    return this.cache.has(key)
  }

  isOwnedSync(key: string): boolean {
    return this.owned.has(key)
  }

  getSync(key: string): string | undefined {
    return this.cache.get(key)
  }

  getSentinel(key: string): string | undefined {
    return this.sentinels.get(key)
  }

  setSentinel(key: string, sentinel: string): void {
    this.sentinels.set(key, sentinel)
  }

  deleteSentinel(key: string): void {
    this.sentinels.delete(key)
  }

  setSync(key:string,value:string,onPersisted?:()=>void,onError?:(err:unknown)=>void,
          publication?:{token:string,storage:Storage,base:string|null}):Promise<void>{
    const revision=Symbol(key)
    this.revisions.set(key,revision)
    this.failures.delete(key)
    this.cache.set(key,value)
    this.owned.add(key)
    const target=payloadKey(key,publication?.token)
    const run=async()=>{
      if(publication&&this.revisions.get(key)!==revision)return
      const generation=await this.persistPut(target,value,publication?key:undefined)
      if(publication){
        const {storage,base,token}=publication
        const publish=async()=>{
          // Web Locks serialize callbacks, but a peer can still see a stale
          // localStorage mirror. Compare the generation in the shared store.
          if(this.revisions.get(key)===revision){
            // A legacy writer may have replaced the pointer without a generation.
            // Reject it before advancing the fence and again after the transaction.
            if(storage.getItem(key)!==base)throw Error('Draft changed in another window')
            await this.claimGeneration(key,generation,token)
          }
          if(this.revisions.get(key)!==revision){
            await this.persistDelete(target).catch(()=>{})
            return
          }
          if(storage.getItem(key)!==base)throw Error('Draft changed in another window')
          try{
            storage.setItem(key,token)
            this.sentinels.set(key,token)
          }catch(error){
            if((error as DOMException)?.name!=='QuotaExceededError')throw error
            if(base!==null||storage.getItem(key)!==null)throw error
            await this.persistPut(key,value)
            if(this.revisions.get(key)!==revision){
              await this.persistDelete(target)
              await this.persistDelete(key)
              return
            }
            if(storage.getItem(key)!==null)throw Error('Draft changed in another window')
            this.sentinels.delete(key)
            void this.persistDelete(target).catch(()=>{})
          }
          if(this.sentinels.get(key)===token){
            try{
              await this.protect(key,token,value,base)
            }catch(error){
              // Keep the previous slot intact if the independent copy cannot
              // be committed. Never roll back a newer writer's publication.
              if(storage.getItem(key)===token){
                if(base===null)storage.removeItem(key)
                else storage.setItem(key,base)
                if(base&&isIdbSentinel(base))this.sentinels.set(key,base)
                else this.sentinels.delete(key)
              }
              throw error
            }
          }
          if(this.sentinels.get(key)===token||(storage.getItem(key)===null&&this.revisions.get(key)===revision))
            this.durable.set(key,value)
        }
        try{
          // Only serialize publication. Slow IDB writes run outside the lock,
          // then recheck the same base while no other publisher can advance it.
          const locks=globalThis.navigator?.locks
          if(locks){
            // Return an outcome from the lock callback. Firefox can report a
            // rejected callback as unhandled even when request() is awaited.
            const outcome=await locks.request('nkdb:draft:'+this.dbName+':'+key,
              ()=>publish().then(()=>null,error=>({error})))
            if(outcome)throw outcome.error
          }else await publish()
        }catch(error){
          if(storage.getItem(key)!==token)await this.persistDelete(target).catch(()=>{})
          throw error
        }
      }else this.durable.set(key,value)
      if(this.revisions.get(key)===revision)onPersisted?.()
    }
    return this.track(this.enqueueKey(key,run).catch(error=>{
      if(this.revisions.get(key)!==revision)return
      const previous=this.durable.get(key)
      if(previous===undefined){
        this.cache.delete(key)
        this.owned.delete(key)
      }else this.cache.set(key,previous)
      this.failures.set(key,error)
      onError?.(error)
    }))
  }

  deleteSync(key: string, raw=this.sentinels.get(key)): Promise<void> {
    if(!this.hasSync(key)&&!this.revisions.has(key)&&!raw)return Promise.resolve()
    this.revisions.delete(key)
    this.failures.delete(key)
    this.durable.delete(key)
    this.cache.delete(key)
    this.owned.delete(key)
    this.sentinels.delete(key)
    if (!this.available()) return Promise.resolve()
    const task = this.enqueueKey(key, () => this.persistDelete(payloadKey(key,raw),raw&&isIdbSentinel(raw)?shadowKey(key,raw):undefined)).catch(() => {})
    return this.track(task)
  }

  private async protect(key:string,token:string,value:string,base:string|null){
    const db=await this.open()
    await new Promise<void>((ok,no)=>{
      const tx=db.transaction(this.storeName,'readwrite',{durability:'strict'})
      const store=tx.objectStore(this.storeName)
      tx.oncomplete=()=>ok()
      tx.onabort=()=>no(tx.error??Error('Draft protection aborted'))
      try{
        store.put({raw:value},shadowKey(key,token))
        if(base&&isIdbSentinel(base)){
          store.delete(payloadKey(key,base))
          store.delete(shadowKey(key,base))
        }
      }catch(error){tx.abort();no(error)}
    })
  }

  private async claimGeneration(key:string,expected:unknown,token:string){
    const db=await this.open()
    return new Promise<void>((ok,no)=>{
      const tx=db.transaction(this.storeName,'readwrite')
      const store=tx.objectStore(this.storeName)
      const marker=['publication',key]
      const req=store.get(marker)
      let conflict=false
      req.onsuccess=()=>{
        if(req.result?.token!==expected){conflict=true;return}
        store.put({token},marker)
      }
      tx.oncomplete=()=>conflict?no(Error('Draft changed in another window')):ok()
      tx.onabort=()=>no(tx.error??Error('Draft publication aborted'))
    })
  }

  private async persistPut(key: string, value: string, draft?:string): Promise<unknown> {
    const db = await this.open()
    return new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite')
      const store = tx.objectStore(this.storeName)
      // Array keys are outside the legacy string namespace and ignored on
      // hydration. This fence never replaces the last published pointer.
      const current=draft?store.get(['publication',draft]):null
      store.put(value, key)
      tx.oncomplete = () => resolve(current?.result?.token)
      tx.onabort = () => reject(tx.error ?? new Error('IDB put aborted'))
      tx.onerror = () => reject(tx.error ?? new Error('IDB put failed'))
    })
  }

  private async persistDelete(key: string|IDBValidKey[],shadow?:string[]): Promise<void> {
    const db = await this.open()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite')
      const store = tx.objectStore(this.storeName)
      store.delete(key)
      if(shadow)store.delete(shadow)
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error ?? new Error('IDB delete aborted'))
      tx.onerror = () => reject(tx.error ?? new Error('IDB delete failed'))
    })
  }

  async getFromIdb(key: string): Promise<string | null> {
    if (!this.available()) return this.cache.get(key) ?? null
    try {
      const db = await this.open()
      const value = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction(this.storeName, 'readonly')
        const store = tx.objectStore(this.storeName)
        const req = store.get(payloadKey(key,this.sentinels.get(key)))
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      if (typeof value === 'string') {
        if(this.revisions.has(key))return value
        this.durable.set(key,value)
        this.cache.set(key, value)
        this.owned.add(key)
        return value
      }
      return null
    } catch {
      return this.cache.get(key) ?? null
    }
  }

  async hydrate(storage?: Storage): Promise<number> {
    if (!this.available()) return 0
    let loaded = 0
    try {
      const db = await this.open()
      const protectedSlots=new Set<string>()
      const changed:string[][]=[]
      const entries = await new Promise<[string, string][]>((resolve, reject) => {
        const tx = db.transaction(this.storeName, 'readonly')
        const store = tx.objectStore(this.storeName)
        const result: [string, string][] = []
        if(storage&&typeof store.getAllKeys==='function'&&typeof store.openKeyCursor==='function'){
          // Interrupted writes leave immutable payloads behind. Select the live
          // keys before loading values, within one consistent IDB snapshot.
          const keys=store.getAllKeys()
          keys.onsuccess=()=>{
            try{
              for(const path of keys.result){
                if(Array.isArray(path)&&path[0]==='draft-rollback'&&path.length===3&&
                    typeof path[1]==='string'&&typeof path[2]==='string'&&isIdbSentinel(path[2])){
                  if(storage.getItem(path[1])===path[2])protectedSlots.add(path[1])
                  else changed.push([path[0],path[1],path[2]])
                }
                if(typeof path!=='string')continue
                const key=path.split('\0')[0]
                if(payloadKey(key,storage.getItem(key))!==path)continue
                const req=store.get(path)
                req.onsuccess=()=>{if(typeof req.result==='string')result.push([path,req.result])}
              }
            }catch{tx.abort()}
          }
          tx.oncomplete=()=>resolve(result)
          tx.onabort=()=>reject(tx.error??Error('Draft hydration aborted'))
        }else if (typeof store.getAllKeys === 'function' && typeof store.getAll === 'function') {
          const keysReq = store.getAllKeys()
          const valsReq = store.getAll()
          tx.oncomplete = () => {
            const keys = keysReq.result || []
            const vals = valsReq.result || []
            for (let i = 0; i < keys.length; i++) {
              if (typeof keys[i] === 'string' && typeof vals[i] === 'string') {
                result.push([keys[i] as string, vals[i] as string])
              }
            }
            resolve(result)
          }
          tx.onabort = () => reject(tx.error)
          tx.onerror = () => reject(tx.error)
        } else {
          const cursorReq = store.openCursor()
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result
            if (cursor) {
              if (typeof cursor.key === 'string' && typeof cursor.value === 'string') {
                result.push([cursor.key, cursor.value])
              }
              cursor.continue()
            } else {
              resolve(result)
            }
          }
          cursorReq.onerror = () => reject(cursorReq.error)
        }
      })

      this.displaced.push(...changed)
      for (const [path, v] of entries) {
        const k=path.split('\0')[0]
        if(this.cache.has(k)||this.revisions.has(k))continue
        const raw=storage?.getItem(k)??null
        if(payloadKey(k,raw)!==path || (raw!==null&&!isIdbSentinel(raw)&&raw!==v))continue
        if(raw&&isIdbSentinel(raw)){
          this.sentinels.set(k,raw)
          if(!protectedSlots.has(k))this.unprotected.add(k)
        }
        this.cache.set(k,v)
        this.durable.set(k,v)
        this.owned.add(k)
        loaded++
      }
    } catch {
      // Private mode or restricted IndexedDB — fail gracefully without crashing boot.
      return 0
    }
    return loaded
  }

  async reconcile(storage:Storage,keep:(key:string,token:string,raw:string)=>Promise<boolean>){
    for(const path of this.displaced){
      const [,key,token]=path
      const transfer=async()=>{
        const db=await this.open()
        const value=await new Promise<unknown>((ok,no)=>{
          const tx=db.transaction(this.storeName)
          const req=tx.objectStore(this.storeName).get(path)
          tx.oncomplete=()=>ok(req.result)
          tx.onabort=()=>no(tx.error)
        })
        const current=storage.getItem(key)
        // A live 5.x writer may have completed or reverted while we waited.
        if(value===undefined||current===token)return
        if(!value||typeof value!=='object'||!('raw' in value)||typeof value.raw!=='string')throw Error('Invalid rollback draft')
        // A removed slot is an explicit clear, never a request to restore.
        if(current!==null&&current!==value.raw&&!await keep(key,token,value.raw))return
        if(storage.getItem(key)!==current)throw Error('Draft changed during recovery')
        const payload=payloadKey(key,token)
        if(payload!==key)await this.persistDelete(payload,path)
        else await this.persistDelete(path)
      }
      if(globalThis.navigator?.locks)await navigator.locks.request('nkdb:draft:'+this.dbName+':'+key,transfer)
      else await transfer()
    }
    this.displaced.length=0
    // Cover 4.5 payloads and an interrupted 5.x publication before allowing
    // the editor to write anything. Already protected slots cost no writes.
    for(const key of this.unprotected){
      const token=this.sentinels.get(key),raw=this.durable.get(key)
      if(token&&raw&&storage.getItem(key)===token)await this.protect(key,token,raw,null)
    }
    this.unprotected.clear()
  }

  async migrateLegacyDraft(storage: Storage, key: string, value: string): Promise<boolean> {
    if (!this.available()) return false
    if(storage.getItem(key)!==value)return false
    const token=makeIdbSentinel(utf8ByteLength(value),Date.now(),true)
    await this.setSync(key,value,undefined,undefined,{storage,token,base:value})
    return storage.getItem(key)===token
  }

  async flush(): Promise<void> {
    while (this.pending.size > 0) {
      await Promise.allSettled([...this.pending])
    }
    if(this.failures.size){
      const error=this.failures.values().next().value
      this.failures.clear()
      throw error
    }
  }

  reset(): void {
    const conn = this.connection
    this.connection = undefined
    if (conn) {
      void conn.then((db) => { try { db.close() } catch {} }, () => {})
    }
    this.durable.clear()
    this.failures.clear()
    this.revisions.clear()
    this.cache.clear()
    this.sentinels.clear()
    this.displaced.length=0
    this.unprotected.clear()
    this.owned.clear()
    this.keyChains.clear()
  }
}

export const defaultIdbDraftStore = new IdbDraftStore()

export function createIdbDraftStore(options?: IdbDraftStoreOptions): IdbDraftStore {
  return new IdbDraftStore(options)
}

export function hydrateDraftsFromIdb(storage?: Storage): Promise<number> {
  return defaultIdbDraftStore.hydrate(storage)
}

export function flushIdbDrafts(): Promise<void> {
  return defaultIdbDraftStore.flush()
}

export function getCachedDraft(key: string): string | undefined {
  return defaultIdbDraftStore.getSync(key)
}

export function writeDraftToIdb(key: string, value: string): Promise<void> {
  return defaultIdbDraftStore.setSync(key, value)
}

export function deleteDraftFromIdb(key: string): Promise<void> {
  return defaultIdbDraftStore.deleteSync(key)
}

export function setIdbDraftThreshold(bytes: number): void {
  defaultIdbDraftStore.setThreshold(bytes)
}
