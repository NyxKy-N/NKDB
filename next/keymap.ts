import {defineComponent,h,ref} from 'vue'
import type {Translate} from './projects'
type Bindings=Record<string,string>
declare const WS:{
  t:Translate,json<T>(key:string,fallback:T):T,set(key:string,value:unknown):void,
  modules:Record<string,()=>string>
}
const editors={er:'designER',translater:'translatER',noer:'noER',ra:'designQT'}
const shared=['save','open','undo','redo','layout','zoom-in','zoom-out','zoom-fit','export-json','import-json']
const actions:Record<string,string[]>={
  er:[...shared,'add-entity','add-rel','add-attr-sel','export-png','export-svg'],
  noer:[...shared,'add-col','ref-mode'],
  ra:[...shared,'gen'],
  translater:['open','add-table','copy','download','download-md','import']
}
function labels(t:Translate):Bindings{
  return {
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
function allowed(id:string){
  const [scope,action,...extra]=id.split(':')
  return !extra.length&&(action===undefined?Object.hasOwn(WS.modules,id):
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
    if(!allowed(id)||typeof value!=='string'||!/^[a-z0-9]$/i.test(value)||conflict(map,id,value.toLowerCase())){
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
// Keep built-in editor shortcuts intact. User bindings are additional chords.
window.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.repeat||!(e.ctrlKey||e.metaKey)||!e.altKey||e.shiftKey||
     e.getModifierState('AltGraph')||!(e.target instanceof Element)||
     e.target.closest('input,textarea,select,[contenteditable=true],dialog')||
     document.querySelector('dialog[open],#modalHost .modal-backdrop'))return
  const tool=document.body.dataset.route||''
  if(!Object.hasOwn(actions,tool))return
  const code=e.code.match(/^(?:Key([A-Z])|Digit([0-9]))$/)
  const key=(code?.[1]||code?.[2]||e.key).toLowerCase()
  const map=current()
  const action=actions[tool].find(a=>map[tool+':'+a]===key)
  if(!action)return
  const target=document.querySelector<HTMLButtonElement>('#view button['+(tool==='translater'?'data-tr':'data-act')+'="'+action+'"]')
  if(!target||target.disabled||target.closest('[inert],[hidden]'))return
  e.preventDefault()
  e.stopImmediatePropagation()
  target.click()
},true)
export const Keymap=defineComponent({
  setup(){
    const t=WS.t,search=ref(''),map=ref(current()),notice=ref(''),file=ref<HTMLInputElement>()
    const names=labels(t)
    const groups:[string,string,string[]][]=[
      ['',t('Navigation','Navigazione','页面导航'),Object.keys(WS.modules)],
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
    function update(id:string,event:Event){
      const el=event.target as HTMLInputElement
      const value=el.value.toLowerCase()
      if(value&&(!/^[a-z0-9]$/.test(value)||conflict(map.value,id,value))){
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
      h('p',t('Add Ctrl + Alt or ⌘ + Option and a letter or digit. Clear a field to remove the extra binding.',
        'Usa Ctrl + Alt o ⌘ + Opzione e una lettera o cifra. Cancella il campo per rimuovere la scorciatoia aggiuntiva.',
        '按 Ctrl + Alt 或 ⌘ + Option 加一个字母或数字。清空输入框可移除附加快捷键。')),
      h('input',{type:'search',placeholder:searchLabel,'aria-label':searchLabel,onInput:(e:Event)=>search.value=(e.target as HTMLInputElement).value.toLowerCase()}),
      h('div',{class:'ws-row'},[
        h('button',{class:'btn',onClick:()=>file.value?.click()},t('Import','Importa','导入')),
        h('button',{class:'btn',onClick:download},t('Export','Esporta','导出')),
        h('button',{class:'btn',onClick:()=>{if(confirm(t('Clear all custom shortcuts?','Rimuovere tutte le scorciatoie personalizzate?','清除全部自定义快捷键？')))save({})}},t('Reset','Ripristina','恢复默认')),
        h('input',{hidden:true,ref:file,type:'file',accept:'.json',onChange:read})
      ]),
      h('small',{role:'status'},notice.value),
      ...groups.map(([scope,title,items])=>{
        const rows=items.flatMap(action=>{
          const id=scope?scope+':'+action:action
          const label=scope?names[action]:WS.modules[action]()
          if(!(title+' '+label+' '+(map.value[id]||'')).toLowerCase().includes(search.value))return []
          return [h('label',{class:'ws-row',key:id},[label,h('input',{style:{width:'4em',marginInlineStart:'auto'},maxlength:1,
            'data-shortcut':id,'aria-label':title+' '+label,value:map.value[id]||'',onInput:(e:Event)=>update(id,e)})])]
        })
        return rows.length?h('details',{key:title,open:!!search.value||!scope},[h('summary',title),...rows]):null
      })
    ])
  }
})
