import {describe,it,expect,vi} from 'vitest'
import {savePipeline} from '../save-pipeline'
import {catalogueWrites,commitProjects} from '../catalogue-writes'

function deferred(){
  let release!:()=>void
  const pending=new Promise<void>(resolve=>{release=resolve})
  return {pending,release}
}
function fixture(){
  const hooks={
    owner:vi.fn(()=>'local'),epoch:vi.fn(()=>1),dirty:vi.fn(()=>false),
    linked:vi.fn(()=>true),room:()=>undefined,prepare:vi.fn(),flush:vi.fn(),
    local:vi.fn(async()=>true),upload:vi.fn(async()=>{}),
    confirmed:vi.fn(),uploadFailed:vi.fn(),failed:vi.fn(),state:vi.fn()
  }
  return {hooks,flow:savePipeline(hooks)}
}
describe('save pipeline',()=>{
  it('coalesces duplicate requests and confirms only after upload',async()=>{
    const {hooks,flow}=fixture(),started=deferred(),done=deferred()
    hooks.upload.mockImplementation(async()=>{started.release();await done.pending})
    const first=flow.save()
    expect(flow.save()).toBe(first)
    await started.pending
    expect(hooks.confirmed).not.toHaveBeenCalled()
    done.release()
    expect(await first).toBe(true)
    expect(hooks.local).toHaveBeenCalledOnce()
    expect(hooks.confirmed).toHaveBeenCalledOnce()
    expect(flow.pending).toBeUndefined()
  })
  it('separates local failure from a durable save with upload pending',async()=>{
    const {hooks,flow}=fixture()
    hooks.local.mockResolvedValueOnce(false)
    expect(await flow.save()).toBe(false)
    expect(hooks.upload).not.toHaveBeenCalled()
    hooks.upload.mockRejectedValueOnce(Error('offline'))
    expect(await flow.save()).toBe(false)
    expect(hooks.uploadFailed).toHaveBeenCalledOnce()
    expect(hooks.confirmed).not.toHaveBeenCalled()
  })
  it('does not send a stale local commit to a new account',async()=>{
    const {hooks,flow}=fixture()
    const result=flow.save()
    hooks.owner.mockReturnValue('different')
    expect(await result).toBe(false)
    expect(hooks.upload).not.toHaveBeenCalled()
    expect(hooks.confirmed).not.toHaveBeenCalled()
  })
  it('refuses success after switching accounts during upload',async()=>{
    const {hooks,flow}=fixture()
    hooks.upload.mockImplementationOnce(async()=>{hooks.owner.mockReturnValue('different')})
    expect(await flow.save()).toBe(false)
    expect(hooks.confirmed).not.toHaveBeenCalled()
    expect(hooks.uploadFailed).not.toHaveBeenCalled()
  })
  it('keeps the durable result when the feedback surface disappears',async()=>{
    const {hooks,flow}=fixture()
    hooks.confirmed.mockImplementationOnce(()=>{throw Error('detached')})
    expect(await flow.save()).toBe(true)
    expect(hooks.failed).not.toHaveBeenCalled()
    expect(flow.pending).toBeUndefined()
  })
  it('queues a later edit and only acknowledges that request',async()=>{
    const {hooks,flow}=fixture()
    const first=flow.save()
    hooks.dirty.mockReturnValue(true)
    hooks.epoch.mockReturnValue(2)
    hooks.local.mockImplementationOnce(async()=>{hooks.dirty.mockReturnValue(false);return true})
    const second=flow.save()
    expect(await first).toBe(false)
    expect(await second).toBe(true)
    expect(hooks.local).toHaveBeenCalledTimes(2)
    expect(hooks.confirmed).toHaveBeenCalledOnce()
  })
  it('requires all room members and never emits a local confirmation in a room',async()=>{
    const {hooks}=fixture()
    const room={saveTogether:vi.fn(async()=>({saved:1,total:2}))}
    const flow=savePipeline({...hooks,room:()=>room})
    expect(await flow.save()).toBe(false)
    room.saveTogether.mockResolvedValueOnce({saved:2,total:2})
    expect(await flow.save()).toBe(true)
    expect(hooks.local).not.toHaveBeenCalled()
    expect(hooks.confirmed).not.toHaveBeenCalled()
  })
})
describe('catalogue transaction',()=>{
  const key='deepdb:2:projects',rows=[{id:'p',name:'Project',updated:1}]
  const changed=()=>Error('stale')
  function fixture(){
    const data=new Map([[key,JSON.stringify(rows)]])
    const storage={
      getItem:(k:string)=>data.get(k)??null,
      setItem:(k:string,v:string)=>data.set(k,v),
      removeItem:(k:string)=>data.delete(k)
    } as unknown as Storage
    return {storage,data}
  }
  it('protects another writer while restoring previous writes in reverse',()=>{
    const {storage,data}=fixture()
    const tx=catalogueWrites(storage,changed)
    tx.stage('draft',null,'changed')
    tx.stageJSON(key,JSON.stringify(rows),[])
    tx.stage('moves',null,'[]')
    tx.apply()
    data.set(key,'newer')
    expect(()=>tx.verify()).toThrow('stale')
    expect(tx.rollback()).toHaveLength(1)
    expect([...data]).toEqual([[key,'newer']])
  })
  it('refuses stale input and restores durable storage after a failed flush',async()=>{
    const {storage,data}=fixture()
    const flush=vi.fn(async()=>{}).mockRejectedValueOnce(Error('disk'))
    await expect(commitProjects(storage,flush,changed,[],rows)).rejects.toThrow('stale')
    expect(flush).not.toHaveBeenCalled()
    await expect(commitProjects(storage,flush,changed,rows,[])).rejects.toThrow('disk')
    expect(flush).toHaveBeenCalledTimes(2)
    expect(data.get(key)).toBe(JSON.stringify(rows))
  })
})
