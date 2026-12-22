import {confirmRemoval} from './removal'
import {navigationChord} from './command-palette'
import {defineComponent,h,ref} from 'vue'

import type {Translate} from './projects'
type Bindings=Record<string,string>
declare const WS:{
  t:Translate,json<T>(key:string,fallback:T):T,set(key:string,value:unknown):void,
  modules:Record<string,()=>string>,syncSnapshot():Promise<{name:string}>,saveAll():Promise<boolean>
}
const editors={er:'designER',translater:'translatER',noer:'noER',ra:'designQT'}
declare const DDB:{room:{guest:boolean,active:boolean,saveTogether():Promise<void>},ui:{toast(s:string,k?:string):void},io:{download(n:string,s:string,m:string):void}}
declare const __EXAM__:boolean
const shared=['save-as','delete','left','right','present','zoom-selection','save','open','undo','redo','layout','zoom-in','zoom-out','zoom-fit','export-json','import-json']
const actions:Record<string,string[]>={
  er:[...shared,'previous-view','copy','paste','search','lock','select-all','comments','add-child','add-entity','add-rel','add-attr-sel','export-png','export-svg'],
  noer:[...shared,'add-field','add-child','add-col','ref-mode'],
  ra:[...shared,...(__EXAM__?[]:['gen'])],
  translater:['save','save-as','present','open','add-table','copy','download','download-md','import']
}
function labels(t:Translate):Bindings{
  return {
    'save-as':t('Save a project copy (.nkdb)','Salva copia progetto (.nkdb)','项目另存为 .nkdb'),
    'add-child':t('Add subattribute','Aggiungi sottoattributo','添加子属性'),
    'add-field':t('Add field','Aggiungi campo','添加字段'),
    'previous-view':t('Previous view','Vista precedente','上个视角'),
    'zoom-selection':t('Locate selection','Trova selezione','定位选中对象'),
    'select-all':t('Select all','Seleziona tutto','全选'),
    delete:t('Delete selection','Elimina selezione','删除选中对象'),
    lock:t('Lock / unlock','Blocca / sblocca','锁定或解锁'),
    paste:t('Paste','Incolla','粘贴'),search:t('Search','Cerca','搜索'),
    comments:t('Open comments','Apri commenti','打开评论'),
    present:t('Presentation','Presentazione','演示模式'),
    left:t('Toggle left sidebar','Pannello sinistro','显示隐藏左栏'),
    right:t('Toggle right sidebar','Pannello destro','显示隐藏右栏'),
    save:t('Save','Salva','保存'),open:t('Open','Apri','打开'),undo:t('Undo','Annulla','撤销'),
    redo:t('Redo','Ripeti','重做'),layout:t('Auto layout','Layout automatico','自动布局'),
    'zoom-in':t('Zoom in','Ingrandisci','放大'),'zoom-out':t('Zoom out','Riduci','缩小'),
    'zoom-fit':t('Fit diagram','Adatta alla vista','适应画布'),
    'add-entity':t('Add entity','Aggiungi entità','添加实体'),'add-rel':t('Add relationship','Aggiungi relazione','添加关系'),
    'add-attr-sel':t('Add attribute','Aggiungi attributo','添加属性'),
    'add-col':t('Add collection','Aggiungi collezione','添加集合'),'ref-mode':t('Reference','Riferimento','引用'),
    'add-table':t('Add table','Aggiungi tabella','添加表'),
    gen:t('Generate','Genera','生成'),copy:t('Copy','Copia','复制'),
    download:t('Download','Scarica','下载'),'download-md':'Markdown',
    import:t('Import JSON','Importa JSON','导入 JSON'),'import-json':t('Import JSON','Importa JSON','导入 JSON'),
    'export-json':t('Export JSON','Esporta JSON','导出 JSON'),'export-png':'PNG','export-svg':'SVG'
  }
}
const navigation=()=>({...WS.modules,...Object.fromEntries(Object.entries(editors).map(([k,v])=>[k,()=>v]))})
function allowed(id:string){
  const [scope,action,...extra]=id.split(':')
  return !extra.length&&(action===undefined?Object.hasOwn(navigation(),id):
    Object.hasOwn(actions,scope)&&actions[scope].includes(action))
}
function conflict(map:Bindings,id:string,value:string){
  return Object.entries(map).some(([k,v])=>id!==k&&v===value&&
    (!id.includes(':')||!k.includes(':')||id.split(':')[0]===k.split(':')[0]))
}
function decode(raw:unknown,strict:boolean){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('format')
  const map:Bindings={}
  for(const [id,value] of Object.entries(raw)){
    if(!value&&!strict)continue
    if(!allowed(id)||typeof value!=='string'||!/^(?:shift\+)?[a-z0-9]$/i.test(value)||conflict(map,id,value.toLowerCase())){
      if(strict)throw Error('shortcut')
      continue
    }
    map[id]=value.toLowerCase()
  }
  return map
}
function current(){
  try{return decode(WS.json('shortcuts',{}),false)}catch{return {} as Bindings}
}
// KeepAlive detaches inactive tools. Scope callbacks to their host, never to the last tool mounted.
const bound=new WeakMap<HTMLElement,Record<string,()=>void>>()
export function bindBoardKeys(root:HTMLElement,handlers:Record<string,()=>void>){
  bound.set(root,{...bound.get(root),...handlers})
}
Object.assign(window,{nkBindEditorKeys:bindBoardKeys})
const standard:Bindings={'mod+s':'save','mod+y':'redo','mod+shift+z':'redo','mod+z':'undo',delete:'delete',backspace:'delete'}
const defaults:Record<string,Bindings>={
  er:{...standard,'mod+c':'copy','mod+v':'paste','mod+l':'lock','mod+f':'search','shift+v':'previous-view','shift+1':'zoom-fit','shift+2':'zoom-selection'},
  noer:{...standard,l:'ref-mode'},ra:{...standard,l:'layout'},translater:{}
}
function display(key:string){
  return key.replace('mod+','Ctrl/⌘ + ').replace('shift+','Shift + ').replace(/\b[a-z]\b/g,x=>x.toUpperCase())
}
function keyCode(e:KeyboardEvent){
  const code=e.code.match(/^(?:Key([A-Z])|Digit([0-9]))$/)
  return (code?.[1]||code?.[2]||e.key).toLowerCase()
}
async function project(action:string){
  const t=WS.t
  try{
    if(action==='save'){
      await WS.saveAll()
      return
    }
    // A guest's draft store belongs to their private workspace, never to this room.
    if(DDB.room.guest){DDB.ui.toast(t('Only the host can save a project copy','Solo l’host può salvare una copia del progetto','仅房主可另存项目副本'));return}
    const snapshot=await WS.syncSnapshot()
    DDB.io.download(snapshot.name+'.nkdb',JSON.stringify(snapshot),'application/json')
  }catch{DDB.ui.toast(t('Save failed','Salvataggio non riuscito','保存失败'),'err')}
}
function execute(root:HTMLElement,tool:string,action:string){
  if(action==='present'){document.documentElement.classList.toggle('ws-focus');return}
  if(action==='save-as'||action==='save'){void project(action);return}
  const run=bound.get(root)?.[action]
  if(run){run();return}
  const selector=action==='left'||action==='right'?'.side-toggle[data-side="'+action+'"]':
    'button['+(tool==='translater'?'data-tr':'data-act')+'="'+action+'"]'
  const target=root.querySelector<HTMLButtonElement>(selector)
  if(target&&!target.disabled&&!target.closest('[inert],[hidden]'))target.click()
}
// A one-character v1 entry still means Mod+Alt. Shift adds a second safe namespace.
// Other modifiers, transient IME keys, browser navigation and text input stay native.
window.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.keyCode===229||e.getModifierState('AltGraph')||
     !(e.target instanceof Element)||e.target.closest('input,textarea,select,[contenteditable]:not([contenteditable=false]),dialog,[role=textbox]'))return
  const tool=document.body.dataset.route||''
  const mod=e.ctrlKey||e.metaKey,key=keyCode(e)
  if(!mod)navigationChord(e,WS.t)
  if(e.defaultPrevented)return
  const chord=(e.shiftKey?'shift+':'')+key
  if(!e.altKey){
    const builtin=defaults[tool]?.[(mod?'mod+':'')+chord]
    if(builtin&&current()[tool+':'+builtin]&&!document.querySelector('dialog[open],#modalHost .modal-backdrop')){
      e.preventDefault();e.stopImmediatePropagation()
    }
    return
  }
  if(!mod||!/^[a-z0-9]$/.test(key)||document.querySelector('dialog[open],#modalHost .modal-backdrop'))return
  const map=current()
  const route=Object.keys(navigation()).find(k=>map[k]===chord)
  const action=actions[tool]?.find(a=>map[tool+':'+a]===chord)
  if(!route&&!action)return
  e.preventDefault()
  e.stopImmediatePropagation()
  if(e.repeat)return
  if(route){location.hash='#/tools/'+route;return}
  const root=document.querySelector<HTMLElement>('#view .view-tool')
  if(action&&root&&!root.closest('[inert]'))execute(root,tool,action)
},true)
export const Keymap=defineComponent({
  setup(){
    const t=WS.t,search=ref(''),map=ref(current()),notice=ref(''),file=ref<HTMLInputElement>()
    const names=labels(t)
    const groups:[string,string,string[]][]=[
      ['',t('Navigation','Navigazione','页面导航'),Object.keys(navigation())],
      ...Object.entries(editors).map(([k,label]):[string,string,string[]]=>[k,label,actions[k]])]
    const bad=t('Invalid or conflicting shortcut','Scorciatoia non valida o in conflitto','按键无效或存在冲突')
    function save(next:Bindings){
      try{
        WS.set('shortcuts',next)
        const stored=current()
        if(JSON.stringify(stored)!==JSON.stringify(next))throw Error('storage')
        map.value=stored
        notice.value=t('Saved','Salvato','已保存')
      }catch{notice.value=t('Could not save','Salvataggio non riuscito','保存失败')}
    }
    function record(id:string,e:KeyboardEvent){
      if(e.isComposing||e.keyCode===229||e.getModifierState('AltGraph')||e.repeat)return
      const input=e.target as HTMLInputElement
      const key=keyCode(e)
      if(key==='delete'||key==='backspace'){e.preventDefault();input.value='';update(id,e);return}
      if(!/^[a-z0-9]$/.test(key))return
      if(e.altKey!==!!(e.ctrlKey||e.metaKey)){notice.value=bad;return}
      e.preventDefault()
      input.value=(e.shiftKey?'shift+':'')+key
      update(id,e)
    }
    function update(id:string,event:Event){
      const el=event.target as HTMLInputElement
      const value=el.value.toLowerCase()
      if(value&&(!/^(?:shift\\+)?[a-z0-9]$/.test(value)||conflict(map.value,id,value))){
        notice.value=bad
        el.value=map.value[id]||''
        return
      }
      const next={...map.value}
      if(value)next[id]=value
      else delete next[id]
      save(next)
      el.value=map.value[id]||''
    }
    async function read(){
      const input=file.value,selected=input?.files?.[0]
      if(!input||!selected)return
      try{
        if(selected.size>16384)throw Error('size')
        const raw=JSON.parse(await selected.text())
        if(raw.format!=='nkdb-shortcuts/1')throw Error('format')
        save(decode(raw.bindings,true))
      }catch{notice.value=bad}
      finally{input.value=''}
    }
    function download(){
      const link=document.createElement('a')
      link.href=URL.createObjectURL(new Blob([JSON.stringify({format:'nkdb-shortcuts/1',bindings:map.value},null,2)],{type:'application/json'}))
      link.download='NKDB-shortcuts.json'
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),1000)
    }
    const searchLabel=t('Search commands','Cerca comandi','搜索命令')
    return ()=>h('section',{class:'nk-keymap'},[
      h('p',t('Enter a letter or digit, optionally with Shift. Use Ctrl + Alt or ⌘ + Option with it. Clear to restore the default.',
        'Inserisci una lettera o cifra, anche con Maiusc. Usala con Ctrl + Alt o ⌘ + Opzione. Cancella per ripristinare.',
        '输入字母或数字，可加 Shift。使用时搭配 Ctrl + Alt 或 ⌘ + Option。清空可恢复默认键位。')),
      h('input',{type:'search',placeholder:searchLabel,'aria-label':searchLabel,onInput:(e:Event)=>search.value=(e.target as HTMLInputElement).value.toLowerCase()}),
      h('div',{class:'ws-row'},[
        h('button',{class:'btn',onClick:()=>file.value?.click()},t('Import','Importa','导入')),
        h('button',{class:'btn',onClick:download},t('Export','Esporta','导出')),
        h('button',{class:'btn',onClick:async()=>{if(await confirmRemoval(t,t('Clear all custom shortcuts?','Rimuovere tutte le scorciatoie personalizzate?','清除全部自定义快捷键？'),{label:t('Reset','Ripristina','恢复默认')}))save({})}},t('Reset','Ripristina','恢复默认')),
        h('input',{hidden:true,ref:file,type:'file',accept:'.json',onChange:read})
      ]),
      h('small',{role:'status'},notice.value),
      ...groups.map(([scope,title,items])=>{
        const rows=items.flatMap(action=>{
          const id=scope?scope+':'+action:action
          const label=scope?names[action]:navigation()[action]()
          const key=Object.entries(defaults[scope]||{}).filter(([,v])=>v===action).map(([k])=>display(k)).join(' / ')
          if(!(title+' '+label+' '+(map.value[id]||key)).toLowerCase().includes(search.value))return []
          return [h('label',{class:'ws-row',key:id},[label,h('small',{style:{marginInlineStart:'auto'}},map.value[id]?'Ctrl + Alt / ⌘ + ⌥':key),h('input',{style:{width:'7em'},maxlength:7,
            onKeydown:(e:KeyboardEvent)=>record(id,e),onFocus:(e:Event)=>(e.target as HTMLInputElement).select(),
            'data-shortcut':id,'aria-label':title+' '+label,value:map.value[id]||'',onInput:(e:Event)=>update(id,e)})])]
        })
        return rows.length?h('details',{key:title,open:!!search.value||!scope},[h('summary',title),...rows]):null
      })
    ])
  }
})
