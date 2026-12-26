import {confirmRemoval} from './removal'
import {navigationChord} from './command-palette'
import {defineComponent,h,ref} from 'vue'

import type {Translate} from './projects'
export type EditorId='er'|'translater'|'noer'|'ra'
export type Bindings=Record<string,string>
export type EditorKeyHandlers=Record<string,()=>void>
declare const WS:{
  t:Translate,json<T>(key:string,fallback:T):T,set(key:string,value:unknown):void,
  modules:Record<string,()=>string>,syncSnapshot():Promise<{name:string}>,saveAll():Promise<boolean>
}
const editors:Record<EditorId,string>={er:'designER',translater:'translatER',noer:'noER',ra:'designQT'}
declare const DDB:{room:{guest:boolean,active:boolean,saveTogether():Promise<void>},ui:{toast(s:string,k?:string):void},io:{download(n:string,s:string,m:string):void}}
declare const __EXAM__:boolean
const shared=['save-as','delete','left','right','present','zoom-selection','save','open','undo','redo','layout','zoom-in','zoom-out','zoom-fit','export-json','import-json','search','rename','duplicate']
const actions:Record<EditorId,string[]>={
  er:[...shared,...Array.from({length:9},(_,i)=>'bookmark-'+(i+1)),'previous-view','copy','paste','lock','select-all','comments','add-child','add-entity','add-rel','add-attr-sel','export-png','export-svg'],
  noer:[...shared,'add-field','add-child','add-col','ref-mode'],
  ra:[...shared,...(typeof __EXAM__!=='undefined'&&__EXAM__?[]:['gen'])],
  translater:['save','save-as','present','open','undo','redo','delete','search','rename','duplicate','zoom-fit','zoom-selection','add-table','copy','download','download-md','import']
}
function labels(t:Translate):Bindings{
  return {
    'save-as':t('Save a project copy (.nkdb)','Salva copia progetto (.nkdb)','项目另存为 .nkdb'),
    'add-child':t('Add subattribute','Aggiungi sottoattributo','添加子属性'),
    'add-field':t('Add field','Aggiungi campo','添加字段'),
    ...Object.fromEntries(Array.from({length:9},(_,i)=>['bookmark-'+(i+1),t('Saved view','Vista salvata','收藏视角')+' '+(i+1)])),
    'previous-view':t('Previous view','Vista precedente','上个视角'),
    'zoom-selection':t('Locate selection','Trova selezione','定位选中对象'),
    'select-all':t('Select all','Seleziona tutto','全选'),
    delete:t('Delete selection','Elimina selezione','删除选中对象'),
    rename:t('Rename selection','Rinomina selezione','重命名选中对象'),
    duplicate:t('Duplicate selection','Duplica selezione','复制选中对象'),
    cancel:t('Cancel / clear selection','Annulla / deseleziona','取消或清除选中'),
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
const navigation=()=>({...(typeof WS!=='undefined'?WS.modules:{}),...Object.fromEntries(Object.entries(editors).map(([k,v])=>[k,()=>v]))})
function allowed(id:string){
  const [scope,action,...extra]=id.split(':')
  return !extra.length&&(action===undefined?Object.hasOwn(navigation(),id):
    Object.hasOwn(actions,scope)&&actions[scope as EditorId].includes(action))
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
  if(typeof WS==='undefined')return {} as Bindings
  try{return decode(WS.json('shortcuts',{}),false)}catch{return {} as Bindings}
}

// KeepAlive detaches inactive tools. Scope callbacks to their host, never to the last tool mounted.
const bound=new WeakMap<HTMLElement,EditorKeyHandlers>()
export function bindBoardKeys(root:HTMLElement,handlers:EditorKeyHandlers){
  bound.set(root,{...bound.get(root),...handlers})
}

const standard:Bindings={
  'mod+s':'save',
  'mod+z':'undo',
  'mod+y':'redo',
  'mod+shift+z':'redo',
  'mod+f':'search',
  'mod+d':'duplicate',
  f2:'rename',
  delete:'delete',
  backspace:'delete',
  'shift+1':'zoom-fit',
  'shift+2':'zoom-selection',
  escape:'cancel'
}
export const editorDefaults:Record<EditorId,Bindings>={
  er:{...standard,'mod+c':'copy','mod+v':'paste','mod+l':'lock','shift+v':'previous-view'},
  translater:{...standard},
  noer:{...standard,l:'ref-mode'},
  ra:{...standard,l:'layout'}
}
const defaults:Record<string,Bindings>=editorDefaults

function display(key:string){
  if(key==='f2')return 'F2'
  if(key==='escape')return 'Esc'
  if(key==='delete')return 'Delete'
  if(key==='backspace')return 'Backspace'
  return key.replace('mod+','Ctrl/⌘ + ').replace('shift+','Shift + ').replace(/\b[a-z]\b/g,x=>x.toUpperCase())
}

const SHIFTED_DIGITS:Record<string,string>={'!':'1','@':'2','#':'3','$':'4','%':'5','^':'6','&':'7','*':'8','(':'9',')':'0'}

export function keyCode(e:Pick<KeyboardEvent,'code'|'key'|'shiftKey'>){
  const code=(e.code||'').match(/^(?:Key([A-Z])|Digit([0-9])|(F[1-9]|F1[0-2]))$/)
  if(code)return (code[1]||code[2]||code[3]).toLowerCase()
  const raw=String(e.key||'')
  if(e.shiftKey&&Object.hasOwn(SHIFTED_DIGITS,raw))return SHIFTED_DIGITS[raw]
  return raw.toLowerCase()
}

export function isImeEvent(e:Pick<KeyboardEvent,'isComposing'|'keyCode'|'key'>&{getModifierState?:(key:string)=>boolean}){
  return Boolean(
    e.isComposing||
    e.keyCode===229||
    e.key==='Process'||
    (typeof e.getModifierState==='function'&&e.getModifierState('AltGraph'))
  )
}

const EDITABLE_SELECTOR='input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox]'

export function isEditableTarget(target:EventTarget|null|undefined):boolean{
  if(!target||typeof target!=='object')return false
  const el=target as {tagName?:string,isContentEditable?:boolean,closest?:(sel:string)=>unknown,getAttribute?:(name:string)=>string|null}
  if(typeof el.closest==='function'){
    if(el.closest(EDITABLE_SELECTOR))return true
  }
  const tag=typeof el.tagName==='string'?el.tagName.toUpperCase():''
  if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT')return true
  if(el.isContentEditable)return true
  if(typeof el.getAttribute==='function'){
    const ce=el.getAttribute('contenteditable')
    if(ce!==null&&ce!=='false')return true
    if(el.getAttribute('role')==='textbox')return true
  }
  return false
}

export type ShortcutResolution=
  |{kind:'action',action:string,chord:string}
  |{kind:'blocked-builtin',action:string,chord:string}
  |{kind:'route',route:string,chord:string}
  |null

export function resolveEditorAction(
  tool:EditorId|string,
  e:Pick<KeyboardEvent,'defaultPrevented'|'isComposing'|'keyCode'|'key'|'code'|'ctrlKey'|'metaKey'|'shiftKey'|'altKey'|'target'>&{getModifierState?:(key:string)=>boolean},
  customMap:Bindings={}
):ShortcutResolution{
  if(e.defaultPrevented||isImeEvent(e)||isEditableTarget(e.target))return null
  const mod=Boolean(e.ctrlKey||e.metaKey)
  const key=keyCode(e)
  if(!key)return null
  const chord=(e.shiftKey?'shift+':'')+key
  if(e.altKey){
    if(!mod||!/^[a-z0-9]$/.test(key))return null
    const route=Object.keys(navigation()).find(k=>customMap[k]===chord)
    if(route)return {kind:'route',route,chord}
    const toolActions=actions[tool as EditorId]
    const action=toolActions?.find(a=>customMap[tool+':'+a]===chord)
    return action?{kind:'action',action,chord}:null
  }
  const full=(mod?'mod+':'')+chord
  const builtin=defaults[tool]?.[full]
  if(!builtin)return null
  if(customMap[tool+':'+builtin])return {kind:'blocked-builtin',action:builtin,chord:full}
  return {kind:'action',action:builtin,chord:full}
}

export function bindEditorKeys(
  root:HTMLElement,
  tool:EditorId,
  handlers:EditorKeyHandlers,
  signal?:AbortSignal
){
  bindBoardKeys(root,handlers)
  const doc=root.ownerDocument
  if(!doc||typeof doc.addEventListener!=='function')return ()=>{}
  const onKeyDown=(e:KeyboardEvent)=>{
    if(e.defaultPrevented||isImeEvent(e)||isEditableTarget(e.target))return
    if((root as {inert?:boolean}).inert||!root.isConnected)return
    if(typeof doc.querySelector==='function'&&doc.querySelector('dialog[open],#modalHost .modal-backdrop'))return
    const resolved=resolveEditorAction(tool,e,current())
    if(!resolved||resolved.kind!=='action')return
    const run=bound.get(root)?.[resolved.action]
    if(!run)return
    e.preventDefault()
    if(e.repeat&&resolved.action!=='undo'&&resolved.action!=='redo')return
    run()
  }
  doc.addEventListener('keydown',onKeyDown,{signal})
  return ()=>{doc.removeEventListener('keydown',onKeyDown)}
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

function focusEditorSearch(root:HTMLElement):boolean{
  const input=root.querySelector<HTMLInputElement>('input[type="search"]:not([hidden]):not([disabled]),[data-search] input:not([disabled])')
  if(!input||input.closest('[inert],[hidden]'))return false
  input.focus()
  input.select?.()
  return true
}

function execute(root:HTMLElement,tool:string,action:string):boolean{
  if(action==='present'){document.documentElement.classList.toggle('ws-focus');return true}
  if(action==='save-as'||action==='save'){void project(action);return true}
  const run=bound.get(root)?.[action]
  if(run){run();return true}
  if(action==='search'&&focusEditorSearch(root))return true
  const selector=action==='left'||action==='right'?'.side-toggle[data-side="'+action+'"]':
    'button['+(tool==='translater'?'data-tr':'data-act')+'="'+action+'"]'
  const target=root.querySelector<HTMLButtonElement>(selector)
  if(target&&!target.disabled&&!target.closest('[inert],[hidden]')){target.click();return true}
  return false
}

// Parity actions dispatched globally across editors that do not already intercept them locally.
const globalParityActions=new Set(['search','rename','duplicate','zoom-fit','zoom-selection'])

if(typeof window!=='undefined'){
  Object.assign(window,{nkBindEditorKeys:bindBoardKeys,nkBindSharedKeys:bindEditorKeys})
  // A one-character v1 entry still means Mod+Alt. Shift adds a second safe namespace.
  // Other modifiers, transient IME keys, browser navigation and text input stay native.
  window.addEventListener('keydown',e=>{
    if(e.defaultPrevented||isImeEvent(e)||
       !(e.target instanceof Element)||isEditableTarget(e.target)||e.target.closest('dialog'))return
    const tool=document.body.dataset.route||''
    const mod=e.ctrlKey||e.metaKey,key=keyCode(e)
    if(!mod)navigationChord(e,WS.t)
    if(e.defaultPrevented)return
    const chord=(e.shiftKey?'shift+':'')+key
    if(!e.altKey){
      const builtin=defaults[tool]?.[(mod?'mod+':'')+chord]
      if(!builtin||document.querySelector('dialog[open],#modalHost .modal-backdrop'))return
      if(current()[tool+':'+builtin]){
        e.preventDefault();e.stopImmediatePropagation()
        return
      }
      // Provide cross-editor parity for Shift+1 / Shift+2 / Ctrl+F / F2 / Ctrl+D without duplicating ER board-pointer handlers.
      const allowEr=tool==='er'&&(builtin==='rename'||builtin==='duplicate')
      const allowOther=tool!=='er'&&globalParityActions.has(builtin)
      if(allowEr||allowOther){
        const root=document.querySelector<HTMLElement>('#view .view-tool')
        if(root&&!root.closest('[inert]')&&execute(root,tool,builtin)){
          e.preventDefault();e.stopImmediatePropagation()
        }
      }
      return
    }
    if(!mod||!/^[a-z0-9]$/.test(key)||document.querySelector('dialog[open],#modalHost .modal-backdrop'))return
    const map=current()
    const route=Object.keys(navigation()).find(k=>map[k]===chord)
    const action=actions[tool as EditorId]?.find(a=>map[tool+':'+a]===chord)
    if(!route&&!action)return
    e.preventDefault()
    e.stopImmediatePropagation()
    if(e.repeat)return
    if(route){location.hash='#/tools/'+route;return}
    const root=document.querySelector<HTMLElement>('#view .view-tool')
    if(action&&root&&!root.closest('[inert]'))execute(root,tool,action)
  },true)
}

export const Keymap=defineComponent({
  setup(){
    const t=WS.t,search=ref(''),map=ref(current()),notice=ref(''),file=ref<HTMLInputElement>()
    const names=labels(t)
    const groups:[string,string,string[]][]=[
      ['',t('Navigation','Navigazione','页面导航'),Object.keys(navigation())],
      ...(Object.entries(editors) as [EditorId,string][]).map(([k,label]):[string,string,string[]]=>[k,label,actions[k]])]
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
      if(isImeEvent(e)||e.repeat)return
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
      if(value&&(!/^(?:shift\+)?[a-z0-9]$/.test(value)||conflict(map.value,id,value))){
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
