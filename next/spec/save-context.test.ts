import {describe,expect,it,vi} from 'vitest'
import {catalogue} from '../workspace-state'

function fixture(){
  const projectKey='deepdb:2:projects',spaceKey='deepdb:2:spaces'
  const spaces=Array.from({length:60},(_,i)=>({id:'s'+i,name:'Group '+i,auto:i%2===0}))
  const rows=Array.from({length:250},(_,i)=>({id:'p'+i,workspaceId:'s'+(i%60),updated:0,name:'P'+i}))
  const values=new Map([[projectKey,JSON.stringify(rows)],[spaceKey,JSON.stringify(spaces)]])
  const store={getItem:(key:string)=>values.get(key)??null} as Storage
  const list=vi.fn(()=>JSON.parse(values.get(projectKey)!))
  const r=catalogue(store,list,'p59',en=>en,async()=>{})
  return {r,values,rows,spaces,list,spaceKey,projectKey}
}

describe('save context revision checks',()=>{
  it('resolves the active workspace with one project scan and never shares mutable project rows',()=>{
    const {r,list}=fixture()
    expect(r.active()?.id).toBe('s59')
    expect(list).toHaveBeenCalledTimes(1)
    const first=r.saveContext()
    expect(Object.isFrozen(first)).toBe(true)
    expect(first).toMatchObject({sid:'s59',auto:false,temporary:false,cloud:false})
    for(let i=0;i<30;i++)expect(r.saveContext()).toBe(first)
    expect(list).toHaveBeenCalledTimes(2)
    const item=r.projects()[0]
    item.workspaceId='s2'
    expect(r.saveContext().sid).toBe('s59')
  })
  it('checks both backing strings even before cross-window events arrive',()=>{
    const {r,values,rows,spaces,spaceKey,projectKey}=fixture()
    const first=r.saveContext()
    values.set(projectKey,JSON.stringify(rows.map(row=>row.id==='p59'?{...row,temporary:true,workspaceId:'s4'}:row)))
    expect(r.saveContext()).toMatchObject({sid:'s4',temporary:true,auto:true})
    values.set(spaceKey,JSON.stringify(spaces.map(space=>space.id==='s4'?{...space,cloud:{uid:'account'},auto:false}:space)))
    expect(r.saveContext()).toMatchObject({sid:'s4',auto:false,cloud:true,uid:'account'})
    values.set(spaceKey,'[]')
    expect(()=>r.saveContext()).toThrow()
    values.set(spaceKey,JSON.stringify(spaces))
    values.set(projectKey,JSON.stringify(rows))
    expect(r.saveContext()).toEqual(first)
  })
})
