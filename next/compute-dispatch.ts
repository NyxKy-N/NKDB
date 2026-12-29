import {differences} from './history-diff'
import type {ComputeOp,ComputeResponse} from './compute-worker'

declare const __EXAM__:boolean

export type {ComputeOp}

export type ComputeOptions={
  timeoutMs?:number
  cacheKey?:string
  noCache?:boolean
  signal?:AbortSignal
}

export type ComputeStats={
  hits:number
  misses:number
  cacheSize:number
  maxCacheSize:number
  workerRuns:number
  syncFallbacks:number
  timeouts:number
  errors:number
  workerActive:boolean
}

type FallbackFn=(payload:unknown)=>unknown|Promise<unknown>

const MAX_CACHE_ENTRIES=64
const DEFAULT_TIMEOUT_MS=15000

const cache=new Map<string,unknown>()
const customFallbacks=new Map<ComputeOp,FallbackFn>()

const stats={
  hits:0,
  misses:0,
  workerRuns:0,
  syncFallbacks:0,
  timeouts:0,
  errors:0
}

let worker:Worker|null=null
let workerBroken=false
let nextRequestId=1

const pending=new Map<number,{
  resolve:(value:unknown)=>void
  reject:(error:unknown)=>void
  timer:ReturnType<typeof setTimeout>|null
  cleanup:()=>void
}>()

const isRecord=(v:unknown):v is Record<string,unknown>=>
  v!==null&&typeof v==='object'&&!Array.isArray(v)

function isExamMode(){
  return typeof __EXAM__!=='undefined'&&__EXAM__
}

/** Fast dual-lane 64-bit FNV-1a hash (hex) for content-addressed incremental memoization. */
export function fnv1aHash(input:string):string{
  let h1=0x811c9dc5
  let h2=0x01000193
  for(let i=0;i<input.length;i++){
    const ch=input.charCodeAt(i)
    h1^=ch&0xff
    h1=Math.imul(h1,0x01000193)
    h2^=(ch>>>8)^(ch&0xff)
    h2=Math.imul(h2,0x01000193)
  }
  return (h1>>>0).toString(16).padStart(8,'0')+(h2>>>0).toString(16).padStart(8,'0')
}

function hasFunctionValue(v:unknown,depth=0):boolean{
  if(depth>16||v===null||v===undefined)return false
  if(typeof v==='function')return true
  if(typeof v!=='object')return false
  if(Array.isArray(v))return v.some(x=>hasFunctionValue(x,depth+1))
  return Object.values(v as Record<string,unknown>).some(x=>hasFunctionValue(x,depth+1))
}

function safeClone<T>(value:T):T{
  if(value===null||typeof value!=='object')return value
  try{return structuredClone(value)}catch{}
  try{return JSON.parse(JSON.stringify(value)) as T}catch{return value}
}

export function computeContentKey(op:ComputeOp,payload:unknown,cacheKey?:string):string|null{
  if(cacheKey)return `${op}:k:${cacheKey}`
  if(typeof Blob!=='undefined'&&payload instanceof Blob)return null
  if(isRecord(payload)&&'input' in payload&&typeof Blob!=='undefined'&&payload.input instanceof Blob)return null
  if(hasFunctionValue(payload))return null
  if(typeof payload==='string')return `${op}:s:${payload.length}:${fnv1aHash(payload)}`
  try{
    const serialized=JSON.stringify(payload)
    if(typeof serialized!=='string')return null
    return `${op}:j:${serialized.length}:${fnv1aHash(serialized)}`
  }catch{
    return null
  }
}

function lruGet(key:string):{found:true,value:unknown}|{found:false}{
  if(!cache.has(key))return {found:false}
  const value=cache.get(key)
  cache.delete(key)
  cache.set(key,value)
  return {found:true,value:safeClone(value)}
}

function lruSet(key:string,value:unknown){
  if(cache.has(key))cache.delete(key)
  else if(cache.size>=MAX_CACHE_ENTRIES){
    const oldest=cache.keys().next().value
    if(oldest!==undefined)cache.delete(oldest)
  }
  cache.set(key,safeClone(value))
}

async function runSyncFallback(op:ComputeOp,payload:unknown):Promise<unknown>{
  const custom=customFallbacks.get(op)
  if(custom)return await custom(payload)
  switch(op){
    case 'parse-json':{
      const raw=isRecord(payload)&&'input' in payload?payload.input:payload
      if(typeof raw==='string')return JSON.parse(raw)
      if(typeof Blob!=='undefined'&&raw instanceof Blob)return JSON.parse(await raw.text())
      throw new Error('Invalid parse-json payload')
    }
    case 'history-diff':{
      if(!isRecord(payload)||!isRecord(payload.saved)||!isRecord(payload.current)){
        throw new Error('Invalid history-diff payload')
      }
      return differences(payload.saved,payload.current)
    }
    case 'parse-ddl':throw new Error('DDL parser unavailable')
    case 'er-schema':{
      if(isExamMode())throw new Error('Operation er-schema is disabled in Exam edition')
      const erSchema=(globalThis as {ERSCHEMA?:{build?:(model:unknown,linked?:boolean)=>unknown}}).ERSCHEMA
      if(!erSchema?.build)throw new Error('ERSCHEMA.build is not available for synchronous fallback')
      if(!isRecord(payload))throw new Error('Invalid er-schema payload')
      const model='model' in payload&&isRecord(payload.model)?payload.model:payload
      return erSchema.build(model,Boolean(payload.linked))
    }
    default:
      throw new Error('Unsupported compute operation: '+String(op))
  }
}

function rejectAllPending(error:Error){
  for(const [id,entry] of pending){
    pending.delete(id)
    if(entry.timer!==null)clearTimeout(entry.timer)
    entry.cleanup()
    entry.reject(error)
  }
}

let idleTimer:ReturnType<typeof setTimeout>|undefined
function releaseWhenIdle(){
  clearTimeout(idleTimer)
  if(worker&&!pending.size)idleTimer=setTimeout(terminateComputeWorker,30000)
}
export function terminateComputeWorker(){
  clearTimeout(idleTimer)
  if(worker){
    worker.onmessage=null
    worker.onerror=null
    worker.removeEventListener('messageerror',decodeFailed)
    try{worker.terminate()}catch{/* ignore */}
    worker=null
  }
  if(pending.size)rejectAllPending(new Error('Compute worker terminated'))
}

function decodeFailed(event:Event){
  if(event.currentTarget!==worker)return
  workerBroken=true
  terminateComputeWorker()
}
function ensureWorker():Worker|null{
  if(workerBroken||typeof window==='undefined'||typeof Worker==='undefined')return null
  if(worker)return worker
  try{
    const base=typeof document!=='undefined'&&document.baseURI?document.baseURI:window.location.href
    const url=new URL('assets/js/compute-worker.js',base)
    const w=new Worker(url)
    w.onmessage=(event:MessageEvent<ComputeResponse>)=>{
      const data=event.data
      if(!data||typeof data.id!=='number')return
      const entry=pending.get(data.id)
      if(!entry)return
      pending.delete(data.id)
      if(entry.timer!==null)clearTimeout(entry.timer)
      entry.cleanup()
      if(data.ok)entry.resolve(data.value)
      else entry.reject(new Error(data.error||'Compute worker error'))
    }
    w.onerror=(event:ErrorEvent)=>{
      event.preventDefault?.()
      workerBroken=true
      terminateComputeWorker()
    }
    w.addEventListener('messageerror',decodeFailed)
    worker=w
    return w
  }catch{
    workerBroken=true
    return null
  }
}

function runOnWorker(op:ComputeOp,payload:unknown,timeoutMs:number,signal?:AbortSignal):Promise<unknown>|null{
  if(hasFunctionValue(payload))return null
  clearTimeout(idleTimer)
  const w=ensureWorker()
  if(!w)return null
  return new Promise((resolve,reject)=>{
    const id=nextRequestId++
    let settled=false
    const finish=(fn:()=>void)=>{
      if(settled)return
      settled=true
      const entry=pending.get(id)
      if(entry){
        pending.delete(id)
        if(entry.timer!==null)clearTimeout(entry.timer)
        entry.cleanup()
      }
      fn()
      releaseWhenIdle()
    }
    const onAbort=()=>{
      finish(()=>{
        stats.errors++
        if(!pending.size)terminateComputeWorker()
        reject(signal?.reason instanceof Error?signal.reason:new Error('Compute task aborted'))
      })
    }
    const cleanup=()=>{
      if(signal)signal.removeEventListener('abort',onAbort)
    }
    const timer=timeoutMs>0?setTimeout(()=>{
      finish(()=>{
        stats.timeouts++
        if(pending.size===0)terminateComputeWorker()
        reject(new Error(`Compute task "${op}" timed out after ${timeoutMs}ms`))
      })
    },timeoutMs):null
    if(signal)signal.addEventListener('abort',onAbort,{once:true})
    pending.set(id,{
      resolve:(value)=>finish(()=>resolve(value)),
      reject:(err)=>finish(()=>reject(err)),
      timer,
      cleanup
    })
    try{
      w.postMessage({id,op,payload})
    }catch(err){
      const isCloneErr=err instanceof DOMException&&err.name==='DataCloneError'
      finish(()=>{
        if(!isCloneErr){
          workerBroken=true
          terminateComputeWorker()
        }
        reject(err)
      })
    }
  })
}

export function registerComputeFallback(op:ComputeOp,fn:FallbackFn|null){
  if(fn)customFallbacks.set(op,fn)
  else customFallbacks.delete(op)
}

export async function runCompute<T=unknown>(op:ComputeOp,payload:unknown,opts:ComputeOptions={}):Promise<T>{
  if(opts.signal?.aborted){
    throw opts.signal.reason instanceof Error?opts.signal.reason:new Error('Compute task aborted')
  }
  if(isExamMode()&&(op==='parse-ddl'||op==='er-schema')){
    stats.errors++
    throw new Error(`Operation ${op} is disabled in Exam edition`)
  }
  const key=opts.noCache?null:computeContentKey(op,payload,opts.cacheKey)
  if(key){
    const cached=lruGet(key)
    if(cached.found){
      stats.hits++
      return cached.value as T
    }
  }
  stats.misses++
  const timeoutMs=opts.timeoutMs??DEFAULT_TIMEOUT_MS
  const workerPromise=runOnWorker(op,payload,timeoutMs,opts.signal)
  if(workerPromise){
    stats.workerRuns++
    try{
      const result=await workerPromise
      if(key)lruSet(key,result)
      return result as T
    }catch(err){
      const isCloneErr=err instanceof DOMException&&err.name==='DataCloneError'
      if(workerBroken||isCloneErr){
        // Graceful fallback if Worker failed to load or payload is not structured-cloneable.
        stats.syncFallbacks++
        try{
          const fallbackResult=await runSyncFallback(op,payload)
          if(key)lruSet(key,fallbackResult)
          return fallbackResult as T
        }catch(fallbackErr){
          stats.errors++
          throw fallbackErr
        }
      }
      stats.errors++
      throw err
    }
  }
  stats.syncFallbacks++
  try{
    const result=await runSyncFallback(op,payload)
    if(key)lruSet(key,result)
    return result as T
  }catch(err){
    stats.errors++
    throw err
  }
}

export function clearComputeCache(){
  cache.clear()
}

export function computeStats():ComputeStats{
  return {
    hits:stats.hits,
    misses:stats.misses,
    cacheSize:cache.size,
    maxCacheSize:MAX_CACHE_ENTRIES,
    workerRuns:stats.workerRuns,
    syncFallbacks:stats.syncFallbacks,
    timeouts:stats.timeouts,
    errors:stats.errors,
    workerActive:worker!==null
  }
}

export function resetComputeStats(){
  stats.hits=0
  stats.misses=0
  stats.workerRuns=0
  stats.syncFallbacks=0
  stats.timeouts=0
  stats.errors=0
  workerBroken=false
}
