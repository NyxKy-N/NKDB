declare const __EXAM__:boolean
import {h,render,Fragment,type VNodeChild} from 'vue'
import type {T} from './controls'

type Module=[string,string]
const tools:Module[]=[['er','designER'],['translater','translatER'],['noer','noER'],['ra','designQT']]
function workspace(root:HTMLElement,key:string,menu:Module[],name:string,version:string){
  const href=(m:string)=>'#/tools/'+m
  // The action map belongs to the current page. Retain the sidebar, replace
  // the old main element and its listeners on project or language changes.
  render(h('div',{class:'ws-shell'},[
    h('aside',[
      h('a',{class:'ws-logo',href:href('projects')},['NKDB ',h('small',version)]),
      ...menu.map(([m,label],i)=>h('a',{key:m,href:href(m),class:m===key?'current':undefined,
        'aria-current':m===key?'page':undefined},[h('small',String(i+1).padStart(2,'0')),' '+label])),
      h('hr'),...tools.map(([m,label])=>h('a',{key:m,href:href(m)},label))
    ]),
    h('section',[
      h('header',[h('small',name),h('h1',menu.find(([m])=>m===key)?.[1]||'')]),
      h('main',{key:Symbol()})
    ])
  ]),root)
}
function projects(host:HTMLElement,t:T,endpoint:string,dockerDAV:boolean,desktop:boolean){
  if(location.hash==='#/tools/settings'){
    requestAnimationFrame(()=>{
      if(!host.isConnected||location.hash!=='#/tools/settings')return
      const button=document.querySelector<HTMLButtonElement>('[data-hdr-settings]')
      if(!button)return
      history.replaceState(history.state,'','#/tools/projects')
      button.click()
    })
  }
  const row=(...body:VNodeChild[])=>h('div',{class:'ws-row'},body)
  const button=(act:string,label:string,primary=false)=>h('button',{'data-do':act,class:primary?'primary':''},label)
  const fold=(title:string,content:VNodeChild[])=>h('details',{class:'ws-fold'},[h('summary',title),...content])
  const trash=t('Trash','Cestino','回收站')
  render(h(Fragment,null,[
    h('div',{class:'ws-row nk-project-actions'},[button('resume',t('Continue','Continua','继续编辑'),true),
      button('new','＋ '+t('New project','Nuovo progetto','新建项目')),
      __EXAM__?null:button('templates',t('Templates','Modelli','模板')),
      button('import',t('Import','Importa','导入')),
      h('span',{class:'ws-er-import'},[button('erReport',t('Report from ER','Relazione da ER','从 ER 生成报告'))]),
      h('details',{class:'ws-fold nk-export',
        onToggle:(e:Event)=>{
          const menu=e.currentTarget as HTMLDetailsElement
          if(!menu.open)return
          const box=menu.getBoundingClientRect()
          const width=menu.querySelector<HTMLElement>('.nk-export-options')!.offsetWidth
          menu.style.setProperty('--shift',Math.min(0,innerWidth-box.left-width-12)+'px')
        },
        onFocusout:(e:FocusEvent)=>{
          const menu=e.currentTarget as HTMLDetailsElement
          if(e.relatedTarget&&!menu.contains(e.relatedTarget as Node))menu.open=false
        },
        onKeydown:(e:KeyboardEvent)=>{
          if(e.key!=='Escape')return
          const menu=e.currentTarget as HTMLDetailsElement
          if(!menu.open)return
          e.stopPropagation()
          menu.open=false
          menu.querySelector('summary')?.focus()
        }
      },[h('summary',t('Export','Esporta','导出')),
        h('div',{class:'nk-export-options',onClick:(e:MouseEvent)=>{
          if((e.target as HTMLElement).closest('button'))((e.currentTarget as HTMLElement).parentElement as HTMLDetailsElement).open=false
        }},[button('export',t('Export project','Esporta progetto','导出项目')),button('batch',t('Export all','Esporta tutto','全部导出'))])]),
      button('snap',t('Save version','Salva versione','保存版本')),
      desktop?null:button('install',t('Install / Offline','Installa / Offline','安装与离线'))]),
    h('div',{class:'ws-tabs'}),
    row(h('input',{id:'query',placeholder:t('Search name or folder','Cerca nome o cartella','搜索名称或文件夹')}),
      h('select',{id:'card-view','aria-label':t('Project view','Vista progetti','项目视图')},[
        h('option',{value:'cards'},t('Cards','Schede','卡片')),h('option',{value:'list'},t('List','Elenco','列表'))
      ]),
      h('select',{id:'sort','aria-label':t('Sort','Ordina','排序')},[
        h('option',{value:'recent'},t('Recent','Recenti','最近')),h('option','A–Z'),h('option','★'),
        h('option',{value:'manual'},t('Custom order','Ordine personalizzato','自定义排序')),h('option',{value:'trash'},trash)
      ]),button('showtrash',trash)),
    h('div',{id:'trash-info'}),h('small',{'data-order-status':'',role:'status',hidden:true}),h('div',{class:'ws-cards'}),
    fold(t('Private server','Server privato','私人服务器'),[
      h('p',t('One workspace contains ER, relational, NoSQL and algebra data. Connect opens a separate local workspace. Only this workspace syncs.',
        'Un workspace contiene ER, schema relazionale, NoSQL e algebra. Collega apre uno spazio locale separato. Si sincronizza solo questo workspace, non l’intero sito.',
        '每个工作区包含 ER、关系模式、NoSQL 和代数。连接会打开独立的本地工作区。仅同步当前工作区，不会同步整个站点。')),
      h('div',{class:'ws-private'},[
        h('label',[t('Endpoint','Indirizzo','服务器地址'),h('input',{id:'server',value:endpoint})]),
        h('label',[t('Token','Token','令牌'),h('input',{id:'token',type:'password',autocomplete:'off',spellcheck:false})]),
        h('label',[t('Workspace','Workspace','工作区'),h('input',{id:'room',placeholder:'office'})])
      ]),
      dockerDAV?row(button('davList',t('List workspaces','Elenca workspace','列出工作区')),
        h('select',{id:'davFiles',hidden:true,'aria-label':'Workspace'})):null,
      row(button('pull',t('Connect','Collega','连接'),true),
        button('push',t('Upload workspace','Carica workspace','上传工作区')),
        button('unlink',t('Disconnect','Scollega','断开连接'))),
      h('small',{id:'server-status',role:'status'})
    ])
  ]),host)
}
type Dialog={wide?:boolean,title?:string,body?:string,actions?:{label:string,primary?:boolean,danger?:boolean}[]}
// Plugin dialogs supply preformatted markup. Only the body accepts HTML.
function dialog(host:HTMLElement,o:Dialog){
  render(h('div',{class:'modal-backdrop',key:Symbol()},[
    h('div',{class:['modal',o.wide?'modal--wide':''],role:'dialog','aria-modal':'true','aria-labelledby':'nk-dialog-title'},[
      h('div',{class:'modal-head'},[
        h('h3',{id:'nk-dialog-title'},o.title||''),
        h('button',{class:'icon-btn','data-close':'','aria-label':'关闭'},'✕')
      ]),
      h('div',{class:'modal-body',innerHTML:o.body||''}),
      o.actions?.length?h('div',{class:'modal-foot'},o.actions.map((a,i)=>h('button',{
        class:['btn',a.primary?'btn--primary':'',a.danger?'btn--danger':''],'data-act':i
      },a.label))):null
    ])
  ]),host)
  return host.firstElementChild
}
Object.assign(window,{nkWorkspace:{dialog,dismiss:(host:HTMLElement)=>render(null,host)}})

export {projects,workspace}
