declare const __EXAM__:boolean
import {Fragment,h,render} from 'vue'

interface Project{
  branch?:{parent:string,revisionId:string}
  id:string;name:string;workspaceId?:string;temporary?:boolean;folder?:string;updated:number;tags?:string;description?:string
  pinned?:boolean;star?:boolean;deleted?:boolean;deletedAt?:number;preview?:string[]
}
type Translate=(en:string,it:string,zh:string)=>string
const button=(key:string,label:string)=>h('button',{'data-do':key},label)

function tabs(host:HTMLElement,items:Project[],active:string,summary:string,t:Translate){
  const entries=items.length>1?items.map(p=>p.id===active
    ?h('strong',{key:p.id,'aria-current':'page',title:p.name},p.name)
    :h('span',{key:p.id},[button('open:'+p.id,p.name),h('button',{'data-do':'untab:'+p.id,'aria-label':t('Close tab','Chiudi scheda','关闭标签页')+' · '+p.name},'×')]))
    :[h('small',{role:'status'},summary)]
  render(h(Fragment,null,entries),host)
}

function cards(host:HTMLElement,items:Project[],active:string,t:Translate,report:string,manual=false){
  const folders=new Set(items.map(item=>item.folder).filter(Boolean))
  const card=(p:Project,i:number)=>{
    const cmd=(key:string,label:string)=>button(key+':'+p.id,label)
    let recovered=false
    try{recovered=!!sessionStorage.getItem('nkdb:recovery-source:'+p.id)}catch{/* optional */}
    const preview=p.preview?.slice(0,6)
    const pinned=t('Pinned','In evidenza','已置顶'),favorite=t('Favorite','Preferito','收藏')
    const manage=h('details',{class:'ws-fold nk-manage'},[
      h('summary',t('Manage','Gestisci','管理')),
      h('div',{class:'nk-card-group'},[
        cmd('tab',t('New tab','Nuova scheda','新标签页')),
        h('button',{'data-do':'pin:'+p.id,'aria-pressed':!!p.pinned},p.pinned?t('Unpin','Sblocca','取消置顶'):t('Pin','Fissa','置顶')),
        h('button',{'data-do':'star:'+p.id,'aria-label':favorite,title:favorite,'aria-pressed':!!p.star},p.star?'★':'☆')
      ]),
      h('div',{class:'nk-card-group'},[
        cmd('rename',t('Rename','Rinomina','重命名')),
        cmd('details',t('Tags and description','Tag e descrizione','标签与描述')),
        cmd('folder',t('Folder','Cartella','文件夹')),
        !p.temporary?cmd('move',t('Move','Sposta','移动')):null
      ]),
      h('div',{class:'nk-card-group'},[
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
      p.deletedAt&&Date.now()-p.deletedAt>=30*86400000&&p.id!==active?
        cmd('purge',t('Delete forever','Elimina definitivamente','永久删除')):null
    ]:[cmd('open',t('Open','Apri','打开')),recovered?cmd('recoveredDiff',t('Review conflict','Verifica conflitto','查看冲突')):null,manage]
    const grip=t('Drag or use ↑ and ↓','Trascina o usa ↑ e ↓','拖动排序或使用 ↑ 和 ↓')
    const step=(delta:number,label:string)=>h('button',{type:'button','data-order-step':delta,
      disabled:!items[i+delta]||!!items[i+delta].pinned!==!!p.pinned},label)
    return h('article',{key:p.id,'data-card':p.id,'data-pinned':!!p.pinned,class:p.id===active?'ws-active':''},[
      manual?h('div',{class:'ws-row'},[
        h('span',{tabindex:0,role:'group',draggable:true,'data-order-handle':'',title:grip,
          'aria-label':p.name+' · '+grip,'aria-keyshortcuts':'ArrowUp ArrowDown',
          style:{cursor:'grab',padding:'6px',userSelect:'none',color:'var(--accent)'}},'⠿ '+(i+1)),
        step(-1,t('Move up','Sposta su','上移')),step(1,t('Move down','Sposta giù','下移'))
      ]):null,
      h('div',{class:'ws-preview',draggable:!p.deleted&&!p.temporary&&folders.size>Number(folders.has(p.folder))},preview?.length?preview.map(n=>h('span',n)):[h('strong','ER')]),
      h('div',{class:'nk-card-meta'},[
        h('small',p.temporary?t('Not yet saved','Non ancora salvato','尚未保存'):[p.folder?h('span',{'data-folder-target':p.folder},p.folder):null,new Date(p.updated).toLocaleDateString()]),
        p.pinned?h('small',{class:'nk-card-state'},pinned):null,
        p.star?h('span',{class:'nk-card-state',title:favorite,'aria-label':favorite},'★'):null,
        p.deleted||p.temporary?null:h('input',{type:'checkbox',value:p.id,'data-pick':'','aria-label':t('Select','Seleziona','选择')+' '+p.name})
      ]),
      h('h2',{title:p.name},p.name),
      p.tags?h('small',{class:'nk-card-tags'},p.tags.split(/[,，]/).map(s=>s.trim()).filter(Boolean).map(tag=>h('span',tag))):null,
      p.description?h('p',p.description):null,
      h('div',{class:p.deleted?'ws-row':'nk-card-actions'},actions),
      // The delegated toggle handler owns the asynchronous history body.
      p.deleted?null:h('details',{class:'ws-versions','data-project':p.id,key:'versions'},[
        h('summary',t('Save history','Cronologia salvataggi','保存历史')),h('div')
      ])
    ])
  }
  render(h(Fragment,null,items.length?items.map(card):[h('p',{role:'status'},t('No projects to show','Nessun progetto da mostrare','暂无符合条件的项目'))]),host)
}
export {tabs,cards,type Project,type Translate}
