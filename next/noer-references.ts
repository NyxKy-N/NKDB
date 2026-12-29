type Endpoint={cid:string,target?:string}

// Keep insertion order so existing layouts and same-direction lanes stay
// stable. Imported IDs can contain any delimiter, including a literal pipe.
export function groupReferences<T extends Endpoint>(refs:T[],collections:ReadonlyMap<string,unknown>){
  const groups=new Map<string,(T&{target:string})[]>()
  for(const ref of refs){
    const {cid,target}=ref
    if(!target||!collections.has(target)||!collections.has(cid))continue
    const key=JSON.stringify(cid<target?[cid,target]:[target,cid])
    let list=groups.get(key)
    if(!list){list=[];groups.set(key,list)}
    list.push(ref as T&{target:string})
  }
  return groups.values()
}

// Reversing the arrow reverses its perpendicular. Compensate for this so
// the second label on a reciprocal pair doesn't land on top of the first.
export function laneOffset(group:Endpoint[],i:number){
  return (i-(group.length-1)/2)*(group[i].cid===group[0].cid?26:-26)
}
