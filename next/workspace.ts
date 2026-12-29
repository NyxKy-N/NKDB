declare const __EXAM__:boolean
import {scrollEdges} from './scroll-edges'
import {useLayoutEffect,useRef,useState,reactElement,nativeRef,newMountKey,ActionButton,classNames,mount as mountRoot,Fragment,type UIChild} from './react-ui'
import type {T} from './controls'

type Module=[string,string]
const tools:Module[]=[['er','designER'],['translater','translatER'],['noer','noER'],['ra','designQT']]
const menuEvents={
  onFocusout:(e:FocusEvent)=>{
    const menu=e.currentTarget as HTMLDetailsElement
    // WebKit can focus the route container on pointerdown inside a menu.
    // Outside presses are handled separately, before the focus change.
    const next=e.relatedTarget
    if(next instanceof Node&&!menu.contains(next)&&!next.contains(menu))menu.open=false
  },
  onKeydown:(e:KeyboardEvent)=>{
    if(e.key!=='Escape')return
    const menu=e.currentTarget as HTMLDetailsElement
    if(!menu.open)return
    e.stopPropagation()
    menu.open=false
    menu.querySelector('summary')?.focus()
  }
}

function projectMenu(t:T){
  const label=t('Menu','Menu','菜单')
  return reactElement('details',{className:'nk-project-menu',ref:nativeRef({events:{...menuEvents}})},[
    reactElement('summary',null,[reactElement('span',{'data-nk-ink':''},label)]),
    reactElement('div',{className:'nk-project-options',ref:nativeRef({events:{onClick:(e:MouseEvent)=>{
      if(!(e.target as Element).closest('button,a')||(e.target as Element).closest('.nk-project-langs'))return
      const menu=(e.currentTarget as HTMLElement).closest('details')!
      menu.open=false
      menu.querySelector('summary')?.focus({preventScroll:true})
    }}})},[
      reactElement('a',{href:'#/'},t('Home','Home','首页')),
      __EXAM__?null:reactElement('a',{href:'#/account','data-device-account':'','data-i18n-skip':''},t('Account','Account','账号')),
      reactElement('button',{type:'button','data-project-settings':''},t('Settings','Impostazioni','设置')),
      reactElement('a',{href:'#/changelog'},t('Changelog','Cronologia versioni','更新日志')),
      reactElement('div',{className:'nk-project-langs',role:'group','aria-label':t('Language','Lingua','语言')},
        [['en','EN','English'],['zh','中','中文'],['it','IT','Italiano']].map(([lang,text,title])=>
          reactElement('button',{type:'button',lang,title,'aria-label':title,'data-set-lang':lang,
            'aria-pressed':lang===t('en','it','zh')},text)))
    ])
  ])
}
function workspace(root:HTMLElement,key:string,menu:Module[],name:string,version:string,t:T){
  const href=(m:string)=>'#/tools/'+m
  // The action map belongs to the current page. Retain the sidebar, replace
  // the old main element and its listeners on project or language changes.
  mountRoot(reactElement('div',{className:'ws-shell'},[
    reactElement('aside',{ref:nativeRef({onHostMounted:v=>scrollEdges(v as HTMLElement)})},[
      reactElement('div',{className:'ws-logo'},['NKDB ',reactElement('small',null,version)]),
      ...menu.map(([m,label],i)=>reactElement('a',{key:m,href:href(m),className:m===key?'current':undefined,
        'aria-current':m===key?'page':undefined},[reactElement('small',null,String(i+1).padStart(2,'0')),' '+label])),
      reactElement('hr',null),...tools.map(([m,label])=>reactElement('a',{key:m,href:href(m)},label))
    ]),
    reactElement('section',null,[
      reactElement('header',null,[key==='projects'?reactElement('div',{className:'nk-header-right'},[reactElement('div',{className:'nk-workspace-bar'}),projectMenu(t)]):key==='report'?reactElement('div',{className:'nk-header-right'},[reactElement('span',{'data-save-slot':''}),projectMenu(t)]):null,
        reactElement('small',{'data-i18n-skip':''},name),
        key==='report'?reactElement('div',{className:'nk-report-title'},[
          reactElement('h1',null,menu.find(([m])=>m===key)?.[1]||''),
          reactElement('button',{id:'jumpPreview',type:'button','aria-controls':'proofViewport'},
            t('Jump to preview','Vai all’anteprima','跳到预览')+' ↓')
        ]):reactElement('h1',null,menu.find(([m])=>m===key)?.[1]||'')]),
      reactElement('main',{role:'none',key:newMountKey()})
    ])
  ]),root)
}
function projects(host:HTMLElement,t:T,endpoint:string,dockerDAV:boolean,desktop:boolean){
  if(location.hash==='#/tools/settings'){
    requestAnimationFrame(()=>{
      if(!host.isConnected||location.hash!=='#/tools/settings')return
      const button=document.querySelector<HTMLButtonElement>('[data-project-settings]')
      if(!button)return
      history.replaceState(history.state,'','#/tools/projects')
      button.click()
    })
  }
  const row=(...body:UIChild[])=>reactElement('div',{className:'ws-row'},body)
  const button=(act:string,label:string,primary=false)=>reactElement(ActionButton,{'data-do':act,className:primary?'primary':''},[
    ['new','import','showtrash'].includes(act)?reactElement('span',{
      className:'nk-glyph '+(act==='new'?'nk-project-plus':'nk-icon-'+act),'aria-hidden':'true'
    }):null,
    reactElement('span',{'data-nk-ink':''},label)
  ])
  const fold=(title:string,content:UIChild[])=>reactElement('details',{className:'ws-fold'},[reactElement('summary',null,title),...content])
  function ProjectActions(){
    const group=useRef<HTMLDivElement>(null)
    const [narrow,setNarrow]=useState(()=>matchMedia('(max-width:600px)').matches)
    useLayoutEffect(()=>{
      const mq=matchMedia('(max-width:600px)')
      const resize=()=>{
        // Move focus before React unmounts a command on a breakpoint change.
        const active=document.activeElement
        const menu=group.current?.querySelector<HTMLDetailsElement>('.nk-export')
        if(menu){
          const restore=menu.contains(active)||(group.current?.contains(active)&&active?.matches('[data-do=import],[data-do=erReport],[data-do=install]'))
          menu.open=false
          if(restore)menu.querySelector('summary')?.focus({preventScroll:true})
        }
        setNarrow(mq.matches)
      }
      mq.addEventListener('change',resize)
      if(mq.matches!==narrow)resize()
      return ()=>mq.removeEventListener('change',resize)
    },[narrow])
    const imports=[button('import',t('Import','Importa','导入')),
      button('erReport',t('Report from ER','Relazione da ER','从 ER 生成报告'))]
    const install=desktop?null:button('install',t('Install / Offline','Installa / Offline','安装与离线'))
    return reactElement('div',{className:'ws-row nk-project-actions',ref:group},[
      button('new',t('New project','Nuovo progetto','新建项目')),
      __EXAM__?null:button('models',t('Models','Modelli di progetto','模型工作区')),
      __EXAM__?null:button('templates',t('Templates','Modelli','模板')),
      narrow?null:imports,
      reactElement('details',{className:'ws-fold nk-export',ref:nativeRef({events:{
        onToggle:(e:Event)=>{
          const menu=e.currentTarget as HTMLDetailsElement
          if(!menu.open)return
          const box=menu.getBoundingClientRect()
          const width=menu.querySelector<HTMLElement>('.nk-export-options')!.offsetWidth
          menu.style.setProperty('--shift',Math.min(0,innerWidth-box.left-width-12)+'px')
        },...menuEvents}})
      },[reactElement('summary',null,[reactElement('span',{'data-nk-ink':''},narrow?t('Files','File','文件'):t('Export','Esporta','导出'))]),
        reactElement('div',{className:'nk-export-options',ref:nativeRef({events:{onClick:(e:MouseEvent)=>{
          if((e.target as HTMLElement).closest('button:not(.nk-drill)'))((e.currentTarget as HTMLElement).parentElement as HTMLDetailsElement).open=false
        }}})},[
          narrow?imports:null,narrow?install:null,
          button('export',t('Export project','Esporta progetto','导出项目')),
          button('batch',t('Export all','Esporta tutto','全部导出')),
          button('export40',t('Export 4.0.x copy','Esporta copia 4.0.x','导出 4.0.x 副本')),
          button('exportCanonical',t('Export Canonical JSON (Git)','Esporta JSON canonico (Git)','导出规范 JSON (Git)')),
          button('exportSplit',t('Export Split Folder Bundle','Esporta bundle a cartelle (Git)','导出分目录包 (Git)')),
          __EXAM__?null:button('migrationSql',t('Migration SQL (from previous snapshot)','SQL di migrazione (da snapshot precedente)','迁移 SQL（对比上一快照）'))
        ])]),
      narrow?null:install])
  }
  const trash=t('Trash','Cestino','回收站')
  mountRoot(reactElement(Fragment,null,[
    reactElement(ProjectActions,null),
    reactElement('div',{className:'ws-tabs'}),
    row(reactElement('input',{id:'query',type:'search','aria-label':t('Search projects','Cerca progetti','搜索项目'),placeholder:t('Search name or folder','Cerca nome o cartella','搜索名称或文件夹')}),
      reactElement('select',{id:'card-view','aria-label':t('Project view','Vista progetti','项目视图')},[
        reactElement('option',{value:'cards'},t('Cards','Schede','卡片')),reactElement('option',{value:'list'},t('List','Elenco','列表'))
      ]),
      reactElement('select',{id:'sort','aria-label':t('Sort','Ordina','排序')},[
        reactElement('option',{value:'recent'},t('Recent','Recenti','最近')),reactElement('option',null,'A–Z'),reactElement('option',null,'★'),
        reactElement('option',{value:'manual'},t('Custom order','Ordine personalizzato','自定义排序')),reactElement('option',{value:'trash',hidden:true},trash)
      ]),button('showtrash',trash)),
    reactElement('div',{className:'nk-bulk'}),reactElement('div',{id:'trash-info'}),reactElement('small',{'data-order-status':'',role:'status',hidden:true}),reactElement('div',{className:'ws-cards'}),
    reactElement('div',{className:'nk-connections'},[
      reactElement('h2',null,t('Sync & access','Sincronizzazione e accessi','同步与授权')),
      fold(t('Private server','Server privato','私人服务器'),[
      reactElement('p',null,t('Connect opens a local copy. Only the linked project and its four tools are shared.',
        'Collega apre una copia locale. Solo il progetto collegato e i quattro strumenti vengono condivisi.',
        '连接后打开本地副本，仅共享所连接的项目及其四个工具。')),
      reactElement('form',{className:'ws-private',ref:nativeRef({events:{onSubmit:(event:Event)=>event.preventDefault()}})},[
        reactElement('label',null,[t('Endpoint','Indirizzo','服务器地址'),reactElement('input',{id:'server',ref:nativeRef({value:endpoint})})]),
        reactElement('label',null,[t('Token','Token','令牌'),reactElement('input',{id:'token',type:'password',autoComplete:'off',spellCheck:false})]),
        reactElement('label',null,[t('Workspace','Workspace','工作区'),reactElement('input',{id:'room',placeholder:'office'})])
      ]),
      dockerDAV?row(button('davList',t('List workspaces','Elenca workspace','列出工作区')),
        reactElement('select',{id:'davFiles',hidden:true,'aria-label':'Workspace'})):null,
      row(button('pull',t('Connect','Collega','连接'),true),
        button('push',t('Upload workspace','Carica workspace','上传工作区')),
        button('unlink',t('Disconnect','Scollega','断开连接'))),
      reactElement('small',{id:'server-status',role:'status'})
      ])
    ])
  ]),host)
}
type Dialog={content?:import('react').ReactNode,wide?:boolean,title?:string,body?:string,actions?:{label:string,primary?:boolean,danger?:boolean}[]}
// Plugin dialogs supply preformatted markup. Only the body accepts HTML.
function dialog(host:HTMLElement,o:Dialog){
  mountRoot(reactElement('div',{className:'modal-backdrop',key:newMountKey()},[
    reactElement('div',{className:classNames(['modal',o.wide?'modal--wide':'']),role:'dialog','aria-modal':'true','aria-labelledby':'nk-dialog-title'},[
      reactElement('div',{className:'modal-head'},[
        reactElement('h3',{id:'nk-dialog-title'},o.title||''),
        reactElement('button',{className:'icon-btn','data-close':'','aria-label':'关闭'},'✕')
      ]),
      o.content!==undefined?reactElement('div',{className:'modal-body'},o.content):
      reactElement('div',{className:'modal-body',dangerouslySetInnerHTML:{__html:o.body||''}}),
      o.actions?.length?reactElement('div',{className:'modal-foot'},o.actions.map((a,i)=>reactElement('button',{
        className:classNames(['btn',a.primary?'btn--primary':'',a.danger?'btn--danger':'']),'data-act':i
      },a.label))):null
    ])
  ]),host)
  return host.firstElementChild
}
Object.assign(window,{nkWorkspace:{dialog,dismiss:(host:HTMLElement)=>mountRoot(null,host)}})

export {projects,workspace}
