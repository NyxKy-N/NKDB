import type {Field} from './er-types'
import {fields} from './field-tree'
export function derivationError(items:Field[],field:Field,sources:string[]){
  const map=new Map(fields(items).map(f=>[f.id,f]))
  const pending=[...sources],seen=new Set<string>()
  while(pending.length){
    const id=pending.pop()!
    if(id===field.id)return 'cycle'
    if(seen.has(id))continue
    seen.add(id)
    const source=map.get(id)
    if(!source)return 'missing'
    if(source.derived&&Array.isArray(source.derived.sources))for(const next of source.derived.sources)if(typeof next==='string')pending.push(next)
  }
  return null
}
