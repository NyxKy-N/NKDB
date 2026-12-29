import {pack} from '../../packages/history/checkpoint'
import {readSlots,writableSlots} from '../../packages/storage/read-slots'
import {editSession} from '../../packages/core/edit-session'
import {describe,it,expect} from 'vitest'
import {moveBatch} from '../../packages/core/layout-command'
import {runBuiltin} from '../../packages/plugin-sdk'
import {sameJob,validBoxes,type Stamp} from '../geometry-protocol'
import {exportRaSvg} from '../vector-export'
import {readFileSync} from 'node:fs'

describe('5.0 boundaries',()=>{
  it('rejects duplicate and broken references without a partial move',()=>{
    const a={id:'a',x:1,y:2}, b={...a,x:44}
    for(const update of [[b,b],[b,{...b,id:'missing'}],[{...b,x:NaN}]]){
      expect(()=>moveBatch([a],update)).toThrow()
      expect(a.x).toBe(1)
    }
    const undo=moveBatch([a],[b])
    expect(a.x).toBe(44)
    moveBatch([a],undo)
    expect(a.x).toBe(1)
  })
  it('rejects stale jobs and corrupted native arrays',()=>{
    const job:Stamp={protocol:1,id:2,modelVersion:'A'}
    expect(sameJob(job,{...job,id:3})).toBe(false)
    expect(sameJob(job,{...job,modelVersion:'B'})).toBe(false)
    expect(validBoxes([[0,0,1,1]],[[2,2,1,0]])).toBe(false)
  })
  it('keeps command inputs independent and enforces capability policy',()=>{
    const input={children:[{id:'one'}]}
    let closed=0
    const cmd={id:'test',version:1 as const,requires:['schema.read'] as const,
      execute:(copy:unknown)=>copy,dispose:()=>closed++}
    expect(()=>runBuiltin(cmd,input,new Set())).toThrow()
    const result=runBuiltin(cmd,input,new Set(['schema.read'])) as typeof input
    expect(result).not.toBe(input)
    expect(Object.isFrozen(result.children[0])).toBe(true)
    const cancel=new AbortController()
    cancel.abort()
    expect(()=>runBuiltin(cmd,input,new Set(['schema.read']),cancel.signal)).toThrow()
    expect(closed).toBe(1)
    expect(exportRaSvg(null)).toContain('<svg')
  })
  it('uses the same two-box fixture as the native Rust test',async()=>{
    const wasm=await WebAssembly.instantiate(readFileSync('geometry/relax.wasm'))
    const {memory,reserve_boxes,solve}=wasm.instance.exports as unknown as {memory:WebAssembly.Memory,reserve_boxes:(n:number)=>number,solve:()=>void}
    const ptr=reserve_boxes(2)
    new Float64Array(memory.buffer,ptr,8).set([0,0,20,10,0,0,20,10])
    solve()
    expect([...new Float64Array(memory.buffer,ptr,8)]).toEqual([0,-11,20,10,0,11,20,10])
  })
})

describe('model command history',()=>{
  it('keeps stable objects across reorder and rejects failed replacements atomically',()=>{
    let live=[{id:'one',name:'A'},{id:'two',name:'A'}],reject=true
    const history=editSession(()=>live,value=>{if(reject)throw Error('rejected');live=value},2)
    const first=history.read().current[0]
    live.reverse()
    live[0].name='B'
    expect(history.dispatch({type:'commit'})).toBe(true)
    expect(history.read().current[1]).toBe(first)
    expect(history.dispatch({type:'commit'})).toBe(false)
    expect(()=>history.dispatch({type:'undo'})).toThrow()
    expect(history.version()).toBe(1)
    reject=false
    history.dispatch({type:'undo'})
    expect(live[0]).toEqual(first)
    expect(live[0]).not.toBe(first)
    history.dispatch({type:'redo'})
    expect(live[0].name).toBe('B')
    history.dispatch({type:'undo'})
    live.pop()
    history.dispatch({type:'commit'})
    expect(history.dispatch({type:'redo'})).toBe(false)
  })
})

describe('portable history slots',()=>{
  it('can reopen a large model including unknown fields next to a malformed delta',()=>{
    const current={id:'a',text:'a'.repeat(12288),custom:{owner:'模型',future:5}}
    const previous={...current,text:'a'.repeat(12000)+'β'}
    const next={...current,custom:{owner:'raw',future:6}}
    const row=pack({key:'er',current,past:[previous],future:[next]})
    const data=JSON.stringify([{...row,key:'ra',past:[[-4,0,'']]},row,{...row,key:'future',format:'splice2'}])
    const slots=readSlots({getItem:()=>data},'local')
    expect([...slots.keys()]).toEqual(['er'])
    expect(writableSlots({getItem:()=>data},'local')).toBe(false)
    expect(writableSlots({getItem:()=>JSON.stringify([row])},'local')).toBe(true)
    expect(slots.get('er')).toMatchObject({current,past:[previous],future:[next]})
    expect(readSlots({getItem:()=>{throw Error('disabled')}},'local').size).toBe(0)
  })
  it('rejects late plugin replies and releases once after completion',async()=>{
    const controller=new AbortController()
    let released=0
    const result=runBuiltin({version:1,id:'deferred',requires:['query.svg'],
      execute:async()=>'<svg/>',dispose:()=>released++},null,new Set(['query.svg']),controller.signal)
    expect(released).toBe(0)
    controller.abort()
    await expect(result).rejects.toMatchObject({name:'AbortError'})
    expect(released).toBe(1)
  })
})
