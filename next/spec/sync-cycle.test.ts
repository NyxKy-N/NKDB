import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import {companionService,engine} from '../device-sync/engine.js'

// Keep the real sync scheduler, active policy, lease and callback order.
// Simulate only its IO boundaries. The production protocol has its own tests.
const io=vi.hoisted(()=>({
  repo:vi.fn(),transport:vi.fn(),discovery:vi.fn()
}))
vi.mock('../device-sync/lan.js',()=>({nativeLan:true,discovery:io.discovery}))
vi.mock('../device-sync/link.js',()=>({transport:io.transport}))
vi.mock('../device-sync/vault.js',async importOriginal=>({
  ...await importOriginal<typeof import('../device-sync/vault.js')>(),vault:io.repo
}))

async function setup(){
  const win=Object.assign(new EventTarget(),{RTCPeerConnection:class {},CompressionStream:class {},
    DecompressionStream:class {},WS:{hasUnsaved:()=>false,isTemporary:()=>false,
      list:()=>[{id:'test'}],readProject:vi.fn()}})
  vi.stubGlobal('window',win)
  // In a browser window.WS and the global WS identifier refer to the
  // same service. Vitest's Node global is distinct from this EventTarget.
  vi.stubGlobal('WS',win.WS)
  vi.stubGlobal('document',Object.assign(new EventTarget(),{hidden:false}))
  vi.stubGlobal('navigator',{onLine:true,locks:{request:(...args:unknown[])=>{
    const execute=args.at(-1) as (lock:object)=>unknown
    return Promise.resolve(execute({}))
  }}})
  const values=new Map<string,unknown>([['prefs',{enabled:true,background:true,lan:true,accept:true,blocked:[],paused:[],
    scope:'selected',existing:[],trim:false}]])
  const db={
    get:vi.fn(async(key:string)=>values.get(key)),
    put:vi.fn(async(key:string,value:unknown)=>{values.set(key,value)}),
    del:vi.fn(async(key:string)=>{values.delete(key)}),
    list:vi.fn(async()=>[{local:'test',project:'project'}])
  }
  const peers={links:new Map(),close:vi.fn(),update:vi.fn(),push:vi.fn()}
  io.repo.mockResolvedValue({db})
  io.transport.mockReturnValue(peers)
  const response={devices:[{id:'owner',status:'trusted'}],signals:[{type:'offer'}],now:Date.now(),bound:[]}
  const session={account:'test',ticket:'test'}
  const client={who:{id:'owner'},endpoint:'https://fixture.invalid',session,
    current:vi.fn(async()=>session),api:vi.fn().mockResolvedValue(response)}
  const run=await engine(client,vi.fn())
  return {run,client,values,response,win,peers,db}
}

describe('device sync poll ownership',()=>{
  beforeEach(()=>{vi.useFakeTimers()})
  afterEach(()=>{
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.resetAllMocks()
  })
  it.each(['pending','stop','403','503'])('coalesces Refresh during a poll and respects %s',async mode=>{
    const {run,client,response,win}=await setup()
    win.WS.list=()=>[]
    let release!:(v:unknown)=>void,entered!:()=>void
    const started=new Promise<void>(ok=>{entered=ok})
    client.api.mockImplementationOnce(()=>new Promise(ok=>{release=ok;entered()}))
    try{
      const first=run.tick()
      await started
      const next=run.tick(),also=run.tick()
      expect(next).toBe(also)
      expect(client.api).toHaveBeenCalledTimes(1)
      if(mode==='stop'){
        run.stop()
        await next
      }else if(mode==='pending'){
        client.api.mockResolvedValueOnce({...response,devices:[...response.devices,{id:'new',status:'pending'}]})
      }else if(mode==='503')client.api.mockRejectedValueOnce(Error('503'))
      release(mode==='403'?Promise.reject(Error('403')):response)
      await Promise.all([first,next,also])
      expect(client.api).toHaveBeenCalledTimes(mode==='403'||mode==='stop'?1:2)
      if(mode==='pending')expect(run.devices.at(-1)?.status).toBe('pending')
      if(mode==='503'||mode==='403')expect(run.status).toBe(mode)
    }finally{run.stop()}
  })
  it('distributes a consumed signal even if local workspace collection fails',async()=>{
    const {run,peers,win,response}=await setup()
    win.WS.readProject.mockRejectedValueOnce(Error('QUOTA'))
    try{
      await run.tick()
      expect(peers.update).toHaveBeenCalledWith(response.signals)
      expect(run.status).toBe('QUOTA')
      expect(peers.push).not.toHaveBeenCalled()
    }finally{run.stop()}
  })
  it.each(['stop','disable','suspend'])('ignores a late grant after %s',async mode=>{
    const {run,client,response,peers,values}=await setup()
    let release!:(v:unknown)=>void,entered!:()=>void
    const started=new Promise<void>(ok=>{entered=ok})
    client.api.mockImplementationOnce(()=>new Promise(ok=>{release=ok;entered()}))
    try{
      const poll=run.tick()
      await started
      if(mode==='stop')run.stop()
      if(mode==='disable')await run.configure({enabled:false})
      if(mode==='suspend')document.dispatchEvent(new Event('freeze'))
      release({...response,lan:'test'})
      await poll
      expect(values.has('grant')).toBe(false)
      expect(io.discovery).not.toHaveBeenCalled()
      expect(peers.update).not.toHaveBeenCalled()
      expect(peers.push).not.toHaveBeenCalled()
    }finally{run.stop()}
  })
  it('closes the newly allocated discovery transport on suspension and recovers on resume',async()=>{
    const {run,client,win,peers,response}=await setup()
    const lan={poll:vi.fn(),close:vi.fn()}
    client.api.mockResolvedValueOnce({...response,lan:'test'})
    io.discovery.mockImplementationOnce(async()=>{
      document.dispatchEvent(new Event('freeze'))
      return lan
    })
    try{
      await run.tick()
      expect(lan.close).toHaveBeenCalledOnce()
      expect(lan.poll).not.toHaveBeenCalled()
      expect(peers.update).not.toHaveBeenCalled()
      win.WS.list=()=>[]
      document.dispatchEvent(new Event('resume'))
      await vi.advanceTimersByTimeAsync(610)
      expect(peers.update).toHaveBeenCalledOnce()
      expect(run.status).toBe('trusted')
    }finally{run.stop()}
  })
  it('keeps the original revocation error even if grant cleanup fails',async()=>{
    const {run,client,db,peers}=await setup()
    client.api.mockRejectedValueOnce(Error('403'))
    db.del.mockRejectedValueOnce(Error('quota'))
    try{
      await run.tick()
      expect(run.status).toBe('403')
      expect(peers.close).toHaveBeenCalled()
      expect(peers.update).not.toHaveBeenCalled()
    }finally{run.stop()}
  })
  it.each([true,false])('rechecks the local session on signal refusal (trusted=%s)',async trusted=>{
    const {run,client,response,db,peers}=await setup()
    peers.update.mockRejectedValueOnce(Error('403'))
    client.api.mockResolvedValueOnce(response)
    if(!trusted)client.api.mockRejectedValueOnce(Error('403'))
    try{
      await run.tick()
      expect(client.api).toHaveBeenLastCalledWith('poll',{observer:true,active:false})
      expect(db.del).toHaveBeenCalledWith('grant')
      expect(peers.close).toHaveBeenCalled()
      expect(peers.push).not.toHaveBeenCalled()
      expect(run.status).toBe(trusted?'trusted':'403')
    }finally{run.stop()}
  })
  it('keeps an existing Companion notification across one failed poll and stops it on revocation',async()=>{
    const {run,client,win}=await setup()
    win.WS.list=()=>[]
    const service=vi.fn(),notify=companionService(service)
    try{
      await run.tick()
      notify(run)
      client.api.mockRejectedValueOnce(Error('503'))
      await run.tick()
      notify(run)
      expect(run.networkInterrupted).toBe(true)
      expect(run.status).toBe('503')
      await run.tick()
      notify(run)
      expect(run.networkInterrupted).toBe(false)
      expect(service.mock.calls).toEqual([[true]])
      client.api.mockRejectedValueOnce(Error('403'))
      await run.tick()
      notify(run)
      expect(run.networkInterrupted).toBe(false)
      expect(service.mock.calls).toEqual([[true],[false]])
    }finally{run.stop()}
  })
})

describe('Companion foreground notification ownership',()=>{
  beforeEach(()=>{vi.useFakeTimers()})
  afterEach(()=>{vi.clearAllTimers();vi.useRealTimers()})
  const session=()=>({prefs:{enabled:true,background:true},status:'trusted',
    networkInterrupted:false,signal:new AbortController().signal})
  it('does not start while offline and repeated retries cannot extend the window',()=>{
    const service=vi.fn(),notify=companionService(service)
    const run=session()
    notify({...run,status:'offline',networkInterrupted:true})
    expect(service).not.toHaveBeenCalled()
    notify(run)
    Object.assign(run,{status:'offline',networkInterrupted:true})
    notify(run)
    vi.advanceTimersByTime(119999)
    notify(run)
    expect(service.mock.calls).toEqual([[true]])
    vi.advanceTimersByTime(1)
    notify(run)
    expect(service.mock.calls).toEqual([[true],[false]])
  })
  it.each(['401','403','signed-out','revoked','pending'])('stops immediately on %s',status=>{
    const service=vi.fn(),notify=companionService(service)
    const run=session()
    notify(run)
    Object.assign(run,{status:'offline',networkInterrupted:true})
    notify(run)
    run.status=status
    notify(run)
    expect(service.mock.calls).toEqual([[true],[false]])
    expect(vi.getTimerCount()).toBe(0)
  })
  it.each(['disable','opt-out','abort','switch'])('never carries service ownership across %s',reason=>{
    const service=vi.fn(),notify=companionService(service)
    const controller=new AbortController(),run={...session(),signal:controller.signal}
    notify(run)
    Object.assign(run,{status:'offline',networkInterrupted:true})
    notify(run)
    if(reason==='abort')controller.abort()
    if(reason==='disable')run.prefs.enabled=false
    if(reason==='opt-out')run.prefs.background=false
    notify(reason==='switch'?{...run}:run)
    expect(service.mock.calls).toEqual([[true],[false]])
    expect(vi.getTimerCount()).toBe(0)
  })
})
