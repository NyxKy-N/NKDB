import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest'
import {acquireGPU} from '../device-sync/aurora-pool.js'

class Surface {
  static created:Surface[]=[]
  onmessage?: (event:{data:unknown})=>void
  onmessageerror?: ((event:Event)=>void)|null
  terminate=vi.fn()
  postMessage=vi.fn()
  constructor(){Surface.created.push(this)}
  emit(data:unknown){this.onmessage?.({data})}
}
const config={w:800,h:600,width:1600,height:1200,radius:20,depth:10,halfArc:24}
describe('shared light renderer ownership',()=>{
  let density:EventTarget
  beforeEach(()=>{
    Surface.created=[]
    density=new EventTarget()
    vi.useFakeTimers()
    vi.stubGlobal('window',Object.assign(new EventTarget(),{Worker:Surface,OffscreenCanvas:class {},WebGL2RenderingContext:class {},devicePixelRatio:2}))
    vi.stubGlobal('Worker',Surface)
    vi.stubGlobal('navigator',{deviceMemory:8})
    vi.stubGlobal('document',Object.assign(new EventTarget(),{baseURI:'http://localhost/'}))
    vi.stubGlobal('matchMedia',(query:string)=>query.includes('resolution')?density:new EventTarget())
  })
  afterEach(()=>{
    window.dispatchEvent(new Event('pagehide'))
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  it.each(['resolution','forced-colors'])('retires a partial pool when %s listener setup fails',feature=>{
    const reject={addEventListener(){throw new Error('unsupported listener')}}
    vi.stubGlobal('matchMedia',(query:string)=>query.includes(feature)?reject:density)
    const receiver=vi.fn()
    expect(acquireGPU(config,receiver)).toBeUndefined()
    const abandoned=Surface.created[0]
    expect(abandoned.terminate).toHaveBeenCalledOnce()
    expect(abandoned.postMessage).not.toHaveBeenCalled()
    expect(receiver).not.toHaveBeenCalled()
    expect(Reflect.get(window,Symbol.for('nkdb.aurora.gpu'))).toBeNull()
    expect(Reflect.get(window,Symbol.for('nkdb.aurora.stats'))).toMatchObject({state:'FALLBACK',reason:'listener'})
    expect(vi.getTimerCount()).toBe(0)
    vi.stubGlobal('matchMedia',()=>new EventTarget())
    const replacement=acquireGPU(config,receiver)
    density.dispatchEvent(new Event('change'))
    expect(replacement.current).toBe(true)
    expect(Surface.created).toHaveLength(2)
    expect(abandoned.terminate).toHaveBeenCalledOnce()
  })
  it('lets an active lease outlive the low-memory idle timer and expires it after release',()=>{
    vi.stubGlobal('navigator',{deviceMemory:4})
    acquireGPU(config)
    vi.advanceTimersByTime(14999)
    const lease=acquireGPU(config,vi.fn())
    const worker=Surface.created[0]
    vi.advanceTimersByTime(15001)
    expect(lease.current).toBe(true)
    lease.release()
    vi.advanceTimersByTime(14999)
    expect(worker.terminate).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
  it('discards late frames, retires old presenters and guards a live save against warmup',()=>{
    const old=acquireGPU(config,vi.fn())
    const receive=vi.fn()
    const active=acquireGPU(config,receive)
    const worker=Surface.created[0]
    worker.emit({state:'READY',generation:2,stats:{epoch:1}})
    expect(old.available).toBe(false)
    expect(active.available).toBe(true)
    old.release()
    const bitmap={close:vi.fn()}
    worker.emit({generation:1,bitmap})
    expect(bitmap.close).toHaveBeenCalledOnce()
    expect(receive).not.toHaveBeenCalled()
    acquireGPU({...config,width:2560})
    expect(Surface.created).toHaveLength(1)
    expect(active.send(1,.5)).toBe(true)
    active.release()
    vi.advanceTimersByTime(60001)
    expect(worker.terminate).toHaveBeenCalledOnce()
  })
  it('waits for a restored renderer and releases it on independent DPR change',()=>{
    const receive=vi.fn()
    const active=acquireGPU(config,receive)
    const worker=Surface.created[0]
    worker.emit({state:'READY',generation:1,stats:{epoch:1}})
    worker.emit({state:'CONTEXT_LOST'})
    expect(receive).toHaveBeenCalledWith({lost:true})
    expect(active.send(1,.25)).toBe(false)
    worker.emit({state:'READY',generation:1,stats:{epoch:3}})
    expect(active.send(2,.5)).toBe(true)
    density.dispatchEvent(new Event('change'))
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(active.send(3,.75)).toBe(false)
  })
  it('rejects untagged bitmaps and stops the worker on a deserialization failure',()=>{
    const receive=vi.fn()
    const lease=acquireGPU(config,receive)
    const worker=Surface.created[0]
    worker.emit({state:'READY',generation:1,stats:{epoch:1}})
    const close=vi.fn()
    worker.emit({bitmap:{close}})
    expect(close).toHaveBeenCalledOnce()
    expect(receive).not.toHaveBeenCalled()
    const late=worker.onmessage
    worker.onmessageerror?.(new Event('messageerror'))
    expect(lease.current).toBe(false)
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(worker.onmessageerror).toBeNull()
    expect(receive).toHaveBeenCalledExactlyOnceWith({lost:true})
    late?.({data:{generation:1,bitmap:{close}}})
    expect(close).toHaveBeenCalledTimes(2)
    expect(receive).toHaveBeenCalledOnce()
  })
  it('detaches the old lease before notifying a failing receiver',()=>{
    const lease=acquireGPU(config,()=>{throw new Error('failed recovery')})
    const worker=Surface.created[0]
    worker.emit({state:'READY',generation:1,stats:{epoch:1}})
    worker.postMessage.mockImplementationOnce(()=>{throw new Error('failed transfer')})
    expect(lease.send(1,.2)).toBe(false)
    expect(lease.current).toBe(false)
    expect(Reflect.get(window,Symbol.for('nkdb.aurora.gpu'))).toBeNull()
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
  it('keeps only the pool installed by a synchronous recovery during layout replacement',()=>{
    const next={...config,width:2560}
    const lease=acquireGPU(config,()=>acquireGPU(next,vi.fn()))
    expect(acquireGPU(next,vi.fn())).toBeUndefined()
    expect(lease.current).toBe(false)
    expect(Surface.created).toHaveLength(2)
    const [old,recovered]=Surface.created
    expect(old.terminate).toHaveBeenCalledOnce()
    expect(recovered.terminate).not.toHaveBeenCalled()
    window.dispatchEvent(new Event('resize'))
    expect(recovered.terminate).toHaveBeenCalledOnce()
  })
  it.each(['pagehide','hashchange','blur','resize','nk:motion','nk:room-motion','visibilitychange'])(
    'retires the pool and cancels idle cleanup on %s',event=>{
      acquireGPU(config)
      const target=event==='visibilitychange'?document:window
      target.dispatchEvent(new Event(event))
      expect(Surface.created[0].terminate).toHaveBeenCalledOnce()
      expect(vi.getTimerCount()).toBe(0)
    })
})
