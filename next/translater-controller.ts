import {importDDL,type ImportDdlMode} from './tr-import'
import {CODEGEN_TARGETS,exportCode,type CodegenTarget} from './codegen-export'
import {importDiagramDialog} from './diagram-import'
import {exportTranslaterSvg,svgToPngBlob,downloadBlob} from './vector-export'
import {analyzeMerge3Way,applyMerge3Way,mergeSchema,type MergeChoice,type MergeDecision,type MergeItem} from './schema-merge'
import {dependencyDialog,type AppliedRelation} from './tr-dependencies'
import {primaryFields,actions as fkActions,designField,checkReferences,inspectReferences,resolveTableFk,safeSqlExpr,targetOf,type FkMatch,type IndexDef,type IndexDirection,type IndexMethod,type Reference,type TableCheck,type TableForeignKey} from './tr-reference'
import {designLab} from './design-lab'
import {SQL_DIALECTS,generateDialectDdl,renderTableView,type DomainDef,type Field as TableField,type Table as TableModel} from './tables'
import {confirmRemoval} from './removal'
import {beforeTables} from './tool-feedback'
import {showDialog,closeDialog} from './dialog-motion'
import {savedModels} from './saved-models'
import {editorLifetime} from './editor-lifetime'
import {editorPending} from './editor-pending'
import {bindEditorKeys} from './keymap'
import {openAnnotationsDialog,normalizeAnnotations,type ToolAnnotation} from './tool-annotations'
import {h,ref,render,Fragment,defineComponent,type VNode} from 'vue'

declare const __EXAM__:boolean
type Translate=(en:string,it:string,zh:string)=>string
type RefPair=Reference
type Sources={tool:'er',id:string,name:string,type?:string,role?:string}[]
type Field=TableField&{sources?:Sources}
type Table=TableModel&{sources?:Sources}
type Source={id?:string,name:string,entities:{id?:string,name?:string}[],relationships:{id?:string,name?:string}[],domains?:DomainDef[],syncBaseline?:Table[]}
type Issue={lv:'err'|'warn'|'info',msg:string}
type Snapshot={tables:Table[],model:Source|null,sql?:string,dialect?:string,syncBaseline?:Table[]|null,annotations?:ToolAnnotation[]}
type State=Snapshot&{checked:boolean,issues:Issue[],outMode:'schema'|'sql'}
type MenuEntry={t:Table,a:Field}
type SourceName={name:string,attrs:{name:string}[]}
type Generated={sources?:Sources,name:string,uniqueGroups?:(string|{name:string})[][],columns:{sources?:Sources,name:string,pk?:boolean,fk?:RefPair|boolean,uniq?:boolean,type?:string,nn?:boolean,default?:string,check?:string,autoIncrement?:boolean,comment?:string}[]}
type TextExport=(tables:Table[],name?:string,dialect?:string)=>string
type UI={
  prompt:(p:{title:string,label:string,value:string})=>Promise<string|null>
  confirm:(p:{title:string,message:string,okLabel:string,danger:boolean})=>Promise<boolean>
  toast:(message:string,status:string)=>void
  modal:(p:{title:string,wide:boolean,body:string,actions:{label:string,onClick:(close:()=>void)=>void}[]})=>HTMLElement
  switchPanel?:(panels:HTMLElement[],active:HTMLElement)=>void
}
type ToolServices={
  state:State,ui:UI,io:typeof DDB.io,active:boolean,t:Translate,tablesEl:HTMLElement,
  safeFileBase:(name:string)=>string,clear:()=>void,renderTables:()=>void,renderOut:(animate?:boolean)=>void,
  openSaved:()=>void,importJson:()=>Promise<void>,textOf:TextExport,markdownOf:TextExport,addTable:(name?:string)=>Table,
  isSqlUnlocked?:()=>boolean,translateAll?:()=>void,renderDone?:()=>void,validate?:()=>Issue[],
  loadModel?:(model:unknown)=>void,sampleModel?:()=>Source,ddlOf?:TextExport
}
declare const DDB:{
  registerTool:(kind:string,c:{title:string,mount:(root:HTMLElement)=>()=>void})=>void
  ui:UI,util:{inField:(e:KeyboardEvent)=>boolean,uid:(kind:string)=>string,esc:(value:string)=>string,fmtAgo:(at:number)=>string}
  createHistory(opts:{get():Table[],set(value:Table[]):void,limit:number}):{push():void,reset():void,resume(key:string):void,undo():boolean,redo():boolean}
  sqlUnlocked?:()=>boolean
  store:{list:(kind:string)=>{name:string,savedAt:number}[],load:(kind:string,name:string)=>{model:unknown}|null}
  io:{pickFile:(accept:string)=>Promise<{name:string,text:string}|null>,download:(name:string,body:string,mime:string,feedback?:boolean)=>void,copy:(text:string)=>Promise<boolean>}
  draft:{load:(kind:string)=>Snapshot|null,save:(kind:string,obj:Snapshot,initial?:boolean)=>void}
  room:{guest:boolean,active:boolean,change:(kind:string)=>void,attach:(kind:string,adapter:{
    root:HTMLElement,read:()=>Pick<Snapshot,'tables'>,snapshot:()=>Snapshot,write:(data:Pick<Snapshot,'tables'>)=>void,
    source:(model:unknown)=>void,restore:(data:Snapshot)=>void,busy:()=>boolean
  })=>void}
}
declare const WS:{id:string,t:Translate,get?:(kind:string)=>{model?:{domains?:DomainDef[]}}|null}
declare const nkModels:{source:(data:unknown)=>Source|null}
type LayoutRefs={
  out_schema:HTMLButtonElement
  out_sql:HTMLButtonElement
  trDone:HTMLElement
  trMenu:HTMLElement
  trModelName:HTMLElement
  trOutSchema:HTMLElement
  trOutSql:HTMLElement
  trOutToggle?:HTMLButtonElement
  trOutWrap:HTMLElement
  trRedo?:HTMLButtonElement
  trSrc:HTMLElement
  trStats?:HTMLElement
  trTables:HTMLElement
  trUndo?:HTMLButtonElement
}
declare const nkLayout:(root:HTMLElement,kind:string,standard:boolean)=>LayoutRefs
declare const nkInspector:{source:(el:HTMLElement,m:Source|null,t:Translate)=>void}
declare const nkNodes:{tables:(el:HTMLElement,tables:Table[],match:(name:string)=>SourceName|null,t:Translate,inputs:Map<string,HTMLInputElement>,showFds?:boolean)=>()=>void}
declare const nkTools:{validation:(el:HTMLElement,state:Issue[]|null,t:Translate)=>void}
declare const nkCommands:{translater:(target:Element,c:ToolServices)=>void}
declare const nkMenus:{chip:(el:HTMLElement,t:Table,a:Field,anchor:HTMLElement,ui:UI,opts:object,tr:Translate)=>void,
  hide:(el:HTMLElement,animate:boolean,ui:UI,opts:object)=>void}
declare const nkChipAction:(act:string|undefined,entry:MenuEntry|null,c:{
  tableById:(id:string)=>Table|null,hideMenu:()=>void,ui:UI,orderAttrs:(t:Table)=>void,state:State,
  renderTables:()=>void,renderOut:()=>void,clear:()=>void
})=>void
declare const nkTables:{order:(t:Table)=>void,add:(t:Table,raw:string,uid:typeof DDB.util.uid)=>void,
  names:(model:Source|null)=>SourceName[],match:(model:Source|null,name:string)=>SourceName|null}
declare const ERSCHEMA:{build:(model:Source,linked?:boolean)=>{tables:Generated[]}}
declare const nkSchemaExport:{
  textOf:TextExport,markdownOf:TextExport,ddlOf:TextExport,safeFileBase:(s:string)=>string,sqlName:(s:string)=>string
  groupAttrsByFk:(a:Field[])=>({type:'fkGroup',attrs:Field[],table:string}|{type:'attr',attr:Field})[]
  collectTableFkRefs:(t:Table)=>{cols:string[],refs:string[],target:string}[]
}
const bridge=window as Window&{DDB_TR_HANDOFF?:unknown,DDB_ER_ADAPT?:(data:unknown)=>unknown}

function schemaView(tables:Table[]){
  const tag=(text:string)=>h('span',{class:'tr-rel-tag'},text)
  const comma=(nodes:VNode[])=>nodes.flatMap((v,i)=>i?[h('span',{class:'tr-rel-sep'},', '),v]:[v])
  const fk:VNode[]=[],uq:VNode[]=[],chks:VNode[]=[],idxs:VNode[]=[]
  const rows=tables.filter(t=>t.name||t.attrs.length).map(t=>{
    const tblFkTitles=new Map<string,string[]>()
    for(const tfk of t.foreignKeys||[]){
      tfk.columns.forEach((col,k)=>{
        const list=tblFkTitles.get(col)||[]
        list.push((tfk.name?tfk.name+': ':'')+'FK → '+nkSchemaExport.sqlName(tfk.refTable)+'.'+(tfk.refColumns[k]||''))
        tblFkTitles.set(col,list)
      })
    }
    const field=(a:Field,single=false,grouped=false)=>{
      const extraFks=tblFkTitles.get(a.name)||[]
      const isFk=!!(a.fk||extraFks.length)
      const titles:string[]=[]
      if(a._fk?.table)titles.push('FK → '+nkSchemaExport.sqlName(a._fk.table)+'.'+a._fk.column)
      titles.push(...extraFks)
      return h('span',{
        class:['tr-rel-attr',{'tr-rel-pk':a.pk,'tr-rel-fk':isFk}],
        title:titles.length?titles.join(' | '):undefined
      },[a.name,single?tag('(PK)'):null,isFk&&!grouped?tag('(FK)'):null,a._uniq?tag('(UQ)'):null])
    }
    const group=(kind:'pk'|'fk',nodes:VNode[],title?:string)=>h('span',{class:'tr-rel-'+kind+'-grp',title},
      ['(',h('span',{class:'tr-rel-grp-in'},comma(nodes)),')',tag('('+kind.toUpperCase()+')')])
    const grouped=(attrs:Field[])=>nkSchemaExport.groupAttrsByFk(attrs).map(item=>item.type==='fkGroup'
      ?group('fk',item.attrs.map(a=>field(a,false,true)),item.table?'FK → '+item.table+' ('+item.attrs.map(a=>a._fk?.column||a.name).join(', ')+')':undefined)
      :field(item.attr))
    const pk=primaryFields(t.attrs),parts=grouped(t.attrs.filter(a=>!a.pk))
    if(pk.length)parts.unshift(pk.length===1?field(pk[0],true):group('pk',grouped(pk)))
    const name=t.name||'?'
    for(const f of nkSchemaExport.collectTableFkRefs(t)){
      const ref=(cols:string[])=>cols.length>1?' ('+cols.join(', ')+')':'.'+cols[0]
      fk.push(h('div',[h('code',name+ref(f.cols)),' → ',h('code',f.target+ref(f.refs))]))
    }
    for(const fields of [t.attrs.filter(a=>a._uniq).map(a=>a.name),...t._uniqueGroups||[]]){
      if(fields?.length)uq.push(h('div',[h('code',name+' ('+fields.join(', ')+')')]))
    }
    for(const raw of t._checks||[]){
      const cname=typeof raw==='string'?'':(raw.name||'')
      const expr=typeof raw==='string'?raw:raw.expr
      if(expr?.trim())chks.push(h('div',[h('code',name+(cname?' · '+cname:'')+': '+expr.trim())]))
    }
    for(const ix of t._indexes||[]){
      if(!ix.columns?.length)continue
      const cols=ix.columns.map((c,i)=>c+(ix.directions?.[i]?' '+ix.directions[i]:'')).join(', ')
      const spec=(ix.unique?'UNIQUE ':'')+(ix.name||'idx')+(ix.method?' ['+ix.method+']':'')+' ON '+name+' ('+cols+')'+(ix.include?.length?' INCLUDE ('+ix.include.join(', ')+')':'')+(ix.where?' WHERE '+ix.where:'')
      idxs.push(h('div',[h('code',spec)]))
    }
    return h('div',{class:'tr-rel-line',key:t.id,title:t._comment||undefined},[h('span',{class:'tr-rel-name'},name),' ',
      h('span',{class:'tr-rel-p'},'('),...comma(parts),h('span',{class:'tr-rel-p'},')')])
  })
  if(!rows.length)return h('div',{class:'tr-out-empty'},WS.t('(empty)','(vuoto)','（空）'))
  const meta=(label:string,children:VNode[])=>h('div',{class:'tr-out-meta'},[h('b',label),...children])
  if(fk.length)rows.push(meta(WS.t('Foreign keys','Chiavi esterne','外键'),fk))
  if(uq.length)rows.push(meta(WS.t('Unique','Univoco','唯一约束'),uq))
  if(chks.length)rows.push(meta(WS.t('Check','Check','检查约束'),chks))
  if(idxs.length)rows.push(meta(WS.t('Indexes','Indici','索引'),idxs))
  return h(Fragment,rows)
}

function sampleModel() {
  function at(id:string,name:string,key=false) { return { id: id, name: name, type: 'VARCHAR(64)', key: !!key }; }
  return {
    version: 1, name: 'Vendita',
    entities: [
      { id: 'e1', type: 'entity', name: 'PuntoVendita', x: 100, y: 100, attributes: [at('a1', 'ID', true), at('a2', 'nomeResponsabile'), at('a3', 'Indirizzo'), at('a4', 'Telefono')] },
      { id: 'e2', type: 'entity', name: 'Cucina', x: 400, y: 100, attributes: [at('a5', 'Nome', true), at('a6', 'Materiale'), at('a7', 'Prezzo'), at('a8', 'tipoStile'), at('a9', 'nomeDesigner'), at('a10', 'Epoca')] },
      { id: 'e3', type: 'entity', name: 'Cliente', x: 700, y: 100, attributes: [at('a11', 'CF', true), at('a12', 'Indirizzo'), at('a13', 'Nome'), at('a14', 'Cognome')] }
    ],
    relationships: [{
      id: 'r1', type: 'relationship', name: 'Ordinare', x: 400, y: 400, attributes: [at('a15', 'modPagamento'), at('a16', 'Data')],
      participants: [
        { id: 'p1', entityId: 'e1', min: 0, max: 'N', role: '' },
        { id: 'p2', entityId: 'e3', min: 0, max: 'N', role: '' },
        { id: 'p3', entityId: 'e2', min: 0, max: 'N', role: '' }
      ]
    }],
    isas: []
  };
}

function isSameErModel(prev:Source|null,next:Source|null):boolean{
  if(!prev||!next)return false
  if(prev.id&&next.id)return prev.id===next.id
  const prevNodes=[...(prev.entities||[]),...(prev.relationships||[])]
  const nextNodes=[...(next.entities||[]),...(next.relationships||[])]
  const prevMap=new Map<string,string>()
  for(const n of prevNodes)if(n?.id)prevMap.set(n.id,String(n.name||'').trim().toLowerCase())
  const nextMap=new Map<string,string>()
  for(const n of nextNodes)if(n?.id)nextMap.set(n.id,String(n.name||'').trim().toLowerCase())
  const prevName=String(prev.name||'').trim().toLowerCase()
  const nextName=String(next.name||'').trim().toLowerCase()
  if(!prevMap.size||!nextMap.size)return !!prevName&&prevName===nextName
  let sharedIds=0,sharedNamedIds=0,sharedNonTrivialIds=0
  for(const [id,name] of nextMap){
    if(!prevMap.has(id))continue
    sharedIds++
    if(name&&prevMap.get(id)===name)sharedNamedIds++
    if(!/^[er]\d{1,2}$/.test(id))sharedNonTrivialIds++
  }
  if(!sharedIds)return false
  if(prevName===nextName)return true
  return sharedNonTrivialIds>0||sharedNamedIds>0
}

function normIdent(name?:string):string{
  return String(name||'').trim().toLowerCase().replace(/[\s_-]+/g,'_')
}

function erSourceIds(sources?:Sources):string[]{
  return (sources||[]).filter(s=>s?.tool==='er'&&s.id).map(s=>s.id)
}

function findTargetSubRelation(subs:Table[],targetColNames:string[]):Table|null{
  if(!targetColNames.length)return null
  const matchesOrder=(cols:string[])=>cols.length===targetColNames.length&&cols.every((n,i)=>n===targetColNames[i])
  // Priority 1: exact ordered PK match
  for(const sub of subs){
    const pkCols=primaryFields(sub.attrs).map(a=>a.name)
    if(matchesOrder(pkCols))return sub
  }
  // Priority 2: single UNIQUE column or exact ordered _uniqueGroups / unique _indexes match
  for(const sub of subs){
    if(targetColNames.length===1){
      const col=sub.attrs.find(a=>a.name===targetColNames[0])
      if(col&&col._uniq)return sub
    }
    if((sub._uniqueGroups||[]).some(matchesOrder))return sub
    if((sub._indexes||[]).some(ix=>ix.unique&&matchesOrder(ix.columns)))return sub
  }
  return null
}

function formatDiffVal(v:unknown){
  if(v===undefined||v===null||v==='')return '—'
  if(typeof v==='boolean')return v?'true':'false'
  if(Array.isArray(v))return JSON.stringify(v)
  return String(v)
}

function mergeKindLabel(kind:MergeItem['kind'],t:Translate){
  switch(kind){
    case 'auto-add': return t('Add from ER','Aggiungi da ER','ER 新增')
    case 'auto-update': return t('Update from ER','Aggiorna da ER','ER 安全更新')
    case 'auto-remove': return t('Remove (deleted in ER)','Rimuovi (eliminato in ER)','ER 已删除')
    case 'conflict-rename': return t('Rename conflict','Conflitto di rinomina','重命名冲突')
    case 'conflict-edit': return t('Edit conflict','Conflitto di modifica','属性修改冲突')
    case 'conflict-delete-vs-edit': return t('Delete vs edit conflict','Conflitto elimina/modifica','删除与编辑冲突')
    case 'conflict-ambiguous': return t('Ambiguous mapping','Mappatura ambigua','来源映射冲突')
  }
}

function openMergeDialog(
  analysis:ReturnType<typeof analyzeMerge3Way>,
  t:Translate,
  signal:AbortSignal
):Promise<{mode:'merge',decisions:Record<string,MergeDecision>}|{mode:'replace'}|null>{
  return new Promise(resolve=>{
    const d=document.createElement('dialog')
    d.className='ws-dialog'
    const choices=ref<Record<string,MergeChoice>>({})
    const targets=ref<Record<string,string>>({})
    for(const item of analysis.items){
      choices.value[item.id]=item.defaultChoice
      if(item.candidates?.length)targets.value[item.id]=item.candidates[0].id
    }
    let settled=false
    const done=(res:{mode:'merge',decisions:Record<string,MergeDecision>}|{mode:'replace'}|null)=>{
      if(settled)return
      settled=true
      resolve(res)
      closeDialog(d)
    }
    const setAllConflicts=(choice:MergeChoice)=>{
      const next={...choices.value}
      for(const item of analysis.conflicts)next[item.id]=choice
      choices.value=next
    }
    const query=ref('')
    const visible=(item:MergeItem)=>!query.value.trim()||
      [item.tableName,item.columnName].some(value=>value?.toLowerCase().includes(query.value.trim().toLowerCase()))
    const renderItem=(item:MergeItem)=>{
      const label=item.scope==='column'?`${item.tableName}.${item.columnName||''}`:item.tableName
      const isConflict=item.kind.startsWith('conflict-')
      const curChoice=choices.value[item.id]||item.defaultChoice
      const opt=(val:MergeChoice,text:string)=>h('label',{style:'display:inline-flex;align-items:center;gap:4px;font-size:12px;cursor:pointer'},[
        h('input',{
          type:'radio',
          name:'merge-'+item.id,
          value:val,
          checked:curChoice===val,
          onChange:()=>{choices.value={...choices.value,[item.id]:val}}
        }),
        text
      ])
      return h('div',{
        key:item.id,
        style:`padding:8px 10px;border-radius:8px;border:1px solid ${isConflict?'color-mix(in srgb,var(--danger) 45%,transparent)':'color-mix(in srgb,currentColor 16%,transparent)'};display:grid;gap:6px;font-size:13px`
      },[
        h('div',{style:'display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between'},[
          h('b',label),
          h('span',{style:`font-size:11px;font-weight:600;padding:2px 7px;border-radius:999px;background:${isConflict?'color-mix(in srgb,var(--danger) 14%,transparent)':'var(--accent-soft)'};color:${isConflict?'var(--danger)':'var(--accent)'}`},mergeKindLabel(item.kind,t))
        ]),
        item.fields?.length?h('div',{style:'display:grid;gap:2px;font-size:12px;font-family:monospace;opacity:.9'},
          item.fields.map(f=>h('div',
            `${f.field}: ${f.baseline!==undefined?t('Base','Base','基线')+'='+formatDiffVal(f.baseline)+' | ':''}${t('Manual','Manuale','手工')}=${formatDiffVal(f.current)} | ER=${formatDiffVal(f.generated)}`
          ))
        ):null,
        item.reason?h('div',{style:'font-size:12px;opacity:.8'},
          item.reason==='same-name-different-source'?t('Same name but different ER source identity','Stesso nome ma origine ER diversa','同名但来自不同的 ER 源对象'):
          item.reason==='name-collides-with-manual'?t('ER name matches an existing manual item','Il nome ER coincide con un elemento manuale','与现有手工对象重名'):
          item.reason==='source-deleted-manual-edited'?t('Deleted in ER, but manually edited in translatER','Eliminato in ER ma modificato manualmente','ER 中已删除，但当前模式有手工修改'):
          item.reason==='manual-deleted-source-edited'?t('Deleted manually, but updated in ER','Eliminato manualmente ma aggiornato in ER','手工已删除，但 ER 中有新改动'):
          t('Multiple matching objects found','Trovati più oggetti corrispondenti','检测到多个重复或模糊的来源映射')
        ):null,
        h('div',{style:'display:flex;flex-wrap:wrap;gap:10px;align-items:center'},[
          opt('accept-er',t('Accept ER','Accetta ER','采用 ER')),
          isConflict?opt('keep-manual',t('Keep manual','Mantieni manuale','保留手工')):null,
          opt('ignore',t('Ignore','Ignora','忽略')),
          item.kind==='conflict-ambiguous'&&item.candidates?.length?opt('rebind',t('Rebind','Ricollega','重新绑定')):null,
          item.kind==='conflict-ambiguous'&&item.candidates?.length&&curChoice==='rebind'
            ?h('select',{
              'aria-label':t('Rebind target','Destinazione ricollegamento','重新绑定目标'),
              value:targets.value[item.id]||item.candidates[0].id,
              style:'font-size:12px;padding:2px 6px;border-radius:6px',
              onChange:(e:Event)=>{targets.value={...targets.value,[item.id]:(e.target as HTMLSelectElement).value}}
            },item.candidates.map(c=>h('option',{value:c.id},c.name+' ('+c.id+')')))
            :null
        ].filter(Boolean) as VNode[])
      ].filter(Boolean) as VNode[])
    }

    const app=defineComponent(()=>()=>h('div',{style:'display:grid;gap:12px;min-width:min(600px,92vw)'},[
      h('h2',t('3-Way Schema Merge from ER','Unione schema a 3 vie da ER','从 ER 模型执行三方合并')),
      h('div',{style:'display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:13px'},[
        h('span',`${t('Safe changes','Modifiche sicure','安全变更')}: ${analysis.safe.length}`),
        h('span',{style:analysis.conflicts.length?'color:var(--danger);font-weight:600':''},`${t('Conflicts','Conflitti','冲突项')}: ${analysis.conflicts.length}`),
        analysis.conflicts.length?h('div',{style:'margin-inline-start:auto;display:flex;gap:6px'},[
          h('button',{type:'button',class:'btn btn--sm',onClick:()=>setAllConflicts('accept-er')},t('All ER','Tutti ER','冲突全选 ER')),
          h('button',{type:'button',class:'btn btn--sm',onClick:()=>setAllConflicts('keep-manual')},t('All manual','Tutti manuali','冲突全保留手工'))
        ]):null
      ]),
      analysis.warnings?.length
        ?h('div',{role:'alert',style:'padding:8px 10px;border-radius:8px;border:1px solid var(--danger);background:color-mix(in srgb,var(--danger) 10%,transparent);font-size:12px;display:grid;gap:4px'},[
          h('b',{style:'color:var(--danger)'},t(
            `Warning: ${analysis.warnings.length} surviving FK reference(s) point to removed ER items`,
            `Attenzione: ${analysis.warnings.length} FK superstiti puntano a elementi ER eliminati`,
            `警告：有 ${analysis.warnings.length} 处外键引用了 ER 已删除的表或列`
          )),
          ...analysis.warnings.slice(0,5).map(w=>h('div',{style:'font-family:monospace'},w.message))
        ]):null,
      analysis.items.length>5?h('input',{type:'search',value:query.value,
        placeholder:t('Filter tables and columns','Filtra tabelle e colonne','筛选表和列'),
        'aria-label':t('Filter changes','Filtra modifiche','筛选变更'),
        onInput:(e:Event)=>{query.value=(e.target as HTMLInputElement).value}}):null,
      !analysis.hasChanges
        ?h('p',{style:'margin:0;opacity:.85'},t('Relational schema is already synchronized with the ER model. Manual edits are preserved.','Lo schema relazionale è già sincronizzato con il modello ER. Le modifiche manuali sono conservate.','关系模式已与当前 ER 模型同步，现有手工修改均已保留。'))
        :h('div',{style:'display:grid;gap:10px;max-height:46vh;overflow:auto;padding-inline-end:4px'},[
          analysis.conflicts.length?h('div',{style:'display:grid;gap:6px'},[
            h('b',{style:'color:var(--danger);font-size:13px'},t('Conflicts requiring decision','Conflitti da risolvere','需要决策的冲突')),
            ...analysis.conflicts.filter(visible).map(renderItem)
          ]):null,
          analysis.safe.length?h('div',{style:'display:grid;gap:6px'},[
            h('b',{style:'font-size:13px'},t('Safe ER updates','Aggiornamenti ER sicuri','安全的 ER 自动更新')),
            ...analysis.safe.filter(visible).map(renderItem)
          ]):null
        ].filter(Boolean) as VNode[]),
      h('div',{class:'ws-row',style:'justify-content:flex-end'},[
        h('button',{type:'button',class:'btn',onClick:()=>done(null)},t('Cancel','Annulla','取消')),
        h('button',{type:'button',class:'btn',style:'color:var(--danger)',onClick:()=>done({mode:'replace'})},t('Replace all','Sostituisci tutto','全部替换')),
        h('button',{type:'button',class:'btn btn--primary',onClick:()=>{
          const decisions:Record<string,MergeDecision>={}
          for(const item of analysis.items){
            const ch=choices.value[item.id]||item.defaultChoice
            decisions[item.id]=ch==='rebind'?{choice:'rebind',targetId:targets.value[item.id]}:ch
          }
          done({mode:'merge',decisions})
        }},query.value.trim()?t('Apply all changes','Applica tutte le modifiche','应用全部变更'):t('Apply merge','Applica unione','应用三方合并'))
      ])
    ]))

    const destroy=()=>{
      signal.removeEventListener('abort',destroy)
      render(null,d);d.remove()
      if(!settled){settled=true;resolve(null)}
    }
    d.onclose=destroy
    signal.addEventListener('abort',destroy,{once:true})
    document.body.append(d);render(h(app),d);showDialog(d)
  })
}

function openConstraintsDialog(
  tables:Table[],
  owner:Table,
  t:Translate,
  uid:(kind:string)=>string,
  signal:AbortSignal,
  commit:()=>void
){
  const d=document.createElement('dialog')
  d.className='ws-dialog tr-constraints-dialog'
  const original=JSON.stringify(tables)

  type DraftIndexCol={name:string,dir:''|IndexDirection}
  type DraftIndex={
    key:string
    name:string
    cols:DraftIndexCol[]
    unique:boolean
    method:''|IndexMethod
    where:string
    include:string[]
  }
  type DraftCheck={key:string,name:string,expr:string}
  type DraftFkPair={srcId:string,dstId:string}
  type DraftFk={
    key:string
    id:string
    name:string
    refTableId:string
    pairs:DraftFkPair[]
    onDelete:string
    onUpdate:string
    match:''|FkMatch
    deferrable:boolean
  }

  let draftSeq=0
  const nextKey=()=>'k'+(++draftSeq)
  const attrNames=owner.attrs.map(a=>a.name).filter(Boolean)
  const tab=ref<'indexes'|'unique'|'checks'|'fks'>('indexes')
  const comment=ref(owner._comment||'')
  const error=ref('')

  const indexes=ref<DraftIndex[]>((owner._indexes||[]).map(ix=>({
    key:nextKey(),
    name:ix.name||'',
    cols:(ix.columns||[]).map((c,i)=>({name:c,dir:(ix.directions?.[i]||'') as ''|IndexDirection})),
    unique:!!ix.unique,
    method:(ix.method||'') as ''|IndexMethod,
    where:ix.where||'',
    include:(ix.include||[]).slice()
  })))

  const uniqueGroups=ref<{key:string,cols:string[]}[]>((owner._uniqueGroups||[]).map(g=>({
    key:nextKey(),
    cols:g.slice()
  })))

  const checks=ref<DraftCheck[]>((owner._checks||[]).map(c=>typeof c==='string'
    ?{key:nextKey(),name:'',expr:c}
    :{key:nextKey(),name:c.name||'',expr:c.expr||''}
  ))

  const foreignKeys=ref<DraftFk[]>((owner.foreignKeys||[]).map(fk=>{
    const resolved=resolveTableFk(tables,owner,fk)
    const refTableId=resolved.target?.id||fk.refTableId||''
    const pairs:DraftFkPair[]=fk.columns.map((c,i)=>({
      srcId:resolved.sourceCols[i]?.id||owner.attrs.find(a=>a.name===c)?.id||'',
      dstId:resolved.targetCols[i]?.id||(resolved.target?.attrs.find(a=>a.name===fk.refColumns[i])?.id)||''
    }))
    return {
      key:nextKey(),
      id:fk.id||uid('fk'),
      name:fk.name||'',
      refTableId,
      pairs:pairs.length?pairs:[{srcId:owner.attrs[0]?.id||'',dstId:''}],
      onDelete:fk.onDelete||'NO ACTION',
      onUpdate:fk.onUpdate||'NO ACTION',
      match:(fk.match||'') as ''|FkMatch,
      deferrable:!!fk.deferrable
    }
  }))

  const moveItem=<T>(arr:T[],idx:number,delta:number)=>{
    const nextIdx=idx+delta
    if(nextIdx<0||nextIdx>=arr.length)return
    const copy=arr.slice()
    const [el]=copy.splice(idx,1)
    copy.splice(nextIdx,0,el)
    arr.splice(0,arr.length,...copy)
  }

  const buildCandidateFks=():TableForeignKey[]=>foreignKeys.value.map(dfk=>{
    const tgt=tables.find(tb=>tb.id===dfk.refTableId)
    const cols:string[]=[],colIds:string[]=[],refCols:string[]=[],refColIds:string[]=[]
    for(const p of dfk.pairs){
      const s=owner.attrs.find(a=>a.id===p.srcId)
      const r=tgt?.attrs.find(a=>a.id===p.dstId)
      if(s){cols.push(s.name);colIds.push(s.id)}
      if(r){refCols.push(r.name);refColIds.push(r.id)}
    }
    return {
      id:dfk.id,
      ...(dfk.name.trim()?{name:dfk.name.trim()}:{}),
      columns:cols,
      columnIds:colIds,
      refTable:tgt?.name||'',
      refTableId:tgt?.id||'',
      refColumns:refCols,
      refColumnIds:refColIds,
      ...(dfk.onDelete&&dfk.onDelete!=='NO ACTION'?{onDelete:dfk.onDelete}:{}),
      ...(dfk.onUpdate&&dfk.onUpdate!=='NO ACTION'?{onUpdate:dfk.onUpdate}:{}),
      ...(dfk.match?{match:dfk.match}:{}),
      ...(dfk.deferrable?{deferrable:true}:{})
    }
  })

  const liveFkDiags=()=>{
    if(!foreignKeys.value.length)return []
    const candidateTables=tables.map(tb=>tb===owner?{...tb,foreignKeys:buildCandidateFks()}:tb)
    return inspectReferences(candidateTables,t).filter(diag=>diag.table===owner.name)
  }

  const addIndex=()=>{
    const firstCol=attrNames[0]
    const nextIdx=indexes.value.length+1
    indexes.value=[...indexes.value,{
      key:nextKey(),
      name:'idx_'+(owner.name||'tbl').toLowerCase()+'_'+(firstCol?firstCol.toLowerCase():nextIdx),
      cols:firstCol?[{name:firstCol,dir:''}]:[],
      unique:false,
      method:'',
      where:'',
      include:[]
    }]
  }

  const addUniqueGroup=()=>{
    const seed=attrNames.slice(0,2)
    uniqueGroups.value=[...uniqueGroups.value,{key:nextKey(),cols:seed}]
  }

  const addCheck=()=>{
    checks.value=[...checks.value,{key:nextKey(),name:'',expr:''}]
  }

  const addFk=()=>{
    const defaultTarget=tables.find(tb=>tb.name&&tb.attrs.some(a=>a.pk))||tables.find(tb=>tb.name)
    const pkAttrs=primaryFields((defaultTarget?.attrs||[]))
    const pairs:DraftFkPair[]=pkAttrs.length
      ?pkAttrs.map((pk,i)=>({srcId:owner.attrs[i]?.id||owner.attrs[0]?.id||'',dstId:pk.id}))
      :[{srcId:owner.attrs[0]?.id||'',dstId:defaultTarget?.attrs[0]?.id||''}]
    foreignKeys.value=[...foreignKeys.value,{
      key:nextKey(),
      id:uid('fk'),
      name:'',
      refTableId:defaultTarget?.id||'',
      pairs,
      onDelete:'NO ACTION',
      onUpdate:'NO ACTION',
      match:'',
      deferrable:false
    }]
  }

  const onSave=()=>{
    error.value=''
    if(original!==JSON.stringify(tables)){
      error.value=t('Model changed. Reopen.','Modello modificato. Riapri.','模型已变更，请重新打开。')
      return
    }
    const validCols=new Set(attrNames)
    const nextIndexes:IndexDef[]=[]
    const seenIdxNames=new Set<string>()
    for(const [i,ix] of indexes.value.entries()){
      const cols=ix.cols.map(c=>c.name).filter(Boolean)
      if(!cols.length||cols.some(c=>!validCols.has(c))||new Set(cols).size!==cols.length){
        tab.value='indexes'
        error.value=t(`Index #${i+1}: pick at least one distinct column.`,`Indice #${i+1}: seleziona almeno una colonna distinta.`,`索引 #${i+1}：请至少选择一个不重复字段。`)
        return
      }
      const where=ix.where.trim()
      if(where&&!safeSqlExpr(where)){
        tab.value='indexes'
        error.value=t(`Index #${i+1}: invalid partial WHERE expression.`,`Indice #${i+1}: espressione WHERE parziale non valida.`,`索引 #${i+1}：WHERE 条件表达式无效或包含禁止符号。`)
        return
      }
      const inc=ix.include.filter(c=>validCols.has(c)&&!cols.includes(c))
      const rawName=ix.name.trim()||('idx_'+(owner.name||'tbl').toLowerCase()+'_'+cols.join('_').toLowerCase())
      if(seenIdxNames.has(rawName.toLowerCase())){
        tab.value='indexes'
        error.value=t(`Duplicate index name: ${rawName}`,`Nome indice duplicato: ${rawName}`,`索引名重复：${rawName}`)
        return
      }
      seenIdxNames.add(rawName.toLowerCase())
      const hasDirs=ix.cols.some(c=>c.dir==='ASC'||c.dir==='DESC')
      nextIndexes.push({
        name:rawName,
        columns:cols,
        ...(hasDirs?{directions:ix.cols.map(c=>(c.dir||'ASC') as IndexDirection)}:{}),
        ...(ix.unique?{unique:true}:{}),
        ...(ix.method?{method:ix.method}:{}),
        ...(where?{where}:{}),
        ...(inc.length?{include:inc}:{})
      })
    }

    const nextUnique:string[][]=[]
    for(const [i,ug] of uniqueGroups.value.entries()){
      const cols=ug.cols.filter(Boolean)
      if(cols.length<2||cols.some(c=>!validCols.has(c))||new Set(cols).size!==cols.length){
        tab.value='unique'
        error.value=t(`Composite UNIQUE #${i+1}: choose 2 or more distinct columns in order.`,`UNIQUE composta #${i+1}: seleziona almeno 2 colonne distinte in ordine.`,`复合唯一约束 #${i+1}：请按顺序选择 2 个及以上不重复字段。`)
        return
      }
      nextUnique.push(cols)
    }

    const nextChecks:TableCheck[]=[]
    const seenConNames=new Set<string>()
    for(const [i,chk] of checks.value.entries()){
      const expr=chk.expr.trim()
      const name=chk.name.trim()
      if(!expr||!safeSqlExpr(expr)){
        tab.value='checks'
        error.value=t(`CHECK #${i+1}: enter a valid SQL expression (no ; or comments).`,`CHECK #${i+1}: inserisci un'espressione SQL valida.`,`检查约束 #${i+1}：请输入有效的 SQL 表达式（不可含分号或注释）。`)
        return
      }
      if(name){
        if(seenConNames.has(name.toLowerCase())){
          tab.value='checks'
          error.value=t(`Duplicate constraint name: ${name}`,`Nome vincolo duplicato: ${name}`,`约束名重复：${name}`)
          return
        }
        seenConNames.add(name.toLowerCase())
        nextChecks.push({name,expr})
      }else{
        nextChecks.push(expr)
      }
    }

    const nextFks:TableForeignKey[]=[]
    for(const [i,dfk] of foreignKeys.value.entries()){
      const tgt=tables.find(tb=>tb.id===dfk.refTableId)
      if(!tgt||!dfk.pairs.length||dfk.pairs.some(p=>!p.srcId||!p.dstId)){
        tab.value='fks'
        error.value=t(`Foreign key #${i+1}: choose a target table and complete all column mappings.`,`Chiave esterna #${i+1}: scegli tabella di destinazione e completa le colonne.`,`复合外键 #${i+1}：请选择目标表并补全所有列映射。`)
        return
      }
      const srcAttrs=dfk.pairs.map(p=>owner.attrs.find(a=>a.id===p.srcId))
      const dstAttrs=dfk.pairs.map(p=>tgt.attrs.find(a=>a.id===p.dstId))
      if(srcAttrs.some(a=>!a)||dstAttrs.some(a=>!a)){
        tab.value='fks'
        error.value=t(`Foreign key #${i+1}: invalid source or target column.`,`Chiave esterna #${i+1}: colonna sorgente o destinazione non valida.`,`复合外键 #${i+1}：源列或目标列无效。`)
        return
      }
      if(new Set(srcAttrs).size!==srcAttrs.length||new Set(dstAttrs).size!==dstAttrs.length){
        tab.value='fks'
        error.value=t(`Foreign key #${i+1}: duplicate source or target column in mapping.`,`Chiave esterna #${i+1}: colonna duplicata nella mappatura.`,`复合外键 #${i+1}：映射中存在重复的源列或目标列。`)
        return
      }
      const name=dfk.name.trim()
      if(name){
        if(seenConNames.has(name.toLowerCase())){
          tab.value='fks'
          error.value=t(`Duplicate constraint name: ${name}`,`Nome vincolo duplicato: ${name}`,`约束名重复：${name}`)
          return
        }
        seenConNames.add(name.toLowerCase())
      }
      nextFks.push({
        id:dfk.id||uid('fk'),
        ...(name?{name}:{}),
        columns:(srcAttrs as Field[]).map(a=>a.name),
        columnIds:(srcAttrs as Field[]).map(a=>a.id),
        refTable:tgt.name,
        refTableId:tgt.id,
        refColumns:(dstAttrs as Field[]).map(a=>a.name),
        refColumnIds:(dstAttrs as Field[]).map(a=>a.id),
        ...(dfk.onDelete&&dfk.onDelete!=='NO ACTION'?{onDelete:dfk.onDelete}:{}),
        ...(dfk.onUpdate&&dfk.onUpdate!=='NO ACTION'?{onUpdate:dfk.onUpdate}:{}),
        ...(dfk.match?{match:dfk.match}:{}),
        ...(dfk.deferrable?{deferrable:true}:{})
      })
    }

    if(nextFks.length){
      const candidateTables=tables.map(tb=>tb===owner?{...tb,_uniqueGroups:nextUnique,_indexes:nextIndexes,foreignKeys:nextFks}:tb)
      const fkErrors=inspectReferences(candidateTables,t).filter(diag=>diag.level==='err'&&diag.table===owner.name&&
        nextFks.some(fk=>diag.columns?.join(',')===fk.columns.join(',')))
      if(fkErrors.length){
        tab.value='fks'
        error.value=fkErrors[0].message
        return
      }
    }

    const cleanComment=comment.value.trim()
    if(cleanComment)owner._comment=cleanComment
    else delete owner._comment
    if(nextIndexes.length)owner._indexes=nextIndexes
    else delete owner._indexes
    if(nextUnique.length)owner._uniqueGroups=nextUnique
    else delete owner._uniqueGroups
    if(nextChecks.length)owner._checks=nextChecks
    else delete owner._checks
    if(nextFks.length)owner.foreignKeys=nextFks
    else delete owner.foreignKeys

    commit()
    closeDialog(d)
  }

  const colFkSummary=owner.attrs.filter(a=>a.fk&&a._fk?.table).map(a=>`${a.name} → ${a._fk!.table}.${a._fk!.column}`)
  const namedTables=tables.filter(tb=>tb.name&&tb.attrs.length)
  const methods:(''|IndexMethod)[]=['','BTREE','HASH','GIN','GIST']
  const tabBtn=(id:'indexes'|'unique'|'checks'|'fks',label:string,count:number)=>h('button',{
    type:'button',
    role:'tab',
    class:['tr-con-tab',tab.value===id?'active':''],
    'aria-selected':String(tab.value===id),
    onClick:()=>{tab.value=id;error.value=''}
  },[label,count?h('span',{class:'tr-con-badge'},String(count)):null])

  const app=defineComponent(()=>()=>{
    const diags=tab.value==='fks'?liveFkDiags():[]
    return h('div',{class:'tr-con-body'},[
      h('h2',t('Constraints & Indexes','Vincoli e indici','约束与索引')+' · '+(owner.name||t('Untitled table','Tabella senza nome','未命名表'))),
      h('label',{class:'tr-con-field'},[
        h('span',t('Table comment','Commento tabella','表注释')),
        h('input',{
          type:'text',
          value:comment.value,
          maxlength:240,
          placeholder:t('Optional table description emitted in DDL comments','Descrizione opzionale della tabella nel DDL','可选表注释，将导出到各 SQL 方言的注释语句中'),
          onInput:(e:Event)=>{comment.value=(e.target as HTMLInputElement).value}
        })
      ]),
      h('div',{class:'tr-con-tabs',role:'tablist'},[
        tabBtn('indexes',t('Indexes','Indici','索引'),indexes.value.length),
        tabBtn('unique',t('Unique','Univoci','复合唯一'),uniqueGroups.value.length),
        tabBtn('checks',t('Checks','Check','表级检查'),checks.value.length),
        tabBtn('fks',t('Foreign Keys','Chiavi esterne','复合外键'),foreignKeys.value.length)
      ]),
      h('div',{class:'tr-con-panel'},[
        tab.value==='indexes'?h('div',{class:'tr-con-stack'},[
          h('div',{class:'tr-con-bar'},[
            h('span',{class:'tr-con-hint'},t('Composite, ordered, covering (INCLUDE), and partial (WHERE) indexes.','Indici composti, ordinati, di copertura (INCLUDE) e parziali (WHERE).','支持多列有序索引、索引方法、INCLUDE 覆盖列与 WHERE 局部索引。')),
            h('button',{type:'button',class:'btn btn--sm',disabled:!attrNames.length,onClick:addIndex},'+ '+t('Add index','Aggiungi indice','新增索引'))
          ]),
          !indexes.value.length?h('p',{class:'tr-con-empty'},t('No indexes defined on this table.','Nessun indice definito su questa tabella.','该表尚未定义索引。')):null,
          ...indexes.value.map((ix,idx)=>{
            const chosen=new Set(ix.cols.map(c=>c.name))
            const avail=attrNames.filter(c=>!chosen.has(c))
            const includeAvail=attrNames.filter(c=>!chosen.has(c))
            return h('div',{key:ix.key,class:'tr-con-card'},[
              h('div',{class:'tr-con-grid2'},[
                h('label',{class:'tr-con-field'},[
                  h('span',t('Index name','Nome indice','索引名')),
                  h('input',{type:'text',value:ix.name,placeholder:'idx_...',onInput:(e:Event)=>{ix.name=(e.target as HTMLInputElement).value}})
                ]),
                h('label',{class:'tr-con-field'},[
                  h('span',t('Method','Metodo','索引方法')),
                  h('select',{value:ix.method,onChange:(e:Event)=>{ix.method=(e.target as HTMLSelectElement).value as ''|IndexMethod}},
                    methods.map(m=>h('option',{value:m},m||t('Default','Predefinito','默认'))))
                ])
              ]),
              h('div',{class:'tr-con-row'},[
                h('label',{class:'tr-con-check'},[
                  h('input',{type:'checkbox',checked:ix.unique,onChange:(e:Event)=>{ix.unique=(e.target as HTMLInputElement).checked}}),
                  'UNIQUE'
                ]),
                h('button',{type:'button',class:'btn btn--sm tr-con-del',onClick:()=>{indexes.value=indexes.value.filter((_,k)=>k!==idx)}},t('Remove','Rimuovi','移除'))
              ]),
              h('div',{class:'tr-con-field'},[
                h('span',t('Indexed columns (ordered)','Colonne indicizzate (in ordine)','索引列（按顺序）')),
                h('div',{class:'tr-con-chip-list'},[
                  ...ix.cols.map((col,ci)=>h('div',{key:col.name,class:'tr-con-chip-row'},[
                    h('span',{class:'tr-con-chip-name'},col.name),
                    h('select',{
                      'aria-label':t('Direction','Direzione','排序')+' · '+col.name,
                      value:col.dir,
                      onChange:(e:Event)=>{col.dir=(e.target as HTMLSelectElement).value as ''|IndexDirection}
                    },[
                      h('option',{value:''},t('Default','Predef.','默认')),
                      h('option',{value:'ASC'},'ASC'),
                      h('option',{value:'DESC'},'DESC')
                    ]),
                    h('button',{type:'button',class:'btn btn--sm',disabled:ci===0,'aria-label':t('Move up','Sposta su','上移'),onClick:()=>moveItem(ix.cols,ci,-1)},'↑'),
                    h('button',{type:'button',class:'btn btn--sm',disabled:ci===ix.cols.length-1,'aria-label':t('Move down','Sposta giù','下移'),onClick:()=>moveItem(ix.cols,ci,1)},'↓'),
                    h('button',{type:'button',class:'btn btn--sm','aria-label':t('Remove','Rimuovi','移除'),onClick:()=>{ix.cols.splice(ci,1)}},'×')
                  ])),
                  avail.length?h('select',{
                    'aria-label':t('Add column to index','Aggiungi colonna all’indice','添加索引列'),
                    value:'',
                    onChange:(e:Event)=>{
                      const v=(e.target as HTMLSelectElement).value
                      if(!v)return
                      ix.cols.push({name:v,dir:''})
                      ix.include=ix.include.filter(c=>c!==v)
                      ;(e.target as HTMLSelectElement).value=''
                    }
                  },[
                    h('option',{value:''},'+ '+t('Add column','Aggiungi colonna','添加列')),
                    ...avail.map(c=>h('option',{value:c},c))
                  ]):null
                ])
              ]),
              includeAvail.length?h('div',{class:'tr-con-field'},[
                h('span',t('Covering INCLUDE columns (PG / SQL Server)','Colonne INCLUDE di copertura (PG / SQL Server)','覆盖列 INCLUDE（PG / SQL Server）')),
                h('div',{class:'tr-con-pills'},includeAvail.map(c=>{
                  const on=ix.include.includes(c)
                  return h('button',{
                    type:'button',
                    class:['tr-con-pill',on?'is-on':''],
                    'aria-pressed':String(on),
                    onClick:()=>{ix.include=on?ix.include.filter(x=>x!==c):[...ix.include,c]}
                  },c)
                }))
              ]):null,
              h('label',{class:'tr-con-field'},[
                h('span',t('Partial WHERE predicate (PG / SQLite / SQL Server)','Predicato WHERE parziale (PG / SQLite / SQL Server)','局部索引 WHERE 条件（PG / SQLite / SQL Server）')),
                h('input',{
                  type:'text',
                  value:ix.where,
                  placeholder:'deleted_at IS NULL',
                  onInput:(e:Event)=>{ix.where=(e.target as HTMLInputElement).value}
                })
              ])
            ])
          })
        ]):null,

        tab.value==='unique'?h('div',{class:'tr-con-stack'},[
          h('div',{class:'tr-con-bar'},[
            h('span',{class:'tr-con-hint'},t('Table-level composite UNIQUE constraints (2+ columns in exact order).','Vincoli UNIQUE composti a livello di tabella (2+ colonne in ordine).','表级复合 UNIQUE 约束（按顺序选 2 列及以上，可用于复合外键引用）。')),
            h('button',{type:'button',class:'btn btn--sm',disabled:attrNames.length<2,onClick:addUniqueGroup},'+ '+t('Add UNIQUE','Aggiungi UNIQUE','新增唯一约束'))
          ]),
          !uniqueGroups.value.length?h('p',{class:'tr-con-empty'},t('No composite UNIQUE constraints defined.','Nessun vincolo UNIQUE composto definito.','暂无复合唯一约束。')):null,
          ...uniqueGroups.value.map((ug,idx)=>{
            const chosen=new Set(ug.cols)
            const avail=attrNames.filter(c=>!chosen.has(c))
            return h('div',{key:ug.key,class:'tr-con-card'},[
              h('div',{class:'tr-con-row'},[
                h('strong','UNIQUE ('+ug.cols.join(', ')+')'),
                h('button',{type:'button',class:'btn btn--sm tr-con-del',onClick:()=>{uniqueGroups.value=uniqueGroups.value.filter((_,k)=>k!==idx)}},t('Remove','Rimuovi','移除'))
              ]),
              h('div',{class:'tr-con-chip-list'},[
                ...ug.cols.map((col,ci)=>h('div',{key:col,class:'tr-con-chip-row'},[
                  h('span',{class:'tr-con-chip-name'},col),
                  h('button',{type:'button',class:'btn btn--sm',disabled:ci===0,'aria-label':t('Move up','Sposta su','上移'),onClick:()=>moveItem(ug.cols,ci,-1)},'↑'),
                  h('button',{type:'button',class:'btn btn--sm',disabled:ci===ug.cols.length-1,'aria-label':t('Move down','Sposta giù','下移'),onClick:()=>moveItem(ug.cols,ci,1)},'↓'),
                  h('button',{type:'button',class:'btn btn--sm','aria-label':t('Remove','Rimuovi','移除'),onClick:()=>{ug.cols.splice(ci,1)}},'×')
                ])),
                avail.length?h('select',{
                  'aria-label':t('Add column to UNIQUE','Aggiungi colonna a UNIQUE','添加唯一列'),
                  value:'',
                  onChange:(e:Event)=>{
                    const v=(e.target as HTMLSelectElement).value
                    if(!v)return
                    ug.cols.push(v)
                    ;(e.target as HTMLSelectElement).value=''
                  }
                },[
                  h('option',{value:''},'+ '+t('Add column','Aggiungi colonna','添加列')),
                  ...avail.map(c=>h('option',{value:c},c))
                ]):null
              ])
            ])
          })
        ]):null,

        tab.value==='checks'?h('div',{class:'tr-con-stack'},[
          h('div',{class:'tr-con-bar'},[
            h('span',{class:'tr-con-hint'},t('Multi-column table CHECK constraints (optional constraint name).','Vincoli CHECK multi-colonna a livello di tabella (nome opzionale).','跨列表级 CHECK 约束（可选命名，自动校验 SQL 表达式安全性）。')),
            h('button',{type:'button',class:'btn btn--sm',onClick:addCheck},'+ '+t('Add CHECK','Aggiungi CHECK','新增检查约束'))
          ]),
          !checks.value.length?h('p',{class:'tr-con-empty'},t('No table-level CHECK constraints defined.','Nessun vincolo CHECK di tabella definito.','暂无表级检查约束。')):null,
          ...checks.value.map((chk,idx)=>h('div',{key:chk.key,class:'tr-con-card'},[
            h('div',{class:'tr-con-grid2'},[
              h('label',{class:'tr-con-field'},[
                h('span',t('Constraint name (optional)','Nome vincolo (opzionale)','约束名（可选）')),
                h('input',{type:'text',value:chk.name,placeholder:'chk_dates',onInput:(e:Event)=>{chk.name=(e.target as HTMLInputElement).value}})
              ]),
              h('div',{class:'tr-con-row',style:'align-self:end;justify-content:flex-end'},[
                h('button',{type:'button',class:'btn btn--sm tr-con-del',onClick:()=>{checks.value=checks.value.filter((_,k)=>k!==idx)}},t('Remove','Rimuovi','移除'))
              ])
            ]),
            h('label',{class:'tr-con-field'},[
              h('span',t('CHECK expression','Espressione CHECK','CHECK 条件表达式')),
              h('input',{type:'text',value:chk.expr,placeholder:'end_date >= start_date',onInput:(e:Event)=>{chk.expr=(e.target as HTMLInputElement).value}})
            ])
          ]))
        ]):null,

        tab.value==='fks'?h('div',{class:'tr-con-stack'},[
          h('div',{class:'tr-con-bar'},[
            h('span',{class:'tr-con-hint'},t('Table-level composite Foreign Keys — supports overlapping columns (e.g. shared tenant_id across multiple FKs).','Chiavi esterne composte a livello di tabella — supporta colonne condivise tra più FK.','表级复合外键，支持重叠列（例如多个复合外键共享 tenant_id）。')),
            h('button',{type:'button',class:'btn btn--sm',disabled:!owner.attrs.length||!namedTables.length,onClick:addFk},'+ '+t('Add Foreign Key','Aggiungi chiave esterna','新增复合外键'))
          ]),
          colFkSummary.length?h('div',{class:'tr-con-hint'},t('Column-level FKs (edited on columns): ','FK a livello di colonna: ','已有字段级外键（可在字段设置编辑）：')+colFkSummary.join(' · ')):null,
          !foreignKeys.value.length?h('p',{class:'tr-con-empty'},t('No table-level composite foreign keys defined.','Nessuna chiave esterna composta di tabella definita.','暂无表级复合外键。')):null,
          ...foreignKeys.value.map((dfk,idx)=>{
            const targetTable=tables.find(tb=>tb.id===dfk.refTableId)
            const targetAttrs=targetTable?.attrs||[]
            return h('div',{key:dfk.key,class:'tr-con-card'},[
              h('div',{class:'tr-con-grid2'},[
                h('label',{class:'tr-con-field'},[
                  h('span',t('Constraint name (optional)','Nome vincolo (opzionale)','约束名（可选）')),
                  h('input',{type:'text',value:dfk.name,placeholder:'fk_dept',onInput:(e:Event)=>{dfk.name=(e.target as HTMLInputElement).value}})
                ]),
                h('label',{class:'tr-con-field'},[
                  h('span',t('Target table','Tabella di destinazione','目标表')),
                  h('select',{
                    value:dfk.refTableId,
                    onChange:(e:Event)=>{
                      const nextId=(e.target as HTMLSelectElement).value
                      dfk.refTableId=nextId
                      const tgt=tables.find(tb=>tb.id===nextId)
                      const pks=primaryFields((tgt?.attrs||[]))
                      if(pks.length){
                        dfk.pairs=pks.map((pk,pi)=>({
                          srcId:dfk.pairs[pi]?.srcId||owner.attrs.find(a=>a.name.toLowerCase()===pk.name.toLowerCase())?.id||owner.attrs[pi]?.id||'',
                          dstId:pk.id
                        }))
                      }else{
                        dfk.pairs=[{srcId:dfk.pairs[0]?.srcId||owner.attrs[0]?.id||'',dstId:tgt?.attrs[0]?.id||''}]
                      }
                    }
                  },[
                    h('option',{value:''},'—'),
                    ...namedTables.map(tb=>h('option',{value:tb.id},tb.name))
                  ])
                ])
              ]),
              h('div',{class:'tr-con-field'},[
                h('span',t('Ordered column mapping (source → target)','Mappatura colonne in ordine (sorgente → destinazione)','有序映射列（源列 → 目标列）')),
                h('div',{class:'tr-con-stack'},[
                  ...dfk.pairs.map((p,pi)=>h('div',{key:pi,class:'tr-con-fk-pair'},[
                    h('select',{
                      'aria-label':t('Source column','Colonna sorgente','源列'),
                      value:p.srcId,
                      onChange:(e:Event)=>{p.srcId=(e.target as HTMLSelectElement).value}
                    },[
                      h('option',{value:''},'—'),
                      ...owner.attrs.map(a=>h('option',{value:a.id},a.name))
                    ]),
                    h('span',{class:'tr-con-arrow'},'→'),
                    h('select',{
                      'aria-label':t('Target column','Colonna di destinazione','目标列'),
                      value:p.dstId,
                      onChange:(e:Event)=>{p.dstId=(e.target as HTMLSelectElement).value}
                    },[
                      h('option',{value:''},'—'),
                      ...targetAttrs.map(a=>h('option',{value:a.id},a.name))
                    ]),
                    h('button',{type:'button',class:'btn btn--sm',disabled:pi===0,'aria-label':t('Move up','Sposta su','上移'),onClick:()=>moveItem(dfk.pairs,pi,-1)},'↑'),
                    h('button',{type:'button',class:'btn btn--sm',disabled:pi===dfk.pairs.length-1,'aria-label':t('Move down','Sposta giù','下移'),onClick:()=>moveItem(dfk.pairs,pi,1)},'↓'),
                    h('button',{type:'button',class:'btn btn--sm',disabled:dfk.pairs.length<=1,'aria-label':t('Remove pair','Rimuovi coppia','移除'),onClick:()=>{dfk.pairs.splice(pi,1)}},'×')
                  ])),
                  h('div',{class:'tr-con-row'},[
                    h('button',{type:'button',class:'btn btn--sm',onClick:()=>{dfk.pairs.push({srcId:'',dstId:''})}},'+ '+t('Add column pair','Aggiungi coppia','增加映射列')),
                    h('button',{type:'button',class:'btn btn--sm tr-con-del',onClick:()=>{foreignKeys.value=foreignKeys.value.filter((_,k)=>k!==idx)}},t('Remove FK','Rimuovi FK','移除外键'))
                  ])
                ])
              ]),
              h('div',{class:'tr-con-grid2'},[
                h('label',{class:'tr-con-field'},[
                  h('span','ON DELETE'),
                  h('select',{value:dfk.onDelete,onChange:(e:Event)=>{dfk.onDelete=(e.target as HTMLSelectElement).value}},
                    fkActions.map(act=>h('option',{value:act},act)))
                ]),
                h('label',{class:'tr-con-field'},[
                  h('span','ON UPDATE'),
                  h('select',{value:dfk.onUpdate,onChange:(e:Event)=>{dfk.onUpdate=(e.target as HTMLSelectElement).value}},
                    fkActions.map(act=>h('option',{value:act},act)))
                ])
              ]),
              h('div',{class:'tr-con-grid2'},[
                h('label',{class:'tr-con-field'},[
                  h('span','MATCH'),
                  h('select',{value:dfk.match,onChange:(e:Event)=>{dfk.match=(e.target as HTMLSelectElement).value as ''|FkMatch}},[
                    h('option',{value:''},t('Default (SIMPLE)','Predefinito (SIMPLE)','默认 (SIMPLE)')),
                    h('option',{value:'SIMPLE'},'SIMPLE'),
                    h('option',{value:'FULL'},'FULL')
                  ])
                ]),
                h('label',{class:'tr-con-check',style:'align-self:end'},[
                  h('input',{type:'checkbox',checked:dfk.deferrable,onChange:(e:Event)=>{dfk.deferrable=(e.target as HTMLInputElement).checked}}),
                  'DEFERRABLE INITIALLY DEFERRED'
                ])
              ])
            ])
          }),
          diags.length?h('div',{class:'tr-con-diags',role:'status'},diags.slice(0,5).map(dg=>
            h('div',{class:dg.level==='err'?'is-err':'is-warn'},dg.message)
          )):null
        ]):null
      ]),
      error.value?h('p',{role:'alert',class:'tr-con-error'},error.value):null,
      h('div',{class:'ws-row',style:'justify-content:flex-end'},[
        h('button',{type:'button',class:'btn',onClick:()=>closeDialog(d)},t('Cancel','Annulla','取消')),
        h('button',{type:'button',class:'btn btn--primary',onClick:onSave},t('Apply','Applica','应用'))
      ])
    ])
  })

  const destroy=()=>{signal.removeEventListener('abort',destroy);render(null,d);d.remove()}
  d.onclose=destroy
  signal.addEventListener('abort',destroy,{once:true})
  document.body.append(d);render(h(app),d);showDialog(d)
}

function mount(root:HTMLElement){
    const {util,ui,store}=DDB,{uid}=util
    const events=new AbortController()
    const {signal}=events
    const KIND='er',norm=nkModels.source
    const {textOf,markdownOf,safeFileBase}=nkSchemaExport
    const state:State={model:null,tables:[],syncBaseline:null,issues:[],checked:false,outMode:'schema'}
    const viewRefs=nkLayout(root,'translater',true)
    var srcEl = viewRefs.trSrc, tablesEl = viewRefs.trTables, doneEl = viewRefs.trDone, outSchemaEl = viewRefs.trOutSchema, outSqlEl = viewRefs.trOutSql, nameEl = viewRefs.trModelName, menuEl = viewRefs.trMenu;
    var CHIP_POP = { scale: 0.92, shift: 0.28, open: 200, close: 145 };

    function tableById(id:string|null) {return state.tables.find(t=>t.id===id)||null}
    function names() {return nkTables.names(state.model)}
    function match(name:string) {return nkTables.match(state.model,name)}

    function renderSrc() {nameEl.textContent=state.model?.name||'—';
        nkInspector.source(srcEl,state.model,WS.t);}

    function addTable(name="") { const t:Table = { id: uid('t'), name: name || '', attrs: [] }; state.tables.push(t); state.checked = false; return t; }
    function addAttrs(t:Table,raw:string) {nkTables.add(t,raw,uid);state.checked=false}
    function orderAttrs(t:Table) {nkTables.order(t)}

    let frame=0,pkLines:()=>void=()=>{}
    function scheduleKeys(){
      if(frame||signal.aborted)return
      frame=requestAnimationFrame(()=>{frame=0;if(!signal.aborted)pkLines()})
    }
    const keySize=new ResizeObserver(scheduleKeys)
    keySize.observe(tablesEl)
    document.fonts?.addEventListener('loadingdone',scheduleKeys,{signal})
    const attrInputs=new Map<string,HTMLInputElement>()

    function openDependenciesFor(t:Table){
      if(__EXAM__)return
      const otherNames=state.tables.filter(x=>x!==t).map(x=>x.name).filter(Boolean)
      dependencyDialog(t,WS.t,signal,()=>{
        if(state.tables.includes(t)){renderOut();clear()}
      },(mode,rels:AppliedRelation[])=>{
        const idx=state.tables.indexOf(t)
        if(idx<0||signal.aborted)return false
        const otherTables=state.tables.filter(x=>x!==t)
        const usedNames=new Set(otherTables.map(x=>x.name.trim().toLowerCase()).filter(Boolean))
        const usedIndexNames=new Set<string>()
        for(const ot of otherTables)for(const ix of ot._indexes||[])if(ix.name)usedIndexNames.add(ix.name.toLowerCase())

        // Snapshot outgoing FK groups on t BEFORE mutating
        type OutgoingGroup={
          cols:Field[]
          targetTable:Table
          tableFk?:TableForeignKey
          targetColNames:string[]
          targetColIds:string[]
          isSelf:boolean
          meta:{name?:string,onDelete?:string,onUpdate?:string,description?:string}
        }
        const outgoingGroups:OutgoingGroup[]=[]
        {
          const byKey=new Map<string|Field,Field[]>()
          for(const a of t.attrs){
            if(!a.fk||!a._fk)continue
            const key=a._fkGroup||a._fk.group||a
            const list=byKey.get(key)||[]
            list.push(a)
            byKey.set(key,list)
          }
          for(const cols of byKey.values()){
            const pairs=cols.map(c=>targetOf(state.tables,c._fk))
            const tgt=pairs[0]?.t as Table|undefined
            if(!tgt||pairs.some(p=>p.t!==tgt||!p.a))return false
            const firstFk=cols[0]._fk!
            outgoingGroups.push({
              cols,
              targetTable:tgt,
              targetColNames:pairs.map(p=>p.a!.name),
              targetColIds:pairs.map(p=>(p.a as Field).id),
              isSelf:tgt===t,
              meta:{
                ...(firstFk.name?{name:firstFk.name}:{}),
                ...(firstFk.onDelete?{onDelete:firstFk.onDelete}:{}),
                ...(firstFk.onUpdate?{onUpdate:firstFk.onUpdate}:{}),
                ...(firstFk.description?{description:firstFk.description}:{})
              }
            })
          }
          for(const fk of t.foreignKeys||[]){
            const resolved=resolveTableFk(state.tables,t,fk)
            const tgt=resolved.target as Table|undefined
            if(!tgt||!resolved.sourceCols.length||resolved.sourceCols.length!==resolved.targetCols.length||resolved.sourceCols.some(c=>!c)||resolved.targetCols.some(c=>!c))return false
            outgoingGroups.push({
              tableFk:fk,cols:resolved.sourceCols as Field[],
              targetTable:tgt,
              targetColNames:(resolved.targetCols as Field[]).map(c=>c.name),
              targetColIds:(resolved.targetCols as Field[]).map(c=>c.id),
              isSelf:tgt===t,
              meta:{
                ...(fk.name?{name:fk.name}:{}),
                ...(fk.onDelete?{onDelete:fk.onDelete}:{}),
                ...(fk.onUpdate?{onUpdate:fk.onUpdate}:{})
              }
            })
          }
        }

        // Snapshot incoming FK groups from OTHER tables referencing t BEFORE mutating
        type IncomingGroup={owner:Table,cols:Field[],targetColNames:string[],tableFk?:TableForeignKey}
        const incomingGroups:IncomingGroup[]=[]
        for(const other of otherTables){
          const byKey=new Map<string|Field,Field[]>()
          for(const a of other.attrs){
            if(!a.fk||!a._fk)continue
            const key=a._fkGroup||a._fk.group||a
            const list=byKey.get(key)||[]
            list.push(a)
            byKey.set(key,list)
          }
          for(const cols of byKey.values()){
            const pairs=cols.map(c=>targetOf(state.tables,c._fk))
            if(pairs.some(p=>p.t===t)&&!pairs.every(p=>p.t===t&&p.a))return false
            if(pairs.every(p=>p.t===t&&p.a)){
              incomingGroups.push({owner:other,cols,targetColNames:pairs.map(p=>p.a!.name)})
            }
          }
          for(const tfk of other.foreignKeys||[]){
            const resolved=resolveTableFk(state.tables,other,tfk)
            if(resolved.target===t){
              if(!resolved.sourceCols.length||resolved.sourceCols.length!==resolved.targetCols.length||!resolved.sourceCols.every(Boolean)||!resolved.targetCols.every(Boolean))return false
              incomingGroups.push({
                owner:other,
                cols:resolved.sourceCols.filter((c):c is Field=>!!c),
                targetColNames:(resolved.targetCols as Field[]).map(c=>c.name),
                tableFk:tfk
              })
            }
          }
        }

        // Determine primary sub-relation to inherit table-level provenance (avoids duplicate-target-source in future 3-way merges)
        const origPkKey=primaryFields(t.attrs).map(a=>a.name).sort().join('\0')
        const pkMatches=origPkKey?rels.map((r,i)=>(r.pk.slice().sort().join('\0')===origPkKey?i:-1)).filter(i=>i>=0):[]
        const primaryIdx=rels.length===1?0:(pkMatches.length===1?pkMatches[0]:-1)
        const origAllNames=t.attrs.map(a=>a.name).filter(Boolean)

        // Reject the whole decomposition before allocating IDs or changing incoming references.
        const refs=(expr:string)=>origAllNames.filter(cn=>new RegExp('(?:^|[^\\p{L}\\p{N}_])'+cn.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?:$|[^\\p{L}\\p{N}_])','iu').test(expr))
        const fits=(cols:string[],rel:typeof rels[number])=>cols.every(c=>rel.attrs.includes(c))
        const together=(cols:string[])=>rels.some(rel=>fits(cols,rel))
        const indexCols=(ix:IndexDef)=>[...ix.columns,...(ix.include||[]),...refs(ix.where||'')]
        if(!origAllNames.every(c=>together([c]))||
          t._uniqueGroups?.some(g=>!together(g))||
          t._indexes?.some(ix=>!together(indexCols(ix)))||
          t._checks?.some(ch=>!together(refs(typeof ch==='string'?ch:ch.expr)))||
          t.attrs.some(a=>rels.some(r=>r.attrs.includes(a.name)&&
            !fits(refs([a._generated?.expr,a._check].join(' ')),r))))return false

        const nextTables:Table[]=rels.map((rel,relIdx)=>{
          const baseName=(rel.name||t.name||'Table').trim()||'Table'
          let name=baseName
          let n=2
          while(usedNames.has(name.toLowerCase())){name=baseName+'_'+n;n++}
          usedNames.add(name.toLowerCase())
          const pkSet=new Set(rel.pk)
          const attrs:Field[]=rel.attrs.map((attrName,ord)=>{
            const orig=t.attrs.find(a=>a.name===attrName)
            const isPk=pkSet.has(attrName)
            const keepSingleUniq=!!orig?._uniq&&!(isPk&&pkSet.size===1)
            return {
              ...(orig?{
                domainId:orig.domainId,_generated:orig._generated?structuredClone(orig._generated):undefined,
                _type:orig._type,_default:orig._default,_check:orig._check,_comment:orig._comment,
                _auto:orig._auto,sources:orig.sources?structuredClone(orig.sources):undefined
              }:{}),
              id:uid('a'),
              name:attrName,
              pk:isPk,
              _pkOrder:isPk?rel.pk.indexOf(attrName):undefined,
              fk:false,
              _nn:isPk||!!orig?._nn,
              _uniq:keepSingleUniq,
              _ord:ord
            }
          })
          const colSet=new Set(attrs.map(a=>a.name))
          const colIdByName=new Map(attrs.map(a=>[a.name,a.id]))
          const pkSorted=rel.pk.slice().sort().join('\0')
          const uniqueGroups=(t._uniqueGroups||[])
            .filter(g=>g.length>0&&g.every(c=>colSet.has(c))&&g.slice().sort().join('\0')!==pkSorted)
            .map(g=>g.slice())
          const indexes=(t._indexes||[])
            .filter(ix=>ix.columns.length>0&&indexCols(ix).every(c=>colSet.has(c)))
            .map(ix=>{
              const rawIx=(ix.name||'idx_'+name.toLowerCase()+'_'+ix.columns.join('_').toLowerCase()).trim()
              let ixName=rawIx,k=2
              while(usedIndexNames.has(ixName.toLowerCase())){ixName=rawIx+'_'+k;k++}
              usedIndexNames.add(ixName.toLowerCase())
              const inc=(ix.include||[]).filter(c=>colSet.has(c))
              return {
                name:ixName,
                columns:ix.columns.slice(),
                ...(ix.directions?.length?{directions:ix.directions.slice()}:{}),
                unique:!!ix.unique,
                ...(ix.method?{method:ix.method}:{}),
                ...(ix.where?{where:ix.where}:{}),
                ...(inc.length?{include:inc}:{})
              }
            })
          const checks=(t._checks||[]).filter(rawCheck=>{
            const expr=typeof rawCheck==='string'?rawCheck:(rawCheck?.expr||'')
            if(!expr||!expr.trim())return false
            if(rels.length===1)return true
            const mentioned=refs(expr)
            return mentioned.every(cn=>colSet.has(cn))
          })
          const dependencies:{left:string[],right:string[]}[]=[]
          for(const fdStr of rel.fds||[]){
            const parts=fdStr.split(/→|->/)
            if(parts.length!==2)continue
            const left=parts[0].split(',').map(s=>colIdByName.get(s.trim())).filter((id):id is string=>!!id)
            const right=parts[1].split(',').map(s=>colIdByName.get(s.trim())).filter((id):id is string=>!!id)
            if(left.length&&right.length)dependencies.push({left,right})
          }
          const created:Table={
            id:uid('t'),
            name,
            attrs,
            atomic:true,
            dependencies,
            ...(relIdx===primaryIdx&&t.sources?{sources:structuredClone(t.sources)}:{}),
            ...(uniqueGroups.length?{_uniqueGroups:uniqueGroups}:{}),
            ...(indexes.length?{_indexes:indexes}:{}),
            ...(checks.length?{_checks:checks}:{}),
            ...(relIdx===primaryIdx&&t._comment?{_comment:t._comment}:{})
          }
          orderAttrs(created)
          return created
        })

        const warnings:string[]=[]
        const candidateTables=()=>[...otherTables,...nextTables]

        const attachOutgoing=(sub:Table,og:OutgoingGroup,destTable:Table,destColIds:string[],destColNames:string[])=>{
          const subCols=og.cols.map(c=>sub.attrs.find(a=>a.name===c.name))
          if(subCols.some(c=>!c))return false
          if(og.tableFk||subCols.some(c=>c!.fk)){
            const before=checkReferences(candidateTables(),WS.t).length
            const refs=sub.foreignKeys??=[]
            refs.push({
              ...(og.tableFk||og.meta),id:uid('fk'),
              columns:subCols.map(c=>c!.name),columnIds:subCols.map(c=>c!.id),
              refTable:destTable.name,refTableId:destTable.id,
              refColumns:destColNames.slice(),refColumnIds:destColIds.slice()
            })
            if(checkReferences(candidateTables(),WS.t).length>before){refs.pop();return false}
            return true
          }
          const group=uid('fk')
          const prevState=subCols.map(c=>({fk:c!.fk,_fk:c!._fk,_fkGroup:c!._fkGroup,_ord:c!._ord}))
          const baseOrd=Math.min(...subCols.map(c=>c!._ord??0))
          const errsBefore=checkReferences(candidateTables(),WS.t).length
          subCols.forEach((c,k)=>{
            c!.fk=true
            c!._fk={
              id:group,
              group,
              table:destTable.name,
              column:destColNames[k],
              tableId:destTable.id,
              columnId:destColIds[k],
              ...og.meta
            }
            if(subCols.length>1)c!._ord=baseOrd+k*0.001
          })
          orderAttrs(sub)
          if(checkReferences(candidateTables(),WS.t).length>errsBefore){
            subCols.forEach((c,k)=>{
              c!.fk=prevState[k].fk
              c!._fk=prevState[k]._fk
              c!._fkGroup=prevState[k]._fkGroup
              c!._ord=prevState[k]._ord
            })
            orderAttrs(sub)
            return false
          }
          return true
        }

        // Resolve target for each outgoing FK (external stays as-is; self-ref remaps to target sub-relation)
        const resolvedOutgoing=outgoingGroups.map(og=>{
          const holders=nextTables.filter(sub=>og.cols.every(c=>sub.attrs.some(a=>a.name===c.name)))
          if(!holders.length){
            warnings.push(`${t.name} (${og.cols.map(c=>c.name).join(', ')}) → ${og.targetTable.name} (${og.targetColNames.join(', ')})`)
            return null
          }
          let destTable=og.targetTable,destColIds=og.targetColIds,destColNames=og.targetColNames
          if(og.isSelf){
            const mapped=findTargetSubRelation(nextTables,og.targetColNames)
            if(!mapped){
              warnings.push(`${t.name} (${og.cols.map(c=>c.name).join(', ')}) → ${t.name} (${og.targetColNames.join(', ')})`)
              return null
            }
            destTable=mapped
            destColNames=og.targetColNames
            destColIds=og.targetColNames.map(cn=>mapped.attrs.find(a=>a.name===cn)!.id)
          }
          const pkHolders=holders.filter(sub=>{
            const pks=primaryFields(sub.attrs).map(a=>a.name)
            return pks.length===og.cols.length&&og.cols.every(c=>pks.includes(c.name))
          })
          return {og,holders,pkHolders,destTable,destColIds,destColNames,attached:false}
        }).filter((x):x is NonNullable<typeof x>=>!!x)

        // Stage 1: Attach outgoing FKs whose columns are the PK of a sub-relation first (so internal FKs chain cleanly)
        for(const item of resolvedOutgoing){
          if(item.pkHolders.length&&attachOutgoing(item.pkHolders[0],item.og,item.destTable,item.destColIds,item.destColNames)){
            item.attached=true
          }
        }

        // Stage 2: Wire safe internal FK links between decomposed tables when one contains another's exact PK
        for(let i=0;i<nextTables.length;i++){
          const child=nextTables[i]
          for(let j=0;j<nextTables.length;j++){
            if(i===j)continue
            const parent=nextTables[j]
            const parentPk=primaryFields(parent.attrs)
            if(!parentPk.length)continue
            const childCols=parentPk.map(p=>child.attrs.find(a=>a.name===p.name))
            if(childCols.some(c=>!c||c.fk))continue
            // Avoid linking identical PK tables in both directions
            const childPkNames=primaryFields(child.attrs).map(a=>a.name)
            if(childPkNames.length===parentPk.length&&childPkNames.every((n,k)=>n===parentPk[k].name)&&i<j)continue
            const group=uid('fk')
            const prevFks=childCols.map(c=>({fk:c!.fk,_fk:c!._fk,_fkGroup:c!._fkGroup,_ord:c!._ord}))
            const baseOrd=Math.min(...childCols.map(c=>c!._ord??0))
            const errsBefore=checkReferences(candidateTables(),WS.t).length
            childCols.forEach((c,k)=>{
              c!.fk=true
              c!._fk={id:group,group,table:parent.name,column:parentPk[k].name,tableId:parent.id,columnId:parentPk[k].id}
              if(childCols.length>1)c!._ord=baseOrd+k*0.001
            })
            orderAttrs(child)
            if(checkReferences(candidateTables(),WS.t).length>errsBefore){
              childCols.forEach((c,k)=>{
                c!.fk=prevFks[k].fk
                c!._fk=prevFks[k]._fk
                c!._fkGroup=prevFks[k]._fkGroup
                c!._ord=prevFks[k]._ord
              })
              orderAttrs(child)
            }
          }
        }

        // Stage 3: Attach remaining outgoing FKs to every holder whose columns were not internally FK-bound
        for(const item of resolvedOutgoing){
          if(item.attached)continue
          let okCount=0
          for(const sub of item.holders){
            if(attachOutgoing(sub,item.og,item.destTable,item.destColIds,item.destColNames))okCount++
          }
          if(!okCount){
            warnings.push(`${t.name} (${item.og.cols.map(c=>c.name).join(', ')}) → ${item.destTable.name} (${item.destColNames.join(', ')})`)
          }
        }

        // Validate every incoming target before touching any existing table.
        for(const inc of incomingGroups){
          if(!findTargetSubRelation(nextTables,inc.targetColNames))
            warnings.push(inc.owner.name+' → '+t.name+' ('+inc.targetColNames.join(', ')+')')
        }
        if(warnings.length){
          ui.toast(WS.t('Cannot preserve foreign key: ','Impossibile mantenere la chiave esterna: ','无法保留外键，已取消分解：')+warnings[0],'warn')
          return false
        }
        // Stage 4: Remap incoming FKs from OTHER tables that referenced t
        for(const inc of incomingGroups){
          const dest=findTargetSubRelation(nextTables,inc.targetColNames)
          if(dest){
            if(inc.tableFk){
              inc.tableFk.refTable=dest.name
              inc.tableFk.refTableId=dest.id
              inc.tableFk.refColumns=inc.targetColNames.slice()
              inc.tableFk.refColumnIds=inc.targetColNames.map(cn=>dest.attrs.find(a=>a.name===cn)!.id)
            }else{
              inc.cols.forEach((col,k)=>{
                const targetAttr=dest.attrs.find(a=>a.name===inc.targetColNames[k])!
                col._fk={
                  ...col._fk!,
                  table:dest.name,
                  column:targetAttr.name,
                  tableId:dest.id,
                  columnId:targetAttr.id
                }
              })
            }
          }
        }

        state.tables=[...state.tables.slice(0,idx),...nextTables,...state.tables.slice(idx+1)]
        state.checked=false
        renderTables();renderOut();clear()
          ui.toast(WS.t(
            `Applied ${mode.toUpperCase()} decomposition (${nextTables.length} tables)`,
            `Decomposizione ${mode.toUpperCase()} applicata (${nextTables.length} tabelle)`,
            `已应用 ${mode.toUpperCase()} 分解（生成 ${nextTables.length} 张表，可 Ctrl+Z 撤销）`
          ),'ok')
        return true
      },otherNames)
    }

    function openFieldEditor(t:Table,a:Field,bind:boolean){
      const original=state.tables
      designField(original,t,a,WS.t,uid,signal,()=>{
        if(original!==state.tables)return
        orderAttrs(t);state.checked=false;renderTables();renderOut();clear()
      },bind)
    }

    function openConstraintsFor(t:Table){
      const original=state.tables
      openConstraintsDialog(original,t,WS.t,uid,signal,()=>{
        if(original!==state.tables)return
        orderAttrs(t);state.checked=false;renderTables();renderOut();clear()
      })
    }

    function syncChipConstraintsButtons(){
      const label=WS.t('Constraints & Indexes','Vincoli e indici','约束与索引')
      for(const t of state.tables){
        const card=tablesEl.querySelector<HTMLElement>(`.tr-table[data-table="${CSS.escape(t.id)}"]`)
        const head=card?.querySelector<HTMLElement>('.tr-table-head')
        if(!head)continue
        const conCount=(t._indexes?.length||0)+(t._uniqueGroups?.length||0)+(t._checks?.length||0)+(t.foreignKeys?.length||0)+(t._comment?.trim()?1:0)
        let btn=head.querySelector<HTMLButtonElement>(':scope > button[data-tr-constraints]')
        if(!btn){
          btn=document.createElement('button')
          btn.type='button'
          btn.className='btn btn--sm tr-constraints-btn'
          const anchor=head.querySelector('[data-tr-fds],[data-del-table]')
          if(anchor)anchor.before(btn)
          else head.append(btn)
        }
        btn.dataset.trConstraints=t.id
        btn.textContent=label
        if(conCount){
          const badge=document.createElement('span')
          badge.className='tr-con-badge'
          badge.textContent=String(conCount)
          btn.append(badge)
        }
      }
    }

    function updateStats(){
      if(!viewRefs.trStats)return
      const tc=state.tables.length
      const cc=state.tables.reduce((sum,tb)=>sum+tb.attrs.length,0)
      const tWord=tc===1?WS.t('table','tabella','张表'):WS.t('tables','tabelle','张表')
      const cWord=cc===1?WS.t('col','colonna','列'):WS.t('cols','colonne','列')
      viewRefs.trStats.textContent=`${tc} ${tWord} · ${cc} ${cWord}`
    }

    function renderTables(){
      if(signal.aborted)return
      const feedback=beforeTables(tablesEl,state.tables)
      attrInputs.clear()
      if(tablesEl.hasAttribute('data-column-view')){
        pkLines=renderTableView(tablesEl,state.tables,{
          match,
          t:WS.t,
          exam:__EXAM__,
          inputs:attrInputs,
          onMutate:(t)=>{orderAttrs(t);state.checked=false;renderTables();renderOut();clear()},
          onEditField:(t,a,bind)=>openFieldEditor(t,a,bind),
          onDependencies:__EXAM__?undefined:(t)=>openDependenciesFor(t),
          onConstraints:(t)=>openConstraintsFor(t)
        })
      }else{
        tablesEl.style.removeProperty('position')
        pkLines=nkNodes.tables(tablesEl,state.tables,match,WS.t,attrInputs,!__EXAM__)
        syncChipConstraintsButtons()
      }
      updateStats()
      scheduleKeys()
      feedback?.()
    }

    const viewButton=document.createElement('button')
    viewButton.className='btn btn--sm tr-view-toggle'
    viewButton.type='button'
    viewButton.dataset.i18nSkip=''
    viewButton.setAttribute('aria-pressed','false')
    viewButton.textContent=WS.t('Table view','Vista tabella','表格视图')
    viewButton.addEventListener('click',()=>{
      hideMenu(true)
      viewButton.setAttribute('aria-pressed',String(tablesEl.toggleAttribute('data-column-view')))
      renderTables()
    },{signal})
    root.querySelector('.tr-head-actions [data-tr="add-table"]')?.before(viewButton)
    if(viewRefs.trOutToggle){
      const outToggle=viewRefs.trOutToggle
      const syncOutToggle=()=>{

        outToggle.setAttribute('aria-expanded',String(!collapsed))
        outToggle.setAttribute('aria-label',collapsed?WS.t('Expand output','Espandi output','展开输出栏'):WS.t('Collapse output','Comprimi output','收起输出栏'))
        outToggle.title=outToggle.getAttribute('aria-label')||''
      }
      const panel=viewRefs.trOutWrap
      let collapsed=panel.classList.contains('is-collapsed')
      syncOutToggle()
      let stop:((settle?:boolean)=>void)|undefined
      signal.addEventListener('abort',()=>stop?.(),{once:true})
      outToggle.addEventListener('click',()=>{
        const from=panel.offsetHeight
        stop?.(false)
        collapsed=!collapsed
        panel.style.removeProperty('height')
        panel.style.removeProperty('min-height')
        panel.classList.toggle('is-collapsed',collapsed)
        syncOutToggle()
        const motion=window.nkMotion
        if(!motion?.enabled('layout')||document.documentElement.hasAttribute('data-room-static'))return
        const to=panel.offsetHeight
        panel.classList.remove('is-collapsed')
        panel.style.minHeight='0'
        stop=motion.tween('layout',collapsed?205:275,t=>{
          if(t<1)panel.style.height=(from+(to-from)*t)+'px'
          else{
            panel.classList.toggle('is-collapsed',collapsed)
            panel.style.removeProperty('height')
            panel.style.removeProperty('min-height')
          }
        })
      },{signal})
      window.addEventListener('ddb:lang',syncOutToggle,{signal})
    }
    signal.addEventListener('abort',()=>{viewButton.remove();tablesEl.removeAttribute('data-column-view')},{once:true})
    const inputTable=(el:HTMLInputElement)=>tableById(el.dataset.tableName??el.dataset.attrInput??null)
    function append(inp:HTMLInputElement){
      const t=inputTable(inp)
      if(!t||!inp.value.trim())return
      addAttrs(t,inp.value)
      inp.value=''
      renderTables();renderOut();clear()
    }
    tablesEl.addEventListener('input',({target})=>{
      if(!(target instanceof HTMLInputElement)||!target.hasAttribute('data-table-name'))return
      const t=inputTable(target)
      if(t){t.name=target.value;clear();DDB.room.change('translater');drafts.schedule()}
    },{signal})
    tablesEl.addEventListener('change',({target})=>{
      if(target instanceof HTMLInputElement&&target.hasAttribute('data-table-name'))commit(inputTable(target),target)
    },{signal})
    tablesEl.addEventListener('focusout',({target})=>{
      if(target instanceof HTMLInputElement&&target.hasAttribute('data-attr-input'))append(target)
    },{signal})
    tablesEl.addEventListener('keydown',e=>{
      const inp=e.target
      if(!(inp instanceof HTMLInputElement)||e.isComposing)return
      const t=inputTable(inp)
      if(!t)return
      if(inp.hasAttribute('data-table-name')&&e.key==='Enter'){
        e.preventDefault();commit(t,inp)
      }else if(inp.hasAttribute('data-attr-input')&&(e.key===','||e.key==='Enter')){
        e.preventDefault();append(inp)
      }else return
      attrInputs.get(t.id)?.focus()
    },{signal})
    function entry(el:HTMLElement){
      const t=tableById(el.dataset.table??null)
      const a=t?.attrs.find(x=>x.id===el.dataset.chip)
      return t&&a?{t,a}:null
    }
    tablesEl.addEventListener('dblclick',async e=>{
      const chip=e.target instanceof Element&&e.target.closest<HTMLElement>('[data-chip]')
      if(!chip)return
      const current=entry(chip)
      if(!current)return
      e.preventDefault();e.stopPropagation();hideMenu()
      const name=(await ui.prompt({title:WS.t('Rename attribute','Rinomina attributo','重命名属性'),label:WS.t('Name','Nome','名称'),value:current.a.name}))?.trim()
      if(signal.aborted||!name||entry(chip)?.a!==current.a)return
      if(current.t.attrs.some(v=>v!==current.a&&v.name.toLowerCase()===name.toLowerCase())){
        ui.toast(WS.t('Duplicate column','Colonna duplicata','字段重名'),'warn')
        return
      }
      const before=current.a.name
      for(const row of state.tables){
        for(const col of row.attrs){
          if(!col.fk||!col._fk)continue
          const {t,a}=targetOf(state.tables,col._fk)
          if(t===current.t&&a===current.a)Object.assign(col._fk,{tableId:t.id,columnId:a.id,column:name})
        }
        for(const tfk of row.foreignKeys||[]){
          const resolved=resolveTableFk(state.tables,row,tfk)
          if(resolved.target===current.t){
            tfk.refColumns=tfk.refColumns.map((rc,i)=>resolved.targetCols[i]===current.a?name:rc)
          }
        }
      }
      for(const group of current.t._uniqueGroups||[])for(const [i,key] of group.entries())if(key===before)group[i]=name
      for(const idx of current.t._indexes||[]){
        idx.columns=idx.columns.map(v=>v===before?name:v)
        if(idx.include)idx.include=idx.include.map(v=>v===before?name:v)
      }
      for(const tfk of current.t.foreignKeys||[]){
        tfk.columns=tfk.columns.map((c,i)=>(tfk.columnIds?.[i]?tfk.columnIds[i]===current.a.id:c===before)?name:c)
      }
      current.a.name=name
      renderTables();renderOut();clear()
    },{signal})
    tablesEl.addEventListener('click',async e=>{
      if(!(e.target instanceof Element))return
      const chip=e.target.closest<HTMLElement>('[data-chip]')
      if(chip){
        e.stopPropagation()
        const current=entry(chip)
        if(!current)return
        if(menuFor?.a===current.a&&!menuEl.hidden)hideMenu()
        else openMenu(current.t,current.a,chip)
        return
      }
      const conBtn=e.target.closest<HTMLElement>('[data-tr-constraints]')
      if(conBtn){
        const tb=tableById(conBtn.dataset.trConstraints??null)
        if(tb){hideMenu();openConstraintsFor(tb)}
        return
      }
      const fdsBtn=!__EXAM__?e.target.closest<HTMLElement>('[data-tr-fds]'):null
      if(fdsBtn){
        const tb=tableById(fdsBtn.dataset.trFds??null)
        if(tb){hideMenu();openDependenciesFor(tb)}
        return
      }
      const del=e.target.closest<HTMLElement>('[data-del-table]')
      const tb=del&&tableById(del.dataset.delTable??null)
      if(!tb)return
      const ok=await confirmRemoval(WS.t,WS.t('Delete table "'+tb.name+'" and its attributes?','Eliminare la tabella "'+tb.name+'" e i suoi attributi?','删除表“'+tb.name+'”及其属性？'),{source:del!})
      if(signal.aborted||!ok||tableById(tb.id)!==tb)return
      state.tables=state.tables.filter(t=>t!==tb)
      renderTables();renderOut();clear()
    },{signal})
    function commit(t:Table|null, inp:HTMLInputElement) {
      if (!t) return;
      const raw = String(t.name || '').trim();
      const m = raw ? match(raw) : null;
      t.name = (m ? m.name : raw).toUpperCase();
      inp.value = t.name;
      renderTables(); renderOut(); clear();
    }

    let menuFor:MenuEntry|null=null;
    function openMenu(t:Table,a:Field,anchor:HTMLElement) {menuFor={t,a};nkMenus.chip(menuEl,t,a,anchor,ui,CHIP_POP,WS.t)}
    function hideMenu(immediate=false) {menuFor=null;nkMenus.hide(menuEl,!immediate,ui,CHIP_POP)}
    menuEl.addEventListener('click',e=>{
      const act=(e.target as Element).closest<HTMLElement>('[data-chip-act]')?.dataset.chipAct
      if(!__EXAM__&&menuFor&&act==='dependencies'){
        const {t}=menuFor
        hideMenu()
        openDependenciesFor(t)
        return
      }
      if(menuFor&&(act==='field-design'||act==='bind-fk'||act==='fk'&&!menuFor.a.fk)){
        const {t,a}=menuFor
        hideMenu()
        openFieldEditor(t,a,act!=='field-design')
        return
      }
      nkChipAction(act,menuFor,{tableById,hideMenu,ui,orderAttrs,state,renderTables,renderOut,clear})
    },{signal});
    document.addEventListener('click', function (e) {
      if (!menuEl.hidden && !(e.target as Element).closest('#trMenu') && !(e.target as Element).closest('[data-chip]')) hideMenu();
    },{signal});

    let dialect:HTMLSelectElement|undefined
    const activeDialect=()=>dialect?.value||state.dialect||'PostgreSQL'
    const activeDomains=():DomainDef[]|undefined=>{
      if(state.model?.domains?.length)return state.model.domains
      const hasBoundDomain=state.tables.some(tb=>tb.attrs.some(a=>!!a.domainId))
      if(hasBoundDomain){
        const wsDomains=WS.get?.('er')?.model?.domains
        if(wsDomains?.length)return wsDomains
      }
      return undefined
    }
    const exportDdl:TextExport=(tables,name,chosenDialect)=>{
      if(__EXAM__)return ''
      const d=chosenDialect||activeDialect()
      return generateDialectDdl(tables,name||'',d,activeDomains())
    }
    const exportMarkdown:TextExport=(tables,name,chosenDialect)=>markdownOf(tables,name,chosenDialect||activeDialect())
    function draftSnapshot(){
      const snapshot:Snapshot={
        model:state.model,
        tables:state.tables,
        ...(state.syncBaseline?{syncBaseline:state.syncBaseline}:{}),
        ...(state.annotations?.length?{annotations:state.annotations}:{})
      }
      if(!__EXAM__){
        snapshot.dialect=activeDialect()
        snapshot.sql=DDB.sqlUnlocked?.()?exportDdl(state.tables,state.model?.name):''
      }
      return snapshot
    }
    const drafts=editorPending(()=>DDB.room.guest,()=>DDB.draft.save('translater',draftSnapshot()))
    let source=state.model
    const history=DDB.createHistory({
      get:()=>state.tables,
      set:value=>{state.tables=value},
      limit:60
    })
    function trackTables(reset=false){
      if(reset||source!==state.model||DDB.room.active||DDB.room.guest){
        source=state.model
        history.reset()
      }else history.push()
    }
    function runHistory(redo:boolean){
      if(DDB.room.active)return
      trackTables()
      const moved=redo?history.redo():history.undo()
      if(moved){hideMenu();clear();renderTables();renderOut()}
      else ui.toast(redo?WS.t('Nothing to redo','Nulla da ripetere','没有可重做的操作'):WS.t('Nothing to undo','Nulla da annullare','没有可撤销的操作'),'info')
    }
    viewRefs.trUndo?.addEventListener('click',()=>runHistory(false),{signal})
    viewRefs.trRedo?.addEventListener('click',()=>runHistory(true),{signal})
    function openComments(){
      const targets:{id:string,label:string}[]=[]
      for(const tb of state.tables){
        const tLabel=tb.name||tb.id
        targets.push({id:tb.id,label:tLabel})
        for(const col of tb.attrs){
          targets.push({id:`${tb.id}:${col.id}`,label:`${tLabel}.${col.name||col.id}`})
        }
      }
      openAnnotationsDialog({
        title:WS.t('translatER comments','Commenti translatER','translatER 评论'),
        t:WS.t,
        signal,
        targets,
        selectedTargetId:menuFor?`${menuFor.t.id}:${menuFor.a.id}`:undefined,
        getAnnotations:()=>normalizeAnnotations(state.annotations),
        setAnnotations:next=>{
          state.annotations=next.length?next:undefined
          renderOut(false)
        },
        onLocate:targetId=>{
          const [tid,cid]=targetId.split(':')
          const el=cid
            ?tablesEl.querySelector<HTMLElement>(`[data-table="${CSS.escape(tid)}"][data-chip="${CSS.escape(cid)}"]`)
            :tablesEl.querySelector<HTMLElement>(`[data-table="${CSS.escape(tid)}"]`)
          el?.scrollIntoView({block:'center',behavior:'smooth'})
          el?.focus?.()
        }
      })
    }
    bindEditorKeys(root,'translater',{
      undo:()=>{if(!DDB.room.active)runHistory(false)},
      redo:()=>{if(!DDB.room.active)runHistory(true)},
      cancel:()=>{hideMenu()},
      'zoom-fit':()=>{tablesEl.scrollTo({top:0,left:0})},
      'zoom-selection':()=>{
        const active=menuFor?tablesEl.querySelector<HTMLElement>(`[data-table="${CSS.escape(menuFor.t.id)}"]`):tablesEl.querySelector<HTMLElement>('[data-table]')
        active?.scrollIntoView({block:'center'})
      },
      search:()=>{
        const input=root.querySelector<HTMLInputElement>('input[type="search"],[data-table-name]')
        input?.focus();input?.select?.()
      },
      comments:openComments
    },signal)
    function renderOut(animateSwitch=false,initial=false){
      if(signal.aborted)return
      const sample=window.nkRenderSample,start=sample?performance.now():0
      for(const row of state.tables){
        for(const col of row.attrs){
          if(!col.fk||!col._fk?.columnId)continue
          const {t,a}=targetOf(state.tables,col._fk)
          if(t&&a){col._fk.table=t.name;col._fk.column=a.name}
        }
        for(const tfk of row.foreignKeys||[]){
          const resolved=resolveTableFk(state.tables,row,tfk)
          if(tfk.columnIds?.length){
            tfk.columns=tfk.columns.map((c,i)=>resolved.sourceCols[i]?.name||c)
          }
          if(resolved.target){
            tfk.refTable=resolved.target.name
            if(tfk.refColumnIds?.length){
              tfk.refColumns=tfk.refColumns.map((rc,i)=>resolved.targetCols[i]?.name||rc)
            }
          }
        }
      }
      DDB.room.change('translater')
      if(initial&&!DDB.room.active&&!DDB.room.guest){
        source=state.model
        history.resume(WS.id+':translater')
      }else trackTables(initial)
      drafts.cancel()
      const snapshot=draftSnapshot()
      if(!DDB.room.guest)DDB.draft.save('translater',snapshot,initial)
      render(schemaView(state.tables),outSchemaEl)
      if(!__EXAM__){
        const ddl=snapshot.sql
        if(dialect)dialect.hidden=state.outMode!=='sql'||!DDB.sqlUnlocked?.()
        outSqlEl.textContent = ddl || '-- (empty)';
        outSqlEl.classList.toggle('is-empty', !ddl);
        var targetEl = state.outMode === 'sql' ? outSqlEl : outSchemaEl;
        if (animateSwitch && ui.switchPanel) {
          ui.switchPanel([outSchemaEl, outSqlEl], targetEl);
        } else {
          outSchemaEl.classList.toggle('hidden', state.outMode !== 'schema');
          outSqlEl.classList.toggle('hidden', state.outMode !== 'sql');
        }
        ;[viewRefs.out_schema,viewRefs.out_sql].filter(Boolean).forEach(function (tab) {
          var on = tab.getAttribute('data-tr-out') === state.outMode;
          tab.classList.toggle('active', on);
          tab.setAttribute('aria-selected', on ? 'true' : 'false');
        });
      }

      sample?.(start)
    }
    function clear(){
      state.issues=[];state.checked=false
      if(!__EXAM__)nkTools.validation(doneEl,null,WS.t)
    }
    function loadModel(m:unknown) {
      if(signal.aborted)return
      if(DDB.room.active){
        ui.toast(WS.t('Shared source follows designER','La sorgente segue designER','协作时源模型跟随 designER'),'warn');
        return;
      }
      const nextModel = norm(m);
      const sameModel = isSameErModel(state.model, nextModel);
      state.model = nextModel;
      if (!sameModel) {
        state.syncBaseline = Array.isArray(nextModel?.syncBaseline)
          ? structuredClone(nextModel.syncBaseline)
          : null;
      } else if (!state.syncBaseline && Array.isArray(nextModel?.syncBaseline)) {
        state.syncBaseline = structuredClone(nextModel.syncBaseline);
      }
      if(!state.tables.length)addTable('');
      state.checked = false;
      renderSrc(); renderTables(); renderOut(); clear();
    }

    function openSaved() {
      var list = store.list(KIND);
      if (!list.length) { ui.toast(WS.t('No saved ER models yet — save one in designER first','Nessun modello ER salvato — salvalo prima in designER','还没有保存的 ER 模型，请先在 designER 中保存'), 'warn'); return; }
      ui.modal({
        title:WS.t('Open saved ER model','Apri modello ER salvato','打开已保存的 ER 模型'),wide:true,
        actions:[{label:WS.t('Close','Chiudi','关闭'),onClick:close=>close()}],
        ...savedModels(list,util.fmtAgo,{
          primary:true,label:WS.t('Load','Carica','加载'),
          open(name,close){
            const rec=store.load(KIND,name)
            if(!rec){ui.toast(WS.t('Could not read the model','Impossibile leggere il modello','无法读取该模型'),'err');return}
            if(DDB.room.active)return loadModel(rec.model)
            loadModel(rec.model)
            ui.toast(WS.t('Loaded: ','Caricato: ','已加载：')+name,'ok')
            close()
          }
        })
      })
    }

    async function importJson() {
      var f = await DDB.io.pickFile('.json,.er,application/json');
      if (signal.aborted||!f) return;
      try {
        let data:unknown = JSON.parse(f.text);
        if (bridge.DDB_ER_ADAPT) data = bridge.DDB_ER_ADAPT(data);
        var model = norm(data && typeof data==='object' && 'model' in data ? data.model : data);
        if (!model || (!model.entities.length && !model.relationships.length)) { ui.toast(WS.t('This JSON does not contain an ER model','Questo JSON non contiene un modello ER','该 JSON 不包含有效的 ER 模型'), 'err'); return; }
        model.name = model.name || f.name.replace(/\.json$/i, '');
        if(DDB.room.active)return ui.toast(WS.t('Shared source follows designER','La sorgente segue designER','协作时源模型跟随 designER'),'warn');
        loadModel(model);
        ui.toast(WS.t('Imported: ','Importato: ','已导入：') + model.name, 'ok');
      } catch (e) { ui.toast(WS.t('Could not parse the JSON','Impossibile analizzare il file JSON','无法解析 JSON 文件'), 'err'); }
    }

    const commands:ToolServices={state,ui,io:DDB.io,active:DDB.room.active,t:WS.t,tablesEl,safeFileBase,
      clear,renderTables,renderOut,openSaved,importJson,textOf,markdownOf:exportMarkdown,addTable}
    if(!__EXAM__){
      const isSqlUnlocked=()=>!!DDB.sqlUnlocked?.()
      async function translateAll() {
        if (!state.model || !state.model.entities || !state.model.entities.length) { ui.toast(WS.t('Load an ER model first','Carica prima un modello ER','请先加载 ER 模型'), 'warn'); return; }
        var built;
        try { built = ERSCHEMA.build(state.model,true); } catch (e) { ui.toast(WS.t('Translate failed','Traduzione non riuscita','转换失败'), 'err'); return; }
        const previousTables=state.tables.filter(t=>t.name||t.attrs.length);
        const generated:Table[] = (built.tables || []).map(function (t) {
          const uniqueGroups=(t.uniqueGroups||[]).map(g=>(g||[]).map(x=>typeof x==='string'?x:x.name))
          const tb:Table = { id: uid('t'), sources:t.sources, name: String(t.name || ''), attrs: [], _uniqueGroups: uniqueGroups };
          (t.columns || []).forEach(function (c) {
            const fkObj=(c.fk && typeof c.fk === 'object')
              ? {
                  table: c.fk.table || '',
                  column: c.fk.column || '',
                  group: c.fk.group || '',
                  ...(c.fk.onDelete ? { onDelete: c.fk.onDelete } : {}),
                  ...(c.fk.onUpdate ? { onUpdate: c.fk.onUpdate } : {})
                }
              : null
            tb.attrs.push({
              id: uid('a'),
              name: c.name, sources:c.sources,
              pk: !!c.pk,
              fk: !!c.fk,
              _uniq: !!c.uniq,
              _type: c.type || '',
              _nn: !!c.nn,
              ...(c.default?{_default:c.default}:{}),
              ...(c.check?{_check:c.check}:{}),
              ...(c.autoIncrement?{_auto:true}:{}),
              ...(c.comment?{_comment:c.comment}:{}),
              _fk: fkObj,
              _ord: tb.attrs.length
            });
          });
          orderAttrs(tb);
          return tb;
        });

        const baseline=state.syncBaseline||state.model.syncBaseline||[]
        const versionStamp=JSON.stringify([state.model,state.tables,baseline])

        let mode:'merge'|'replace'='merge'
        let decisions:Record<string,MergeDecision>={}

        if(previousTables.length){
          const analysis=analyzeMerge3Way(baseline,previousTables,generated)
          const outcome=await openMergeDialog(analysis,WS.t,signal)
          if(!outcome||signal.aborted)return
          // Verify source and target version stamp right before commit to reject stale confirmation
          const liveBaseline=state.syncBaseline||state.model?.syncBaseline||[]
          if(versionStamp!==JSON.stringify([state.model,state.tables,liveBaseline])){
            ui.toast(WS.t('Model changed during review. Review again.','Modello modificato durante la revisione. Ricontrolla.','审核期间模型已变更，请重新打开核对。'),'warn')
            return
          }
          mode=outcome.mode
          if(outcome.mode==='merge')decisions=outcome.decisions
        }

        const backupTables=structuredClone(state.tables)
        const backupBaseline=state.syncBaseline?structuredClone(state.syncBaseline):null
        const backupModelBaseline=state.model?.syncBaseline?structuredClone(state.model.syncBaseline):undefined

        try{
          let nextTables:Table[]
          let nextBaseline:Table[]
          let mergeWarnings:string[]=[]
          if(mode==='replace'){
            nextTables=mergeSchema(previousTables,generated,false,uid)
            nextBaseline=structuredClone(nextTables)
          }else{
            const merged=applyMerge3Way(baseline,previousTables,generated,decisions,uid)
            nextTables=merged.tables
            nextBaseline=merged.nextBaseline
            mergeWarnings=merged.warnings.map(w=>w.message)
          }
          for(const tb of nextTables)orderAttrs(tb)
          // Commit as ONE undoable history entry (keep state.model object identity intact)
          state.tables=nextTables
          state.syncBaseline=nextBaseline
          if(state.model)state.model.syncBaseline=structuredClone(nextBaseline)
          state.checked = false
          renderTables(); renderOut(); clear()
          if(mergeWarnings.length){
            ui.toast(WS.t(
              `Synced ${state.tables.length} tables · ${mergeWarnings.length} dangling FK(s): ${mergeWarnings[0]}`,
              `Sincronizzate ${state.tables.length} tabelle · ${mergeWarnings.length} FK interrotte: ${mergeWarnings[0]}`,
              `已同步 ${state.tables.length} 张表 · 检测到 ${mergeWarnings.length} 处悬空外键：${mergeWarnings[0]}`
            ), 'warn')
          }else{
            ui.toast(WS.t(
              'Synced '+state.tables.length+' tables',
              'Sincronizzate '+state.tables.length+' tabelle',
              '已同步 '+state.tables.length+' 张表'
            ), 'ok')
          }
        }catch{
          // Full rollback on error
          state.tables=backupTables
          state.syncBaseline=backupBaseline
          if(state.model){
            if(backupModelBaseline!==undefined)state.model.syncBaseline=backupModelBaseline
            else delete state.model.syncBaseline
          }
          renderTables(); renderOut(); clear()
          ui.toast(WS.t('Schema merge failed — rolled back','Unione schema fallita — ripristinato','模式合并失败，已完整回滚'),'err')
        }
      }

      function validate() {
        const iss:Issue[]=[], seen:Record<string,boolean> = Object.create(null);
        for(const diag of inspectReferences(state.tables,WS.t))iss.push({lv:diag.level,msg:diag.message})
        state.tables.forEach(function (t, i) {
          var label = t.name || (WS.t('Table ','Tabella ','表 ') + (i + 1)), up = (t.name || '').toUpperCase();
          if (!t.name) iss.push({ lv: 'err', msg: WS.t('Table ' + (i + 1) + ' has no name.','La tabella ' + (i + 1) + ' non ha nome.','第 ' + (i + 1) + ' 张表未命名。') });
          else if (seen[up]) iss.push({ lv: 'err', msg: WS.t('Table name "' + t.name + '" is duplicated.','Il nome tabella "' + t.name + '" è duplicato.','表名“' + t.name + '”重复。') });
          seen[up] = true;
          if (!t.attrs.length) iss.push({ lv: 'err', msg: WS.t('Table "' + label + '" has no attributes yet.','La tabella "' + label + '" non ha ancora attributi.','表“' + label + '”还没有属性。') });
          const as:Record<string,boolean>=Object.create(null);
          t.attrs.forEach(function (a) {
            var au = (a.name || '').toUpperCase();
            if (!a.name) iss.push({ lv: 'err', msg: WS.t('Table "' + label + '" contains an empty attribute name.','La tabella "' + label + '" contiene un attributo senza nome.','表“' + label + '”包含未命名的属性。') });
            else if (as[au]) iss.push({ lv: 'err', msg: WS.t('Table "' + label + '": attribute "' + a.name + '" is duplicated.','Tabella "' + label + '": l\'attributo "' + a.name + '" è duplicato.','表“' + label + '”中属性“' + a.name + '”重复。') });
            as[au] = true;
          });
          if (!t.attrs.some(function (a) { return a.pk; })) iss.push({ lv: 'warn', msg: WS.t('Table "' + label + '" has no primary key (PK) yet.','La tabella "' + label + '" non ha ancora una chiave primaria (PK).','表“' + label + '”尚未设置主键 (PK)。') });
        });

        // Compare against derived relational schema from ERSCHEMA.build(model, true) using sources provenance first,
        // with normalized name fallback and 3NF/BCNF decomposition grouping.
        if (state.model) {
          let derived:Generated[]|null=null
          if (typeof ERSCHEMA!=='undefined' && typeof ERSCHEMA.build==='function') {
            try { derived = ERSCHEMA.build(state.model, true).tables || [] } catch { derived = null }
          }
          if (derived) {
            type ExpectedInfo={
              table:Generated
              srcIds:Set<string>
              colSrcIds:Set<string>
              colByNorm:Map<string,Generated['columns'][number]>
              lower:string
              norm:string
            }
            const expected:ExpectedInfo[]=derived.map(e=>{
              const colByNorm=new Map<string,Generated['columns'][number]>()
              const colSrcIds=new Set<string>()
              for(const c of e.columns||[]){
                colByNorm.set(normIdent(c.name),c)
                for(const id of erSourceIds(c.sources))colSrcIds.add(id)
              }
              return {
                table:e,
                srcIds:new Set(erSourceIds(e.sources)),
                colSrcIds,
                colByNorm,
                lower:String(e.name||'').trim().toLowerCase(),
                norm:normIdent(e.name)
              }
            })

            const matchedExpected=new Map<Table,ExpectedInfo>()
            const usedDirect=new Set<ExpectedInfo>()
            const byExpected=new Map<ExpectedInfo,Table[]>()
            const assign=(t:Table,exp:ExpectedInfo)=>{
              matchedExpected.set(t,exp)
              const list=byExpected.get(exp)||[]
              list.push(t)
              byExpected.set(exp,list)
            }

            // Pass 1: table-level ER provenance match
            for(const t of state.tables){
              const tSrc=erSourceIds(t.sources)
              if(!tSrc.length)continue
              const hit=expected.find(e=>!usedDirect.has(e)&&tSrc.some(id=>e.srcIds.has(id)))
              if(hit){assign(t,hit);usedDirect.add(hit)}
            }
            // Pass 2: exact case-insensitive or normalized table name match
            for(const t of state.tables){
              if(matchedExpected.has(t))continue
              const tl=String(t.name||'').trim().toLowerCase(),tn=normIdent(t.name)
              const hit=expected.find(e=>!usedDirect.has(e)&&e.lower===tl)
                ||expected.find(e=>!usedDirect.has(e)&&e.norm===tn)
              if(hit){assign(t,hit);usedDirect.add(hit)}
            }
            // Pass 3: column-level ER provenance overlap (handles 3NF/BCNF decomposed sub-relations)
            for(const t of state.tables){
              if(matchedExpected.has(t))continue
              const colSrc=t.attrs.flatMap(a=>erSourceIds(a.sources))
              if(!colSrc.length)continue
              const nonFkSrc=t.attrs.filter(a=>!a.fk).flatMap(a=>erSourceIds(a.sources))
              let best:ExpectedInfo|null=null,bestScore=0,bestNonFk=0
              for(const e of expected){
                const nonFkScore=nonFkSrc.filter(id=>e.colSrcIds.has(id)).length
                const score=colSrc.filter(id=>e.colSrcIds.has(id)).length
                if(nonFkScore>bestNonFk||(nonFkScore===bestNonFk&&score>bestScore)){
                  bestNonFk=nonFkScore;bestScore=score;best=e
                }
              }
              if(best&&bestScore>0)assign(t,best)
            }
            // Pass 4: decomposed sub-relations without provenance (linked by FK to a matched table with subset columns)
            let linkedMore=true
            while(linkedMore){
              linkedMore=false
              for(const t of state.tables){
                if(matchedExpected.has(t)||!t.attrs.length)continue
                const nonFk=t.attrs.filter(a=>!a.fk)
                if(!nonFk.length)continue
                const neighborExps=new Set<ExpectedInfo>()
                for(const a of t.attrs){
                  if(!a.fk||!a._fk)continue
                  const tgt=targetOf(state.tables,a._fk).t
                  const exp=tgt?matchedExpected.get(tgt as Table):undefined
                  if(exp)neighborExps.add(exp)
                }
                for(const tfk of t.foreignKeys||[]){
                  const tgt=resolveTableFk(state.tables,t,tfk).target
                  const exp=tgt?matchedExpected.get(tgt as Table):undefined
                  if(exp)neighborExps.add(exp)
                }
                for(const other of state.tables){
                  const exp=matchedExpected.get(other)
                  if(!exp)continue
                  if(other.attrs.some(a=>a.fk&&targetOf(state.tables,a._fk).t===t)||(other.foreignKeys||[]).some(tfk=>resolveTableFk(state.tables,other,tfk).target===t))neighborExps.add(exp)
                }
                for(const exp of neighborExps){
                  if(nonFk.every(a=>exp.colByNorm.has(normIdent(a.name)))){
                    assign(t,exp);linkedMore=true;break
                  }
                }
              }
            }

            // Warn on tables with no match in the derived relational schema
            state.tables.forEach((t,i)=>{
              if(matchedExpected.has(t))return
              const label=t.name||(WS.t('Table ','Tabella ','表 ')+(i+1))
              iss.push({lv:'warn',msg:WS.t(
                'Table "'+label+'" does not match any table derived from the ER model.',
                'La tabella "'+label+'" non corrisponde ad alcuna tabella derivata dal modello ER.',
                '表“'+label+'”在 ER 推导的关系模式中没有对应表。'
              )})
            })

            // Validate attributes across each matched expected table (union of decomposed peers)
            for(const [exp,group] of byExpected){
              const coveredSrcIds=new Set<string>()
              const coveredNorms=new Set<string>()
              const fkTargets=new Set<string>()
              for(const t of group){
                for(const a of t.attrs){
                  coveredNorms.add(normIdent(a.name))
                  for(const id of erSourceIds(a.sources))coveredSrcIds.add(id)
                  if(a.fk&&a._fk){
                    const tgt=targetOf(state.tables,a._fk)
                    const tgtExp=tgt.t?matchedExpected.get(tgt.t as Table):undefined
                    const tgtTableNorm=tgtExp?tgtExp.norm:normIdent(tgt.t?.name||a._fk.table)
                    const tgtColNorm=normIdent(tgt.a?.name||a._fk.column)
                    if(tgtTableNorm&&tgtColNorm)fkTargets.add(tgtTableNorm+'.'+tgtColNorm)
                  }
                }
                for(const tfk of t.foreignKeys||[]){
                  const resolved=resolveTableFk(state.tables,t,tfk)
                  const tgtExp=resolved.target?matchedExpected.get(resolved.target as Table):undefined
                  const tgtTableNorm=tgtExp?tgtExp.norm:normIdent(resolved.target?.name||tfk.refTable)
                  tfk.refColumns.forEach((rc,k)=>{
                    const tgtColNorm=normIdent(resolved.targetCols[k]?.name||rc)
                    if(tgtTableNorm&&tgtColNorm)fkTargets.add(tgtTableNorm+'.'+tgtColNorm)
                  })
                }
              }
              for(const t of group){
                const label=t.name||'?'
                const tableFkColNames=new Set((t.foreignKeys||[]).flatMap(tfk=>tfk.columns))
                for(const a of t.attrs){
                  if(a.fk||tableFkColNames.has(a.name))continue
                  const bySrc=erSourceIds(a.sources).some(id=>exp.colSrcIds.has(id))
                  const byNorm=exp.colByNorm.has(normIdent(a.name))
                  if(!bySrc&&!byNorm){
                    iss.push({lv:'err',msg:WS.t(
                      'Table "'+label+'": attribute "'+a.name+'" does not exist in the ER entity/relationship. (FK columns are exempt.)',
                      'Tabella "'+label+'": l\'attributo "'+a.name+'" non esiste nell\'entità/associazione ER (le FK sono escluse).',
                      '表“'+label+'”的属性“'+a.name+'”不在 ER 实体/关系中（外键列除外）。'
                    )})
                  }
                }
              }
              const groupLabel=group.map(g=>g.name||'?').join(' / ')
              for(const ec of exp.table.columns||[]){
                const bySrc=erSourceIds(ec.sources).some(id=>coveredSrcIds.has(id))
                const byNorm=coveredNorms.has(normIdent(ec.name))
                const byFk=!!(ec.fk&&typeof ec.fk==='object'&&fkTargets.has(normIdent(ec.fk.table)+'.'+normIdent(ec.fk.column)))
                if(!bySrc&&!byNorm&&!byFk){
                  iss.push({lv:'err',msg:WS.t(
                    'Table "'+groupLabel+'" is missing attribute "'+ec.name+'" from the ER model.',
                    'Alla tabella "'+groupLabel+'" manca l\'attributo "'+ec.name+'" dal modello ER.',
                    '表“'+groupLabel+'”缺少 ER 模型中的属性“'+ec.name+'”。'
                  )})
                }
              }
            }

            const miss=expected.filter(e=>!byExpected.has(e))
            if(miss.length){
              iss.push({lv:'info',msg:WS.t(
                'The derived ER schema has '+miss.length+' table(s) not present in the schema: ',
                'Lo schema ER derivato ha '+miss.length+' tabelle non presenti nello schema: ',
                '由 ER 模型推导的关系模式中还有 '+miss.length+' 张表未出现：'
              )+miss.map(e=>e.table.name).join(', ')+'.'})
            }
          } else {
            const idx=names()
            state.tables.forEach((t,i)=>{
              const label=t.name||(WS.t('Table ','Tabella ','表 ')+(i+1))
              if(!match(t.name))iss.push({lv:'warn',msg:WS.t('Table "'+label+'" has no matching entity or relationship in the ER model (case-insensitive).','La tabella "'+label+'" non corrisponde ad alcuna entità o associazione ER.','表“'+label+'”在 ER 模型中没有对应的实体或关系（不区分大小写）。')})
            })
            const miss=idx.filter(x=>!state.tables.some(t=>t.name.toUpperCase()===x.name.toUpperCase()))
            if(miss.length)iss.push({lv:'info',msg:WS.t('The model has '+miss.length+' names not present in the schema: ','Nel modello ci sono '+miss.length+' elementi non presenti nello schema: ','ER 模型中还有 '+miss.length+' 个对象未出现在关系模式中：')+miss.map(x=>x.name).join(', ')+'.'})
          }
        }
        if (!state.tables.length) iss.push({ lv: 'err', msg: WS.t('No tables yet — press + Table or import a model.','Nessuna tabella — premi + Tabella o importa un modello.','暂无表，请点击「+ 表」或导入 ER 模型。') });
        return iss;
      }

      function renderDone(){nkTools.validation(doneEl,state.checked?state.issues:null,WS.t);if(state.checked)window.nkMotion?.enter(doneEl,'panel')}
      window.addEventListener('ddb:sql-unlock', function () {
        if (!isSqlUnlocked() && state.outMode === 'sql') {
          state.outMode = 'schema';
        }
        renderOut(false);
      },{signal});

      const ddlButton=document.createElement('button')
      ddlButton.type='button'
      ddlButton.className='btn btn--sm'
      ddlButton.dataset.i18nSkip=''
      ddlButton.textContent=WS.t('Import DDL','Importa DDL','导入 DDL')
      ddlButton.hidden=!isSqlUnlocked()
      const diagramImportBtn=document.createElement('button')
      diagramImportBtn.type='button'
      diagramImportBtn.className='btn btn--sm'
      diagramImportBtn.dataset.i18nSkip=''
      diagramImportBtn.textContent=WS.t('Import DBML / Mermaid…','Importa DBML / Mermaid…','导入 DBML / Mermaid…')
      diagramImportBtn.hidden=!isSqlUnlocked()
      const codeExportBtn=document.createElement('button')
      codeExportBtn.type='button'
      codeExportBtn.className='btn btn--sm'
      codeExportBtn.dataset.i18nSkip=''
      codeExportBtn.textContent=WS.t('Export Code…','Esporta codice…','导出代码…')
      codeExportBtn.hidden=!isSqlUnlocked()
      window.addEventListener('ddb:sql-unlock',()=>{
        const unlocked=isSqlUnlocked()
        ddlButton.hidden=!unlocked
        diagramImportBtn.hidden=!unlocked
        codeExportBtn.hidden=!unlocked
      },{signal})
      ddlButton.addEventListener('click',()=>{
        if(!isSqlUnlocked())return
        importDDL(()=>state.tables,uid,WS.t,signal,(tables,importMode:ImportDdlMode)=>{
          if(signal.aborted||!isSqlUnlocked())return false
          const previous=state.tables
          for(const tb of tables)orderAttrs(tb)
          try{
            state.tables=tables
            state.checked=false
            renderTables();renderOut();clear()
          }catch(error){
            state.tables=previous
            renderTables();renderOut()
            throw error
          }
          ui.toast(
            importMode==='replace'
              ?WS.t(`Replaced schema with ${tables.length} imported table(s)`,`Schema sostituito con ${tables.length} tabelle importate`,`已用导入的 ${tables.length} 张表替换当前模式`)
              :importMode==='merge'
                ?WS.t(`Merged ${tables.length} imported table(s)`,`Unite ${tables.length} tabelle importate`,`已按表名合并 ${tables.length} 张表`)
                :WS.t(`Imported ${tables.length} table(s)`,`Importate ${tables.length} tabelle`,`已追加导入 ${tables.length} 张表`),
            'ok'
          )
          return true
        })
      },{signal})
      diagramImportBtn.addEventListener('click',()=>{
        if(!isSqlUnlocked())return
        importDiagramDialog(WS.t,()=>state.tables,uid,(tables,importMode)=>{
          if(signal.aborted||!isSqlUnlocked())return false
          if(importMode==='replace'){
            state.tables=tables
          }else{
            state.tables=[...state.tables.filter(t=>t.name||t.attrs.length),...tables]
          }
          for(const tb of state.tables)orderAttrs(tb)
          state.checked=false
          renderTables();renderOut();clear()
          ui.toast(
            importMode==='replace'
              ?WS.t(`Replaced schema with ${tables.length} imported table(s)`,`Schema sostituito con ${tables.length} tabelle importate`,`已用导入的 ${tables.length} 张表替换当前模式`)
              :WS.t(`Imported ${tables.length} table(s)`,`Importate ${tables.length} tabelle`,`已追加导入 ${tables.length} 张表`),
            'ok'
          )
          return true
        },signal)
      },{signal})
      codeExportBtn.addEventListener('click',()=>{
        if(!isSqlUnlocked())return
        const validTables=state.tables.filter(t=>t.name||t.attrs.length)
        if(!validTables.length){
          ui.toast(WS.t('Add at least one table first.','Aggiungi prima almeno una tabella.','请先添加至少一张表。'),'warn')
          return
        }
        const targets=CODEGEN_TARGETS.filter(x=>x.supportsTables)
        const dialog=document.createElement('dialog')
        dialog.className='ws-dialog'
        const target=ref<CodegenTarget>('prisma')
        const output=ref('')
        const sync=()=>{
          try{
            output.value=exportCode({tables:validTables,name:state.model?.name||'Schema'},target.value,{dialect:activeDialect()})
          }catch(e){
            output.value=e instanceof Error?e.message:String(e)
          }
        }
        sync()
        const app=defineComponent(()=>()=>h('div',{style:'display:grid;gap:12px;min-width:min(620px,92vw)'},[
          h('h2',WS.t('Export Code (translatER)','Esporta codice (translatER)','导出代码 (translatER)')),
          h('div',{class:'ws-row',style:'gap:10px;align-items:center;flex-wrap:wrap'},[
            h('label',{style:'display:flex;align-items:center;gap:6px;font-size:13px'},[
              WS.t('Target','Formato','目标格式'),
              h('select',{
                value:target.value,
                'aria-label':WS.t('Target','Formato','目标格式'),
                onChange:(e:Event)=>{target.value=(e.target as HTMLSelectElement).value as CodegenTarget;sync()}
              },targets.map(item=>h('option',{value:item.id},item.label)))
            ])
          ]),
          h('pre',{class:'code',style:'margin:0;white-space:pre;overflow:auto;max-height:46vh;font-size:11.5px;line-height:1.45'},output.value),
          h('div',{class:'ws-row',style:'justify-content:flex-end;gap:8px'},[
            h('button',{type:'button',class:'btn',onClick:()=>closeDialog(dialog)},WS.t('Close','Chiudi','关闭')),
            h('button',{type:'button',class:'btn',onClick:()=>{
              void DDB.io.copy(output.value).then(ok=>ui.toast(ok?WS.t('Copied code','Codice copiato','已复制代码'):WS.t('Copy failed','Copia non riuscita','复制失败'),ok?'ok':'err'))
            }},WS.t('Copy','Copia','复制')),
            h('button',{type:'button',class:'btn btn--primary',onClick:()=>{
              const meta=targets.find(x=>x.id===target.value)
              const base=safeFileBase(state.model?.name||'schema')
              DDB.io.download(base+(meta?.ext||'.txt'),output.value,meta?.mime||'text/plain',true)
            }},WS.t('Download','Scarica','下载'))
          ])
        ]))
        const destroy=()=>{signal.removeEventListener('abort',destroy);render(null,dialog);dialog.remove()}
        dialog.onclose=destroy
        signal.addEventListener('abort',destroy,{once:true})
        document.body.append(dialog);render(h(app),dialog);showDialog(dialog)
      },{signal})
      root.querySelector('[data-tr="import"]')?.after(ddlButton,diagramImportBtn)
      root.querySelector('.tr-exports .dd-file-pop')?.append(codeExportBtn)
      const snapshot:{tables?:Table[]}={}
      const lab=document.createElement('button')
      lab.type='button'
      lab.className=ddlButton.className
      lab.textContent='SQLite · 4NF'
      lab.hidden=!isSqlUnlocked()
      window.addEventListener('ddb:sql-unlock',()=>{lab.hidden=!isSqlUnlocked()},{signal})
      lab.onclick=()=>{
        if(isSqlUnlocked())designLab(lab,state.tables,state.model?.name||'Schema',exportDdl(state.tables,state.model?.name,'SQLite'),WS.t,signal,uid,snapshot)
      }
      diagramImportBtn.after(lab)
      signal.addEventListener('abort',()=>{ddlButton.remove();diagramImportBtn.remove();codeExportBtn.remove();lab.remove()},{once:true})

      dialect=document.createElement('select')
      dialect.hidden=true
      dialect.setAttribute('aria-label',WS.t('SQL dialect','Dialetto SQL','SQL 方言'))
      for(const name of SQL_DIALECTS)dialect.add(new Option(name,name))
      dialect.addEventListener('change',()=>{
        state.dialect=dialect!.value
        if(isSqlUnlocked())renderOut(false)
      },{signal})
      viewRefs.out_sql?.parentElement?.after(dialect)
      signal.addEventListener('abort',()=>dialect?.remove(),{once:true})
      window.addEventListener('ddb:lang',()=>{
        ddlButton.textContent=WS.t('Import DDL','Importa DDL','导入 DDL')
        diagramImportBtn.textContent=WS.t('Import DBML / Mermaid…','Importa DBML / Mermaid…','导入 DBML / Mermaid…')
        codeExportBtn.textContent=WS.t('Export Code…','Esporta codice…','导出代码…')
        dialect?.setAttribute('aria-label',WS.t('SQL dialect','Dialetto SQL','SQL 方言'))
        if(state.checked){state.issues=validate();renderDone()}
      },{signal})
      Object.assign(commands,{isSqlUnlocked,translateAll,renderDone,validate,loadModel,sampleModel,ddlOf:exportDdl})
    }
    const exportSvgBtn=document.createElement('button')
    exportSvgBtn.type='button'
    exportSvgBtn.className='btn btn--sm'
    exportSvgBtn.dataset.i18nSkip=''
    exportSvgBtn.textContent=WS.t('Export SVG','Esporta SVG','导出 SVG')
    exportSvgBtn.addEventListener('click',()=>{
      const valid=state.tables.filter(t=>t.name||t.attrs.length)
      if(!valid.length){ui.toast(WS.t('No tables to export.','Nessuna tabella da esportare.','暂无可导出的表。'),'warn');return}
      const svg=exportTranslaterSvg(valid,state.model?.name||'Relational Schema')
      DDB.io.download(safeFileBase(state.model?.name||'relational-schema')+'.svg',svg,'image/svg+xml',true)
    },{signal})
    const exportPngBtn=document.createElement('button')
    exportPngBtn.type='button'
    exportPngBtn.className='btn btn--sm'
    exportPngBtn.dataset.i18nSkip=''
    exportPngBtn.textContent=WS.t('Export PNG','Esporta PNG','导出 PNG')
    exportPngBtn.addEventListener('click',async()=>{
      const valid=state.tables.filter(t=>t.name||t.attrs.length)
      if(!valid.length){ui.toast(WS.t('No tables to export.','Nessuna tabella da esportare.','暂无可导出的表。'),'warn');return}
      try{
        const svg=exportTranslaterSvg(valid,state.model?.name||'Relational Schema')
        const blob=await svgToPngBlob(svg,2)
        if(signal.aborted)return
        downloadBlob(safeFileBase(state.model?.name||'relational-schema')+'.png',blob)
        ui.toast(WS.t('Exported PNG','PNG esportato','已导出 PNG'),'ok')
      }catch{
        ui.toast(WS.t('PNG export failed','Esportazione PNG non riuscita','导出 PNG 失败'),'err')
      }
    },{signal})
    const commentsBtn=document.createElement('button')
    commentsBtn.type='button'
    commentsBtn.className='btn btn--sm'
    commentsBtn.dataset.i18nSkip=''
    commentsBtn.dataset.act='comments'
    commentsBtn.textContent=WS.t('Comments','Commenti','评论')
    commentsBtn.addEventListener('click',()=>{openComments()},{signal})
    root.querySelector('.dd-file-pop')?.append(commentsBtn)
    root.querySelector('.tr-exports .dd-file-pop')?.append(exportSvgBtn,exportPngBtn)
    signal.addEventListener('abort',()=>{commentsBtn.remove();exportSvgBtn.remove();exportPngBtn.remove()},{once:true})
    window.addEventListener('ddb:lang',()=>{
      commentsBtn.textContent=WS.t('Comments','Commenti','评论')
      exportSvgBtn.textContent=WS.t('Export SVG','Esporta SVG','导出 SVG')
      exportPngBtn.textContent=WS.t('Export PNG','Esporta PNG','导出 PNG')
      viewButton.textContent=WS.t('Table view','Vista tabella','表格视图')
      if(viewRefs.trUndo)viewRefs.trUndo.title=WS.t('Undo (Ctrl+Z)','Annulla (Ctrl+Z)','撤销 (Ctrl+Z)')
      if(viewRefs.trRedo)viewRefs.trRedo.title=WS.t('Redo (Ctrl+Y)','Ripeti (Ctrl+Y)','重做 (Ctrl+Y)')
      renderSrc();renderTables();renderOut(false)
    },{signal})
    root.addEventListener('click',e=>{
      if(!(e.target instanceof Element))return
      commands.active=DDB.room.active
      nkCommands.translater(e.target,commands)
    },{signal})
    function consumeHandoff(model:unknown) {
      if (!model) return;
      bridge.DDB_TR_HANDOFF = null;
      if(DDB.room.active)return;
      loadModel(model);
      ui.toast(WS.t('Loaded model from designER','Modello caricato da designER','已从 designER 加载模型'), 'ok');
    }

    const previous=DDB.draft.load('translater');
    if(previous && Array.isArray(previous.tables)){
      state.tables=previous.tables;
      state.model=previous.model;
      state.syncBaseline=previous.syncBaseline||previous.model?.syncBaseline||null;
      state.annotations=Array.isArray(previous.annotations)?normalizeAnnotations(previous.annotations):undefined;
      if(typeof previous.dialect==='string'&&(SQL_DIALECTS as readonly string[]).includes(previous.dialect)){
        state.dialect=previous.dialect;
        if(dialect)dialect.value=previous.dialect;
      }
    }else addTable('');
    renderTables(); renderSrc(); renderOut(false, true);
    DDB.room.attach('translater',{
      root,
      read:()=>structuredClone({tables:state.tables,...(state.annotations?.length?{annotations:state.annotations}:{})}),
      snapshot:()=>structuredClone({tables:state.tables,model:state.model,...(state.syncBaseline?{syncBaseline:state.syncBaseline}:{}),...(state.annotations?.length?{annotations:state.annotations}:{})}),
      write(value){state.tables=value?.tables||[];state.annotations=Array.isArray((value as Snapshot)?.annotations)?normalizeAnnotations((value as Snapshot).annotations):undefined;clear();renderTables();renderOut()},
      source(m){state.model=norm(m);renderSrc();clear()},
      restore(saved){state.model=saved.model;state.tables=saved.tables;state.syncBaseline=saved.syncBaseline||saved.model?.syncBaseline||null;state.annotations=Array.isArray(saved.annotations)?normalizeAnnotations(saved.annotations):undefined;clear();renderSrc();renderTables();renderOut()},
      busy:()=>root.isConnected && root.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement && document.activeElement.matches('[data-attr-input]') && !!document.activeElement.value
    });
    if (bridge.DDB_TR_HANDOFF) consumeHandoff(bridge.DDB_TR_HANDOFF);
    window.addEventListener('ddb:translater-load', function (ev) {
      var m = (ev instanceof CustomEvent&&ev.detail?.model) || bridge.DDB_TR_HANDOFF;
      if (m) consumeHandoff(m);
    },{signal});
    return ()=>{
      events.abort()
      keySize.disconnect()
      cancelAnimationFrame(frame)
      render(null,tablesEl)
      drafts.dispose()
      render(null,outSchemaEl)
      root.replaceChildren()
    }
  }

DDB.registerTool('translater',{title:'translatER · ER → schema',mount:editorLifetime(mount)})
