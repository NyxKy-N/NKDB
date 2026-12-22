import type {Translate} from './projects'
import type {Choice} from './removal-dialog'
declare const WS:{t:Translate}
declare const DDB:{ui:{
  confirmRemoval:(t:Translate,message:string,options?:Choice)=>Promise<boolean>
}}

// The controllers are built independently. Keep the dialog, pending action and
// source event in the shared core, even if the optional motion bundle is offline.
export const confirmRemoval=(t:Translate,message:string,options?:Choice)=>DDB.ui.confirmRemoval(t,message,options)

export function removeItem(source:HTMLElement,action:()=>void){
  const name=source.title||source.ariaLabel||source.textContent?.trim()||''
  const t=WS.t
  // Hover, focus and exit feedback may change data-nk-* on the same button.
  // Only compare the command and its target before committing.
  const target=()=>['act','id','col','fid','chid','entityId','fkId','relId','pid','isaId','childId'].map(key=>source.dataset[key])
  const original=target()
  const message=name.length>1?name+t('?','?','？'):t('Delete this item?','Eliminare questo elemento?','删除此项？')
  return confirmRemoval(t,message,{source}).then(ok=>{
    if(ok&&source.isConnected&&target().every((value,i)=>value===original[i]))action()
  })
}
