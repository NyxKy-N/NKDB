import {share} from '../core/edit-session'

export type Slot={key:string,past:unknown[],current:unknown,future:unknown[],stamp?:string,base?:string|null}
export function identity(row:Slot|undefined){
  return row?.stamp??(row?JSON.stringify(row):undefined)
}
// Store each large step as one splice against the current model, never
// against the previous step. Broken deltas cannot affect unrelated slots.
export const historyBudget=768*1024
export const slotBudget=640*1024
export function spliceStep(base:string,text:string){
    const max=Math.min(base.length,text.length)
    let left=0,right=0
    while(left<max&&base[left]===text[left])left++
    while(right<max-left&&base[base.length-right-1]===text[text.length-right-1])right++
    return [left,right,text.slice(left,text.length-right)]
}
export function pack(row:Slot){
  const base=JSON.stringify(row.current)
  if(base.length<8192)return row
  const delta=(item:unknown)=>spliceStep(base,JSON.stringify(item))
  return {...row,format:'splice1',past:row.past.map(delta),future:row.future.map(delta)}
}
export function unpack(row:Slot&{format?:string}){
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
