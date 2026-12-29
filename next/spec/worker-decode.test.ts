import {afterEach,beforeEach,expect,it,vi} from 'vitest'

vi.mock('../performance-profile',()=>({currentProfile:()=>'fast',economical:()=>false}))

class DecodeFailure extends EventTarget{
  static instances:DecodeFailure[]=[]
  constructor(){super();DecodeFailure.instances.push(this)}
  terminate=vi.fn()
  postMessage(){queueMicrotask(()=>this.dispatchEvent(new Event('messageerror')))}
}
beforeEach(()=>{
  DecodeFailure.instances=[]
  vi.stubGlobal('Worker',DecodeFailure)
  vi.stubGlobal('document',{baseURI:'http://localhost/'})
  vi.stubGlobal('navigator',{hardwareConcurrency:4})
  vi.stubGlobal('window',{Worker:DecodeFailure,setTimeout})
})
afterEach(()=>{vi.unstubAllGlobals()})

it('releases failed JSON decoders and pumps queued reads without waiting for the watchdog',async()=>{
  const {readJson}=await import('../json-reader')
  const jobs=[1,2].map(n=>readJson(new Blob([JSON.stringify({n}),' '.repeat(524288)])))
  expect(await Promise.all(jobs)).toEqual([{n:1},{n:2}])
  expect(DecodeFailure.instances).toHaveLength(2)
  for(const w of DecodeFailure.instances)expect(w.terminate).toHaveBeenCalledOnce()
})
it('resolves all pending compute jobs using their own inputs after a decode error',async()=>{
  const api=await import('../compute-dispatch')
  api.registerComputeFallback('parse-json',value=>JSON.parse(String(value)))
  const jobs=['1','2'].map(value=>api.runCompute('parse-json',value,{noCache:true}))
  expect(await Promise.all(jobs)).toEqual([1,2])
  expect(DecodeFailure.instances).toHaveLength(1)
  expect(DecodeFailure.instances[0].terminate).toHaveBeenCalledOnce()
  expect(api.computeStats()).toMatchObject({workerActive:false,timeouts:0,syncFallbacks:2})
})
