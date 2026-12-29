import {pack,identity,historyBudget,slotBudget,spliceStep,type Slot} from '../packages/history/checkpoint'
import {readSlots,writableSlots} from '../packages/storage/read-slots'
import {copy,share,unchanged,editSession,type Revision,type ModelCommand} from '../packages/core/edit-session'
export {share}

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
let dirty=false
function checkpoint(){
  if(!dirty)return
  try{
    if(!writableSlots(sessionStorage,checkpointKey))return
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
function storeNative(keys:Set<string>){
  if(!keys.size)return
  checkpoint()
  if(dirty)return
  try{
    if(!writableSlots(localStorage,nativeKey)||!writableSlots(sessionStorage,checkpointKey))return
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
  const session=editSession(get,set,limit)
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
    sessions.set(slot,{...session.read(),owner})
    if(sessions.size>8)sessions.delete(sessions.keys().next().value!)
  }
  function apply(type:ModelCommand['type']){
    if(!session.dispatch({type}))return false
    retain()
    onChange()
    return true
  }
  return {
    resume(key:string,normalize?:(model:unknown)=>unknown,upgrade?:(model:unknown)=>T){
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
        // A shape migration must include both stacks. An incompatible step
        // invalidates only this undo slot, never the project or its draft.
        if(upgrade){
          const read=(item:unknown)=>upgrade(copy(item))
          cached={...cached,current:read(cached.current),past:cached.past.map(read),future:cached.future.map(read)}
        }
        matches=unchanged(cached.current,next)||!!normalize&&unchanged(copy(normalize(copy(cached.current))),next)
      }catch{/* An incompatible snapshot starts a fresh stack. */}
      session.restore(next,matches?cached as Revision<T>:undefined)
      retain(true)
      onChange()
    },
    push(){apply('commit')},
    undo:()=>apply('undo'),
    redo:()=>apply('redo'),
    reset(){apply('reset')},
    canUndo:()=>session.read().past.length>0,
    canRedo:()=>session.read().future.length>0
  }
}
