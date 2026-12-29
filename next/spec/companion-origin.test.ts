import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import {forgetService,selectService,selectedService,serviceHint} from '../device-sync/account.js'

const storage=vi.hoisted(()=>({store:vi.fn()}))
vi.mock('../device-sync/vault.js',async original=>({
  ...await original<typeof import('../device-sync/vault.js')>(),store:storage.store
}))

describe('Companion service selection across process death',()=>{
  const first='https://one.invalid',second='https://two.invalid'
  const pref='nkdb:account-origin:1'
  const cache=new Map<string,string>()
  const durable=new Map<string,unknown>()
  const db={
    put:vi.fn(async(k:string,v:unknown)=>{durable.set(k,v)}),
    get:vi.fn(async(k:string)=>durable.get(k)),close:vi.fn()
  }
  beforeEach(()=>{
    storage.store.mockResolvedValue(db)
    vi.stubGlobal('window',{NKCompanion:{}})
    vi.stubGlobal('navigator',{locks:{request:(_key:string,run:()=>unknown)=>run()}})
    vi.stubGlobal('localStorage',{getItem:(key:string)=>cache.get(key)??null,
      setItem:(key:string,value:string)=>cache.set(key,value)})
  })
  afterEach(()=>{
    cache.clear()
    durable.clear()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })
  it('restores a committed choice after the WebView cache is lost',async()=>{
    await selectService(first)
    cache.clear()
    expect(await selectedService()).toBe(first)
    expect(cache.get(pref)).toBe(first)
    expect([...durable.values()]).toEqual([{version:1,origin:first}])
    expect(db.close).toHaveBeenCalledTimes(2)
  })
  it('does not reselect the old origin on late logout or stale localStorage',async()=>{
    await selectService(first)
    await selectService(second)
    await forgetService(first)
    cache.set(pref,first)
    expect(await selectedService()).toBe(second)
    await forgetService(second)
    cache.set(pref,first)
    expect(await selectedService()).toBeNull()
  })
  it('keeps legacy choice only when the independent record is absent',async()=>{
    cache.set(pref,first)
    expect(await selectedService()).toBe(first)
    await forgetService(first)
    expect(await selectedService()).toBeNull()
  })
  it('rejects a failed selection without advertising it to the UI',async()=>{
    await selectService(first)
    db.put.mockRejectedValueOnce(Error('quota'))
    await expect(selectService(second)).rejects.toThrow('quota')
    expect(cache.get(pref)).toBe(first)
    expect(await selectedService()).toBe(first)
    expect(db.close).toHaveBeenCalledTimes(3)
  })
  it.each(['https://name@one.invalid','https://two.invalid/path','http://two.invalid'])(
    'rejects invalid URLs at selection and recovery (%s)',async value=>{
      cache.set(pref,first)
      await expect(selectService(value)).rejects.toThrow('HTTPS')
      durable.set('current',{version:1,origin:value})
      expect(await selectedService()).toBeNull()
    })
  it('keeps the committed choice and UI aligned when the WebView mirror is full',async()=>{
    await selectService(first)
    const write=vi.spyOn(localStorage,'setItem').mockImplementation(()=>{
      throw new DOMException('quota','QuotaExceededError')
    })
    try{
      await selectService(second)
      expect(cache.get(pref)).toBe(first)
      expect(serviceHint()).toBe(second)
      expect(await selectedService()).toBe(second)
      expect(serviceHint()).toBe(second)
      await forgetService(second)
      expect(await selectedService()).toBeNull()
    }finally{write.mockRestore()}
  })
  it('still reports failed writes when the browser has no durable selection store',async()=>{
    vi.stubGlobal('window',{})
    const write=vi.spyOn(localStorage,'setItem').mockImplementation(()=>{throw Error('quota')})
    try{
      await expect(selectService(first)).rejects.toThrow('quota')
      expect(storage.store).not.toHaveBeenCalled()
    }finally{write.mockRestore()}
  })
  it('leaves normal browser storage unchanged',async()=>{
    vi.stubGlobal('window',{})
    await selectService(first)
    await forgetService(first)
    expect(await selectedService()).toBe(first)
    expect(storage.store).not.toHaveBeenCalled()
  })
})
