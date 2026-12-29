export type PendingAction='delete'|'reset'|'sample'|'edit-group'|'replace'
type Context={project?:string,room?:boolean,guest?:boolean,route:string}
export function pendingEdit<T>(kind:PendingAction,read:()=>T,context:()=>Context){
  const original=read()
  const before=JSON.stringify([context(),original])
  let settled=false
  return {
    kind,
    commit(apply:(target:T)=>void){
      if(settled)return false
      settled=true
      const next=read()
      if(next!==original||JSON.stringify([context(),next])!==before)return false
      apply(next)
      return true
    }
  }
}
