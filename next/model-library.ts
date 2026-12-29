import {guardEdit} from './edit-approval'
import type {store} from './model-store'
import type {Translate} from './projects'
declare const WS:{t:Translate}
declare const DDB:{store:typeof store,ui:{
  prompt:(p:{title:string,label:string,value:string})=>Promise<string|null>
  confirm:(p:{title:string,message:string,okLabel:string,danger:boolean})=>Promise<boolean>
  toast:(text:string,status:string)=>void
}}
type Kind='er'|'ra'|'noer'
export async function saveNamedModel<T extends {name:string}>(kind:Kind,title:string,root:HTMLElement,read:()=>T,changed:()=>void){
  const {ui,store}=DDB,t=WS.t
  const approve=guardEdit('replace',read,ui,root)
  const name=await ui.prompt({title,label:t('Name','Nome','名称'),value:read().name||'Untitled'})
  if(!name||!root.isConnected)return
  let saved=false
  try{
    const expected=store.revision(kind,name)
    if(expected!==null){
      if(!await ui.confirm({title:t('Replace saved model?','Sostituire il modello salvato?','覆盖已保存的模型？'),
        message:t('The saved copy of “'+name+'” will be replaced. Cancel to keep it.',
          'La copia salvata di “'+name+'” verrà sostituita. Annulla per conservarla.',
          '将替换「'+name+'」的存档。取消可保留原存档。'),okLabel:t('Replace','Sostituisci','覆盖'),danger:true}))return
    }
    if(!approve())return
    saved=store.save(kind,name,{...read(),name},expected)
  }catch{/* No model mutation occurs before a successful write. */}
  if(!saved){
    ui.toast(t('Save failed. Check storage and reopen the model list.',
      'Salvataggio non riuscito. Controlla lo spazio e riapri l’elenco.',
      '保存失败，请检查存储空间并重新打开模型列表。'),'err')
    return
  }
  if(read().name!==name){
    read().name=name
    changed()
  }
  ui.toast(t('Saved “'+name+'”','Salvato “'+name+'”','已保存「'+name+'」'),'ok')
}

export function removeNamedModel(kind:Kind,name:string,savedAt:number){
  const {ui,store}=DDB,t=WS.t
  try{
    const revision=store.revision(kind,name)
    if(revision!==null&&JSON.parse(revision)?.savedAt===savedAt&&store.remove(kind,name,revision)){
      ui.toast(t('Deleted “'+name+'”','Eliminato “'+name+'”','已删除「'+name+'」'),'ok')
      return true
    }
  }catch{/* A corrupt or inaccessible record must stay visible. */}
  ui.toast(t('Could not delete the model. Reopen the list and retry.',
    'Impossibile eliminare il modello. Riapri l’elenco e riprova.',
    '删除失败，请重新打开列表后重试。'),'err')
  return false
}
