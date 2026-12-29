import {planDdl,type MergePolicy} from './ddl-merge'
import type {Table as ModelTable} from './tables'
import {createPanelStore,reactElement,classNames,nativeRef,mount as mountRoot} from './react-ui'
import {showDialog,closeDialog} from './dialog-motion'
import {primaryFields} from './reference-model'
import {parseDDL,same,type Table,type T,type UID,type UnsupportedStatement,type ImportDdlMode} from './ddl-parser'
import {runCompute} from './compute-worker-client'
export {parseDDL,type UnsupportedStatement,type ImportDdlMode}

export function importDDL(
 current:()=>ModelTable[],
 uid:UID,
 tr:T,
 signal:AbortSignal,
 commit:(tables:ModelTable[],mode:ImportDdlMode)=>boolean,
 beforeReview?:()=>()=>boolean
){
 const dialog=document.createElement('dialog')
 dialog.className='ws-dialog tr-import-dialog'
 const panelStore=createPanelStore()
 const text=panelStore.field(''),status=panelStore.field(''),err=panelStore.field('')
 const mode=panelStore.field<ImportDdlMode>('append')
 const parsedTables=panelStore.field<Table[]>([]),parsedWarnings=panelStore.field<string[]>([]),parsedUnsupported=panelStore.field<UnsupportedStatement[]>([]),parsedDirectives=panelStore.field<string[]>([])
 const decision=panelStore.field<MergePolicy|''>(''),conflict=panelStore.field(false)
 const items=panelStore.field<ReturnType<typeof planDdl>['conflicts']>([])
 const overrides=panelStore.field<Record<string,MergePolicy>>({})
 const reviewCount=panelStore.field(0)
 const selected=(policy:MergePolicy)=>items.value.every(item=>(overrides.value[item.id]??decision.value)===policy)
 const clearChoices=()=>{reviewCount.value=0;items.value=[];overrides.value={};decision.value='';conflict.value=false}
 let approved:(()=>boolean)|undefined
 let stamp='',pending:Table[]|undefined,revision=0
 let task:AbortController|undefined
 const reset=(s:string)=>{
  task?.abort()
  clearChoices();revision++;text.value=s;status.value='';err.value='';pending=undefined
  parsedTables.value=[];parsedWarnings.value=[];parsedUnsupported.value=[];parsedDirectives.value=[]
 }
 const preview=async()=>{
  task?.abort()
  const token=++revision
  task=new AbortController()
  pending=undefined
  clearChoices()
  try{
   approved=beforeReview?.()
   stamp=JSON.stringify(current())
   const existingForCheck=mode.value==='append'?current():[]
   const large=text.value.length>=65536
   if(large)status.value=tr('Parsing…','Analisi…','正在解析…')
   const parsed=large?await runCompute<ReturnType<typeof parseDDL>>('parse-ddl',{
     sql:text.value,existing:existingForCheck.map(t=>({name:t.name})),idPrefix:uid('ddl'),lang:tr('en','it','zh')
   },{signal:task.signal,noCache:true}):parseDDL(text.value,existingForCheck,uid,tr)
   if(token!==revision||signal.aborted)return
   const {tables,warnings,unsupported,directives}=parsed
   pending=tables
   err.value=''
   parsedTables.value=tables
   parsedWarnings.value=warnings
   parsedUnsupported.value=unsupported
   parsedDirectives.value=directives
   const existingNames=new Set(current().map(t=>t.name.toUpperCase()).filter(Boolean))
   const summaryHeader:string[]=[]
   if(mode.value==='merge'){
    const updated=tables.filter(t=>existingNames.has(t.name.toUpperCase())).length
    const added=tables.length-updated
    summaryHeader.push(tr(
     `Merge preview: ${updated} existing table(s) merged, ${added} new table(s) added.`,
     `Anteprima unione: ${updated} tabelle esistenti unite, ${added} nuove aggiunte.`,
     `合并预览：合并 ${updated} 张已有表，新增 ${added} 张表。`
    ))
   }else if(mode.value==='replace'&&existingNames.size){
    summaryHeader.push(tr(
     `Replace preview: ${existingNames.size} existing table(s) will be replaced by ${tables.length} imported table(s).`,
     `Anteprima sostituzione: ${existingNames.size} tabelle esistenti saranno sostituite da ${tables.length} importate.`,
     `替换预览：现有 ${existingNames.size} 张表将被导入的 ${tables.length} 张表完整替换。`
    ))
   }
   const plan=planDdl(current(),tables,mode.value,tr)
   items.value=plan.conflicts
   conflict.value=plan.conflict
   if(plan.conflict)summaryHeader.push('! '+tr('Conflicting definitions. Review before merging.','Definizioni in conflitto. Verifica prima di unire.','定义存在冲突，请核对后选择合并方式。'))
   if(mode.value==='replace')summaryHeader.push('! '+tr('Unlisted objects will be removed','Gli oggetti non elencati saranno rimossi','未列出的对象将被移除'))
   summaryHeader.push(...plan.lines,...plan.errors)
   status.value=[
    ...summaryHeader,
    ...tables.map(t=>{
     const cols=t.attrs.map(a=>
      a.name+(a._type?' '+a._type:'')+(a.pk?' PK':'')+(a._auto?' AI':'')+(a._generated?' GEN':'')+(a._default?' DEFAULT '+a._default:'')+(a._fk?' → '+a._fk.table+'.'+a._fk.column+(a._fk.onDelete?' ON DELETE '+a._fk.onDelete:''):'')
     ).join(', ')
     const extra:string[]=[]
     const pk=primaryFields(t.attrs)
     if(pk.length>1)extra.push('PRIMARY KEY ('+pk.map(a=>a.name).join(', ')+')')
     if(t._comment)extra.push('/* '+t._comment+' */')
     if(t.foreignKeys?.length)extra.push(t.foreignKeys.map(fk=>`FK(${fk.columns.join(',')})→${fk.refTable}(${fk.refColumns.join(',')})`).join('; '))
     if(t._indexes.length)extra.push(`${t._indexes.length} idx`)
     if(t._checks.length)extra.push(`${t._checks.length} check`)
     return t.name+' ('+cols+')'+(extra.length?' · '+extra.join(' · '):'')
    }),
    ...(warnings.length?[tr('Review manually · preserved as source only where unsupported','Verificare · le clausole non supportate sono conservate solo come sorgente','请手动复核 · 未支持语句仅保留原文及行列号，不会执行'),...warnings]:[])
   ].join('\n')
  }catch(e){
   if(token!==revision||signal.aborted)return
   pending=undefined;parsedTables.value=[];parsedWarnings.value=[];parsedUnsupported.value=[];parsedDirectives.value=[]
   err.value=(e as Error).message
   status.value=err.value
  }
 }
 const setMode=(nextMode:ImportDdlMode)=>{
  if(mode.value===nextMode)return
  task?.abort();revision++
  mode.value=nextMode
  if(text.value.trim()&&(pending||err.value))preview()
  else{pending=undefined;status.value='';err.value=''}
 }
 const modeOption=(value:ImportDdlMode,label:string,hint:string)=>reactElement('label',{className:classNames(['tr-import-mode',mode.value===value?'is-active':''])},[
  reactElement('input',{
   type:'radio',
   name:'tr-ddl-import-mode',ref:nativeRef({
   value,
   checked:mode.value===value,events:{
   onChange:()=>setMode(value)}})
  }),
  reactElement('span',{className:'tr-import-mode-body'},[reactElement('b',null,label),reactElement('small',null,hint)])
 ])
 const submitLabel=()=>mode.value==='merge'
  ?tr('Merge tables','Unisci tabelle','合并表')
  :mode.value==='replace'
   ?tr('Replace all','Sostituisci tutto','全部替换')
   :tr('Add tables','Aggiungi tabelle','追加表')
 const app=panelStore.view(()=>reactElement('div',{className:'tr-import-content'},[
  reactElement('h2',null,tr('Import SQL DDL (Static Reverse Modeling)','Importa DDL SQL (Analisi statica)','导入 SQL DDL（静态逆向建模）')),
  reactElement('p',{ref:nativeRef({cssText:'margin:0;font-size:13px;opacity:.8'})},tr(
   'Parsed statically only — SQL is never executed. Supports all 6 dialects (CREATE TABLE, ALTER TABLE ADD, composite & overlapping FKs, CREATE INDEX, GENERATED, CHECK, comments).',
   'Analisi esclusivamente statica: l’SQL non viene mai eseguito. Supporta tutti e 6 i dialetti (CREATE TABLE, ALTER TABLE ADD, FK composte/sovrapposte, CREATE INDEX, GENERATED, CHECK, commenti).',
   '仅静态解析预览，绝不执行 SQL。支持 6 种方言的常用语法（CREATE TABLE、ALTER TABLE ADD、复合/重叠外键、CREATE INDEX、GENERATED、CHECK 与注释）。'
  )),
  reactElement('fieldset',{className:'tr-import-modes'},[
   reactElement('legend',null,tr('Import mode','Modalità di importazione','导入模式')),
   modeOption('append',tr('Append new','Aggiungi nuove','追加新表'),tr('Keep existing tables; reject duplicate names','Mantieni esistenti; blocca duplicati','保留现有表，重名时报错')),
   modeOption('merge',tr('Merge by table name','Unisci per nome tabella','按表名合并'),tr('Update matching tables and add new ones','Aggiorna tabelle corrispondenti e aggiungi nuove','同名表合并列与约束，新表直接追加')),
   modeOption('replace',tr('Replace all','Sostituisci tutto','全部替换'),tr('Replace entire schema with imported DDL','Sostituisci intero schema con DDL importato','用导入的 DDL 完整替换当前模式'))
  ]),
  reactElement('input',{type:'file',accept:'.sql,.txt',ref:nativeRef({events:{onChange:async(e:Event)=>{
   const file=(e.target as HTMLInputElement).files?.[0]
   if(!file)return
   reset('')
   const id=revision
   if(file.size>120000){err.value='120 KB';status.value='120 KB';return}
   try{const source=await file.text();if(id===revision)reset(source)}
   catch{if(id===revision){err.value=tr('Read failed','Lettura fallita','读取失败');status.value=err.value}}
  }}})}),
  reactElement('textarea',{rows:8,placeholder:'CREATE TABLE "Users" (id INT PRIMARY KEY, email VARCHAR(255) UNIQUE);',ref:nativeRef({value:text.value,events:{onInput:(e:Event)=>reset((e.target as HTMLTextAreaElement).value)}})}),
  parsedDirectives.value.length?reactElement('div',{ref:nativeRef({cssText:'border:1px solid var(--border);border-radius:10px;padding:8px 10px;font-size:12px;display:grid;gap:4px'})},[
   reactElement('b',null,tr('Recognized directives','Direttive riconosciute','已识别指令')),
   ...parsedDirectives.value.map(d=>reactElement('div',{ref:nativeRef({cssText:'font-family:monospace;white-space:pre-wrap;overflow-wrap:anywhere'})},d))
  ]):null,
  parsedUnsupported.value.length?reactElement('div',{ref:nativeRef({cssText:'border:1px solid color-mix(in srgb,var(--accent) 45%,transparent);border-radius:10px;padding:8px 10px;font-size:12px;display:grid;gap:4px'})},[
   reactElement('b',null,tr('Preserved unsupported statements','Istruzioni non supportate conservate','已保留未支持语句（附行列号）')),
   ...parsedUnsupported.value.map(u=>reactElement('div',{ref:nativeRef({cssText:'font-family:monospace;white-space:pre-wrap;overflow-wrap:anywhere'})},`L${u.line}:${u.col} · ${u.sql}`))
  ]):null,
  conflict.value?reactElement('fieldset',{className:'tr-import-modes tr-import-policy'},[
   reactElement('legend',null,tr('Existing definitions','Definizioni esistenti','已有定义')),
   ...(['keep','incoming'] as const).map(v=>reactElement('label',{className:classNames(['tr-import-mode',selected(v)?'is-active':''])},[
    reactElement('input',{type:'radio',name:'ddl-policy',ref:nativeRef({value:v,checked:selected(v),events:{onChange:()=>{decision.value=v;overrides.value={}}}})}),
    v==='keep'?tr('Keep existing','Mantieni esistenti','保留已有定义'):tr('Use imported','Usa importate','采用导入定义')
   ]))
  ]):null,
  items.value.length>1?reactElement('details',{className:'tr-merge-items',key:revision,ref:nativeRef({events:{onToggle:(event:Event)=>{
   reviewCount.value=(event.currentTarget as HTMLDetailsElement).open?40:0
  }}})},[
   reactElement('summary',null,tr('Review individually','Verifica singolarmente','逐项选择')+' · '+items.value.length),
   ...items.value.slice(0,reviewCount.value).map(item=>reactElement('label',{key:item.id},[
    reactElement('span',null,[reactElement('strong',null,item.label),reactElement('small',null,item.from+' → '+item.to)]),
    reactElement('select',{'aria-label':item.label,'data-merge-choice':'',ref:nativeRef({value:overrides.value[item.id]||decision.value,events:{
     onChange:(e:Event)=>{
      const value=(e.target as HTMLSelectElement).value
      if(value==='incoming'||value==='keep')overrides.value={...overrides.value,[item.id]:value}
     }}})},[
     reactElement('option',{value:'',disabled:true},tr('Choose','Scegli','请选择')),
     reactElement('option',{value:'keep'},tr('Keep existing','Mantieni esistenti','保留已有定义')),
     reactElement('option',{value:'incoming'},tr('Use imported','Usa importate','采用导入定义'))
    ])
   ])),
   reviewCount.value&&items.value.length>reviewCount.value?reactElement('button',{type:'button',className:'btn btn--sm',
    onClick:()=>{reviewCount.value+=40}},tr('Show more','Mostra altro','显示更多')):null
  ]):null,
  reactElement('div',{role:'status',className:classNames(['tr-import-review',{'is-error':err.value}]),tabIndex:status.value?0:undefined},status.value),
  reactElement('div',{className:'ws-row',ref:nativeRef({cssText:'justify-content:flex-end'})},[
   reactElement('button',{type:'button',className:'btn',onClick:()=>closeDialog(dialog)},tr('Cancel','Annulla','取消')),
   reactElement('button',{type:'button',className:'btn',ref:nativeRef({events:{onClick:preview}})},tr('Preview','Anteprima','预览')),
   reactElement('button',{type:'button',className:classNames(['btn',mode.value==='replace'?'btn--danger':'btn--primary']),disabled:!pending||(!decision.value&&items.value.some(i=>!overrides.value[i.id])),onClick:()=>{
    if(!pending||signal.aborted||!dialog.open)return
    if(mode.value==='append'&&pending.some(t=>current().some(u=>same(u.name,t.name)))){preview();return}
    if(stamp!==JSON.stringify(current())){preview();status.value=tr('Schema changed. Review again.','Schema modificato. Ricontrolla.','模式已变化，请重新核对。')+'\n'+status.value;return}
    try{
      const plan=planDdl(current(),pending,mode.value,tr,decision.value||'incoming',overrides.value)
      if(plan.errors.length)throw Error(plan.errors.join('\n'))
      if(approved&&!approved()){void preview();return}
      if(commit(plan.tables,mode.value)){pending=undefined;closeDialog(dialog)}
    }catch(error){err.value=status.value=(error as Error).message}
   }},submitLabel())
  ])
 ]))
 const destroy=()=>{task?.abort();revision++;signal.removeEventListener('abort',destroy);mountRoot(null,dialog);dialog.remove()}
 dialog.onclose=destroy;signal.addEventListener('abort',destroy,{once:true})
 document.body.append(dialog);mountRoot(reactElement(app,null),dialog);showDialog(dialog)
}
