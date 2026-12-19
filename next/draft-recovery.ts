import type {Archive} from './project-services'
type Options={
  id:string,db:()=>Promise<IDBDatabase>,kinds:string[],current:()=>{name:string},
  t:(a:string,b:string,c:string)=>string,notify:(message:string)=>void,
  readProject:(id:string)=>Promise<{data:Record<string,unknown>,database:string}>,
  create:(name:string,archive:Partial<Archive>,route:false)=>Promise<string|undefined>
}
type Entry={raw:string,at:number,name:string}
export function draftRecovery({id,db,kinds,current,t,notify,readProject,create}:Options){
  // Separate keys prevent a new tab or a restarted WebView replacing an
  // interrupted editor's unsaved revision before it can be inspected.
  const prefix=id+'/unsaved/'
  const writer=prefix+Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')+'/'
  const range=IDBKeyRange.bound(prefix,prefix+'\uffff')
  let warned=false
  const problem=()=>notify(t('Recovery storage failed. Export a copy.','Ripristino non disponibile. Esporta una copia.','恢复存储失败，请导出副本。'))
  async function access<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore)=>IDBRequest<T>){
    const d=await db()
    return new Promise<T>((resolve,reject)=>{
      const tx=d.transaction('files',mode)
      const req=run(tx.objectStore('files'))
      tx.oncomplete=()=>resolve(req.result)
      tx.onabort=()=>reject(tx.error)
    })
  }
  function change(k:string,value?:Entry){
    if(!kinds.includes(k))return
    const write=value?access('readwrite',s=>s.put(value,writer+k)):access('readwrite',s=>s.delete(writer+k))
    void write.then(()=>{if(last)refresh()}).catch(()=>{
      if(!warned){warned=true;problem()}
    })
  }
  const button=(label:string,action:()=>void)=>{
    const el=document.createElement('button')
    el.type='button';el.className='btn';el.textContent=label;el.onclick=action
    return el
  }
  async function browse(){
    const dialog=document.createElement('dialog')
    dialog.className='ws-dialog'
    const title=document.createElement('h2')
    title.textContent=t('Unsaved drafts','Bozze non salvate','未保存的草稿')
    const help=document.createElement('p')
    help.textContent=t('Restore one tool into a separate copy of the current project. Other tools keep their current data.',
      'Ripristina uno strumento in una copia separata del progetto. Gli altri mantengono i dati attuali.',
      '将一个工具的草稿恢复到项目副本中，其他工具保留当前数据。')
    dialog.append(title,help)
    const keys=await access('readonly',s=>s.getAllKeys(range))
    for(const key of keys){
      if(typeof key!=='string')continue
      const k=key.slice(key.lastIndexOf('/')+1)
      if(!kinds.includes(k))continue
      const entry=await access<Entry|undefined>('readonly',s=>s.get(key))
      if(!entry)continue
      const row=document.createElement('p')
      const label=entry.name+' · '+k+' · '+new Date(entry.at).toLocaleString()
      row.textContent=label+' '
      const restore=button(t('Restore as copy','Ripristina come copia','恢复为副本'),async()=>{
        restore.disabled=true
        try{
          const obj=await readProject(id)
          const draft=JSON.parse(entry.raw)
          if(draft.kind!==k||!draft.data)throw Error('Invalid draft')
          const name=entry.name+t(' (recovered)',' (recuperato)','（已恢复）')
          await create(name,{format:'deepDB/2',database:obj.database,data:{...obj.data,[k]:draft.data}},false)
          dialog.close()
          document.querySelector('.view-tool')?.dispatchEvent(new Event('ws:refresh'))
        }catch{problem();restore.disabled=false}
      })
      const discard=button(t('Discard','Elimina','丢弃'),async()=>{
        if(!confirm(t('Discard this recovery copy?','Eliminare questa copia?','丢弃这份恢复草稿？')))return
        try{
          let removed=false
          await access('readwrite',s=>{
            const req=s.get(key)
            req.onsuccess=()=>{
              if(req.result?.raw===entry.raw){s.delete(key);removed=true}
            }
            return req
          })
          if(removed)row.remove()
          else notify(t('Draft changed. Reopen this list.','Bozza modificata. Riapri la lista.','草稿已变更，请重新打开列表。'))
        }catch{problem()}
      })
      row.append(restore,discard)
      dialog.append(row)
    }
    dialog.append(button(t('Close','Chiudi','关闭'),()=>dialog.close()))
    dialog.onclose=()=>{dialog.remove();refresh()}
    document.body.append(dialog);dialog.showModal()
  }
  let last:Element|null=null
  function refresh(){
    const tabs=document.querySelector('.ws-tabs')
    if(!tabs)return
    void access('readonly',s=>s.count(range)).then(count=>{
      if(!tabs.isConnected)return
      tabs.querySelector('[data-recover-drafts]')?.remove()
      if(!count)return
      const open=button(t('Unsaved drafts','Bozze non salvate','未保存的草稿')+' ('+count+')',()=>void browse().catch(problem))
      open.dataset.recoverDrafts=''
      tabs.append(open)
    }).catch(problem)
  }
  const observe=()=>{
    if(document.body.dataset.route!=='projects'){last=null;return}
    const tabs=document.querySelector('.ws-tabs')
    if(tabs===last)return
    last=tabs
    if(tabs)refresh()
  }
  const start=()=>{
    const view=document.querySelector('#view')
    if(view)new MutationObserver(observe).observe(view,{childList:true,subtree:true})
    observe()
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true})
  else start()
  return {keep:(k:string,raw:string)=>change(k,{raw,at:Date.now(),name:current().name}),clear:(k:string)=>change(k)}
}
