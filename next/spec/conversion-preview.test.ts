import {describe,it,expect} from 'vitest'
import {conversionPreview} from '../../packages/core/conversion-preview'
import {planCollections} from '../../packages/core/collection-command'

describe('applying an ER preview',()=>{
  it('prepares an atomic append and preserves the existing and incoming objects',()=>{
    const original={id:'a',name:'Order',x:10,y:15}
    const incoming={...original,id:'b'}
    const target={name:'Local',collections:[original]}
    const generated={name:'Remote',collections:[incoming]}
    const unique=(s:string,taken:string[])=>taken.includes(s)?s+'2':s
    const plan=planCollections(target,{type:'append',generated},unique)
    expect(plan.patch.collections[0]).toBe(original)
    expect(plan.patch.collections[1]).toEqual({...incoming,x:380,name:'Order2'})
    expect(incoming.name).toBe('Order')
    expect(planCollections(target,{type:'replace',generated},unique).patch).toEqual(generated)
    for(const bad of [original,{...incoming,id:'c',x:Infinity},{...incoming,id:''}]){
      expect(()=>planCollections(target,{type:'append',generated:{...generated,collections:[incoming,bad]}},unique)).toThrow()
      expect(target).toEqual({name:'Local',collections:[original]})
    }
  })
  const state=()=>({project:'p',room:false,guest:false,
    source:{id:'e',name:'Order',key:['b','a']},target:{collections:[{name:'Old'}]}})
  it('can cancel and retry, then commits once',()=>{
    const snapshot=state()
    const guard=conversionPreview(()=>structuredClone(snapshot))
    expect(guard.current()).toBe(true)
    expect(guard.current()).toBe(true)
    expect(guard.consume()).toBe(true)
    expect(guard.consume()).toBe(false)
  })
  it.each(['project','room','guest','source','target','key'])('rejects a stale %s after confirmation',async kind=>{
    const snapshot=state()
    const guard=conversionPreview(()=>snapshot)
    expect(guard.current()).toBe(true)
    await Promise.resolve()
    if(kind==='source')snapshot.source.id='same-name-different-source'
    else if(kind==='target')snapshot.target.collections.push({name:'New'})
    else if(kind==='key')snapshot.source.key.reverse()
    else if(kind==='project')snapshot.project='p2'
    else if(kind==='guest')snapshot.guest=true
    else snapshot.room=true
    const concurrent=structuredClone(snapshot)
    if(guard.consume())snapshot.target.collections=[]
    expect(snapshot).toEqual(concurrent)
    expect(conversionPreview(()=>snapshot).consume()).toBe(true)
  })
})
