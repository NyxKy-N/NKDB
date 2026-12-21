import {invoke,isTauri} from '@tauri-apps/api/core'

export type Entry={key:string,revision:number,value:string|null}
type RecordRow=[string,string,string]
type Splice={key:string,revision:number,left:number,right:number,middle:string,checksum:number}
// UTF-16 offsets match String.slice. Keep both halves of any surrogate together.
function splice(row:Entry,base?:Entry):Splice|undefined{
  const {key,revision,value}=row,old=base?.value
  if(!old||!value||!revision||base?.revision!==revision||value.length<65536||
     !(key.startsWith('designerdb:v1:draft:')||key.startsWith('file:')&&key.endsWith('/history')))return
  let left=0,right=0
  const n=Math.min(value.length,old.length)
  while(left<n&&old.charCodeAt(left)===value.charCodeAt(left))left++
  if(left&&value.charCodeAt(left-1)>>10===54)left--
  while(left+right<n&&old.charCodeAt(old.length-1-right)===value.charCodeAt(value.length-1-right))right++
  if(right&&value.charCodeAt(value.length-right)>>10===55)right--
  if(value.length-left-right>value.length/8)return
  let checksum=2166136261
  for(let i=0;i<value.length;i++)checksum=Math.imul(checksum^value.charCodeAt(i),16777619)
  return {key,revision,left,right,middle:value.slice(left,value.length-right),checksum:checksum>>>0}
}

// Web keeps the browser stores. Only a native runtime may access the legacy
// Electron reader, and only through this read-only migration operation.
export const nativeStorage=isTauri()?{
  load:()=>invoke<Entry[]>('workspace_load'),
  legacy:()=>invoke<Entry[][]>('workspace_electron'),
  commit:(changes:Entry[],migration=false)=>invoke<void>('workspace_commit',{changes,migration}),
  flush(changes:Entry[],records:ReadonlyMap<string,Entry>){
    const patches:Splice[]=[],full:Entry[]=[]
    for(const row of changes){
      const patch=splice(row,records.get(row.key))
      if(patch)patches.push(patch)
      else full.push(row)
    }
    // A distinct command makes an incompatible host reject the entire batch.
    return patches.length?invoke<void>('workspace_patch',{changes:full,patches}):
      invoke<void>('workspace_commit',{changes,migration:false})
  },
  store:(id:string,payload:string)=>invoke<void>('store_project',{id,payload}),
  list:()=>invoke<RecordRow[]>('list_projects'),
  read:(id:string)=>invoke<string>('read_project',{id})
}:null
