declare const __EXAM__:boolean
import {scrollEdges} from './scroll-edges'
import {h,render,Fragment,type VNodeChild} from 'vue'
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
  return h('details',{class:'nk-project-menu',...menuEvents},[
    h('summary',[h('span',{'data-nk-ink':''},label)]),
    h('div',{class:'nk-project-options',onClick:(e:MouseEvent)=>{
      if(!(e.target as Element).closest('button,a')||(e.target as Element).closest('.nk-project-langs'))return
      const menu=(e.currentTarget as HTMLElement).closest('details')!
      menu.open=false
      menu.querySelector('summary')?.focus({preventScroll:true})
    }},[
      h('a',{href:'#/'},t('Home','Home','首页')),
      __EXAM__?null:h('a',{href:'#/account','data-device-account':'','data-i18n-skip':''},t('Account','Account','账号')),
      h('button',{type:'button','data-project-settings':''},t('Settings','Impostazioni','设置')),
      h('a',{href:'#/changelog'},t('Changelog','Cronologia versioni','更新日志')),
      h('div',{class:'nk-project-langs',role:'group','aria-label':t('Language','Lingua','语言')},
        [['en','EN','English'],['zh','中','中文'],['it','IT','Italiano']].map(([lang,text,title])=>
          h('button',{type:'button',lang,title,'aria-label':title,'data-set-lang':lang,
            'aria-pressed':lang===t('en','it','zh')},text)))
    ])
  ])
}
function workspace(root:HTMLElement,key:string,menu:Module[],name:string,version:string,t:T){
  const href=(m:string)=>'#/tools/'+m
  // The action map belongs to the current page. Retain the sidebar, replace
  // the old main element and its listeners on project or language changes.
  render(h('div',{class:'ws-shell'},[
    h('aside',{onVnodeMounted:v=>scrollEdges(v.el as HTMLElement)},[
      h('div',{class:'ws-logo'},['NKDB ',h('small',version)]),
      ...menu.map(([m,label],i)=>h('a',{key:m,href:href(m),class:m===key?'current':undefined,
        'aria-current':m===key?'page':undefined},[h('small',String(i+1).padStart(2,'0')),' '+label])),
      h('hr'),...tools.map(([m,label])=>h('a',{key:m,href:href(m)},label))
    ]),
    h('section',[
      h('header',[key==='projects'?h('div',{class:'nk-header-right'},[h('div',{class:'nk-workspace-bar'}),projectMenu(t)]):key==='report'?h('div',{class:'nk-header-right'},[h('span',{'data-save-slot':''}),projectMenu(t)]):null,
        h('small',name),h('h1',menu.find(([m])=>m===key)?.[1]||'')]),
      h('main',{role:'none',key:Symbol()})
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
  const row=(...body:VNodeChild[])=>h('div',{class:'ws-row'},body)
  const button=(act:string,label:string,primary=false)=>h('button',{'data-do':act,class:primary?'primary':''},[
    act==='new'?h('span',{class:'nk-glyph nk-project-plus','aria-hidden':'true'}):null,
    h('span',{'data-nk-ink':''},label)
  ])
  const fold=(title:string,content:VNodeChild[])=>h('details',{class:'ws-fold'},[h('summary',title),...content])
  const trash=t('Trash','Cestino','回收站')
  render(h(Fragment,null,[
    h('div',{class:'ws-row nk-project-actions'},[
      button('new',t('New project','Nuovo progetto','新建项目')),
      __EXAM__?null:button('models',t('Models','Modelli di progetto','模型工作区')),
      __EXAM__?null:button('templates',t('Templates','Modelli','模板')),
      button('import',t('Import','Importa','导入')),
      button('erReport',t('Report from ER','Relazione da ER','从 ER 生成报告')),
      h('details',{class:'ws-fold nk-export',
        onToggle:(e:Event)=>{
          const menu=e.currentTarget as HTMLDetailsElement
          if(!menu.open)return
          const box=menu.getBoundingClientRect()
          const width=menu.querySelector<HTMLElement>('.nk-export-options')!.offsetWidth
          menu.style.setProperty('--shift',Math.min(0,innerWidth-box.left-width-12)+'px')
        },
        ...menuEvents
      },[h('summary',[h('span',{'data-nk-ink':''},t('Export','Esporta','导出'))]),
        h('div',{class:'nk-export-options',onClick:(e:MouseEvent)=>{
          if((e.target as HTMLElement).closest('button'))((e.currentTarget as HTMLElement).parentElement as HTMLDetailsElement).open=false
        }},[button('export',t('Export project','Esporta progetto','导出项目')),button('batch',t('Export all','Esporta tutto','全部导出'))])]),
      desktop?null:button('install',t('Install / Offline','Installa / Offline','安装与离线'))]),
    h('div',{class:'ws-tabs'}),
    row(h('input',{id:'query',type:'search','aria-label':t('Search projects','Cerca progetti','搜索项目'),placeholder:t('Search name or folder','Cerca nome o cartella','搜索名称或文件夹')}),
      h('select',{id:'card-view','aria-label':t('Project view','Vista progetti','项目视图')},[
        h('option',{value:'cards'},t('Cards','Schede','卡片')),h('option',{value:'list'},t('List','Elenco','列表'))
      ]),
      h('select',{id:'sort','aria-label':t('Sort','Ordina','排序')},[
        h('option',{value:'recent'},t('Recent','Recenti','最近')),h('option','A–Z'),h('option','★'),
        h('option',{value:'manual'},t('Custom order','Ordine personalizzato','自定义排序')),h('option',{value:'trash',hidden:true},trash)
      ]),button('showtrash',trash)),
    h('div',{class:'nk-bulk'}),h('div',{id:'trash-info'}),h('small',{'data-order-status':'',role:'status',hidden:true}),h('div',{class:'ws-cards'}),
    h('div',{class:'nk-connections'},[
      h('h2',t('Sync & access','Sincronizzazione e accessi','同步与授权')),
      fold(t('Private server','Server privato','私人服务器'),[
      h('p',t('Connect opens a local copy. Only the linked project and its four tools are shared.',
        'Collega apre una copia locale. Solo il progetto collegato e i quattro strumenti vengono condivisi.',
        '连接后打开本地副本，仅共享所连接的项目及其四个工具。')),
      h('form',{class:'ws-private',onSubmit:(event:Event)=>event.preventDefault()},[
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
