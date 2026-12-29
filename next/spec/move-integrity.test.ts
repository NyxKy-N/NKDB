import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import {catalogue,lockedCatalogue} from '../workspace-state'

describe('workspace move confirmation and interrupted commit',()=>{
  const catalog='deepdb:2:projects',pending='deepdb:2:moves',spaces='deepdb:2:spaces'
  const move={id:'p',from:'local',to:'target',updated:7}
  const transfer=vi.fn(async(_moves:unknown,_finish:boolean)=>{})
  const data=new Map<string,string>()
  const rows=()=>JSON.parse(data.get(catalog)!)
  const storage={
    getItem:(key:string)=>data.get(key)??null,
    setItem:(key:string,value:string)=>data.set(key,value),
    removeItem:(key:string)=>data.delete(key)
  } as unknown as Storage
  const flush=vi.fn(async()=>{})
  const r=catalogue(storage,rows,'home',en=>en,flush)
  beforeEach(()=>{
    data.set(catalog,JSON.stringify([{id:'home',name:'Home',updated:2},{id:'p',name:'P',updated:7}]))
    data.set(spaces,JSON.stringify([{id:'local',name:'Local',auto:true,cloud:{uid:'s'}},
      {id:'target',name:'First',auto:false},{id:'other',name:'Second',auto:false}]))
    data.set(pending,JSON.stringify([move]))
    vi.stubGlobal('navigator',{})
    vi.stubGlobal('window',{NKStorage:{boundProject:()=>false},nkSpaces:{transfer}})
  })
  afterEach(()=>{data.clear();vi.unstubAllGlobals();vi.resetAllMocks()})
  const localOnly=()=>{
    const available=r.spaces()
    delete available[0].cloud
    data.set(spaces,JSON.stringify(available))
  }
  it('passes results and errors through the catalogue lock without rejecting its callback',async()=>{
    vi.stubGlobal('navigator',{locks:{request:async(key:string,run:()=>Promise<unknown>)=>{
      expect(key).toBe('nkdb:catalog')
      return run().catch(()=>{throw Error('rejected inside lock')})
    }}})
    await expect(lockedCatalogue(async()=>17)).resolves.toBe(17)
    await expect(lockedCatalogue(async()=>{throw Error('failed write')})).rejects.toThrow('failed write')
  })
  it('publishes the local destination and clears the plan in one native write',async()=>{
    localOnly()
    const writes:unknown[]=[]
    flush.mockImplementation(async()=>{writes.push([rows()[1].workspaceId,r.plans().length])})
    await r.commitMoves()
    expect(writes).toEqual([[undefined,1],['target',0]])
    expect(transfer).not.toHaveBeenCalled()
  })
  it('reopens a failed local commit and cleans up without overwriting later edits',async()=>{
    localOnly()
    flush.mockResolvedValueOnce(undefined).mockRejectedValueOnce(Error('disk'))
    await expect(r.commitMoves()).rejects.toThrow('disk')
    expect(r.plans()).toEqual([move])
    const current=rows()
    expect(current[1].workspaceId).toBe('target')
    Object.assign(current[1],{updated:11,name:'Edited after recovery'})
    data.set(catalog,JSON.stringify(current))
    const reopened=catalogue(storage,rows,'home',en=>en,flush)
    const write=vi.spyOn(storage,'setItem')
    try{
      await reopened.commitMoves()
      expect(write).not.toHaveBeenCalled()
      expect(rows()).toEqual(current)
      expect(reopened.plans()).toEqual([])
      reopened.plan(['home'],'other')
      expect(reopened.plans()[0].id).toBe('home')
    }finally{write.mockRestore()}
  })
  it('preserves obsolete plans and updates only the exact saved source revision',async()=>{
    localOnly()
    const edits=new Map([['p',{from:'local',before:7,after:9}]])
    const stale={...move,updated:5},other={...move,from:'other'}
    expect(r.refreshPlans([stale,other],edits)).toEqual([stale,other])
    const initial=r.plans()
    const fresh=r.refreshPlans(initial,edits)
    expect(initial).toEqual([move])
    const projects=rows()
    Object.assign(projects[1],{name:'Renamed',updated:9})
    data.set(catalog,JSON.stringify(projects))
    await expect(r.commitMoves(initial)).rejects.toThrow()
    data.set(pending,JSON.stringify(fresh))
    await r.commitMoves(fresh)
    expect(rows()[1]).toMatchObject({name:'Renamed',workspaceId:'target',updated:9})
  })
  it('keeps strict version checks at cloud destinations and rejects stale source deletions',async()=>{
    const projects=rows()
    Object.assign(projects[1],{workspaceId:'target',updated:10})
    data.set(catalog,JSON.stringify(projects))
    await expect(r.commitMoves()).rejects.toThrow()
    expect(r.plans()).toEqual([move])
    expect(transfer).not.toHaveBeenCalled()
  })
  it('recovers local edits in a mixed batch without sending those projects to the cloud',async()=>{
    const projects=rows()
    projects.push({id:'local-copy',name:'Edited',workspaceId:'other',updated:9})
    data.set(catalog,JSON.stringify(projects))
    data.set(pending,JSON.stringify([move,{id:'local-copy',from:'target',to:'other',updated:8}]))
    await r.commitMoves()
    expect(transfer.mock.calls.map(([moves,finish])=>[moves,finish])).toEqual([[[move],false],[[move],true]])
    expect(rows()[2]).toEqual(projects[2])
    expect(r.plans()).toEqual([])
  })
  it('moves within the visible favorite group without swapping a hidden row',()=>{
    r.change('target',{favorite:true})
    r.change('local',{},1)
    expect(r.spaces().map(s=>s.id)).toEqual(['other','target','local'])
    expect(()=>r.change('other',{},1,'target')).toThrow()
    r.change('other',{},1,'local')
    expect(r.spaces().map(s=>s.id)).toEqual(['local','target','other'])
  })
  it('refuses ambiguous project ownership before touching either cloud',async()=>{
    data.set(catalog,JSON.stringify([...rows(),{id:'p',name:'Duplicate',updated:7}]))
    await expect(r.commitMoves()).rejects.toThrow()
    expect(transfer).not.toHaveBeenCalled()
    expect(r.plans()).toEqual([move])
  })
  it('blocks publication when sync reconnects while staging the destination',async()=>{
    let linked=false
    vi.stubGlobal('window',{NKStorage:{boundProject:()=>linked},nkSpaces:{transfer}})
    transfer.mockImplementationOnce(async()=>{linked=true})
    await expect(r.commitMoves()).rejects.toThrow()
    expect(rows()[1].workspaceId).toBeUndefined()
    expect(transfer.mock.calls.map(c=>c[1])).toEqual([false])
    expect(r.plans()).toEqual([move])
  })
  it('does not execute a different move inserted during the first flush',async()=>{
    flush.mockImplementationOnce(async()=>{r.plan(['p'],'other')})
    await expect(r.commitMoves()).rejects.toThrow()
    expect(r.plans()[0].to).toBe('other')
    expect(rows()[1].workspaceId).toBeUndefined()
    expect(transfer).not.toHaveBeenCalled()
  })
  it('keeps recovery and does not publish source deletion if ownership changes during flush',async()=>{
    flush.mockResolvedValueOnce(undefined).mockImplementationOnce(async()=>{
      const next=rows()
      next[1].workspaceId='other'
      data.set(catalog,JSON.stringify(next))
    })
    await expect(r.commitMoves()).rejects.toThrow()
    expect(rows()[1].workspaceId).toBe('other')
    expect(r.plans()).toEqual([move])
    expect(transfer.mock.calls.map(c=>c[1])).toEqual([false])
  })
  it('restores a pending plan on final disk failure and retries idempotently',async()=>{
    flush.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined).mockRejectedValueOnce(Error('disk'))
    await expect(r.commitMoves()).rejects.toThrow('disk')
    expect(r.plans()).toEqual([move])
    await r.commitMoves()
    expect(r.plans()).toEqual([])
    expect(rows().filter((p:{id:string})=>p.id==='p')).toHaveLength(1)
    expect(rows()[1].workspaceId).toBe('target')
  })
  it('does not overwrite a new plan when cleanup fails',async()=>{
    flush.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined).mockImplementationOnce(async()=>{
      data.set(pending,JSON.stringify([{...move,from:'target',to:'other'}]))
      throw Error('disk')
    })
    await expect(r.commitMoves()).rejects.toThrow('disk')
    expect(r.plans()[0].to).toBe('other')
  })
})
