import {describe,expect,it,vi} from 'vitest'
import {nkProjectServices,type Project} from '../project-services'
import type {Space} from '../workspace-state'

// Keep the attachment transaction and catalogue publication independently observable.
function fixture(){
  const rows:Project[]=[{id:'home',name:'Home'}]
  const spaces:Space[]=[{id:'local',name:'Local',auto:true},{id:'target',name:'Copy',auto:false}]
  const drafts=new Map<string,string>()
  const files=new Map<string,unknown>()
  const meta=vi.fn((data:Omit<Project,'id'>,id:string)=>{rows.push({...data,id})})
  const flush=vi.fn(async()=>{})
  const storage={
    getItem:(key:string)=>drafts.get(key)??null,
    setItem:(key:string,value:string)=>drafts.set(key,value),
    removeItem:(key:string)=>drafts.delete(key)
  } as unknown as Storage
  const transaction=vi.fn(()=>{
    const tx={oncomplete:()=>{},objectStore:()=>({
      add:(value:unknown,key:string)=>files.set(key,value),
      delete:(key:string)=>files.delete(key)
    })}
    queueMicrotask(()=>tx.oncomplete())
    return tx
  })
  const disk={db:{transaction} as unknown as IDBDatabase,flush}
  const {controller}=nkProjectServices({key:'test:',author:()=>'',meta,disk,storage,id:'home',
    original:k=>k,kinds:['notes','er'],list:()=>rows,spaces:()=>spaces,current:()=>rows[0],data:()=>({}),t:en=>en})
  const {create}=controller({uid:()=>'copy',leave:async()=>true,flush:()=>{},hasTabs:()=>false,
    set:()=>{},tabs:()=>[],toast:()=>{},stored:()=>null,baseline:new Map()})
  const archive={database:'AQI=',history:[],data:{notes:{},er:{}}}
  return {create,archive,spaces,rows,files,drafts,meta,transaction,flush,storage}
}

describe('project creation and duplication',()=>{
  it('rejects a retired destination before staging anything',async()=>{
    const f=fixture()
    f.spaces[1].deleted=true
    await expect(f.create('New',f.archive,false,undefined,{workspaceId:'target'})).rejects.toThrow('Workspace changed')
    expect(f.transaction).not.toHaveBeenCalled()
    expect(f.meta).not.toHaveBeenCalled()
  })
  it.each(['archive','move','source'] as const)('rolls back both attachments if %s changes during staging',async change=>{
    const f=fixture()
    let active=true
    const work=f.create('New',f.archive,false,undefined,{valid:()=>active})
    expect(f.files.size).toBe(2)
    if(change==='archive')f.spaces[0].archived=true
    if(change==='move')f.rows[0].workspaceId='target'
    if(change==='source')active=false
    await expect(work).rejects.toThrow('Workspace changed')
    expect(f.files.size).toBe(0)
    expect(f.drafts.size).toBe(0)
    expect(f.meta).not.toHaveBeenCalled()
    expect(f.flush).not.toHaveBeenCalled()
  })
  it('rechecks after draft preparation and preserves a concurrent replacement',async()=>{
    const f=fixture()
    const write=f.storage.setItem
    f.storage.setItem=(key,value)=>{
      write(key,value)
      f.spaces[1].deleted=true
      f.drafts.set('notes:copy','peer')
    }
    await expect(f.create('New',f.archive,false,undefined,{workspaceId:'target'})).rejects.toThrow()
    expect([...f.drafts]).toEqual([['notes:copy','peer']])
    expect(f.meta).not.toHaveBeenCalled()
    expect(f.files.size).toBe(0)
  })
  it('never persists the caller guard and flushes complete attachments together',async()=>{
    const f=fixture()
    await expect(f.create('New',f.archive,false,undefined,{workspaceId:'target',valid:()=>true})).resolves.toBe('copy')
    expect(f.rows[1]).toMatchObject({name:'New',workspaceId:'target'})
    expect(f.rows[1]).not.toHaveProperty('valid')
    expect(f.flush.mock.calls).toEqual([[['copy/db','copy/history']]])
    expect(f.drafts.size).toBe(2)
  })
  it('reports an ambiguous native commit while retaining a complete retryable copy',async()=>{
    const f=fixture()
    f.flush.mockRejectedValueOnce(Error('lost reply'))
    await expect(f.create('New',f.archive,false)).rejects.toThrow('lost reply')
    expect(f.flush).toHaveBeenCalledOnce()
    expect(f.rows[1]).toMatchObject({name:'New',workspaceId:'local'})
    expect(f.drafts.size).toBe(2)
    expect(f.files.size).toBe(2)
  })
})
