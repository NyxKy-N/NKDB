import type {Value} from './algebra-predicate'

// SQLite-like BINARY order on Unicode scalars, independent of OS locale.
// Keep booleans distinct from numbers, matching typed grouping and joins.
export function compareValue(a:Value,b:Value):number{
  if(a===b)return 0
  if(a===null)return -1
  if(b===null)return 1
  if(typeof a!==typeof b){
    const rank=(v:Value)=>typeof v==='boolean'?0:typeof v==='number'?1:2
    return rank(a)-rank(b)
  }
  if(typeof a==='string'&&typeof b==='string'){
    for(let i=0;i<a.length&&i<b.length;){
      const x=a.codePointAt(i)!,y=b.codePointAt(i)!
      if(x!==y)return x-y
      i+=x>65535?2:1
    }
    return a.length-b.length
  }
  return a<b?-1:1
}
