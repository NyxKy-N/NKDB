import {describe,expect,it,vi} from 'vitest'
import {createRecoveryMerge,problem} from '../recovery-merge'
import {retainVersions} from '../history-policy'
import {boundedBody} from '../response-body'
import {readSlots,writableSlots} from '../../packages/storage/read-slots'
import {pack} from '../../packages/history/checkpoint'
import {runBuiltin} from '../../packages/plugin-sdk'

describe('preserve both versions during recovery',()=>{
  const project=(id:string)=>({
    data:{er:{model:{entities:[{id,name:'Order'}],relationships:[]}}},
    database:'fixture'
  })

  it('refuses a link to a removed ID even when another entity has the same name',()=>{
    const check=vi.fn()
    const {mergeProject}=createRecoveryMerge({kinds:['er'],check})
    const base=project('original'),local=project('replacement')
    const remote={data:{er:{model:{...base.data.er.model,
      relationships:[{id:'owner',participants:[{entityId:'original'}]}]}}},database:'fixture'}
    const before=structuredClone([base,local,remote])
    expect(()=>mergeProject(base,local,remote)).toThrow(expect.objectContaining({status:412}))
    expect(check).not.toHaveBeenCalled()
    expect([base,local,remote]).toEqual(before)
    const merged=mergeProject(base,base,remote)
    expect(merged.data).toEqual(remote.data)
    expect(check).toHaveBeenCalledOnce()
  })

  it('does not silently choose a SQLite copy when both writers changed it',()=>{
    const {mergeProject}=createRecoveryMerge({kinds:['er'],check:()=>{}})
    const base=project('v1'),local={...base,database:'left'},remote={...base,database:'right'}
    expect(()=>mergeProject(base,local,remote)).toThrow(expect.objectContaining({status:412}))
    expect([local.database,remote.database]).toEqual(['left','right'])
    expect(mergeProject(base,local,remote,(_path,_left,right)=>right).database).toBe('right')
  })

  it('keeps recovery and unacknowledged versions under retention pressure',()=>{
    const protectedRows=[{id:1,pinned:true},{id:2,recovery:true},{id:3,unconfirmed:true},
      {id:4,outgoing:{id:'pending'}},{id:5,conflict:true}]
    const before=structuredClone(protectedRows)
    const rows=[{id:0,label:'Auto'},...protectedRows]
    expect(retainVersions(rows,{maxAuto:4,maxPinned:1})).toEqual(protectedRows)
    expect(()=>retainVersions(protectedRows,{maxAuto:3})).toThrow('Protected history is full')
    expect(()=>retainVersions(protectedRows,{maxPinned:0})).toThrow('Protected history is full')
    expect(protectedRows).toEqual(before)
  })

  it('recovers valid composite key order without overwriting newer or damaged checkpoints',()=>{
    const current={text:'x'.repeat(9000),key:['b','a'],custom:{generation:7}}
    const past={...current,key:['a','b']}
    const good=pack({key:'translater',past:[past],current,future:[]})
    const stored=JSON.stringify([good,{...good,key:'er',past:[[100000,0,'']]},
      {...good,key:'next',format:'future'}])
    const storage={getItem:()=>stored}
    expect(writableSlots(storage,'history')).toBe(false)
    const slots=readSlots(storage,'history')
    expect([...slots.keys()]).toEqual(['translater'])
    expect(slots.get('translater')).toMatchObject({current,past:[past]})
  })
})

describe('input limits and capability checks',()=>{
  it('enforces the actual byte limit across chunks and cancels an oversized stream',async()=>{
    const cancel=vi.fn()
    const stream=new ReadableStream<Uint8Array>({
      start(s){s.enqueue(new Uint8Array(4));s.enqueue(new Uint8Array(1))},cancel
    })
    await expect(boundedBody(new Response(stream),4,problem)).rejects.toMatchObject({status:413})
    expect(cancel).toHaveBeenCalledOnce()
    expect(stream.locked).toBe(false)
    const allowed=await boundedBody(new Response('éé'),4,problem)
    expect(await allowed.text()).toBe('éé')
  })

  it('rejects partial permission before reading a snapshot or executing a command',()=>{
    const execute=vi.fn(),read=vi.fn(()=>42)
    const input=Object.defineProperty({},'data',{enumerable:true,get:read})
    const command={version:1 as const,id:'fixture',requires:['schema.read','model.import'] as const,execute}
    expect(()=>runBuiltin(command,input,new Set(['schema.read']))).toThrow('Unavailable operation')
    expect(read).not.toHaveBeenCalled()
    expect(execute).not.toHaveBeenCalled()
    runBuiltin(command,input,new Set(command.requires))
    expect(execute).toHaveBeenCalledOnce()
  })
})
