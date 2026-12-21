import type {Project,Translate} from './projects'

export type Space={cloud?:import('./space-transport').Binding,id:string,name:string,auto:boolean,favorite?:boolean,archived?:boolean,deleted?:boolean}
export type Move={id:string,from:string,to:string,updated:number}
export const owner=(p:{workspaceId?:string})=>p.workspaceId||'local'
// Report a rejected operation to the caller, outside the browser's lock
// callback. Firefox can also report a rejected callback as a page exception.
export async function lockedCatalogue(run:()=>Promise<void>){
  if(!navigator.locks)return run()
  const failure=await navigator.locks.request('nkdb:catalog',async()=>{
    try{await run();return null}
    catch(error){return {error}}
  })
  if(failure)throw failure.error
}

export function catalogue(storage:Storage,list:()=>Project[],id:string,t:Translate,flush:()=>Promise<void>){
  const key='deepdb:2:spaces',catalog='deepdb:2:projects'
  const changed=()=>Error(t('Workspace changed. Refresh and retry.','Workspace modificato. Aggiorna e riprova.','工作区已改变，请刷新后重试。'))
  const spaces=():Space[]=>{
    const raw=storage.getItem(key)
    const result:Space[]=raw===null?[{id:'local',name:t('Local','Locale','本地'),auto:true}]:JSON.parse(raw)
    if(!Array.isArray(result)||!result.length||new Set(result.map(s=>s.id)).size!==result.length||
       result.some(s=>!s.id||!s.name?.trim()||typeof s.auto!=='boolean'))throw changed()
    return result
  }
  const current=()=>owner(list().find(p=>p.id===id)||{})
  const active=()=>spaces().find(s=>s.id===current())
  const projects=(sid=current())=>list().filter(p=>owner(p)===sid)
  const put=(k:string,data:unknown)=>{
    const text=JSON.stringify(data)
    storage.setItem(k,text)
    if(storage.getItem(k)!==text)throw changed()
  }
  const check=(name:string,rows:Space[],skip='')=>{
    if(!name.trim()||rows.some(s=>s.id!==skip&&s.name.toLowerCase()===name.trim().toLowerCase()))
      throw Error(t('Choose a unique workspace name','Scegli un nome univoco','请使用不同的工作区名称'))
    return name.trim()
  }
  function add(name:string){
    const rows=spaces(),space={name:check(name,rows),id:crypto.randomUUID?.()||uid(),auto:false}
    put(key,[...rows,space])
    return space.id
  }
  function change(sid:string,values:Partial<Omit<Space,'id'>>,delta=0){
    const rows=spaces(),i=rows.findIndex(s=>s.id===sid)
    if(i<0||((values.archived||values.deleted)&&(sid===current()||sid==='local'||plans().some(p=>[p.from,p.to].includes(sid)))))throw changed()
    if(values.name!==undefined)values.name=check(values.name,rows,sid)
    Object.assign(rows[i],values)
    if(delta&&rows[i+delta])[rows[i],rows[i+delta]]=[rows[i+delta],rows[i]]
    put(key,rows)
  }
  function uid(){return Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16).padStart(8,'0')).join('')}
  const pending='deepdb:2:moves'
  const plans=():Move[]=>JSON.parse(storage.getItem(pending)||'[]')
  function ensureMovable(){
    if(!plans().length)return
    const owners=new Map(list().map(p=>[p.id,owner(p)]))
    if(plans().some(m=>owners.get(m.id)===m.to))
      throw Error(t('Destination saved. Retry confirmation to finish the move.',
        'Destinazione salvata. Conferma di nuovo per finire lo spostamento.','目标已保存，请再次确认完成移动。'))
  }
  function plan(ids:string[],to:string){
    ensureMovable()
    const moves=plans().filter(m=>!ids.includes(m.id))
    const all=new Map(projects().map(p=>[p.id,p]))
    for(const pid of new Set(ids)){
      const p=all.get(pid)
      if(!p||p.temporary||p.deleted||to===current())throw changed()
      moves.push({id:pid,from:owner(p),to,updated:p.updated})
    }
    put(pending,moves)
  }
  async function commitMoves(){
    const commit=async()=>{
      await flush()
      const raw=storage.getItem(pending),before=storage.getItem(catalog)
      const moves=plans(),rows=list(),map=new Map(rows.map(p=>[p.id,p]))
      if(!moves.length)return
      const valid=new Set(spaces().filter(s=>!s.deleted&&!s.archived).map(s=>s.id))
      // Only ownership changes. Database, versions and tool slots stay under
      // the original immutable project ID; no copy/delete gap on interruption.
      for(const {id:pid,from,to,updated} of moves){
        const p=map.get(pid)
        if(!p||p.deleted||p.temporary||!valid.has(to)||!valid.has(from)||!([from,to].includes(owner(p)))||p.updated!==updated)throw changed()
        if((window as Window&{NKStorage?:{boundProject?:(pid:string)=>boolean}}).NKStorage?.boundProject?.(pid)??true)
          throw Error(t('Disconnect sync before moving a linked project.','Scollega la sincronizzazione prima dello spostamento.','请先断开项目的同步连接再移动。'))
        p.workspaceId=to
      }
      const links=JSON.stringify(spaces())
      const linked=new Set(spaces().filter(s=>s.cloud).map(s=>s.id))
      const cloud=moves.some(m=>linked.has(m.from)||linked.has(m.to))
      if(cloud){
        if(!window.nkSpaces)throw changed()
        await window.nkSpaces.transfer(moves,false)
      }
      if(links!==JSON.stringify(spaces())||raw!==storage.getItem(pending)||before!==storage.getItem(catalog))throw changed()
      put(catalog,rows)
      await flush()
      if(cloud)await window.nkSpaces!.transfer(moves,true)
      if(raw===storage.getItem(pending)){storage.removeItem(pending);await flush()}
    }
    await lockedCatalogue(commit)
  }
  return {spaces,projects,current,active,change,add,plans,plan,commitMoves,undo:()=>{ensureMovable();storage.removeItem(pending)}}
}
export type Catalogue=ReturnType<typeof catalogue>
