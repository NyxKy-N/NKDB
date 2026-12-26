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

// Per-tab undo. Cache snapshots, never editor closures or DOM.
// A mismatching restored model invalidates the slot (restore/import/peer).
const sessions=new Map<string,{past:unknown[],future:unknown[],current:unknown,owner:symbol}>()
// The browser cache lives only for the tab. Native windows also keep a
// bounded local checkpoint after a confirmed close, outside project exports.
const checkpointKey='nkdb:undo:1'
const nativeKey='nkdb:native-undo:1'
const native=typeof window!=='undefined'&&'__TAURI_INTERNALS__' in window
const touched=new Set<string>()
const opened=new Map<string,string|undefined>()
type Slot={key:string,past:unknown[],current:unknown,future:unknown[],stamp?:string,base?:string|null}
function identity(row:Slot|undefined){
  return row?.stamp??(row?JSON.stringify(row):undefined)
}
// Store each large step as one splice against the current model, never
// against the previous step. Broken deltas cannot affect unrelated slots.
const historyBudget=768*1024
const slotBudget=640*1024
function spliceStep(base:string,text:string){
    const max=Math.min(base.length,text.length)
    let left=0,right=0
    while(left<max&&base[left]===text[left])left++
    while(right<max-left&&base[base.length-right-1]===text[text.length-right-1])right++
    return [left,right,text.slice(left,text.length-right)]
}
function pack(row:Slot){
  const base=JSON.stringify(row.current)
  if(base.length<8192)return row
  const delta=(item:unknown)=>spliceStep(base,JSON.stringify(item))
  return {...row,format:'splice1',past:row.past.map(delta),future:row.future.map(delta)}
}
function unpack(row:Slot&{format?:string}){
  if(!row.format)return row
  if(row.format!=='splice1')throw Error('Unknown history format')
  const base=JSON.stringify(row.current)
  const decode=(step:unknown)=>{
    if(!Array.isArray(step)||step.length!==3)throw Error('Bad undo step')
    const [left,right,text]=step
    if(!Number.isSafeInteger(left)||!Number.isSafeInteger(right)||left<0||right<0||
       left+right>base.length||typeof text!=='string'||left+right+text.length>slotBudget)throw Error('Bad undo range')
    // Reuse unchanged detached branches rather than keeping up to sixteen
    // independent copies of a large model after a reload.
    return share(row.current,JSON.parse(base.slice(0,left)+text+base.slice(base.length-right)))
  }
  return {...row,format:undefined,past:row.past.map(decode),future:row.future.map(decode)}
}
let dirty=false
function checkpoint(){
  if(!dirty)return
  try{
    const entries=[]
    let remaining=historyBudget
    for(const [key,{past,current,future}] of [...sessions].reverse()){
      if(!past.length&&!future.length)continue
      const model=JSON.stringify(current)
      if(!model||model.length>Math.min(remaining,slotBudget))continue
      const row:Slot={key,current,past:[],future:[]}
      // A reload cannot adopt the latest native baseline for an older edit.
      if(native&&touched.has(key)&&opened.has(key))row.base=opened.get(key)??null
      let budget=Math.min(remaining,slotBudget)-model.length-key.length
      for(let i=1;i<=8;i++){
        for(const [stack,out] of [[past,row.past],[future,row.future]] as const){
          if(stack.length<i||out.length!==i-1)continue
          const item=stack[stack.length-i],text=JSON.stringify(item)
          if(text.length>slotBudget)continue
          const step=model.length<8192?item:spliceStep(model,text)
          const size=model.length<8192?text.length:JSON.stringify(step).length
          if(size<=budget){out.unshift(step);budget-=size}
        }
      }
      if(!row.past.length&&!row.future.length)continue
      const packed=model.length<8192?row:{...row,format:'splice1'}
      remaining-=JSON.stringify(packed).length
      entries.unshift(packed)
      if(remaining<1024)break
    }
    // A failed replacement must leave the previous checkpoint intact.
    if(entries.length)sessionStorage.setItem(checkpointKey,JSON.stringify(entries))
    else sessionStorage.removeItem(checkpointKey)
    dirty=false
  }catch{/* Quota or disabled storage must never block saving. */}
}
function readSlots(storage:Storage,key:string){
  const slots=new Map<string,Slot>()
  try{
    const raw=storage.getItem(key)
    if(raw&&raw.length<=800*1024){
      const rows=JSON.parse(raw)
      if(Array.isArray(rows))for(const rawRow of rows.slice(-8)){
        if(!Array.isArray(rawRow?.past)||!Array.isArray(rawRow?.future)||rawRow.past.length>8||rawRow.future.length>8)continue
        let row:Slot
        try{row=unpack(rawRow)}catch{continue}
        if(typeof row?.key!=='string'||!Array.isArray(row.past)||!Array.isArray(row.future))continue
        const valid=(item:unknown)=>item!=null&&typeof item===typeof row.current&&Array.isArray(item)===Array.isArray(row.current)
        if(row.past.length<=8&&row.future.length<=8&&row.past.every(valid)&&row.future.every(valid))
          slots.set(row.key,row)
      }
    }
  }catch{/* Corrupt checkpoints are disposable. */}
  return slots
}
function storeNative(keys:Set<string>){
  if(!keys.size)return
  checkpoint()
  if(dirty)return
  try{
    const saved=readSlots(localStorage,nativeKey)
    const active=readSlots(sessionStorage,checkpointKey)
    for(const key of keys){
      // An older window closing last must not erase a newer checkpoint.
      if(keys===touched&&(!opened.has(key)||identity(saved.get(key))!==opened.get(key)))continue
      saved.delete(key)
      const row=active.get(key)
      if(row)saved.set(key,{...row,base:undefined,stamp:crypto.randomUUID()})
    }
    const rows=[...saved.values()].slice(-8).map(pack)
    while(rows.length&&JSON.stringify(rows).length>800*1024)rows.shift()
    if(rows.length)localStorage.setItem(nativeKey,JSON.stringify(rows))
    else localStorage.removeItem(nativeKey)
  }catch{/* Closing never depends on optional history. */}
}
if(typeof window!=='undefined'){
  try{
    for(const [key,row] of readSlots(sessionStorage,checkpointKey)){
      sessions.set(key,{...row,owner:Symbol()})
      if(native&&row.base!==undefined){opened.set(key,row.base??undefined);touched.add(key)}
    }
  }catch{/* Session storage may be disabled. */}
  window.addEventListener('pagehide',checkpoint)
  if(native)window.addEventListener('nkdb:confirmed-close',()=>storeNative(touched))
  window.addEventListener('nkdb:purged',event=>{
    const id=(event as CustomEvent<string>).detail,removed=new Set<string>()
    for(const tool of ['er','noer','ra','translater']){
      const key=id+':'+tool
      sessions.delete(key)
      opened.delete(key)
      touched.delete(key)
      removed.add(key)
    }
    dirty=true
    checkpoint()
    if(native)storeNative(removed)
  })
}
export function createHistory<T>({get,set,limit=60,onChange=()=>{}}:{
  get:()=>T,set:(v:T)=>void,limit?:number,onChange?:()=>void
}){
  let past:T[]=[],future:T[]=[]
  let slot:string|undefined
  const owner=Symbol()
  function retain(resuming=false){
    if(!slot)return
    // A delayed callback from an unmounted tab cannot replace the stack
    // of the instance that resumed the same document more recently.
    if(!resuming&&sessions.get(slot)?.owner!==owner)return
    dirty=true
    if(native&&!resuming)touched.add(slot)
    sessions.delete(slot)
    sessions.set(slot,{past,future,current,owner})
    if(sessions.size>8)sessions.delete(sessions.keys().next().value!)
  }
  let current=copy(get())
  const snapshot=()=>capture(current,get())
  function move(from:T[],to:T[]){
    if(!from.length)return false
    const actual=snapshot(), target=from[from.length-1]
    set(copy(target))
    to.push(actual)
    from.pop()
    current=target
    retain()
    onChange()
    return true
  }
  return {
    resume(key:string,normalize?:(model:unknown)=>unknown){
      let cached=sessions.get(key)
      if(native&&!opened.has(key))try{
        const row=readSlots(localStorage,nativeKey).get(key)
        opened.set(key,identity(row))
        if(!cached&&row)cached={...row,owner:Symbol()}
      }catch{/* Local storage may be disabled. */}
      slot=key
      const next=copy(get())
      // Reload may materialize defaults (for example ER label offsets).
      // Apply the same reader to a detached copy, never to the live model.
      let matches=false
      if(cached)try{
        matches=unchanged(cached.current,next)||!!normalize&&unchanged(copy(normalize(copy(cached.current))),next)
      }catch{/* An incompatible snapshot starts a fresh stack. */}
      if(cached&&matches){
        past=cached.past.slice() as T[]
        future=cached.future.slice() as T[]
        current=next
      }else{
        past=[]
        future=[]
        current=next
      }
      retain(true)
      onChange()
    },
    push(){
      const next=snapshot()
      if(next===current)return
      past.push(current)
      if(past.length>(limit||60))past.shift()
      future.length=0
      current=next
      retain()
      onChange()
    },
    undo:()=>move(past,future),
    redo:()=>move(future,past),
    reset(){
      const next=copy(get())
      past.length=future.length=0
      current=next
      retain()
      onChange()
    },
    canUndo:()=>past.length>0,
    canRedo:()=>future.length>0
  }
}
