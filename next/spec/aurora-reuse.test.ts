import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import {acquireGPU,ownSweep,prepareWorkerScript,stopAurora} from '../device-sync/aurora-pool.js'

class WorkerHandle extends EventTarget {
  static active:WorkerHandle
  constructor(){super();WorkerHandle.active=this}
  postMessage=vi.fn()
  terminate=vi.fn()
  onmessage?:(e:{data:unknown})=>void
  emit(data:unknown){this.onmessage?.({data})}
}
const config={w:720,h:640,width:1440,height:1280,halfArc:100,radius:20}
const signature=Symbol.for('nkdb.aurora.preparedFor')
const preparing=Symbol.for('nkdb.aurora.prepare')

describe('device-specific prewarm lifetime',()=>{
  beforeEach(()=>{
    vi.useFakeTimers()
    vi.stubGlobal('Worker',WorkerHandle)
    vi.stubGlobal('matchMedia',()=>new EventTarget())
    vi.stubGlobal('navigator',{deviceMemory:8})
    vi.stubGlobal('window',Object.assign(new EventTarget(),{Worker:WorkerHandle,OffscreenCanvas:class {},
      WebGL2RenderingContext:class {},devicePixelRatio:2,[signature]:'viewport',[preparing]:true}))
    vi.stubGlobal('document',Object.assign(new EventTarget(),{baseURI:'http://localhost/'}))
  })
  afterEach(()=>{
    window.dispatchEvent(new Event('pagehide'))
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  it('adopts the pending script on a direct load without preempting save',()=>{
    vi.stubGlobal('location',{hash:'#/tools/er'})
    prepareWorkerScript()
    const worker=WorkerHandle.active
    stopAurora(true)
    prepareWorkerScript()
    expect(WorkerHandle.active).toBe(worker)
    expect(worker.postMessage).not.toHaveBeenCalled()
    expect(worker.terminate).not.toHaveBeenCalled()
    acquireGPU(config,vi.fn())
    expect(WorkerHandle.active).toBe(worker)
    expect(worker.postMessage).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(12000)
    expect(worker.terminate).not.toHaveBeenCalled()
  })
  it('only primes the context once and transfers ownership to a real save',()=>{
    vi.stubGlobal('location',{hash:'#/tools/er'})
    prepareWorkerScript(true)
    const worker=WorkerHandle.active
    prepareWorkerScript(true)
    expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith({primeContext:true})
    expect(Reflect.get(window,Symbol.for('nkdb.aurora.gpu'))).toBeUndefined()
    const lease=acquireGPU(config,vi.fn())!
    expect(WorkerHandle.active).toBe(worker)
    expect(lease.current).toBe(true)
    expect(worker.postMessage).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(12000)
    expect(worker.terminate).not.toHaveBeenCalled()
  })
  it.each(['route','off','idle','error'])('releases an unused renderer script on %s',reason=>{
    vi.stubGlobal('location',{hash:'#/tools/er'})
    prepareWorkerScript()
    const worker=WorkerHandle.active
    if(reason==='route'){
      location.hash='#/tools/report'
      stopAurora(true)
    }
    if(reason==='off')stopAurora()
    if(reason==='idle')vi.advanceTimersByTime(12000)
    if(reason==='error')worker.dispatchEvent(new Event('error'))
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(worker.postMessage).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    acquireGPU(config)
    expect(WorkerHandle.active).not.toBe(worker)
  })
  const expireWorker=()=>{
    const lease=acquireGPU(config,vi.fn())!
    const worker=WorkerHandle.active
    worker.emit({state:'READY',generation:1,stats:{epoch:1,canDispose:true}})
    lease.release()
    vi.advanceTimersByTime(60000)
    expect(worker.postMessage).toHaveBeenLastCalledWith({dispose:true,generation:1})
    expect(worker.terminate).not.toHaveBeenCalled()
    return worker
  }
  it('waits for the matching disposal response and closes late bitmaps',()=>{
    const worker=expireWorker()
    const bitmap={close:vi.fn()}
    worker.emit({generation:1,bitmap})
    worker.emit({state:'DISPOSED',generation:0})
    worker.emit({state:'READY',generation:1,stats:{epoch:2}})
    expect(bitmap.close).toHaveBeenCalledOnce()
    expect(worker.terminate).not.toHaveBeenCalled()
    worker.emit({state:'DISPOSED',generation:1})
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
    expect(Reflect.get(window,Symbol.for('nkdb.aurora.gpu'))).toBeNull()
  })
  it('bounds unacknowledged disposal and allows a new lease immediately',()=>{
    const worker=expireWorker()
    const next=acquireGPU(config,vi.fn())!
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(WorkerHandle.active).not.toBe(worker)
    vi.advanceTimersByTime(250)
    expect(next.current).toBe(true)
    expect(next.warm).toBe(false)
    expect(WorkerHandle.active.terminate).not.toHaveBeenCalled()
  })
  it('hard terminates a worker that stopped responding',()=>{
    const worker=expireWorker()
    vi.advanceTimersByTime(250)
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
  it('honors forced shutdown during graceful retirement',()=>{
    const worker=expireWorker()
    stopAurora()
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
  it('never sends a disposal message to a lost context',()=>{
    const lease=acquireGPU(config)!
    const worker=WorkerHandle.active
    worker.emit({state:'READY',generation:1,stats:{epoch:1,canDispose:true}})
    worker.emit({state:'CONTEXT_LOST'})
    lease.release()
    vi.advanceTimersByTime(60000)
    expect(worker.postMessage).toHaveBeenCalledOnce()
    expect(worker.terminate).toHaveBeenCalledOnce()
  })
  it('keeps only a released renderer within the workspace without extending idle expiry',()=>{
    const location={hash:'#/tools/projects'}
    Object.assign(window,{location})
    const lease=acquireGPU(config,vi.fn())!
    const worker=WorkerHandle.active
    worker.emit({state:'READY',generation:1,stats:{epoch:1}})
    lease.release()
    vi.advanceTimersByTime(59000)
    window.dispatchEvent(new Event('hashchange'))
    stopAurora(true)
    expect(acquireGPU(config)).toBeUndefined()
    expect(worker.postMessage).toHaveBeenCalledOnce()
    expect(worker.terminate).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    expect(worker.terminate).toHaveBeenCalledOnce()
  })
  it('hands the renderer to the next tool and disposes it on leaving the workspace',()=>{
    const location={hash:'#/tools/er'}
    Object.assign(window,{location})
    const first=acquireGPU(config,vi.fn())!
    const worker=WorkerHandle.active
    worker.emit({state:'READY',generation:1,stats:{epoch:1}})
    first.release()
    location.hash='#/tools/report'
    stopAurora(true)
    window.dispatchEvent(new Event('hashchange'))
    const next=acquireGPU(config,vi.fn())!
    expect(WorkerHandle.active).toBe(worker)
    expect(next.warm).toBe(true)
    worker.emit({state:'READY',generation:2,stats:{epoch:1}})
    next.release()
    location.hash='#/'
    window.dispatchEvent(new Event('hashchange'))
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
  it('cannot retain an active presenter on a tool navigation',()=>{
    Object.assign(window,{location:{hash:'#/tools/projects'}})
    const lose=vi.fn()
    acquireGPU(config,lose)
    WorkerHandle.active.emit({state:'READY',generation:1,stats:{epoch:1}})
    stopAurora(true)
    expect(WorkerHandle.active.terminate).toHaveBeenCalledOnce()
    expect(lose).toHaveBeenCalledExactlyOnceWith({lost:true})
  })
  it('keeps compilation across synthetic resize but retires on a viewport change',()=>{
    Object.assign(window,{innerWidth:config.w,innerHeight:config.h})
    const lease=acquireGPU(config)!
    window.dispatchEvent(new Event('resize'))
    expect(lease.current).toBe(true)
    Object.assign(window,{innerHeight:config.h+1})
    window.dispatchEvent(new Event('resize'))
    expect(lease.current).toBe(false)
    expect(WorkerHandle.active.terminate).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
  it('synchronously cancels warmup and the current presenter before retiring the worker',()=>{
    const loss=vi.fn(),lease=acquireGPU(config,loss)!
    const pending=vi.fn(()=>Reflect.set(window,preparing,null))
    Reflect.set(window,preparing,pending)
    const old=new AbortController(),current=new AbortController()
    const detach=vi.fn(()=>{lease.release();current.abort()})
    const replaced=vi.fn()
    ownSweep(replaced,old.signal)
    ownSweep(detach,current.signal)
    old.abort()
    stopAurora()
    stopAurora()
    expect(pending).toHaveBeenCalledOnce()
    expect(replaced).toHaveBeenCalledOnce()
    expect(detach).toHaveBeenCalledOnce()
    expect(loss).not.toHaveBeenCalled()
    expect(WorkerHandle.active.terminate).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
  it('expires the profile with idle GL resources without canceling a newer preparation',()=>{
    const lease=acquireGPU(config)
    WorkerHandle.active.emit({state:'READY',generation:1,stats:{epoch:1}})
    expect(lease.available).toBe(true)
    const stop=vi.fn()
    Reflect.set(window,preparing,stop)
    vi.advanceTimersByTime(60001)
    expect(Reflect.get(window,signature)).toBeNull()
    expect(Reflect.get(window,preparing)).toBe(stop)
    expect(stop).not.toHaveBeenCalled()
    expect(WorkerHandle.active.terminate).toHaveBeenCalledOnce()
  })
  it('invalidates an old profile when the context is lost and rejects a late bitmap',()=>{
    const onFrame=vi.fn()
    const lease=acquireGPU(config,onFrame)
    WorkerHandle.active.emit({state:'READY',generation:1,stats:{epoch:1}})
    WorkerHandle.active.emit({state:'CONTEXT_LOST'})
    expect(Reflect.get(window,signature)).toBeNull()
    expect(lease.available).toBe(false)
    const bitmap={close:vi.fn()}
    WorkerHandle.active.emit({generation:1,bitmap})
    expect(bitmap.close).toHaveBeenCalledOnce()
    expect(onFrame).toHaveBeenCalledTimes(1)
    expect(onFrame).toHaveBeenCalledWith({lost:true})
  })
  it('releases event-only workers synchronously and detaches the failure listener',()=>{
    const onFrame=vi.fn()
    const lease=acquireGPU(config,onFrame)
    const worker=WorkerHandle.active
    expect('onmessageerror' in worker).toBe(false)
    worker.dispatchEvent(new Event('messageerror'))
    expect(lease.current).toBe(false)
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(onFrame).toHaveBeenCalledExactlyOnceWith({lost:true})
    const late=new Event('messageerror',{cancelable:true})
    worker.dispatchEvent(late)
    expect(late.defaultPrevented).toBe(false)
    expect(worker.terminate).toHaveBeenCalledOnce()
  })
  it('only chooses a shared presenter while a live worker can take over',()=>{
    const cold=acquireGPU(config,vi.fn())
    expect(cold.current).toBe(true)
    expect(cold.available).toBe(false)
    const next=acquireGPU(config,vi.fn())
    expect(cold.current).toBe(false)
    expect(next.current).toBe(true)
    WorkerHandle.active.emit({state:'FALLBACK',reason:'webgl2'})
    expect(next.current).toBe(false)
    expect(next.available).toBe(false)
    const replacement=acquireGPU(config,vi.fn())
    expect(replacement.current).toBe(true)
    replacement.release()
    expect(replacement.current).toBe(false)
  })
})
