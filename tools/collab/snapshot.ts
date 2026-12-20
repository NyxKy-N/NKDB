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
  // Fast path for the normalized editor's stable property layout.
  // Non-matching order falls back to own-key checks, including undefined.
  const keys=Object.keys(left), other=Object.keys(right)
  if(keys.length!==other.length)return false
  for(let i=0;i<keys.length;i++){
    const key=keys[i]
    if(key!==other[i]&&!Object.hasOwn(right,key))return false
    const value=left[key], baseline=right[key]
    if(value!==baseline&&!sameSnapshot(value,baseline))return false
  }
  return true
}
