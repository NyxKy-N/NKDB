import type {Project,Translate} from './projects'
import {catalogueWrites,commitProjects} from './catalogue-writes'

export type Space={cloud?:import('./space-transport').Binding,id:string,name:string,auto:boolean,favorite?:boolean,archived?:boolean,deleted?:boolean}
export type Move={id:string,from:string,to:string,updated:number}
export const owner=(p:{workspaceId?:string})=>p.workspaceId||'local'
// Report a rejected operation to the caller, outside the browser's lock
// callback. Firefox can also report a rejected callback as a page exception.
export async function lockedCatalogue<T>(run:()=>Promise<T>){
  if(!navigator.locks)return run()
  const result=await navigator.locks.request('nkdb:catalog',async()=>{
    try{return {ok:true as const,value:await run()}}
    catch(error){return {ok:false as const,error}}
  })
  if(!result.ok)throw result.error
  return result.value
}

// Only rebase the exact source revision written by this save. An older
// plan or one already transferred to another workspace stays untouched.
function refreshPlans(moves:Move[],revisions:Map<string,{from:string,before:number,after:number}>){
  return moves.map(m=>{
    const revision=revisions.get(m.id)
    return revision&&revision.from===m.from&&revision.before===m.updated?{...m,updated:revision.after}:m
  })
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
  const active=()=>{
    const sid=current()
    return spaces().find(s=>s.id===sid)
  }
  // Save state is consulted repeatedly on both sides of async boundaries.
  // Check the actual storage strings each time, including in the writing tab
  // where no storage event fires. Never share parsed, mutable catalogue rows.
  function readSaveContext(){
    const project=list().find(p=>p.id===id)
    const sid=owner(project??{})
    const space=spaces().find(s=>s.id===sid)
    return Object.freeze({sid,temporary:!!project?.temporary,auto:!!space?.auto,
      cloud:!!space?.cloud,uid:space?.cloud?.uid})
  }
  let saved:{rows:string|null,links:string|null,value:ReturnType<typeof readSaveContext>}|undefined
  function saveContext(){
    const rows=storage.getItem(catalog),links=storage.getItem(key)
    if(saved&&saved.rows===rows&&saved.links===links)return saved.value
    const value=readSaveContext()
    // On a miss, the list reader also validates the underlying storage.
    // Do not associate a concurrent writer's values with the old revision.
    if(storage.getItem(catalog)!==rows||storage.getItem(key)!==links)throw changed()
    saved={rows,links,value}
    return value
  }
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
  function change(sid:string,values:Partial<Omit<Space,'id'>>,delta=0,neighbor?:string){
    const rows=spaces(),i=rows.findIndex(s=>s.id===sid)
    if(i<0||((values.archived||values.deleted)&&(sid===current()||sid==='local'||plans().some(p=>[p.from,p.to].includes(sid)))))throw changed()
    if(values.name!==undefined)values.name=check(values.name,rows,sid)
    Object.assign(rows[i],values)
    if(delta){
      const step=Math.sign(delta)
      const group=(s:Space)=>!s.deleted&&!!s.favorite===!!rows[i].favorite
      let j=i+step
      while(rows[j]&&(!group(rows[j])||neighbor!==undefined&&rows[j].id!==neighbor))j+=step
      if(rows[i].deleted||neighbor!==undefined&&!rows[j])throw changed()
      if(rows[j])[rows[i],rows[j]]=[rows[j],rows[i]]
    }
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
    if(!spaces().some(s=>s.id===to&&!s.deleted&&!s.archived))throw changed()
    const moves=plans().filter(m=>!ids.includes(m.id))
    const all=new Map(projects().map(p=>[p.id,p]))
    for(const pid of new Set(ids)){
      const p=all.get(pid)
      if(!p||p.temporary||p.deleted||to===current())throw changed()
      moves.push({id:pid,from:owner(p),to,updated:p.updated})
    }
    put(pending,moves)
  }
  function verifyPlans(expected:Move[]){
    if(JSON.stringify(expected)!==JSON.stringify(plans()))throw changed()
  }
  async function commitMoves(expected=plans(),ready=()=>true){
    // Bind the operation before waiting for a different window's lock.
    verifyPlans(expected)
    if(!expected.length)return
    const raw=storage.getItem(pending),before=storage.getItem(catalog)
    const links=storage.getItem(key)
    let expectedCatalog=before
    const bound=(pid:string)=>(window as Window&{NKStorage?:{boundProject?:(pid:string)=>boolean}}).NKStorage?.boundProject?.(pid)??true
    let checked:Move[]=[]
    const validCommit=()=>ready()&&raw===storage.getItem(pending)&&
      links===storage.getItem(key)&&expectedCatalog===storage.getItem(catalog)&&
      !checked.some(m=>bound(m.id))
    const commit=async()=>{
      if(!validCommit())throw changed()
      await flush()
      if(!validCommit())throw changed()
      const moves=plans(),rows=list(),map=new Map(rows.map(p=>[p.id,p]))
      if(map.size!==rows.length||!moves.length||new Set(moves.map(m=>m.id)).size!==moves.length)throw changed()
      const available=spaces().filter(s=>!s.deleted&&!s.archived)
      const valid=new Set(available.map(s=>s.id))
      const linked=new Set(available.filter(s=>s.cloud).map(s=>s.id))
      const cloudMoves=moves.filter(m=>linked.has(m.from)||linked.has(m.to))
      let changedOwner=false
      // Only ownership changes. Database, versions and tool slots stay under
      // the original immutable project ID; no copy/delete gap on interruption.
      for(const {id:pid,from,to,updated} of moves){
        const p=map.get(pid)
        if(!p||from===to||p.deleted||p.temporary||!valid.has(to)||!valid.has(from)||!([from,to].includes(owner(p))))throw changed()
        // An older desktop build could commit ownership before clearing the
        // journal. Later edits at a local destination must never be replayed
        // or reverted. Cloud transfers still require an exact revision.
        if(owner(p)===to&&!linked.has(from)&&!linked.has(to))continue
        if(p.updated!==updated)throw changed()
        if(bound(pid))
          throw Error(t('Disconnect sync before moving a linked project.','Scollega la sincronizzazione prima dello spostamento.','请先断开项目的同步连接再移动。'))
        if(owner(p)!==to){p.workspaceId=to;changedOwner=true}
      }
      checked=moves
      if(cloudMoves.length){
        if(!window.nkSpaces)throw changed()
        await window.nkSpaces.transfer(cloudMoves,false,validCommit)
      }
      if(!validCommit())throw changed()
      const ownership=catalogueWrites(storage,changed)
      if(changedOwner){
        expectedCatalog=JSON.stringify(rows)
        ownership.stage(catalog,before,expectedCatalog)
        ownership.apply()
      }
      if(cloudMoves.length){
        // Never retire cloud sources before durable ownership and verified
        // destinations. Purely local moves need only one SQLite transaction.
        await flush()
        if(!validCommit())throw changed()
        await window.nkSpaces!.transfer(cloudMoves,true,validCommit)
        if(!validCommit())throw changed()
      }
      const journal=catalogueWrites(storage,changed)
      journal.stage(pending,raw,null)
      try{
        journal.apply()
        await flush()
        ownership.verify()
      }
      catch(error){
        // The destination may already be durable. Restore only our own
        // recovery marker, never clobber a later plan or undo the move.
        if(storage.getItem(pending)===null){
          const failures=journal.rollback()
          if(failures.length)throw new AggregateError(failures,changed().message,{cause:error})
        }
        throw error
      }
    }
    await lockedCatalogue(commit)
  }
  const updateProjects=(before:Project[],after:Project[])=>commitProjects(storage,flush,changed,before,after)
  return {spaces,projects,current,active,saveContext,change,add,plans,plan,refreshPlans,commitMoves,updateProjects,undo:(expected=plans())=>{
    verifyPlans(expected)
    ensureMovable()
    storage.removeItem(pending)
  }}
}
export type Catalogue=ReturnType<typeof catalogue>
