import {confirmRemoval} from './removal'
import {effect} from './surface-effect'
import {springOpen,springClose} from './container-motion'
import {showDialog,closeDialog} from './dialog-motion'
import type {Archive} from './project-services'

function unmountDiff(el:Element){
  const ui=(window as unknown as {nkUI?:{mount?:(v:null,container:Element)=>void}}).nkUI
  try{ui?.mount?.(null,el)}catch{}
  el.replaceChildren()
}
type Options={
  id:string,db:()=>Promise<IDBDatabase>,kinds:string[],current:()=>{name:string},
  t:(a:string,b:string,c:string)=>string,notify:(message:string)=>void,
  readProject:(id:string)=>Promise<{data:Record<string,unknown>,database:string}>,
  recover:(kind:string,raw:string)=>Promise<boolean>,
  create:(name:string,archive:Partial<Archive>,route:false)=>Promise<string|undefined>
}
type Entry={raw:string,at:number,name:string,revision?:number}
type Patch=Omit<Entry,'raw'>&{version:1,left:number,right:number,middle:string,suffix:string,hash:number}
type Base={text:string,hash:number}
function hash(text:string){
  let h=2166136261
  for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619)
  return h>>>0
}
// Keep the volatile save timestamp outside the splice so a single rename
// doesn't turn into a replacement of the entire tail of a large project.
function split(raw:string){
  const at=raw.lastIndexOf(',"savedAt":')
  return at>=0&&/^,"savedAt":\d+}$/.test(raw.slice(at))?
    [raw.slice(0,at),raw.slice(at)]:[raw,'']
}
function decode(row:Entry|Patch|undefined,base:Base|undefined):Entry|undefined{
  if(!row)return
  if('raw' in row&&typeof row.raw==='string')return row
  if(!base||typeof base.text!=='string'||hash(base.text)!==base.hash||!('version' in row)||row.version!==1)
    throw Error('Invalid recovery base')
  const {left,right,middle,suffix,at,name,revision}=row
  if(!Number.isSafeInteger(left)||!Number.isSafeInteger(right)||left<0||right<0||
     left+right>base.text.length||typeof middle!=='string'||typeof suffix!=='string')
    throw Error('Invalid recovery offsets')
  const raw=base.text.slice(0,left)+middle+base.text.slice(base.text.length-right)+suffix
  if(hash(raw)!==row.hash)throw Error('Damaged recovery draft')
  return {raw,at,name,revision}
}
// Read and conditionally replace both records in the same transaction.
// A deleted or damaged base is never treated as an empty draft.
function transact(db:IDBDatabase,key:string,value?:Entry|null,expected?:Entry){
  return new Promise<Entry|undefined>((resolve,reject)=>{
    const tx=db.transaction('files',value===undefined?'readonly':'readwrite')
    const store=tx.objectStore('files'),baseKey=key+'/@base'
    const main=store.get(key),snapshot=store.get(baseKey)
    let result:Entry|undefined,problem:unknown
    tx.oncomplete=()=>resolve(result)
    tx.onabort=()=>reject(problem||tx.error)
    snapshot.onsuccess=()=>{
      try{
        const base:Base|undefined=snapshot.result
        if(value===null&&!expected){
          store.delete(key);store.delete(baseKey)
          try{result=decode(main.result,base)}catch{result=undefined}
          return
        }
        let current:Entry|undefined
        if(value&&!expected){
          try{current=decode(main.result,base)}catch{current=undefined}
        }else{
          current=decode(main.result,base)
        }
        if(value===undefined){result=current;return}
        if(expected&&(!current||current.raw!==expected.raw||current.at!==expected.at||current.revision!==expected.revision))return
        if(!value){store.delete(key);store.delete(baseKey);result=current;return}
        if(current?.revision&&current.revision>=(value.revision||0))throw Error('Stale recovery update')
        if(value.raw.length<65536){
          store.put(value,key)
          if(base)store.delete(baseKey)
          return
        }
        const {raw,at,name,revision}=value
        const [text,suffix]=split(raw)
        const old=base?.text||''
        let left=0,right=0
        const n=Math.min(text.length,old.length)
        // Native string comparisons skip unchanged blocks without creating
        // millions of individual character values inside the IDB transaction.
        const block=8192
        while(left+block<=n&&text.slice(left,left+block)===old.slice(left,left+block))left+=block
        while(left<n&&text.charCodeAt(left)===old.charCodeAt(left))left++
        while(right+block<=n-left&&
          text.slice(text.length-right-block,text.length-right)===
          old.slice(old.length-right-block,old.length-right))right+=block
        while(right<n-left&&text.charCodeAt(text.length-1-right)===old.charCodeAt(old.length-1-right))right++
        if(!base||text.length-left-right>text.length/8||old.length>2*text.length){
          store.put({text,hash:hash(text)},baseKey)
          left=text.length;right=0
        }
        const patch:Patch={version:1,at,name,revision,left,right,middle:text.slice(left,text.length-right),suffix,hash:hash(raw)}
        store.put(patch,key)
      }catch(e){problem=e;tx.abort()}
    }
  })
}
export function draftRecovery({id,db,kinds,current,t,notify,readProject,create,recover}:Options){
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
  let revision=0
  function change(k:string,value?:Entry){
    if(!kinds.includes(k))return
    if(value)value.revision=++revision
    const write=db().then(d=>transact(d,writer+k,value??null))
    void write.then(()=>{if(last)refresh()}).catch((err)=>{
      if(err instanceof Error&&err.message==='Stale recovery update')return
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
    dialog.className='ws-dialog nk-drafts'
    dialog.dataset.i18nSkip=''
    const title=document.createElement('h2')
    title.textContent=t('Recovery','Recupero','恢复未保存内容')
    const help=document.createElement('p')
    help.textContent=t('Restore one tool into a separate copy of the current project. Other tools keep their current data.',
      'Ripristina uno strumento in una copia separata del progetto. Gli altri mantengono i dati attuali.',
      '将一个工具的草稿恢复到项目副本中，其他工具保留当前数据。')
    dialog.setAttribute('aria-label',title.textContent)
    const list=document.createElement('div')
    list.className='nk-draft-list'
    const output=document.createElement('div')
    output.className='nk-draft-diff'
    output.hidden=true
    let comparing:HTMLElement|undefined,request=0
    dialog.append(title,help,list,output)
    const keys=await access('readonly',s=>s.getAllKeys(range))
    for(const key of keys){
      if(typeof key!=='string')continue
      const k=key.slice(key.lastIndexOf('/')+1)
      if(!kinds.includes(k))continue
      const entry=await transact(await db(),key).catch(()=>{problem();return undefined})
      if(!entry)continue
      const row=document.createElement('p')
      const meta=document.createElement('span'),name=document.createElement('strong'),time=document.createElement('time')
      name.textContent=entry.name
      const tool=({er:'designER',translater:'translatER',noer:'noER',ra:'designQT'} as Record<string,string>)[k]??k
      time.textContent=tool+' · '+new Date(entry.at).toLocaleString(document.documentElement.lang)
      meta.append(name,time)
      row.append(meta)
      const restore=button(t('Restore as copy','Ripristina come copia','恢复为副本'),async()=>{
        restore.disabled=true
        try{
          const obj=await readProject(id)
          const draft=JSON.parse(entry.raw)
          if(draft.kind!==k||!draft.data)throw Error('Invalid draft')
          const name=entry.name+t(' (recovered)',' (recuperato)','（已恢复）')
          await create(name,{format:'deepDB/2',database:obj.database,data:{...obj.data,[k]:draft.data}},false)
          closeDialog(dialog)
          document.querySelector('.view-tool')?.dispatchEvent(new Event('ws:refresh'))
        }catch{problem();restore.disabled=false}
      })
      const discard=button(t('Discard','Elimina','丢弃'),async()=>{
        if(!await confirmRemoval(t,t('Discard this recovery copy?','Eliminare questa copia?','丢弃这份恢复草稿？')))return
        try{
          const removed=await transact(await db(),key,null,entry)
          if(removed){
            if(comparing===row){
              request++
              comparing=undefined
              unmountDiff(output);output.hidden=true
            }
            row.inert=true
            row.style.overflow='clip'
            const h=row.getBoundingClientRect().height
            effect(row,'layout',[{height:h+'px',opacity:1},{height:'0px',opacity:0,paddingBlock:0,marginBlock:0}],150,springClose,()=>{
              row.remove()
              if(!list.childElementCount)closeDialog(dialog)
            })
          }
          else notify(t('Draft changed. Reopen this list.','Bozza modificata. Riapri la lista.','草稿已变更，请重新打开列表。'))
        }catch{problem()}
      })
      restore.classList.add('nk-confirm')
      discard.classList.add('nk-discard')
      const apply=button(t('Restore','Ripristina','恢复'),async()=>{
        apply.disabled=true
        try{
          if(await recover(k,entry.raw)){
            await transact(await db(),key,null,entry)
            closeDialog(dialog)
            location.reload()
          }
        }catch{problem()}finally{apply.disabled=false}
      })
      const compare=button(t('Compare','Confronta','比对'),async()=>{
        const ticket=++request
        comparing=row
        try{
          const obj=await readProject(id)
          const {compareView}=window as unknown as Window&{compareView:typeof import('./history-view').compareView}
          if(ticket!==request||row.inert||!dialog.open)return
          output.hidden=false
          const draft=JSON.parse(entry.raw)
          compareView(output,{[k]:obj.data[k]},{[k]:draft.data},false,t,tool)
          effect(output,'layout',[{opacity:.2},{opacity:1}],140,springOpen)
        }catch{problem()}
      })
      const download=button(t('Export draft','Esporta bozza','导出草稿'),()=>{
        try{
          const draft=JSON.parse(entry.raw)
          if(draft.kind!==k||!draft.data)throw Error('Invalid draft')
          const archive={format:'deepDB/2',name:entry.name,data:{[k]:draft.data}}
          const url=URL.createObjectURL(new Blob([JSON.stringify(archive)],{type:'application/json'}))
          const link=document.createElement('a')
          link.download='NKDB-'+k+'-'+entry.at+'.nkdb'
          link.href=url
          link.click()
          setTimeout(()=>URL.revokeObjectURL(url),30000)
        }catch{problem()}
      })
      row.append(restore,apply,compare,download,discard)
      list.append(row)
    }
    dialog.append(button(t('Close','Chiudi','关闭'),()=>closeDialog(dialog)))
    dialog.onclose=()=>{request++;unmountDiff(output);dialog.remove();refresh()}
    document.body.append(dialog);showDialog(dialog)
  }
  let last:Element|null=null
  let generation=0
  function refresh(){
    const requestId=++generation
    const tabs=document.querySelector('.ws-tabs')
    if(!tabs)return
    void access('readonly',s=>s.getAllKeys(range)).then(keys=>{
      const count=keys.filter(key=>typeof key==='string'&&kinds.includes(key.slice(key.lastIndexOf('/')+1))).length
      if(requestId!==generation||!tabs.isConnected)return
      const existing=tabs.querySelector<HTMLButtonElement>('[data-recover-drafts]')
      if(!count){existing?.remove();return}
      const label=t('Recovery','Recupero','恢复未保存内容')+' ('+count+')'
      // The write may settle between pointerdown and click. Replacing the
      // button here would lose that click and keyboard focus.
      if(existing){
        if(existing.textContent!==label)existing.textContent=label
        return
      }
      const open=button(label,()=>void browse().catch(problem))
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
    const tabs=new MutationObserver(observe)
    function route(){
      tabs.disconnect?.()
      if(view&&document.body.dataset.route==='projects')tabs.observe(view,{childList:true,subtree:true})
      observe()
    }
    new MutationObserver(route).observe(document.body,{attributes:true,attributeFilter:['data-route']})
    route()
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true})
  else start()
  return {keep:(k:string,raw:string)=>change(k,{raw,at:Date.now(),name:current().name}),clear:(k:string)=>change(k)}
}
