import {reactElement,mount as mountRoot} from './react-ui'
import {mountProjects,type ProjectHooks,type Page} from './project-page'
import {workspace} from './workspace'
import {measureScrollEdges} from './scroll-edges'
import {report,reportFrom,type ReportHooks,type Model} from './report'
import {reportExtras} from './report-extras'
import {mountPreferences} from './preferences'

type Key='projects'|'report'
type Services=Pick<ProjectHooks,'id'|'t'|'list'|'current'|'file'|'meta'|'canLeave'|'navigate'|'open'|'set'|'pack'|'snapshot'>
declare const WS:Services & ReportHooks['WS'] & {
  workspaceId:string,modules:Record<Key,()=>string>,json:ReportHooks['json'],save:ReportHooks['save'],load:(url:string)=>Promise<unknown>,
  get:((key:'er')=>{model:Model}|null)&((key:string)=>Record<string,string>),
  create:ProjectHooks['create'] & Parameters<typeof reportFrom>[2]['create'],
  check:(raw:unknown)=>void,mountPreferences:typeof mountPreferences,mountStudio:(docker:boolean)=>void
}
declare const DEEPDB_VERSION:string
declare const DDB_ER_IMPORT:(raw:unknown)=>Model
declare const NKWord:ReportHooks['word']
declare const __EXAM__:boolean
declare const DDB:{
  registerTool:(key:Key,tool:{title:string,mount:(root:HTMLElement)=>()=>void})=>void,
  io:{download:(name:string,body:string|Blob,type:string)=>void},
  util:{esc:(text:string)=>string},ui:{toast:(text:string)=>void}
}
const esc=(x:unknown)=>DDB.util.esc(String(x??''))
const pre=(x:unknown)=>'<pre>'+esc(x)+'</pre>'
const toast=(text:string)=>DDB.ui.toast(text)
const fail=(error:unknown)=>toast(error instanceof Error?error.message:String(error))
const dl=(name:string,value:unknown)=>DDB.io.download(name,typeof value==='string'?value:JSON.stringify(value,null,2),'text/plain')
const go=(key:string)=>{location.hash='#/tools/'+key}
const {t}=WS
  const table = (fields:string[], values:unknown[][]) =>
    '<div class="ws-table"><table><thead><tr>' +
    fields.map((v) => '<th>' + esc(v) + '</th>').join('') +
    '</tr></thead><tbody>' +
    values
      .map((r) => '<tr>' + r.map((v) => '<td>' + esc(v === null ? 'NULL' : v) + '</td>').join('') + '</tr>')
      .join('') +
    '</tbody></table></div><small>' +
    values.length +
    ' ' +
    t('rows', 'righe', '行') +
    '</small>';
  const pick = (accept:string, cb:(file:File)=>unknown) => {
    const a = document.createElement('input');
    a.type = 'file';
    a.accept = accept;

    a.onchange = async () => {
      try {
        for (const f of Array.from(a.files||[])) await cb(f);
      } catch (e) {
        fail(e);
      }
    };
    a.click();
  };
const importReport=(file:File,parsed?:unknown)=>reportFrom(file,parsed,{
  t,load:WS.load,check:WS.check,parse:raw=>DDB_ER_IMPORT(raw),create:WS.create
})
const pickER=()=>pick('.er,.json,.nkdb,.deepdb',file=>importReport(file))
function show(page:Page,key:Key,docker:boolean){
  const {id,list,current,modules,file,meta,open,create,set,json,pack,snapshot,get,save}=WS
  if(key==='projects')return mountProjects(page,docker,{
    id,t,list,current,modules,file,meta,open,canLeave:WS.canLeave,navigate:WS.navigate,create,set,json,pack,snapshot,
    toast,fail,pick,pickER,reportFrom:importReport,dl,go,desktop:'deepdbDesktop' in window||'__TAURI_INTERNALS__' in window
  })
  return report({
    model:get('er')?.model,draft:get('report')||{},t,save,current,json,esc,table,pre,pickER,
    reportFrom:importReport,fail,WS,load:async url=>{await WS.load(url)},
    word:(...args)=>NKWord(...args),dl,download:(...args)=>DDB.io.download(...args),
    ...(__EXAM__?{extras:()=>'',sql:()=>''}:reportExtras(get,pre))
  })(page)
}
// Only keep non-sensitive view state for this document, scoped to project and workspace.
function readView(root:HTMLElement){
  const area=root.querySelector('.ws-shell>section')
  return {
    query:root.querySelector<HTMLInputElement>('#query')?.value,
    sort:root.querySelector<HTMLSelectElement>('#sort')?.value,
    top:area?.scrollTop??0,left:area?.scrollLeft??0,
    sections:!!root.querySelector('[data-report-sections][open]'),
    versions:new Set(Array.from(root.querySelectorAll<HTMLElement>('.ws-versions[open]'),e=>e.dataset.project))
  }
}
const views=new Map<string,{view:ReturnType<typeof readView>,state:Page['projectState']}>()
function restoreScroll(area:Element,view:ReturnType<typeof readView>,signal:AbortSignal){
  const restore=()=>{area.scrollTop=view.top;area.scrollLeft=view.left}
  restore()
  if(area.scrollTop!==view.top||area.scrollLeft!==view.left){
    const cancel=()=>cancelAnimationFrame(frame)
    const frame=requestAnimationFrame(()=>{
      signal.removeEventListener('abort',cancel)
      if(area.isConnected)restore()
    })
    signal.addEventListener('abort',cancel,{once:true})
  }
}
function mount(root:HTMLElement,key:Key,docker:boolean){
  let pageLife:AbortController|undefined
  const lifetime=new AbortController()
  const header=key==='report'?document.querySelector<HTMLElement>('.app-header'):null
  const observer=header&&new ResizeObserver(()=>{
    document.documentElement.style.setProperty('--ws-header-height',header.offsetHeight+'px')
  })
  if(header)observer?.observe(header)
  root.dataset.i18nSkip=''
  let scope=''
  let projectState:Page['projectState']
  let localizing=false
  // React KeepAlive detaches the scroll container before the next refresh.
  // Read its coordinates while it is still attached to the outgoing route.
  let outgoing:ReturnType<typeof readView>|undefined
  let canResume:(()=>boolean)|undefined
  let language=''
  root.addEventListener('ws:before-detach',()=>{outgoing=readView(root)},{signal:lifetime.signal})
  function draw(){
    if(lifetime.signal.aborted)return
    const old=root.querySelector('main')
    const next=JSON.stringify([WS.workspaceId,WS.id,key])
    const same=scope===next
    const saved=views.get(next)
    const view=same?(outgoing??readView(root)):saved?.view
    const returning=!!outgoing
    outgoing=undefined
    // Explicit refreshes and settings still remount. A detached, untouched
    // local list can refresh the actual catalogue without recreating forms,
    // React roots and their delegated listeners on each editor round trip.
    if(returning&&same&&key==='projects'&&old&&view&&pageLife&&!localizing&&
       location.hash==='#/tools/projects'&&language===document.documentElement.lang&&
       !view.versions.size&&!view.query&&!projectState.picked.size&&!projectState.undo&&
       canResume?.()){
      const area=old.closest('section')
      const rail=root.querySelector<HTMLElement>('.ws-shell>aside')
      const mode=old.querySelector<HTMLSelectElement>('#card-view')
      if(area&&rail&&mode){
        rail.querySelector<HTMLElement>('a.current')?.scrollIntoView({block:'nearest',inline:'nearest'})
        measureScrollEdges(rail)
        mode.value=WS.json('projectView','cards')==='list'?'list':'cards'
        old.dispatchEvent(new Event('ws:committed'))
        restoreScroll(area,view,pageLife.signal)
        return
      }
    }
    canResume=undefined
    language=document.documentElement.lang
    const focus=same&&root.contains(document.activeElement)?document.activeElement:null
    const focusId=focus?.matches('#query,#sort,#card-view,#manualNotes,#reportPreset')?focus.id:''
    const cursor=focus instanceof HTMLInputElement||focus instanceof HTMLTextAreaElement?focus.selectionStart:null
    scope=next
    // A background sync can refresh Projects while the user is reviewing
    // a conflict. Retain disclosure state only, never form credentials.
    const reopenCloud=key==='projects' && same && old?.querySelector('details.nk-section[open]')
    if(!same){
      projectState=saved?.state??{picked:new Set(),beforeTrash:{sort:'recent',query:''}}
    }
    pageLife?.abort()
    if(old)mountRoot(null,old)
    workspace(root,key,Object.entries(WS.modules).map(([id,f])=>[id,f()]),
      WS.current().name,DEEPDB_VERSION,WS.t)
    const active=root.querySelector<HTMLElement>('aside a.current')
    if(!localizing)active?.scrollIntoView({block:'nearest',inline:'nearest'})
    const main=root.querySelector('main')!
    const $=(selector:string)=>main.querySelector<HTMLInputElement>(selector)!
    const actions:Page['actions']={}
    pageLife=new AbortController()
    const signal=pageLife.signal
    // Measure after scrollIntoView. The persistent rail already owns its observer.
    measureScrollEdges(root.querySelector<HTMLElement>('.ws-shell>aside')!)
    const page:Page={projectState,signal:pageLife.signal,main,$,v:(name:string)=>$('#'+name).value,actions,draw,
      allowResume:check=>{if(!signal.aborted)canResume=check}}
    main.onclick=async event=>{
      const command=event.target instanceof Element?event.target.closest<HTMLElement>('[data-do]')?.dataset.do:null
      if(!command)return
      const [name,...args]=command.split(':')
      if(!Object.hasOwn(actions,name))return
      const target=(event.target as Element).closest<HTMLElement>('[data-do]')!
      if(target.ariaBusy==='true')return
      try{
        const run=actions[name] as (...args:string[])=>unknown
        const pending=run(...args)
        if(pending instanceof Promise)target.ariaBusy='true'
        const result=await pending
        if(result!==false&&['export','single','batch','docx','word'].includes(name)){
          const trigger=target.closest('.nk-export')?.querySelector('summary')||target
          trigger.dispatchEvent(new Event('nk:download',{bubbles:true}))
        }
      }catch(error){fail(error)}
      finally{target.removeAttribute('aria-busy')}
    }
    try{
      const pending=show(page,key,docker)
      if(view){
        const search=main.querySelector<HTMLInputElement>('#query')
        const sort=main.querySelector<HTMLSelectElement>('#sort')
        if(search&&sort&&view.sort&&(view.query||sort.value!==view.sort)){
          search.value=view.query??''
          sort.value=view.sort
          search.dispatchEvent(new Event('input'))
        }
        const sections=main.querySelector<HTMLDetailsElement>('[data-report-sections]')
        if(sections)sections.open=view.sections
        for(const box of main.querySelectorAll<HTMLDetailsElement>('.ws-versions')){
          if(view.versions.has(box.dataset.project))box.open=true
        }
        const area=main.closest('section')
        if(area)restoreScroll(area,view,signal)
        if(focusId){
          const field=main.querySelector<HTMLInputElement>('#'+focusId)
          field?.focus({preventScroll:true})
          if(cursor!==null)field?.setSelectionRange(cursor,cursor)
        }
      }
      if(reopenCloud){
        const cloud=main.querySelector<HTMLDetailsElement>('details.nk-section')
        if(cloud)cloud.open=true
      }
      Promise.resolve(pending).catch(error=>{
        if(root.contains(main))mountRoot(reactElement('pre',null,String(error)),main)
      })
    }catch(error){mountRoot(reactElement('pre',null,String(error)),main)}
  }
  root.addEventListener('ws:refresh',draw,{signal:lifetime.signal})
  window.addEventListener('ddb:lang',()=>{
    if(!root.isConnected)return
    const focused=document.activeElement?.getAttribute('data-set-lang')
    localizing=true
    try{draw()}finally{localizing=false}
    if(focused)root.querySelector<HTMLElement>('[data-set-lang="'+CSS.escape(focused)+'"]')?.focus({preventScroll:true})
  },{signal:lifetime.signal})
  draw()
  return ()=>{
    if(root.querySelector('.ws-shell')){
      views.delete(scope)
      views.set(scope,{view:outgoing??readView(root),state:projectState})
      if(views.size>12)views.delete(views.keys().next().value!)
    }
    pageLife?.abort()
    lifetime.abort()
    observer?.disconnect()
    const main=root.querySelector('main')
    if(main)mountRoot(null,main)
    mountRoot(null,root)
  }
}
WS.mountStudio=docker=>{
  WS.mountPreferences=mountPreferences
  for(const key of ['projects','report'] as const){
    DDB.registerTool(key,{title:WS.modules[key](),mount:root=>mount(root,key,docker)})
  }
}
