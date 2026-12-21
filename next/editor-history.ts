// Snapshots never escape to the editable model. Reuse unchanged branches
// between adjacent revisions, including nested attributes and FK arrays.
function copy<T>(value:T):T {
  return value==null || typeof value==='string'?value:JSON.parse(JSON.stringify(value))
}

export function share(previous:unknown, next:unknown):unknown {
  if(previous===next || !previous || !next || typeof previous!=='object' ||
    typeof next!=='object' || Array.isArray(previous)!==Array.isArray(next))return next
  // Inserts and deletes shift indices. Only index a collection on the first
  // ID mismatch; unchanged, ordered arrays need no key arrays or extra map.
  if(Array.isArray(previous)&&Array.isArray(next)){
    let same=previous.length===next.length
    let byId:Map<string,unknown>|undefined
    for(let i=0;i<next.length;i++){
      const before=previous[i], row=next[i]
      let base=before
      if(typeof row?.id==='string' && before?.id!==row.id){
        if(!byId){
          byId=new Map()
          for(const item of previous)if(typeof item?.id==='string')byId.set(item.id,item)
        }
        base=byId.get(row.id)
      }
      const value=share(base,row)
      if(value!==before)same=false
      next[i]=value
    }
    return same?previous:next
  }
  const a=previous as Record<string,unknown>, b=next as Record<string,unknown>
  const keys=Object.keys(b), old=Object.keys(a)
  let same=keys.length===old.length
  for(let i=0;i<keys.length;i++){
    const key=keys[i]
    if(!Object.hasOwn(a,key)){same=false;continue}
    const value=share(a[key],b[key])
    if(value!==a[key]||key!==old[i])same=false
    b[key]=value
  }
  return same?previous:next
}

// Compare the live JSON model with the detached snapshot before cloning.
// Never call share() on live objects: it writes back reused branches.
function unchanged(a:unknown,b:unknown):boolean {
  if(a===b)return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object')return false
  if(Array.isArray(a)){
    if(!Array.isArray(b)||a.length!==b.length)return false
    for(let i=0;i<a.length;i++)if(!unchanged(a[i],b[i]))return false
    return true
  }
  if(Array.isArray(b))return false
  const x=a as Record<string,unknown>, y=b as Record<string,unknown>
  if(typeof y.toJSON==='function')return false
  const keys=Object.keys(x),other=Object.keys(y)
  if(keys.length!==other.length)return false
  for(let i=0;i<keys.length;i++){
    const k=keys[i]
    if(k!==other[i]||!unchanged(x[k],y[k]))return false
  }
  return true
}

function capture<T>(previous:T,live:T):T{
  // Only optimize large plain editor models. Preserve JSON serialization
  // (including omitted optional properties) for all changed records.
  if(!live||!previous||typeof live!=='object'||typeof previous!=='object'||
     !('entities' in live)||!Array.isArray(live.entities)||live.entities.length<512||
     'toJSON' in live)return share(previous,copy(live)) as T
  const old=previous as Record<string,unknown>,next={...live} as Record<string,unknown>
  const lists=new Map<string,unknown[]>()
  for(const key of Object.keys(next)){
    const rows=next[key],prior=old[key]
    if(!Array.isArray(rows)||!Array.isArray(prior)||rows.length<128)continue
    for(const row of rows)if(!row||typeof row!=='object'||'toJSON' in row)
      return share(previous,copy(live)) as T
    const saved=new Array(rows.length)
    let same=rows.length===prior.length
    for(let i=0;i<rows.length;i++){
      const row=rows[i]
      saved[i]=unchanged(prior[i],row)?prior[i]:share(prior[i],copy(row))
      if(saved[i]!==prior[i])same=false
    }
    lists.set(key,same?prior:saved)
    next[key]=null
  }
  const detached=copy(next)
  for(const [key,rows] of lists)detached[key]=rows
  return share(previous,detached) as T
}

export function createHistory<T>({get,set,limit=60,onChange=()=>{}}:{
  get:()=>T,set:(v:T)=>void,limit?:number,onChange?:()=>void
}){
  const past:T[]=[],future:T[]=[]
  let current=copy(get())
  const snapshot=()=>capture(current,get())
  function move(from:T[],to:T[]){
    if(!from.length)return false
    const actual=snapshot(), target=from[from.length-1]
    set(copy(target))
    to.push(actual)
    from.pop()
    current=target
    onChange()
    return true
  }
  return {
    push(){
      const next=snapshot()
      if(next===current)return
      past.push(current)
      if(past.length>(limit||60))past.shift()
      future.length=0
      current=next
      onChange()
    },
    undo:()=>move(past,future),
    redo:()=>move(future,past),
    reset(){
      const next=copy(get())
      past.length=future.length=0
      current=next
      onChange()
    },
    canUndo:()=>past.length>0,
    canRedo:()=>future.length>0
  }
}
