declare const __EXAM__:boolean
import {createElement,memo} from 'react'
import {Fragment,reactElement,ActionButton,ProjectLight,nativeRef,mount as mountRoot} from './react-ui'

interface Project{
  branch?:{parent:string,revisionId:string}
  id:string;name:string;workspaceId?:string;temporary?:boolean;folder?:string;updated:number;tags?:string;description?:string
  pinned?:boolean;star?:boolean;deleted?:boolean;deletedAt?:number;preview?:string[]
}
type Translate=(en:string,it:string,zh:string)=>string
const button=(key:string,label:string)=>reactElement(ActionButton,{'data-do':key},label)

function tabs(host:HTMLElement,items:Project[],active:string,summary:string,t:Translate){
  const entries=items.length>1?items.map(p=>p.id===active
    ?reactElement('strong',{key:p.id,'aria-current':'page',title:p.name},p.name)
    :reactElement('span',{key:p.id},[button('open:'+p.id,p.name),reactElement(ActionButton,{'data-do':'untab:'+p.id,'aria-label':t('Close tab','Chiudi scheda','关闭标签页')+' · '+p.name},'×')]))
    :[reactElement('small',{role:'status'},summary)]
  mountRoot(reactElement(Fragment,null,entries),host)
}

export type CardEdit={pid:string,initial:string,finish:(value?:string)=>void}
function cards(host:HTMLElement,items:Project[],active:string,t:Translate,report:string,manual=false,editing?:CardEdit){
  const folders=new Set(items.map(item=>item.folder).filter(Boolean))
  const language=t('en','it','zh')
  const now=Date.now()
  const card=(p:Project,i:number)=>{
    let recovered=false
    try{recovered=!!sessionStorage.getItem('nkdb:recovery-source:'+p.id)}catch{/* optional */}
    const canMove=(delta:number)=>!!items[i+delta]&&!!items[i+delta].pinned===!!p.pinned
    return createElement(ProjectCard,{key:p.id,p,active,t,language,report,recovered,edit:editing?.pid===p.id?editing:undefined,
      index:manual?i:-1,previous:manual&&canMove(-1),next:manual&&canMove(1),
      draggable:!p.deleted&&!p.temporary&&folders.size>Number(folders.has(p.folder)),
      purge:!!p.deletedAt&&now-p.deletedAt>=30*86400000&&p.id!==active})
  }
  mountRoot(reactElement(Fragment,null,items.length?items.map(card):[reactElement('p',{role:'status'},t('No projects to show','Nessun progetto da mostrare','暂无符合条件的项目'))]),host)
}

// Only the changed cards need new controls. An unchanged checkpoint must
// preserve the open history root, keyboard focus and the active light.
type CardProps={p:Project,edit?:CardEdit,active:string,t:Translate,language:string,report:string,recovered:boolean,
  index:number,previous:boolean,next:boolean,draggable:boolean,purge:boolean}
const ProjectCard=memo(function ProjectCard({p,edit,active,t,report,recovered,index:i,previous,next,draggable,purge}:CardProps){
    const cmd=(key:string,label:string)=>button(key+':'+p.id,label)
    const preview=p.preview?.slice(0,6)
    const pinned=t('Pinned','In evidenza','已置顶'),favorite=t('Favorite','Preferito','收藏')
    const manage=reactElement('details',{className:'ws-fold nk-manage'},[
      reactElement('summary',null,t('Manage','Gestisci','管理')),
      reactElement('div',{className:'nk-card-group'},[
        cmd('tab',t('New tab','Nuova scheda','新标签页')),
        reactElement(ActionButton,{'data-do':'pin:'+p.id,'aria-pressed':!!p.pinned},p.pinned?t('Unpin','Sblocca','取消置顶'):t('Pin','Fissa','置顶')),
        reactElement(ActionButton,{'data-do':'star:'+p.id,'aria-label':favorite,title:favorite,'aria-pressed':!!p.star},p.star?'★':'☆')
      ]),
      reactElement('div',{className:'nk-card-group'},[
        cmd('rename',t('Rename','Rinomina','重命名')),
        cmd('details',t('Tags and description','Tag e descrizione','标签与描述')),
        cmd('folder',t('Folder','Cartella','文件夹')),
        !p.temporary?cmd('move',t('Move','Sposta','移动')):null
      ]),
      reactElement('div',{className:'nk-card-group'},[
        p.id===active?cmd('snap',t('Name a version','Nomina versione','命名版本')):cmd('report',report),
        cmd('duplicate',t('Duplicate','Duplica','复制')),
        p.id!==active?cmd('single',t('Export','Esporta','导出')):null,
        __EXAM__?null:cmd('inspectDesign',t('Design Inspector','Controllo del progetto','设计检查器')),
        __EXAM__?null:cmd('browseObjects',t('Search local models','Cerca nei modelli locali','搜索本地模型')),
        __EXAM__||p.id!==active?null:cmd('decision',t('Record design decision','Registra decisione','记录设计决策')),
        __EXAM__?null:cmd('dictionary',t('Dictionary & checks','Dizionario e controlli','数据字典与检查')),
        __EXAM__||!p.branch?null:cmd('branchDiff',t('Compare with parent','Confronta con origine','对比源项目')),
        __EXAM__||!p.branch?null:cmd('branchMerge',t('Merge branch','Unisci ramo','合并分支')),
        cmd('diagnose',t('Check compatibility','Verifica compatibilità','兼容性检查')),
        cmd('trash',t('Move to trash','Sposta nel cestino','移入回收站'))
      ])
    ])
    const actions=p.deleted?[
      cmd('trash',t('Restore','Ripristina','恢复')),
      p.deletedAt?new Date(p.deletedAt).toLocaleDateString():'',
      purge?
        cmd('purge',t('Delete forever','Elimina definitivamente','永久删除')):null
    ]:[cmd('open',t('Open','Apri','打开')),recovered?cmd('recoveredDiff',t('Review conflict','Verifica conflitto','查看冲突')):null,manage]
    const grip=t('Drag or use ↑ and ↓','Trascina o usa ↑ e ↓','拖动排序或使用 ↑ 和 ↓')
    const step=(delta:number,label:string)=>reactElement('button',{type:'button','data-order-step':delta,
      disabled:delta<0?!previous:!next},label)
    return reactElement('article',{key:p.id,'data-card':p.id,'data-pinned':!!p.pinned,className:p.id===active?'ws-active':''},[
      i>=0?reactElement('div',{className:'ws-row'},[
        reactElement('span',{tabIndex:0,role:'group',draggable:true,'data-order-handle':'',title:grip,
          'aria-label':p.name+' · '+grip,'aria-keyshortcuts':'ArrowUp ArrowDown',
          style:{cursor:'grab',padding:'6px',userSelect:'none',color:'var(--accent)'}},'⠿ '+(i+1)),
        step(-1,t('Move up','Sposta su','上移')),step(1,t('Move down','Sposta giù','下移'))
      ]):null,
      reactElement(ProjectLight,{className:'ws-preview','data-i18n-skip':'','data-project-preview':'',draggable},preview?.length?preview.map(n=>reactElement('span',null,n)):[reactElement('strong',null,'ER')]),
      reactElement('div',{className:'nk-card-meta'},[
        reactElement('small',null,p.temporary?t('Not yet saved','Non ancora salvato','尚未保存'):[p.folder?reactElement('span',{'data-folder-target':p.folder},p.folder):null,new Date(p.updated).toLocaleDateString()]),
        p.pinned?reactElement('small',{className:'nk-card-state'},pinned):null,
        p.star?reactElement('span',{className:'nk-card-state',title:favorite,'aria-label':favorite},'★'):null,
        p.deleted||p.temporary?null:reactElement('input',{type:'checkbox','data-pick':'','aria-label':t('Select','Seleziona','选择')+' '+p.name,ref:nativeRef({value:p.id})})
      ]),
      reactElement('h2',{title:p.name,'data-i18n-skip':''},edit?reactElement('input',{
        defaultValue:edit.initial,'aria-label':t('Project name','Nome progetto','项目名'),
        ref:nativeRef<HTMLInputElement>({onHostMounted:input=>{
          window.nkMotion?.enter(input,'row')
          input.focus();input.select()
        }}),
        onKeyDown:(e:import('react').KeyboardEvent<HTMLInputElement>)=>{
          if(e.nativeEvent.isComposing||e.keyCode===229||!['Enter','Escape'].includes(e.key))return
          e.preventDefault();e.stopPropagation()
          edit.finish(e.key==='Enter'?e.currentTarget.value:undefined)
        },
        onBlur:(e:import('react').FocusEvent<HTMLInputElement>)=>edit.finish(e.currentTarget.value)
      }):p.name),
      p.tags?reactElement('small',{className:'nk-card-tags'},p.tags.split(/[,，]/).map(s=>s.trim()).filter(Boolean).map(tag=>reactElement('span',null,tag))):null,
      p.description?reactElement('p',null,p.description):null,
      reactElement('div',{className:p.deleted?'ws-row':'nk-card-actions'},actions),
      // The delegated toggle handler owns the asynchronous history body.
      p.deleted?null:reactElement('details',{className:'ws-versions','data-project':p.id,key:'versions'},[
        reactElement('summary',null,t('Save history','Cronologia salvataggi','保存历史')),reactElement('div',null)
      ])
    ])
},(a,b)=>{
  const p=a.p,q=b.p
  return a.edit===b.edit&&a.active===b.active&&a.language===b.language&&a.t===b.t&&a.report===b.report&&
    a.index===b.index&&a.previous===b.previous&&a.next===b.next&&a.recovered===b.recovered&&
    a.draggable===b.draggable&&a.purge===b.purge&&p.id===q.id&&p.name===q.name&&
    p.folder===q.folder&&p.updated===q.updated&&p.temporary===q.temporary&&p.deleted===q.deleted&&
    p.deletedAt===q.deletedAt&&p.star===q.star&&p.pinned===q.pinned&&!!p.branch===!!q.branch&&
    p.tags===q.tags&&p.description===q.description&&p.preview?.length===q.preview?.length&&
    (!p.preview||p.preview.slice(0,6).every((v,k)=>v===q.preview?.[k]))
})
export {tabs,cards,type Project,type Translate}
