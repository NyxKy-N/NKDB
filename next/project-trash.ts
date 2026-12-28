import {lockedCatalogue,owner,type Catalogue} from './workspace-state'
import type {Project,Translate} from './projects'

declare const NKStorage:{boundProject:(pid:string)=>boolean}

export const changedWorkspace=(t:Translate)=>Error(t('Workspace changed. Refresh and retry.','Workspace modificato. Aggiorna e riprova.','工作区已改变，请刷新后重试。'))

// One reviewed selection, one catalogue write. Compare stored rows, not display
// names (a manual rename can still be pending in the current window).
export function trashProjects(r:Catalogue,list:()=>Project[],t:Translate,reviewed:Project[],deleted:boolean,
  ready:()=>boolean,prepare?:()=>Promise<void>){
  const space=r.current(),targets=new Map(reviewed.map(p=>[p.id,JSON.stringify(p)]))
  return lockedCatalogue(async()=>{
    function checked(){
      const rows=list(),active=r.active()
      if(!ready()||!active||active.archived||active.deleted||space!==r.current()||
        !targets.size||targets.size!==reviewed.length||new Set(rows.map(p=>p.id)).size!==rows.length||
        r.plans().some(m=>targets.has(m.id)))throw changedWorkspace(t)
      const found=rows.filter(p=>targets.has(p.id))
      if(found.length!==targets.size||found.some(p=>owner(p)!==space||!!p.deleted===deleted||
        JSON.stringify(p)!==targets.get(p.id)))throw changedWorkspace(t)
      if(deleted&&found.some(p=>NKStorage.boundProject(p.id)))
        throw Error(t('Disconnect before deleting','Scollega prima di eliminare','删除前需断开同步'))
      return rows
    }
    if(prepare){checked();await prepare()}
    const rows=checked(),at=Date.now()
    const after=rows.map(p=>targets.has(p.id)?{...p,deleted,deletedAt:deleted?at:undefined}:p)
    await r.updateProjects(rows,after)
    return after.filter(p=>targets.has(p.id))
  })
}
