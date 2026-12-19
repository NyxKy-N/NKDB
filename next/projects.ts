import {Fragment,h,render} from 'vue'

interface Project{
  id:string;name:string;folder?:string;updated:number;tags?:string;description?:string
  pinned?:boolean;star?:boolean;deleted?:boolean;deletedAt?:number;preview?:string[]
}
type Translate=(en:string,it:string,zh:string)=>string
const button=(key:string,label:string)=>h('button',{'data-do':key},label)

function tabs(host:HTMLElement,items:Project[],active:string){
  render(h(Fragment,null,items.map(p=>h('span',{key:p.id,class:p.id===active?'ws-tab-active':''},[
    button('open:'+p.id,p.name),p.id===active?null:button('untab:'+p.id,'×')
  ]))),host)
}

function cards(host:HTMLElement,items:Project[],active:string,t:Translate,report:string){
  const card=(p:Project)=>{
    const cmd=(key:string,label:string)=>button(key+':'+p.id,label)
    const preview=p.preview?.slice(0,6)
    const manage=h('details',{class:'ws-fold'},[
      h('summary',t('Manage','Gestisci','管理')),
      h('div',{class:'ws-row'},[
        cmd('tab',t('New tab','Nuova scheda','新标签页')),
        cmd('pin',p.pinned?t('Unpin','Rimuovi fissaggio','取消置顶'):t('Pin','Fissa','置顶')),
        cmd('details',t('Tags and description','Tag e descrizione','标签与描述')),
        cmd('star',p.star?'★':'☆'),cmd('rename',t('Edit','Modifica','编辑')),
        cmd('duplicate',t('Duplicate','Duplica','复制')),
        p.id===active?null:cmd('trash',t('Trash','Cestino','移入回收站'))
      ])
    ])
    const actions=p.deleted?[
      cmd('trash',t('Restore','Ripristina','恢复')),
      p.deletedAt?new Date(p.deletedAt).toLocaleDateString():'',
      p.deletedAt&&Date.now()-p.deletedAt>=30*86400000&&p.id!==active?
        cmd('purge',t('Delete forever','Elimina definitivamente','永久删除')):null
    ]:[cmd('open',t('Open','Apri','打开')),cmd('report',report),manage]
    return h('article',{key:p.id,class:p.id===active?'ws-active':''},[
      h('div',{class:'ws-preview'},preview?.length?preview.map(n=>h('span',n)):[h('strong','ER')]),
      h('small',(p.folder||'/')+' · '+new Date(p.updated).toLocaleDateString()),
      h('h2',(p.pinned?'● ':'')+p.name),
      p.tags?h('small',p.tags):null,p.description?h('p',p.description):null,
      h('div',{class:'ws-row'},actions),
      // The delegated toggle handler owns the asynchronous history body.
      p.deleted?null:h('details',{class:'ws-versions','data-project':p.id,key:Symbol()},[
        h('summary',t('Save history','Cronologia salvataggi','保存历史')),h('div')
      ])
    ])
  }
  render(h(Fragment,null,items.length?items.map(card):[h('p','—')]),host)
}
Object.assign(window,{nkProjects:{tabs,cards}})
