import {pendingEdit,type PendingAction} from '../packages/core/pending-edit'
type UI={toast:(message:string,kind:'warn')=>void}
declare const WS:{id:string,t:(en:string,it:string,zh:string)=>string}
declare const DDB:{room?:{active:boolean,guest:boolean}}

// Snapshot only at an asynchronous decision boundary. Never serialize during
// pointer movement or a normal redraw. Keep cancellation side-effect free.
export function guardEdit<T>(kind:PendingAction,read:()=>T,ui:UI,host?:HTMLElement){
  const command=pendingEdit(kind,read,()=>({
    route:location.hash,project:WS.id,room:DDB.room?.active,guest:DDB.room?.guest
  }))
  return (apply:()=>void=()=>{})=>{
    if(host&&!host.isConnected)return
    if(command.commit(apply))return true
    ui.toast(WS.t('The model changed. Review again.','Il modello è cambiato. Controlla di nuovo.','模型已变化，请重新核对。'),'warn')
  }
}
