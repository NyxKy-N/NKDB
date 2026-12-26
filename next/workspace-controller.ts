import {commands,type Command} from './command-palette'
import {confirmAction,showDialog,noticeDialog,closeDialog} from './dialog-motion'
import {createSpaceCloud} from './space-cloud'
import {catalogue,lockedCatalogue,owner} from './workspace-state'
import {question,saveControls} from './save-controls'
import {draftPort,draftData,draftRecord} from './draft-port'
import {compareDiagram,compareProjectSnapshots} from './compare-diagram'
import {draftRecovery} from './draft-recovery'
import {nkProjectServices,type Archive,type Disk,type Project} from './project-services'
type Entity={id:string,name:string,x:number,y:number,participants?:{entityId:string}[],attributes?:Entity[],children?:Entity[]}
type Model={entities?:Entity[],relationships?:Entity[]}
type Draft={model?:Model,tables?:unknown}
type Room={guest:boolean,active:boolean,saveFailed:boolean,currentER:()=>Model,checkpoint:()=>Promise<void>,saveTogether:(name?:string)=>Promise<{saved:number,total:number}|undefined>}
declare const DDB:{draft:{key:(k:string)=>string,load:(k:string)=>Draft|null,save:(k:string,v:Draft,initial?:boolean)=>boolean,clear:(k:string)=>boolean},
 store:{save:(k:string,name:string,model:Model)=>boolean},room:Room,util:{uid:(s:string)=>string,esc:(s:string)=>string,inField:(e:KeyboardEvent)=>boolean},
 ui:{toast:(s:string,kind?:string)=>void},io:{download:(file:string,data:string,type:string)=>void}}
declare const DDB_BOOT:{theme:(prefs:object)=>void}
declare const __EXAM__:boolean
declare const WS:{focusResult:object,renameProject(pid:string,to:string):void}
declare const window:Window & typeof globalThis & {
  nkDisk?:Disk&{storage:Storage,committedDrafts?:()=>Promise<Map<string,string|null>>},WS:object,StudioExtras:unknown,deepdbDesktop?:{platform:string},
  NKStorage?:{isLinked:()=>boolean,syncMode:()=>string,saveAndUpload:()=>Promise<void>,queueVersion:(manual?:boolean)=>{id:string,uid:string}|undefined},nkStore?:(id:string,data:unknown)=>Promise<void>
}
/* Lightweight workspace state, loaded before the router. */
(() => {
  'use strict';
  const disk=window.nkDisk;
  const localStorage=disk?.storage||draftPort(window.localStorage);

  const t = (en:string,it:string,zh:string) => ({ it, zh } as Record<string,string>)[document.documentElement.lang.slice(0, 2)] || en;
  const key = 'deepdb:2:',
    json = <T>(k:string, d:T):T => {
      try {
        return JSON.parse(localStorage.getItem(key + k)||'null') ?? d;
      } catch {
        return d;
      }
    };
  const set = (k:string,v:unknown) => localStorage.setItem(key + k, JSON.stringify(v));

  const requested = new URLSearchParams(location.search).get('project');
  const available=json<{id:string,deleted?:boolean}[]>('projects',[{id:'local'}]).filter(p=>!p.deleted);
  const id=[requested,sessionStorage.getItem(key+'project'),json('current','local')]
    .find(candidate=>available.some(p=>p.id===candidate)) || available[0]?.id || 'local';
  sessionStorage.setItem(key + 'project', id);
  type Item=Project&{updated:number,preview?:string[]}
  const list = ():Item[] => {
    const raw=localStorage.getItem(key+'projects')
    if(raw!==null){
      const rows=JSON.parse(raw)
      if(!Array.isArray(rows)||rows.some(p=>!p?.id||typeof p.name!=='string'))throw Error('Unreadable project index')
      return rows
    }
    return json<Item[]>('projects', [
      { id: 'local', name: t('My workspace', 'Il mio spazio', '我的工作区'), updated: Date.now() },
    ]);
  }
  const current = () => list().find((p) => p.id === id) || { id, name: 'NKDB' } as Item;
  function meta(data:Partial<Project>&{updated:number,preview?:string[]}, pid = id) {
    const all = list(),
      i = all.findIndex((p) => p.id === pid);
    if (i < 0) all.push({ id: pid,name:data.name||'NKDB',workspaceId:owner(current()), ...data });
    else Object.assign(all[i], data);
    set('projects', all);
  }
  const kinds = [
    'er',
    'translater',
    'noer',
    'ra',
    'sql',
    'nf',
    'documents',
    'study',
    'notes',
    'layout',
    'report',
    'lintConfig',
  ];
  const original = DDB.draft.key;
  DDB.draft.key = (k) => original(k) + (id === 'local' ? '' : ':' + id);
  const {controller,purge,restore,db,historyTx,branchBase,pinHistory,compactHistory,retain,checkpoint,cleanLocal,file,readProject,pack,base64,check,idbHydration,flushIdbDrafts}=nkProjectServices({key,author:()=>json("nickname","Local"),meta,disk,storage:localStorage,rawStorage:disk?.storage??window.localStorage,id,original,kinds,list,current,data:()=>data(),t});
  if(!disk){
    const w=window as Window&{nkReady?:Promise<unknown>}
    w.nkReady=Promise.resolve(w.nkReady).then(()=>idbHydration).then(()=>{})
  }
  const get = (k:string) => DDB.draft.load(k);

  // A tolerant editor load may show an empty view on a failed read. Never
  // propagate that as deletion in exports, shared snapshots or cloud uploads.
  const checkedDraft = (k:string) => draftData(stored(k),t)
  const data = () => Object.fromEntries(kinds.map((k) => [k, checkedDraft(k)]).filter((x) => x[1]));

  let dropping=false
  const staged=new Map<string,{raw:string|null,base:string|null}>()
  let committing:Promise<void>|undefined,dispatching:Promise<boolean>|undefined,leaving=false
  const flushDisk=()=>disk?.flush()??Promise.resolve()
  const registry=catalogue(localStorage,list,id,t,flushDisk)
  const isTemporary=()=>!!current().temporary
  const autoSaveEnabled=()=>!!registry.active()?.auto
  const manualMode=()=>isTemporary()||!autoSaveEnabled()||staged.size>0
  const hasUnsaved=()=>!!(isTemporary()||unconfirmed.size||staged.size||failed.size||pendingNames.size)
  const pendingNames=new Map<string,{from:string,to:string}>()
  const state=()=>dispatchEvent(new Event('nkdb:save-state'))
  const conflictError=()=>Error(t('Changed in another window. Keep this page open and export your edits.',
    'Modificato in un’altra finestra. Esporta le modifiche prima di chiudere.','其他窗口已修改数据，请保持页面打开并导出当前修改。'))
  const stage=(kind:string,raw:string|null)=>{
    const prior=staged.get(kind)
    staged.set(kind,{raw,base:prior?prior.base:localStorage.getItem(DDB.draft.key(kind))})
  }
  async function saveLocal(label?:string){
    flush()
    if(committing)return committing
    if(replacing||nativePending||failed.size||DDB.room?.guest)throw conflictError()
    const save=async()=>{
      const work=new Map(staged),names=new Map(pendingNames)
      const rows=list(),originalCatalog=localStorage.getItem(key+'projects')
      const project=rows.find(p=>p.id===id)
      const space=registry.active()
      if(!project||project.deleted||!space||space.archived||space.deleted||DDB.room?.guest)throw conflictError()
      for(const [pid,{from,to}] of names){
        const row=rows.find(p=>p.id===pid)
        if(!row||row.name!==from||row.deleted||owner(row)!==registry.current())throw conflictError()
        row.name=to;row.updated=Date.now()
      }
      const writes=new Map<string,{before:string|null,after:string|null}>()
      for(const [kind,{base,raw}] of work){
        const slot=DDB.draft.key(kind)
        if(localStorage.getItem(slot)!==base)throw conflictError()
        writes.set(slot,{before:base,after:raw})
      }
      if(work.size||project.temporary||names.size){
        if(work.size||project.temporary){
          project.updated=Date.now()
          const model=checkedDraft('er')?.model
          if(model?.entities)project.preview=model.entities.slice(0,8).map((e:Entity)=>e.name)
        }
        delete project.temporary
        writes.set(key+'projects',{before:originalCatalog,after:JSON.stringify(rows)})
      }
      const replace=(k:string,v:string|null)=>v===null?localStorage.removeItem(k):localStorage.setItem(k,v)
      const applied:string[]=[]
      try{
        for(const [k,{before,after}] of writes){
          if(localStorage.getItem(k)!==before)throw conflictError()
          replace(k,after);applied.push(k)
          if(localStorage.getItem(k)!==after)throw conflictError()
        }
        // Finish the asynchronous draft fallback before publishing a history row.
        if(!disk)await flushIdbDrafts()
        await snapshot(label?.trim()||t('Manual save','Salvataggio manuale','手动保存'),true)
        if(disk?.needsFlush)await flushDisk()
        // An older tab can write outside Web Locks while IndexedDB commits.
        for(const [kind,{raw}] of work)if(localStorage.getItem(DDB.draft.key(kind))!==raw)throw conflictError()
        if(writes.size){
          const latest=new Map(list().map(row=>[row.id,row]))
          const saved=latest.get(id)
          if(!saved||saved.temporary||saved.deleted||owner(saved)!==space.id)throw conflictError()
          for(const [pid,{to}] of names)if(latest.get(pid)?.name!==to)throw conflictError()
        }
      }catch(error){
        for(const k of applied.reverse()){
          const {before,after}=writes.get(k)!
          if(localStorage.getItem(k)===after)replace(k,before)
        }
        for(const [kind,entry] of work){
          // A staged revision remains retryable after a failed IndexedDB write.
          // Never acknowledge another revision or bypass a changed storage base.
          if(staged.get(kind)===entry&&failed.has(kind)&&localStorage.getItem(DDB.draft.key(kind))===entry.base)
            failed.delete(kind)
          const raw=staged.get(kind)?.raw
          if(raw){unconfirmed.set(kind,Symbol());recovery.keep(kind,raw)}
        }
        unconfirmed.set('checkpoint',Symbol())
        throw error
      }
      for(const [kind,entry] of work){
        const next=staged.get(kind)
        if(next===entry)staged.delete(kind)
        else if(next)next.base=entry.raw
      }
      for(const [pid,entry] of names)if(pendingNames.get(pid)===entry)pendingNames.delete(pid)
      header()
      if(!DDB.room?.active&&!dispatching)dispatchEvent(new Event('nkdb:local-committed'))
    }
    committing=lockedCatalogue(save).finally(()=>{committing=undefined;state()})
    state()
    return committing
  }
  async function manualSave(label?:string) {
    try {await saveLocal(label);return true}
    catch {
      unconfirmed.set('checkpoint',Symbol())
      DDB.ui.toast(t('Save failed. Export a copy before closing.','Salvataggio fallito. Esporta una copia prima di chiudere.','保存失败，请在关闭前导出副本。'),'err')
      state()
    }
  }
  const linked=()=>!!registry.active()?.cloud||!!window.NKStorage?.isLinked?.()&&window.NKStorage?.syncMode?.()!=='local'
  function saveAll(label?:string){
    if(dispatching)return dispatching
    const run=async()=>{
      const focus=document.activeElement
      // The project filter is not an edit that needs flushing.
      if(focus instanceof HTMLElement&&focus.matches('input,textarea,[contenteditable=true]')&&
        !focus.matches('body[data-route=projects] .ws-shell #query'))focus.blur()
      flush()
      if(DDB.room?.active){const result=await DDB.room.saveTogether(label);return !!result&&result.saved===result.total}
      if(!await manualSave(label))return false
      if(hasUnsaved())return false
      if(linked()){
        try{
          if(registry.active()?.cloud)await window.nkSpaces!.sync(registry.current(),'save')
          else await window.NKStorage!.saveAndUpload()
        }
        catch{
          DDB.ui.toast(t('Saved locally. Upload pending.','Salvato in locale. Caricamento in attesa.','已保存到本地，等待上传。'),'warn')
          return false
        }
      }
      if(document.body.dataset.route!=='projects'||!document.getElementById('nk-save-state'))DDB.ui.toast(t('Saved','Salvato','已保存'),'ok')
      if(document.body.dataset.route==='projects')document.querySelector('.view-tool .ws-shell>section>main')?.dispatchEvent(new Event('ws:committed'))
      return true
    }
    dispatching=run().catch(()=>{DDB.ui.toast(t('Save failed','Salvataggio fallito','保存失败'),'err');return false})
      .finally(()=>{dispatching=undefined;state()})
    state()
    return dispatching
  }
  async function leave(){
    if(leaving)return false
    leaving=true
    try{
      flush()
      if(dispatching)await dispatching
      if(committing)await committing
      if(!hasUnsaved())return true
      if(DDB.room?.active){await DDB.room.checkpoint();return !failed.size}
      if(!manualMode()&&!pendingNames.size){await saveLocal();return !hasUnsaved()}
      const result=await question(t,t('Save changes before leaving?','Salvare le modifiche prima di uscire?','离开前保存当前更改？'))
      if(result===0){
        if(await saveAll())return !hasUnsaved()
        return !hasUnsaved()&&await confirmAction(t,t('Saved locally. Leave with upload pending?','Salvato in locale. Uscire senza caricare?','已在本地保存，上传尚未完成，仍要离开吗？'))
      }
      if(result!==1||failed.size)return false
      if(isTemporary()){
        const rows=list()
        const index=rows.findIndex(row=>row.id===id&&row.temporary)
        if(index<0)return false
        rows.splice(index,1)
        if(!rows.length)return false
        set('projects',rows)
        await flushDisk()
      }
      for(const k of staged.keys())recovery.clear(k)
      dropping=true
      staged.clear();pendingNames.clear();unconfirmed.clear();baseline.clear()
      state()
      return true
    }catch{DDB.ui.toast(t('Save failed','Salvataggio fallito','保存失败'),'err');return false}
    finally{leaving=false}
  }
  let lastSnapshot=0,replacing=false,autoWarning=false
  async function autoCheckpoint(){
    if(manualMode()||committing||DDB.room?.guest||registry.plans().some(m=>m.id===id))return
    try{
      await snapshot()
    }catch{
      // The draft is independent of version storage. Re-arm the periodic
      // attempt even when the user stops editing after a failed transaction.
      changed=true
      if(autoWarning)return
      autoWarning=true
      DDB.ui.toast(t('Automatic version failed. Retrying. Export a copy.',
        'Versione automatica non salvata. Nuovo tentativo in corso. Esporta una copia.',
        '自动版本保存失败，将重试。请导出副本。'),'err')
    }
  }

  // Serialize durable writes, including the native mirror. Capture each caller's
  // drafts before waiting so a later edit cannot be attributed to an earlier save.
  let writes=Promise.resolve(), saving=0
  let nativePending=false
  function retryNative(write:()=>Promise<void>,before:unknown,after:Archive){
    nativePending=true
    dispatchEvent(new Event('nkdb:write-failed'))
    return new Promise<void>(resolve=>{
      const dialog=document.createElement('dialog'),message=document.createElement('p')
      dialog.className='nk-section'
      dialog.style.maxWidth='min(92vw,480px)'
      dialog.setAttribute('aria-labelledby','nk-restore-error')
      dialog.oncancel=e=>e.preventDefault()
      message.id='nk-restore-error'
      message.setAttribute('role','alert')
      const warning=t('Restore not saved to disk. Export both copies before closing, or retry.',
        'Ripristino non salvato su disco. Esporta entrambe le copie prima di chiudere o riprova.',
        '恢复结果未写入磁盘。关闭前请导出两份副本，或重试写入。')
      message.textContent=warning
      dialog.append(message)
      function action(label:string,run:()=>void){
        const button=document.createElement('button')
        button.type='button';button.className='btn btn--sm'
        button.textContent=label;button.onclick=run
        dialog.append(button)
        return button
      }
      const retry=action(t('Retry','Riprova','重试'),async()=>{
        retry.disabled=true
        message.textContent='…'
        try{await write()}catch{retry.disabled=false;message.textContent=warning;return}
        nativePending=false
        dialog.close();dialog.remove();resolve()
      })
      const exportCopy=(file:string,obj:unknown)=>DDB.io.download(file,JSON.stringify(obj),'application/json')
      action(t('Export previous','Esporta precedente','导出恢复前副本'),()=>exportCopy('NKDB-before.json',before))
      action(t('Export restored','Esporta ripristinato','导出恢复后副本'),()=>exportCopy('NKDB-restored.json',after))
      document.body.append(dialog)
      dialog.showModal()
    })
  }
  function replaceVersion(pid:string,obj:Archive,expected?:Archive,valid:()=>boolean=()=>false,manual=false){
    return restore(pid,obj,expected,valid,{manual,retryNative,
      busy:()=>!!(staged.size||committing||nativePending||saving||DDB.room?.active||DDB.room?.guest),flush,failed:()=>!!failed.size,
      replacing:v=>{replacing=v},complete(){
        clearTimeout(timer);changed=false;unconfirmed.clear();baseline.clear();lastComparison=undefined
        staged.clear();state();if(!expected||manual)dispatchEvent(new Event('nkdb:changed'))
      }
    })
  }
  async function snapshot(label?:string, manual = !!label) {
    if(replacing||nativePending)throw Error('Project restore in progress')
    if(!label&&manualMode())return
    if(label&&!committing&&manualMode()&&!DDB.room?.guest){await saveLocal(label);return}
    if (label&&!committing) flush();
    const pending = new Map(unconfirmed);
    if (label && failed.size) throw Error(t('Draft write failed', 'Salvataggio bozza fallito', '草稿写入失败'));
    if (failed.size) return;
    const minutes = json('backupMinutes',1);
    const interval = ([1,5,15].includes(minutes) ? minutes : 1)*60000;
    const verifyCapturedDrafts=()=>{
      for(const [k,revision] of pending??[]){
        if(kinds.includes(k)&&unconfirmed.get(k)===revision&&baseline.has(k)&&baseline.get(k)!==stored(k)){
          throw Object.assign(Error('Draft changed in another window'),{status:412})
        }
      }
    }
    const acknowledge=()=>{
      verifyCapturedDrafts()
      if (pending) for (const [k, revision] of pending) {
        if (unconfirmed.get(k) === revision) {unconfirmed.delete(k); recovery.clear(k)}
      }
      if(!label&&!DDB.room?.active)dispatchEvent(new Event('nkdb:local-committed'))
    }
    // A throttled automatic history entry must not hold back a durable
    // browser save (and its cloud upload) for the entire history interval.
    const confirmWebDraft=()=>{
      if(!disk&&!window.nkStore&&pending.size&&!committing&&[...pending.keys()].every(k=>kinds.includes(k))){
        acknowledge()
        state()
      }
    }
    if (!label && Date.now() - (lastSnapshot || 0) < interval) {
      clearTimeout(timer);
      timer = setTimeout(autoCheckpoint,interval+20 - (Date.now() - lastSnapshot));
      if(!disk)await flushIdbDrafts()
      if(failed.size)throw Error('Draft write failed')
      confirmWebDraft()
      return;
    }
    verifyCapturedDrafts()
    const savedData = data();
    let outgoing:{uid:string,id:string}|null|undefined=null
    try{outgoing=(!label||manual) ? (window.NKStorage?.queueVersion(manual) as {uid:string,id:string}|null|undefined) : null}catch{outgoing=null}

    const name=current().name
    saving++
    const task=writes.then(async()=>{
      if(!disk)await flushIdbDrafts()
      if(failed.size)throw Error('Draft write failed')
      const bytes=await file(id+'/db')
      const obj={format:'deepDB/2',name,created:new Date().toISOString(),data:savedData,database:bytes?base64(bytes as Uint8Array):''}
      verifyCapturedDrafts()
      const delay=await checkpoint({manual,label:label||'Auto',author:json('nickname','Local'),obj,...(outgoing?{outgoing}:{})},!label,interval,v=>content(v as Draft))??-1
      if(delay>0){clearTimeout(timer);timer=setTimeout(autoCheckpoint,delay+20)}
      if(delay>0){confirmWebDraft();return}
      lastSnapshot = Date.now();
      if(delay===0&&window.nkStore)await window.nkStore(id,obj);
      autoWarning=false
      if(delay===0&&outgoing)dispatchEvent(new Event('nkdb:version'));
      acknowledge()
    }).finally(()=>{saving--;state()})
    writes=task.catch(()=>{})
    return task
  }
  // Keep the draft last seen by this editor separate from background reads
  // made by the project list, exports and snapshots.
  const baseline = new Map<string,string|null>();
  const readDraft = DDB.draft.load;
  function stored(k:string) {
    return staged.has(k)?staged.get(k)!.raw:localStorage.getItem(DDB.draft.key(k));
  }
  DDB.draft.load = function(k) {
    // Capture the exact bytes that produced this editor's model. A second
    // storage read could already belong to a different window.
    try {
      const raw=stored(k)
      const value=draftData(raw,t)
      if (!baseline.has(k)) baseline.set(k,raw)
      return value
    } catch {
      if (!baseline.has(k)) baseline.set(k,null)
      return null
    }
  };

  const {open,create,conflict,canLeave,navigate}=controller({leave,
    flush:()=>flush(),uid:DDB.util.uid,hasTabs:()=>!!json<string[]>('tabs',[]).length,set,tabs,
    toast:(...args)=>DDB.ui.toast(...args),stored,baseline})

  const recovery=draftRecovery({id,db,kinds,t,current,readProject,create,
    async recover(kind,raw){
      if(DDB.room?.active||DDB.room?.guest||hasUnsaved()&&!isTemporary()||staged.size)throw conflictError()
      const v=draftData(raw,t)
      check(v)
      if(!await confirmAction(t,t('Restore and save this change?','Ripristinare e salvare la modifica?','恢复并保存这条更改？')))return false
      if(DDB.room?.active||DDB.room?.guest||hasUnsaved()&&!isTemporary()||staged.size)throw conflictError()
      stage(kind,raw);baseline.set(kind,raw);unconfirmed.set(kind,Symbol())
      await saveLocal(t('Recovered changes','Modifiche recuperate','恢复的更改'))
      return true
    },notify:msg=>DDB.ui.toast(msg,'warn')})
  window.addEventListener('nkdb:idb-write-failed', (e:Event) => {
    const rawKey=(e as CustomEvent<{key?:string}>).detail?.key||''
    const match=kinds.find(k=>DDB.draft.key(k)===rawKey)
    if(match){
      failed.add(match)
      dispatchEvent(new Event('nkdb:write-failed'))
      DDB.ui.toast(
        t('Draft not saved. Export a copy.','Bozza non salvata. Esporta una copia.','草稿未保存，请导出副本。'),
        'err',
      )
    }
  })
  window.addEventListener('storage', e => {
    if (e.key === key + 'prefs') prefs();
    if (e.key === key + 'tabs') header();
    if (e.key === key + 'projects') {
      header();
      const page = document.querySelector('body[data-route="projects"] .view-tool');
      if (page && !page.contains(document.activeElement)) page.dispatchEvent(new Event('ws:refresh'));
    }
  });
  // Local drafts survive closing. A named save is a separate user checkpoint.
  const unconfirmed = new Map<string,symbol>(), failed = new Set<string>(), initialModels = new Map<string,string>();
  const flush = () => window.dispatchEvent(new Event('nkdb:flush'));
  const content = (v:Draft|null|undefined) => {
    if(!v||!('model' in v||'tables' in v))return JSON.stringify(v)
    // Only the live camera and regenerated SQL are transient.
    const {view,sql,...saved}=v as Draft & {view?:unknown,sql?:unknown}
    return JSON.stringify(saved)
  }
  // The slot and its comparison text refer to the same committed revision.
  // Never reuse a previous tab's model after conflict handling changes the slot.
  let lastComparison:{kind:string,raw:string,text:string}|undefined
  function record(k:string,value:Draft|null,ok:boolean,initial=false,raw?:string) {
    if (!ok) { failed.add(k); return; }
    failed.delete(k);
    const start = initialModels.get(k);
    initialModels.delete(k);
    const prior=baseline.get(k)
    const cached=lastComparison
    lastComparison=undefined
    if(initial)return
    const text=content(value)
    if(raw&&text.length>=1024*1024)lastComparison={kind:k,raw,text}
    if(start&&(!value||start===text))return
    const previous=cached&&cached.kind===k&&cached.raw===prior
      ? cached.text : content(JSON.parse(prior||'null')?.data??null)
    if(previous!==text)unconfirmed.set(k,Symbol())
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  window.addEventListener('beforeunload', e => {
    flush();
    if(dropping)return
    const unsaved=staged.size||pendingNames.size||[...unconfirmed].some(([k,revision])=>browserCopies.get(k)!==revision)
    if (!unsaved && !(saving&&disk) && !failed.size && !DDB.room?.saveFailed) return;
    e.preventDefault();
    e.returnValue = true;
  });
  const browserCopies=new Map<string,symbol>()
  const namedSave = DDB.store.save;
  DDB.store.save = function(k, ...args) {
    flush();
    const ok = namedSave.call(this,k,...args);
    if (ok) {
      // The save dialog can rename the model after the last debounced draft.
      const draft = DDB.room?.guest ? null : readDraft(k);
      if (!DDB.room?.guest && (!draft || content(draft) !== content({...draft,model:args[1]}))) {
        if (!DDB.draft.save(k, {...draft, model:args[1]})) return false;
      }
      // A named local copy is synchronous. The checkpoint remains a separate
      // operation, and manualSave re-arms the close warning on failure.
      // A browser copy covers precisely this revision for close prompts.
      // Keep the durable checkpoint token until the async write really completes.
      const revision=unconfirmed.get(k)
      if(!disk&&!DDB.room?.active&&!DDB.room?.guest&&revision)browserCopies.set(k,revision)
      if (DDB.room?.active) DDB.room.saveTogether(args[0]);
      else manualSave(args[0]);
    }
    return ok;
  };
  const clear = DDB.draft.clear;
  DDB.draft.clear = function(k) {
    if(dropping||replacing||nativePending)return false
    try {
      if (conflict(k,null)) return false;
      const ok = manualMode()?(stage(k,null),true):clear(k);
      record(k, null, ok);
      if (ok) { recovery.clear(k); baseline.set(k,null); dispatchEvent(new Event('nkdb:changed')); }
      return ok;
    } catch { return false; }
  };
  let timer:number|undefined,
    changed = false;
  DDB.draft.save = function (k, v, initial = false) {
    if(dropping||replacing||nativePending)return false;
    let ok = false;
    try {
      const raw=draftRecord(k,v)
      if (conflict(k,v)) return false;
      if(manualMode()){
        if(initial)return true
        if(content(v)===content(draftData(stored(k),t)))return true
        stage(k,raw)
      }else localStorage.setItem(DDB.draft.key(k),raw)
      record(k, v, true, initial,raw)
      // A read after setItem could misattribute another tab's edit to us.
      baseline.set(k,raw)
      ok=true
    } catch { ok = false; }
    if (!ok) {
      failed.add(k);
      dispatchEvent(new Event('nkdb:write-failed'));
      DDB.ui.toast(
        t(
          'Draft not saved. Export a copy.',
          'Bozza non salvata. Esporta una copia.',
          '草稿未保存，请导出副本。',
        ),
        'err',
      );
      return false;
    }
    alertStatus(current().name);
    dispatchEvent(new Event('nkdb:changed'));
    if(!initial&&(unconfirmed.has(k)||staged.has(k))&&!DDB.room?.guest){
      const raw=baseline.get(k)
      if(raw)recovery.keep(k,raw)
    }
    if(manualMode()||initial&&!unconfirmed.size)return true
    changed = true;
    const nodes = v?.model?.entities;
    try {
      meta({ updated: Date.now(), ...(nodes ? { preview: nodes.slice(0, 8).map((n) => n.name) } : {}) });
    } catch {}
    clearTimeout(timer);
    timer = setTimeout(autoCheckpoint, 3200);
    return true;
  };
  setInterval(() => {
    if (changed) {
      changed = false;
      void autoCheckpoint()
    }
  }, 60000);

  function alertStatus(text:string) {
    const link = document.querySelector<HTMLElement>('#wsGo');
    if (link) link.title = current().name + ' · ' + text + ' · Ctrl+K';
  }
  const modules = {
    projects: () => t('Projects', 'Progetti', '项目中心'),
    report: () => t('Report', 'Relazione', '作业报告'),
  };
  const loads:Record<string,Promise<Event>> = {};
  function load(src:string) {
    return (loads[src] ||= new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = ok;
      s.onerror = () => {
        delete loads[src];
        no(Error(src));
      };
      document.head.append(s);
    }));
  }
  async function extras() {
    await load('assets/vendor/extras.js');
    return window.StudioExtras;
  }
  function prefs() {
    const p = json<Record<string,string|boolean>>('prefs', {});
    if (p.auto) p.dark = matchMedia('(prefers-color-scheme: dark)').matches;
    for (const k of ['dark', 'compact', 'contrast', 'grid', 'focus', 'dual'])
      document.documentElement.classList.toggle('ws-' + k, !!p[k]);
    document.documentElement.style.setProperty('--nk-touch-font', Math.max(16, Number(p.font) || 14) + 'px');
    document.documentElement.style.setProperty('--ws-font', (p.font || 14) + 'px');
    const custom=!p.dark&&!p.contrast&&/^#[a-f0-9]{6}$/i.test(String(p.bg))&&!['#f8f6f0','#fafafc'].includes(String(p.bg));
    document.documentElement.style.setProperty('--ws-bg',custom?String(p.bg):'var(--canvas)');
    DDB_BOOT.theme(p);
  }
  function compareER(before:Model, after:Model, title:string) {
    compareDiagram(before,after,title,t)
  }
  let installer:(Event&{prompt:()=>Promise<void>})|null;
  addEventListener('beforeinstallprompt',e=>{installer=e as Event&{prompt:()=>Promise<void>};});
  addEventListener('appinstalled',()=>{installer=null;});
  async function install(){
    if(installer){const prompt=installer; installer=null; await prompt.prompt(); return;}
    const cached=!!(await navigator.serviceWorker?.getRegistration())?.active;
    await noticeDialog(t,(cached ? t('Offline worker active.','Servizio offline attivo.','离线服务已启动。') :
      t('Offline mode needs HTTPS or localhost.','Modalità offline con HTTPS o localhost.','离线功能需要 HTTPS 或 localhost。'))+
      '\n'+t('Use Install app in the browser menu. On iOS use Share → Add to Home Screen.',
        'Usa Installa app nel browser. Su iOS usa Condividi → Aggiungi alla schermata Home.',
        '在浏览器菜单中安装应用。iOS 请点分享 → 添加到主屏幕。'));
  }
  async function ask(label:string,value='',secret=false,origin?:DOMRect){

    const dialog=document.createElement('dialog');
    dialog.className='ws-dialog';
    dialog.dataset.i18nSkip='';
    const form=document.createElement('form');
    form.method='dialog';
    const title=document.createElement('label'),field=document.createElement('input');
    title.textContent=label;
    field.autofocus=true;
    field.value=value;
    field.type=secret?'password':'text';
    field.autocomplete=secret?'new-password':'off';
    title.append(field);
    form.append(title);
    for(const [key,text] of [['ok',t('Confirm','Conferma','确认')],['cancel',t('Cancel','Annulla','取消')]]){
      const b=document.createElement('button');
      b.value=key;
      b.className=key==='ok'?'btn btn--primary':'btn';
      b.textContent=text;
      form.append(b);
    }
    dialog.append(form);
    document.body.append(dialog);
    return new Promise(resolve=>{
      dialog.onclose=()=>dialog.remove()
      showDialog(dialog,origin,key=>resolve(key==='ok'?field.value:null))
      field.select();
    });
  }
  function palette() {
    if(document.querySelector('dialog[open]'))return
    const all = {
      er: () => 'designER',
      translater: () => 'translatER',
      noer: () => 'noER',
      ra: () => 'designQT',
      ...modules,
    };
    flush();
    const model = DDB.room.active ? DDB.room.currentER() : get('er')?.model;
    const entries:Command[]=Object.entries(all).map(([key,f])=>({key,label:f(),group:1,run:()=>{location.hash='#/tools/'+key}}))
    entries.push({key:'save',group:4,label:t('Save','Salva','保存'),run:()=>saveAll()})
    for(const p of registry.projects())if(!p.deleted){
      const key='project:'+p.id,run=()=>open(p.id)
      entries.push({key,group:2,label:p.name,run,more:[
        {key,group:4,label:t('Open in designER','Apri in designER','在 designER 中打开'),run},
        {key:key+':report',group:4,label:modules.report(),run:()=>open(p.id,'report')},
        {key:key+':rename',group:4,label:t('Rename','Rinomina','重命名'),run:async()=>{
          const name=await ask(t('Project name','Nome progetto','项目名'),p.name)
          if(typeof name==='string'&&name.trim()){WS.renameProject(p.id,name);document.querySelector('.ws-shell')?.dispatchEvent(new Event('ws:refresh',{bubbles:true}))}
        }}
      ]})
    }
    for(const kind of ['entity','relationship'])for(const node of model?.[kind==='entity'?'entities':'relationships']||[]){
      const add=(name:string,attr?:string)=>{
        const run=()=>{
          WS.focusResult={kind,id:node.id,attr}
          if(document.body.dataset.route==='er')dispatchEvent(new Event('nkdb:focus'))
          else location.hash='#/tools/er'
        }
        const key=kind+':'+node.id+':'+(attr||'')
        entries.push({key,label:name,group:3,run,more:[
          {key,group:4,label:t('Locate','Trova','定位'),run},
          {key:key+':copy',group:4,label:t('Copy name','Copia nome','复制名称'),run:()=>navigator.clipboard.writeText(name)}
        ]})
      }
      add(node.name)
      for(const a of node.attributes||[]){
        add(node.name+' / '+a.name,a.id)
        for(const c of a.children||[])add(node.name+' / '+a.name+' / '+c.name,c.id)
      }
    }
    commands(t,entries,error=>DDB.ui.toast(String(error),'err'))
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (!e.defaultPrevented && !e.isComposing && e.keyCode!==229 && !e.altKey && !e.shiftKey && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        const open=document.querySelector<HTMLDialogElement>('dialog.nk-commands[open]')
        if(!open&&(DDB.util.inField(e)||document.querySelector('dialog[open],#modalHost .modal-backdrop')))return
        e.preventDefault()
        e.stopImmediatePropagation()
        if(e.repeat)return
        if(open)closeDialog(open)
        else palette()
      }
      if (e.key === 'Escape') document.documentElement.classList.remove('ws-focus');
    },
    true,
  );
  function tabs(){
    const saved=json<string[]>('tabs',[]);
    return registry.projects().filter(p=>!p.deleted && (p.id===id || saved.includes(p.id)));
  }
  function header() {
    const link = document.querySelector<HTMLElement>('#wsGo');
    if (link) {
      link.hidden=true;
      link.textContent=modules.projects();
      const projectLink=document.querySelector('.nk-navigation a[href="#/tools/projects"] span')
      if(projectLink)projectLink.textContent=modules.projects()
      link.title = current().name + ' · Ctrl+K';
      let picker=document.querySelector<HTMLSelectElement>('#ws-tab-switch');
      if(!picker){
        picker=document.createElement('select');
        picker.id='ws-tab-switch';
        picker.dataset.i18nSkip='';
        picker.onchange=event=>{const el=event.currentTarget as HTMLSelectElement;const dest=el.value;el.value=id;open(dest);};
        link.after(picker);
      }
      picker.setAttribute('aria-label',t('Project tabs','Schede progetto','项目标签'));
      const items=tabs();
      picker.hidden=items.length<2;
      picker.replaceChildren(...items.map(p=>new Option(p.name,p.id,false,p.id===id)));
    }
  }
  addEventListener('ddb:lang', header);
  new MutationObserver(header).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang'],
  });
  prefs();
  header();
  window.WS = {
    beginModel(k:string, model:Model) { initialModels.set(k, content({model})); },
    t,
    id,
    get dropped(){return dropping},list, tabs, purge, registry, saveLocal, saveAll,hasUnsaved,isTemporary,autoSaveEnabled,leave,
    get workspaceId(){return registry.current()},
    workspaceProjects:()=>registry.projects().map(p=>pendingNames.has(p.id)?{...p,name:pendingNames.get(p.id)!.to}:p),
    renameProject(pid:string,to:string){
      const p=registry.projects().find(p=>p.id===pid)
      if(!p||p.deleted||!to.trim())throw conflictError()
      if(autoSaveEnabled()&&!p.temporary){meta({name:to.trim(),updated:Date.now()},pid);dispatchEvent(new Event('nkdb:changed'))}
      else if(to.trim()===p.name)pendingNames.delete(pid)
      else pendingNames.set(pid,{from:p.name,to:to.trim()})
      state()
    },
    async editTemplates<T extends {id:string}>(entry:T|string){
      const database=await db()
      return new Promise<T[]>((resolve,reject)=>{
        const tx=database.transaction('files','readwrite')
        const store=tx.objectStore('files'),key='nkdb:template-library:1'
        const req=store.get(key)
        let next:T[]
        req.onsuccess=()=>{
          const rows:T[]=req.result??[]
          if(!Array.isArray(rows)){tx.abort();return}
          next=typeof entry==='string'?rows.filter(v=>v.id!==entry):[entry,...rows]
          store.put(next,key)
        }
        tx.oncomplete=()=>resolve(next)
        tx.onabort=()=>reject(tx.error||Error('Template storage unavailable'))
      })
    },
    kinds:Object.freeze([...kinds]),
    readProject,flushDisk,
    mergeVersions:(pid:string,incoming:Parameters<typeof compactHistory>[0])=>historyTx(pid,rows=>{
      const key=(v:typeof rows[number])=>JSON.stringify([v.at,v.obj])
      const known=new Set(rows.map(key))
      const fresh=incoming.filter(v=>!known.has(key(v)))
      if(!fresh.length)return {}
      rows.push(...fresh)
      rows.sort((a,b)=>(b.at||0)-(a.at||0))
      const retained=retain(rows)
      if(retained!==rows)rows.splice(0,rows.length,...retained)
      return {write:true}
    }),
    meta,
    current,
    create,branchBase,pinHistory,
    open,canLeave,navigate,
    file,
    pack, base64, cleanLocal,
    nextVersion:(uid:string)=>historyTx(id,rows=>({result:rows.slice().reverse().find(v=>v.outgoing?.uid===uid)})),
    releaseVersions:(uid:string)=>historyTx(id,rows=>{
      let write=false;
      // Disconnecting cancels delivery, but is not an upload acknowledgement.
      // Keep these snapshots until an explicit local cleanup.
      for(const row of rows)if(uid && row.outgoing?.uid===uid){
        delete row.outgoing;
        row.unconfirmed=true;
        write=true;
      }
      return {write};
    }),
    ackVersion:(versionId:string)=>historyTx(id,rows=>{
      const row=rows.find(v=>v.outgoing?.id===versionId);
      if(row)delete row.outgoing;
      return {write:!!row};
    }),
    get writeFailed() { return nativePending||!!disk?.failed||failed.size > 0; },
    async syncSnapshot() {
      flush();
      const ensure = () => {
        if (nativePending||failed.size || DDB.room?.saveFailed) throw Object.assign(Error('Draft write failed'),{draftFailed:true});
      };
      ensure();
      // A stale native window can still read its private cache after a
      // revision conflict. Do not publish those uncommitted drafts.
      if(disk?.needsFlush){
        try{await disk.flush()}
        catch{throw Object.assign(Error('Draft write failed'),{draftFailed:true})}
      }
      const snapshot = await pack({includeHistory:false});
      ensure();
      return snapshot;
    },
    data,
    get,
    save: (k:string,v:Draft) => DDB.draft.save(k, v),
    snapshot, manualSave, replaceVersion,
    async saveForUpdate() {
      flush();
      const room = DDB.room;
      if (room.active) await room.checkpoint();
      // Guests must never replace their personal workspace with shared data.
      if (!room.guest) {
        if(!room.active&&hasUnsaved())await saveLocal(t('Before site update','Prima dell’aggiornamento','网站更新前'));
        if (unconfirmed.size || failed.size) throw Error('New edits while saving');
      } else if (!room.active) throw Error('Still joining');
    },
    json,
    set,
    modules,
    extras,
    load,
    prefs,
    palette, compareER, install, header, ask,
    check,
  };
  if(window.deepdbDesktop?.platform==='darwin') addEventListener('nkdb:menu',async e=>{
    try {
      if((e as CustomEvent).detail==='projects') location.hash='#/tools/projects';
      if((e as CustomEvent).detail==='save'){
        await saveAll()
      }
      if((e as CustomEvent).detail==='export'){
        flush();
        DDB.io.download(current().name+'.nkdb',JSON.stringify(await pack()),'application/json');
      }
    } catch(err){ DDB.ui.toast(String(err),'err'); }
  });
  if(document.querySelector("#view"))window.nkSpaces=createSpaceCloud()
  if(!__EXAM__&&disk?.committedDrafts){
    const read=disk.committedDrafts
    const tools=['er','noer','translater','ra']
    const button=document.createElement('button')
    button.type='button'
    button.className='btn btn--sm'
    button.dataset.i18nSkip=''
    let pending=false
    const place=()=>{
      const save=document.getElementById('nk-save')
      if(!pending||!save||DDB.room?.active){button.remove();return}
      button.textContent=t('Compare edits','Confronta modifiche','对比修改')
      button.title=t('Another window changed this project','Un’altra finestra ha modificato il progetto','其他窗口已修改此项目')
      if(button.nextElementSibling!==save)save.before(button)
    }
    button.onclick=async()=>{
      button.disabled=true
      try{
        const rows=await read()
        if(!button.isConnected||DDB.room?.active)return
        const remote=Object.fromEntries(tools.map(k=>[k,draftData(rows.get(DDB.draft.key(k))??null,t)]).filter(row=>row[1]))
        const local=Object.fromEntries(tools.map(k=>[k,checkedDraft(k)]).filter(row=>row[1]))
        compareProjectSnapshots(remote,local,t('Saved on disk → this window','Su disco → questa finestra','磁盘版本 → 当前窗口'),t)
      }catch{await noticeDialog(t,t('Cannot read the saved version.','Impossibile leggere la versione salvata.','无法读取已保存版本。'))}
      finally{button.disabled=false}
    }
    window.addEventListener('nkdb:peer-drafts',event=>{
      const keys=(event as CustomEvent<string[]>).detail
      if(tools.some(k=>keys.includes(DDB.draft.key(k)))){pending=true;place()}
    })
    for(const name of ['nk:route-ready','ddb:lang','nkdb:room','nkdb:save-state'])window.addEventListener(name,()=>queueMicrotask(place))
  }
  const startControls=()=>document.querySelector('#view')&&saveControls({t,save:saveAll,leave,dirty:hasUnsaved,room:()=>!!DDB.room?.active,
    busy:()=>!!(committing||dispatching||saving),linked,failed:()=>!!(failed.size||disk?.failed||unconfirmed.has('checkpoint')),
    name:()=>current().name})
  // Register before the router. A cached route can render synchronously on
  // window.hashchange and overwrite the source URL before the leave guard runs.
  if(document.querySelector('#view'))startControls()
  else if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',startControls,{once:true})
  const words = [
    ['Entity', 'Entità', '实体'],
    ['Relationship', 'Associazione', '联系'],
    ['Attribute', 'Attributo', '属性'],
    ['Subattribute', 'Sottoattributo', '子属性'],
    ['Cardinality', 'Cardinalità', '基数'],
    ['Primary key', 'Chiave primaria', '主键'],
    ['Foreign key', 'Chiave esterna', '外键'],
    ['Candidate key', 'Chiave candidata', '候选键'],
    ['Generalization', 'Generalizzazione', '泛化'],
    ['Functional dependency', 'Dipendenza funzionale', '函数依赖'],
  ];
  document.addEventListener('pointerover', (e) => {
    if (!document.documentElement.classList.contains('ws-dual')) return;
    const el = (e.target as Element).closest<HTMLElement>('button,label,.insp-title,.field>span');
    if (!el || el.title || !el.textContent || el.textContent.length > 80) return;
    const text = el.textContent.toLowerCase(),
      word = words.find((w) => w.some((k) => text.includes(k.toLowerCase())));
    if (word) el.title = word.join(' · ');
  });
  Object.assign(window.WS,{words});
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', prefs);
  if (
    location.protocol === 'https:' ||
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1'
  )
    navigator.serviceWorker?.register('./sw.js').catch(() => {});
})();
