import {unpack,type Slot} from '../history/checkpoint'

export function readSlots(storage:Pick<Storage,'getItem'>,key:string){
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

// Reading can salvage supported entries. Replacing the complete collection
// must never destroy a checkpoint belonging to a later client.
export function writableSlots(storage:Pick<Storage,'getItem'>,key:string){
  const raw=storage.getItem(key)
  if(raw==null)return true
  if(raw.length>800*1024)return false
  let rows:unknown
  try{rows=JSON.parse(raw)}catch{return false}
  return Array.isArray(rows)&&rows.every(row=>row&&typeof row==='object'&&
    (row.format===undefined||row.format==='splice1'))
}
