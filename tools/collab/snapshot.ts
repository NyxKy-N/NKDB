// Editor snapshots contain plain JSON values. Object key order has no meaning,
// while array order and missing fields do. Never compare live Yjs instances.
export function sameSnapshot(a:unknown,b:unknown):boolean {
  if(a===b)return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object')return false
  if(Array.isArray(a)){
    if(!Array.isArray(b)||a.length!==b.length)return false
    for(let i=0;i<a.length;i++)if(!sameSnapshot(a[i],b[i]))return false
    return true
  }
  if(Array.isArray(b))return false
  const left=a as Record<string,unknown>, right=b as Record<string,unknown>
  let count=0
  for(const key in left){
    if(!Object.hasOwn(left,key))continue
    if(!Object.hasOwn(right,key)||!sameSnapshot(left[key],right[key]))return false
    count++
  }
  for(const key in right)if(Object.hasOwn(right,key))count--
  return count===0
}
