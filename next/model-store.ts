import {draftPort,draftRecord} from './draft-port'
type StoragePort=Pick<Storage,'getItem'|'setItem'|'removeItem'>
type Entry={name:string,savedAt:number}
const PREFIX='designerdb:v1:'
function port():StoragePort{
  return (window as Window & {nkDisk?:{storage:StoragePort}}).nkDisk?.storage||draftPort(localStorage)
}

function records(storage:StoragePort,kind:string):Entry[]{
  const raw=storage.getItem(PREFIX+'index:'+kind)
  if(raw===null)return []
  const rows:unknown=JSON.parse(raw)
  if(!Array.isArray(rows)||!rows.every(item=>typeof item?.name==='string'))throw Error('Unreadable model index')
  return rows.sort((a,b)=>(b.savedAt||0)-(a.savedAt||0))
}

// Legacy named models use two keys. A quota failure on the index must not
// leave an invisible new model or silently replace a previously saved one.
function replace(kind:string,name:string,record:{savedAt:number,model:unknown}|null,expected?:string|null){
  try{
    const storage=port(),key=store.key(kind,name)
    const previous=storage.getItem(key)
    if(expected!==undefined&&previous!==expected)return false
    const rows=records(storage,kind).filter(item=>item.name!==name)
    if(record)rows.push({name,savedAt:record.savedAt})
    const encoded=JSON.stringify(rows)
    const next=record&&JSON.stringify({kind,name,...record})
    if(next===null)storage.removeItem(key)
    else storage.setItem(key,next)
    try{
      storage.setItem(PREFIX+'index:'+kind,encoded)
    }catch{
      // Do not undo a change already made by another window.
      if(storage.getItem(key)===next){
        if(previous===null)storage.removeItem(key)
        else storage.setItem(key,previous)
      }
      return false
    }
    store.written?.({key,previous,next})
    return true
  }catch{return false}
}

export const store={
  written:undefined as undefined|((change:{key:string,previous:string|null,next:string|null})=>void),
  key(kind:string,name:string){return PREFIX+kind+':'+name},
  revision(kind:string,name:string){return port().getItem(store.key(kind,name))},
  save(kind:string,name:string,model:unknown,expected?:string|null){return replace(kind,name,{model,savedAt:Date.now()},expected)},
  remove(kind:string,name:string,expected?:string){return replace(kind,name,null,expected)},
  list(kind:string){try{return records(port(),kind)}catch{return []}},
  load(kind:string,name:string){
    try{
      const value=port().getItem(store.key(kind,name))
      return value?JSON.parse(value):null
    }catch{return null}
  }
}

/* ---------------- draft：刷新后自动恢复 ---------------- */
export const draft = {
  key(kind:string) { return PREFIX + 'draft:' + kind; },
  save(kind:string, data:unknown) {
    try {
      port().setItem(draft.key(kind), draftRecord(kind,data));
      return true;
    } catch (e) { return false; }
  },
  load(kind:string) {
    try {
      const raw = port().getItem(draft.key(kind));
      if (!raw) return null;
      const rec = JSON.parse(raw);
      return rec && rec.data ? rec.data : null;
    } catch (e) { return null; }
  },
  clear(kind:string) {
    try { port().removeItem(draft.key(kind)); return true; } catch (e) { return false; }
  }
};
