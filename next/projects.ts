import {Fragment,h,render} from 'vue'

interface Project{
  id:string;name:string;workspaceId?:string;temporary?:boolean;folder?:string;updated:number;tags?:string;description?:string
  pinned?:boolean;star?:boolean;deleted?:boolean;deletedAt?:number;preview?:string[]
}
type Translate=(en:string,it:string,zh:string)=>string
const button=(key:string,label:string)=>h('button',{'data-do':key},label)

function tabs(host:HTMLElement,items:Project[],active:string,summary:string){
  const entries=items.length>1?items.map(p=>p.id===active
    ?h('strong',{key:p.id,'aria-current':'page',title:p.name},p.name)
    :h('span',{key:p.id},[button('open:'+p.id,p.name),button('untab:'+p.id,'×')]))
    :[h('small',{role:'status'},summary)]
  render(h(Fragment,null,entries),host)
}

function cards(host:HTMLElement,items:Project[],active:string,t:Translate,report:string,manual=false){
  const card=(p:Project,i:number)=>{
    const cmd=(key:string,label:string)=>button(key+':'+p.id,label)
    const preview=p.preview?.slice(0,6)
    const manage=h('details',{class:'ws-fold'},[
      h('summary',t('Manage','Gestisci','管理')),
      h('div',{class:'ws-row'},[
        cmd('tab',t('New tab','Nuova scheda','新标签页')),
        cmd('pin',p.pinned?t('Unpin','Rimuovi fissaggio','取消置顶'):t('Pin','Fissa','置顶')),
        cmd('details',t('Tags and description','Tag e descrizione','标签与描述')),
        cmd('star',p.star?'★':'☆'),cmd('rename',t('Rename','Rinomina','重命名')),
        cmd('folder',t('Folder','Cartella','文件夹')),
        !p.temporary?cmd('move',t('Move','Sposta','移动')):null,
        p.id!==active?cmd('single',t('Export','Esporta','导出')):null,
        p.id===active?cmd('snap',t('Name a version','Nomina versione','命名版本')):cmd('report',report),
        cmd('diagnose',t('Check compatibility','Verifica compatibilità','兼容性检查')),
        cmd('duplicate',t('Duplicate','Duplica','复制')),
        p.id===active?null:cmd('trash',t('Trash','Cestino','移入回收站'))
      ])
    ])
    const actions=p.deleted?[
      cmd('trash',t('Restore','Ripristina','恢复')),
      p.deletedAt?new Date(p.deletedAt).toLocaleDateString():'',
      p.deletedAt&&Date.now()-p.deletedAt>=30*86400000&&p.id!==active?
        cmd('purge',t('Delete forever','Elimina definitivamente','永久删除')):null
    ]:[cmd('open',t('Open','Apri','打开')),manage]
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
      h('div',{class:'ws-preview'},preview?.length?preview.map(n=>h('span',n)):[h('strong','ER')]),
      h('div',{class:'nk-card-meta'},[
        h('small',p.temporary?t('Not yet saved','Non ancora salvato','尚未保存'):(p.folder?p.folder+' · ':'')+new Date(p.updated).toLocaleDateString()),
        p.deleted||p.temporary?null:h('input',{type:'checkbox',value:p.id,'data-pick':'','aria-label':t('Select','Seleziona','选择')+' '+p.name})
      ]),
      h('h2',(p.pinned?'● ':'')+p.name),
      p.tags?h('small',p.tags):null,p.description?h('p',p.description):null,
      h('div',{class:'ws-row'},actions),
      // The delegated toggle handler owns the asynchronous history body.
      p.deleted?null:h('details',{class:'ws-versions','data-project':p.id,key:'versions'},[
        h('summary',t('Save history','Cronologia salvataggi','保存历史')),h('div')
      ])
    ])
  }
  render(h(Fragment,null,items.length?items.map(card):[h('p',{role:'status'},t('No projects to show','Nessun progetto da mostrare','暂无符合条件的项目'))]),host)
}
export {tabs,cards,type Project,type Translate}
