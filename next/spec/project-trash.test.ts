import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import {catalogue} from '../workspace-state'
import {trashProjects} from '../project-trash'
import type {Project} from '../projects'

describe('reviewed project deletion and restore',()=>{
  const key='deepdb:2:projects'
  const original=[{id:'home',name:'Home',updated:1},{id:'a',name:'A',updated:2},{id:'b',name:'B',updated:3}]
  const store=new Map<string,string>()
  const rows=():Project[]=>JSON.parse(store.get(key)!)
  const storage={
    getItem:(k:string)=>store.get(k)??null,
    setItem:(k:string,v:string)=>store.set(k,v),
    removeItem:(k:string)=>store.delete(k)
  } as unknown as Storage
  const flush=vi.fn(async()=>{})
  const linked=vi.fn(()=>false)
  const r=catalogue(storage,rows,'home',en=>en,flush)
  const write=(selection:Project[],deleted:boolean,prepare?:()=>Promise<void>)=>
    trashProjects(r,rows,en=>en,selection,deleted,()=>true,prepare)
  beforeEach(()=>{
    store.set(key,JSON.stringify(original))
    vi.stubGlobal('navigator',{})
    vi.stubGlobal('NKStorage',{boundProject:linked})
  })
  afterEach(()=>{store.clear();vi.unstubAllGlobals();vi.resetAllMocks()})
  it('applies each reviewed batch in a single durable write',async()=>{
    const removed=await write(rows().slice(1),true)
    expect(removed).toEqual(rows().slice(1))
    expect(removed.every(p=>p.deleted&&p.deletedAt===removed[0].deletedAt)).toBe(true)
    await write(removed,false)
    expect(rows().some(p=>p.deleted)).toBe(false)
    expect(flush).toHaveBeenCalledTimes(2)
  })
  it('rejects a stale undo even if the second deletion has the same timestamp',async()=>{
    const removed=await write(rows().slice(1),true)
    const other=rows()
    other[1].updated++
    store.set(key,JSON.stringify(other))
    await expect(write(removed,false)).rejects.toThrow()
    expect(rows()).toEqual(other)
  })
  it('checks the sync binding again after asynchronous preparation',async()=>{
    await expect(write(rows().slice(1),true,async()=>{linked.mockReturnValue(true)})).rejects.toThrow()
    expect(rows()).toEqual(original)
    expect(flush).not.toHaveBeenCalled()
  })
  it('never rolls a later edit back after a failed native write',async()=>{
    const newer=original.map(p=>({...p,updated:20}))
    flush.mockImplementationOnce(async()=>{store.set(key,JSON.stringify(newer));throw Error('disk')})
    await expect(write(rows().slice(1),true)).rejects.toThrow()
    expect(rows()).toEqual(newer)
  })
  it('protects the entire batch when one project is moving',async()=>{
    const target=r.add('To')
    r.plan(['a'],target)
    await expect(write(rows().slice(1),true)).rejects.toThrow()
    expect(rows()).toEqual(original)
  })
})
