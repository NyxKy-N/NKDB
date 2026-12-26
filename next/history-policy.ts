export const MAX_UNPINNED_VERSIONS=30
export const MAX_PINNED_MILESTONES=50
export const MAX_TOTAL_VERSIONS=MAX_UNPINNED_VERSIONS+MAX_PINNED_MILESTONES

export type HistoryFlags={pinned?:boolean,recovery?:boolean,outgoing?:unknown,unconfirmed?:boolean,conflict?:boolean,manual?:boolean,label?:string}
export const pendingVersion=(v:HistoryFlags)=>!!(v.outgoing||v.unconfirmed||v.conflict)
export const removableAuto=(v:HistoryFlags)=>!v.pinned&&!v.recovery&&!pendingVersion(v)&&!(v.manual??v.label!=='Auto')

/**
 * Rolling retention policy:
 * - Unpinned versions roll over at `maxAuto` (default 30), evicting oldest auto saves first.
 * - Pinned milestones (`pinned === true`) are NEVER evicted by unpinned saves,
 *   kept under a separate generous cap `maxPinned` (default 50).
 */
export function retainVersions<T extends HistoryFlags>(
  history:T[],
  opts:{maxAuto?:number,maxPinned?:number}={}
):T[]{
  const maxAuto=opts.maxAuto??MAX_UNPINNED_VERSIONS
  const maxPinned=opts.maxPinned??MAX_PINNED_MILESTONES
  const pinned:T[]=[]
  const unpinned:T[]=[]
  for(const row of history){
    if(row?.pinned)pinned.push(row)
    else unpinned.push(row)
  }

  // Refuse to silently evict an existing milestone.
  const keptUnpinned=unpinned.slice()
  while(keptUnpinned.length>maxAuto){
    let i=keptUnpinned.length-1
    while(i>=0&&!removableAuto(keptUnpinned[i]))i--
    if(i<0){
      i=keptUnpinned.length-1
      while(i>0&&(pendingVersion(keptUnpinned[i])||keptUnpinned[i].recovery))i--
      if(i<=0)throw Error('Protected history is full')
    }
    keptUnpinned.splice(i,1)
  }

  if(pinned.length>maxPinned||keptUnpinned.length>maxAuto)throw Error('Protected history is full')
  const keptPinned=pinned
  const keptSet=new Set<T>([...keptPinned,...keptUnpinned])
  return history.filter(item=>keptSet.has(item))
}
