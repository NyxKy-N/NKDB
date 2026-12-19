import {h,render} from 'vue'
import {mountProjects,type ProjectHooks,type Page} from './project-page'
import {workspace} from './workspace'
import {report,reportFrom,type ReportHooks,type Model} from './report'
import {reportExtras} from './report-extras'
import {mountPreferences} from './preferences'

type Key='projects'|'report'
type Services=Pick<ProjectHooks,'id'|'t'|'list'|'current'|'file'|'meta'|'open'|'set'|'pack'|'snapshot'>
declare const WS:Services & ReportHooks['WS'] & {
  modules:Record<Key,()=>string>,json:ReportHooks['json'],save:ReportHooks['save'],load:(url:string)=>Promise<unknown>,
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
  function diff(a:unknown, b:unknown) {
    const lines = (o:unknown, path = ''):string[] =>
      o && typeof o === 'object'
        ? Object.entries(o).flatMap(([k, v]) => lines(v, path + '/' + k))
        : [path + ' = ' + String(o)];
    const A = new Set(lines(a)),
      B = new Set(lines(b));
    return (
      [
        ...Array.from(A)
          .filter((x) => !B.has(x))
          .map((x) => '− ' + x),
        ...Array.from(B)
          .filter((x) => !A.has(x))
          .map((x) => '+ ' + x),
      ].join('\n') || '✓'
    );
  }

  const tips:Record<Key,[string,string,string]> = {
    projects: [
      'Open a workspace or create one for your four tools.',
      'Apri un workspace o creane uno per i quattro strumenti.',
      '打开或新建工作区，在四个工具之间切换。',
    ],
    report: [
      'Preview the project and use Print to save a PDF.',
      'Controlla il progetto e usa Stampa per salvare un PDF.',
      '预览项目报告，通过打印保存 PDF。',
    ],
  };
const importReport=(file:File,parsed?:unknown)=>reportFrom(file,parsed,{
  t,load:WS.load,check:WS.check,parse:raw=>DDB_ER_IMPORT(raw),create:WS.create
})
const pickER=()=>pick('.er,.json,.nkdb,.deepdb',file=>importReport(file))
function show(page:Page,key:Key,docker:boolean){
  const {id,list,current,modules,file,meta,open,create,set,json,pack,snapshot,get,save}=WS
  if(key==='projects')return mountProjects(page,docker,{
    id,t,list,current,modules,file,meta,open,create,set,json,pack,snapshot,
    toast,fail,diff,pick,pickER,reportFrom:importReport,dl,go,desktop:'deepdbDesktop' in window
  })
  return report({
    model:get('er')?.model,draft:get('report')||{},t,save,current,json,esc,table,pre,pickER,
    reportFrom:importReport,fail,WS,load:async url=>{await WS.load(url)},
    word:(...args)=>NKWord(...args),dl,download:(...args)=>DDB.io.download(...args),
    ...(__EXAM__?{extras:()=>'',sql:()=>''}:reportExtras(get,pre))
  })(page)
}
function mount(root:HTMLElement,key:Key,docker:boolean){
  const lifetime=new AbortController()
  const header=document.querySelector<HTMLElement>('.app-header')
  const observer=header&&new ResizeObserver(()=>{
    document.documentElement.style.setProperty('--ws-header-height',header.offsetHeight+'px')
  })
  if(header)observer?.observe(header)
  root.dataset.i18nSkip=''
  let lastProject:string|undefined
  function draw(){
    if(lifetime.signal.aborted)return
    const old=root.querySelector('main')
    // A background sync can refresh Projects while the user is reviewing
    // a conflict. Retain disclosure state only, never form credentials.
    const reopenCloud=key==='projects' && lastProject===WS.id && old?.querySelector('details.nk-section[open]')
    lastProject=WS.id
    if(old)render(null,old)
    workspace(root,key,Object.entries(WS.modules).map(([id,f])=>[id,f()]),
      WS.current().name,t('Workspace','Spazio di lavoro','工作区'),t(...tips[key]),DEEPDB_VERSION)
    const active=root.querySelector<HTMLElement>('aside a.current')
    active?.scrollIntoView({block:'nearest',inline:'nearest'})
    const main=root.querySelector('main')!
    const $=(selector:string)=>main.querySelector<HTMLInputElement>(selector)!
    const actions:Page['actions']={}
    const page={main,$,v:(name:string)=>$('#'+name).value,actions,draw}
    main.onclick=async event=>{
      const command=event.target instanceof Element?event.target.closest<HTMLElement>('[data-do]')?.dataset.do:null
      if(!command)return
      const [name,...args]=command.split(':')
      if(!Object.hasOwn(actions,name))return
      try{
        const run=actions[name] as (...args:string[])=>unknown
        await run(...args)
      }catch(error){fail(error)}
    }
    try{
      const pending=show(page,key,docker)
      if(reopenCloud){
        const cloud=main.querySelector<HTMLDetailsElement>('details.nk-section')
        if(cloud)cloud.open=true
      }
      Promise.resolve(pending).catch(error=>{
        if(root.contains(main))render(h('pre',String(error)),main)
      })
    }catch(error){render(h('pre',String(error)),main)}
  }
  root.addEventListener('ws:refresh',draw,{signal:lifetime.signal})
  window.addEventListener('ddb:lang',()=>{if(root.isConnected)draw()},{signal:lifetime.signal})
  draw()
  return ()=>{
    lifetime.abort()
    observer?.disconnect()
    const main=root.querySelector('main')
    if(main)render(null,main)
    render(null,root)
  }
}
WS.mountStudio=docker=>{
  WS.mountPreferences=mountPreferences
  for(const key of ['projects','report'] as const){
    DDB.registerTool(key,{title:WS.modules[key](),mount:root=>mount(root,key,docker)})
  }
}
