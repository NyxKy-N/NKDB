import {bindDraft} from './draft-lifecycle'

// Coalesce local writes only. Collaboration receives edits synchronously from
// the controller, and guest data must never reach the personal draft slot.
export function editorPending(guest:()=>boolean,write:()=>boolean|void,view?:()=>{x:number,y:number,s:number}){
  let timer:number|undefined,pending=false,closed=false
  let deadline=0
  let savedView:ReturnType<NonNullable<typeof view>>|undefined
  function cancel(){
    clearTimeout(timer)
    timer=undefined
    deadline=0
    pending=false
  }
  function flush(){
    if(closed)return
    if(guest()){cancel();return}
    const current=view?.()
    if(!pending&&(!current||!savedView||(current.x===savedView.x&&current.y===savedView.y&&current.s===savedView.s)))return
    cancel()
    try{
      if(write()===false)pending=true
      else if(current)savedView={...current}
    }catch(error){
      pending=true
      throw error
    }
  }
  function schedule(){
    if(closed)return
    if(guest()){cancel();return}
    const now=performance.now()
    if(!deadline)deadline=now+1200
    clearTimeout(timer)
    pending=true
    if(now>=deadline)flush()
    else timer=window.setTimeout(flush,Math.min(200,deadline-now))
  }
  const release=bindDraft(flush)
  function dispose(){
    try{flush()}finally{closed=true;cancel();release()}
  }
  return {schedule,cancel,flush,dispose}
}

// Typing commits one undo step. Finish it before undo *or* redo so a delayed
// callback cannot add a phantom entry after the history cursor has moved.
export function editorHistory(push:()=>void){
  let timer:number|undefined
  function cancel(){clearTimeout(timer);timer=undefined}
  function commit(){cancel();push()}
  function finish(){if(timer!==undefined)commit()}
  function schedule(){cancel();timer=window.setTimeout(commit,500)}
  return {schedule,commit,finish,cancel}
}
