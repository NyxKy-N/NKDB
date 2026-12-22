import {importDDL} from './tr-import'
import {analyzeMerge3Way,applyMerge3Way,mergeSchema,type MergeChoice,type MergeDecision,type MergeItem} from './schema-merge'
import {dependencyDialog,type AppliedRelation} from './tr-dependencies'
import {designField,checkReferences,inspectReferences,targetOf,type Reference} from './tr-reference'
import {SQL_DIALECTS,generateDialectDdl,renderTableView,type Field as TableField,type Table as TableModel} from './tables'
import {confirmRemoval} from './removal'
import {beforeTables} from './tool-feedback'
import {showDialog,closeDialog} from './dialog-motion'
import {dialogOpen} from './dialog-open'
import {savedModels} from './saved-models'
import {editorLifetime} from './editor-lifetime'
import {editorPending} from './editor-pending'
import {h,ref,render,Fragment,defineComponent,type VNode} from 'vue'

declare const __EXAM__:boolean
type Translate=(en:string,it:string,zh:string)=>string
type RefPair=Reference
type Sources={tool:'er',id:string,name:string,type?:string,role?:string}[]
type Field=TableField&{sources?:Sources}
type Table=TableModel&{sources?:Sources}
type Source={name:string,entities:unknown[],relationships:unknown[],syncBaseline?:Table[]}
type Issue={lv:'err'|'warn'|'info',msg:string}
type Snapshot={tables:Table[],model:Source|null,sql?:string,syncBaseline?:Table[]|null}
type State=Snapshot&{checked:boolean,issues:Issue[],outMode:'schema'|'sql'}
type MenuEntry={t:Table,a:Field}
type SourceName={name:string,attrs:{name:string}[]}
type Generated={sources?:Sources,name:string,uniqueGroups?:string[][],columns:{sources?:Sources,name:string,pk?:boolean,fk?:RefPair|boolean,uniq?:boolean,type?:string,nn?:boolean}[]}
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
  createHistory(opts:{get():Table[],set(value:Table[]):void,limit:number}):{push():void,reset():void,undo():boolean,redo():boolean}
  sqlUnlocked?:()=>boolean
  store:{list:(kind:string)=>{name:string,savedAt:number}[],load:(kind:string,name:string)=>{model:unknown}|null}
  io:{pickFile:(accept:string)=>Promise<{name:string,text:string}|null>}
  draft:{load:(kind:string)=>Snapshot|null,save:(kind:string,obj:Snapshot,initial?:boolean)=>void}
  room:{guest:boolean,active:boolean,change:(kind:string)=>void,attach:(kind:string,adapter:{
    root:HTMLElement,read:()=>Pick<Snapshot,'tables'>,snapshot:()=>Snapshot,write:(data:Pick<Snapshot,'tables'>)=>void,
    source:(model:unknown)=>void,restore:(data:Snapshot)=>void,busy:()=>boolean
  })=>void}
}
declare const WS:{t:Translate}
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
  const field=(a:Field,single=false,grouped=false)=>h('span',{
    class:['tr-rel-attr',{'tr-rel-pk':a.pk,'tr-rel-fk':a.fk}],
    title:a._fk?.table?'FK → '+nkSchemaExport.sqlName(a._fk.table)+'.'+a._fk.column:undefined
  },[a.name,single?tag('(PK)'):null,a.fk&&!grouped?tag('(FK)'):null,a._uniq?tag('(UQ)'):null])
  const group=(kind:'pk'|'fk',nodes:VNode[],title?:string)=>h('span',{class:'tr-rel-'+kind+'-grp',title},
    ['(',h('span',{class:'tr-rel-grp-in'},comma(nodes)),')',tag('('+kind.toUpperCase()+')')])
  const grouped=(attrs:Field[])=>nkSchemaExport.groupAttrsByFk(attrs).map(item=>item.type==='fkGroup'
    ?group('fk',item.attrs.map(a=>field(a,false,true)),item.table?'FK → '+item.table+' ('+item.attrs.map(a=>a._fk?.column||a.name).join(', ')+')':undefined)
    :field(item.attr))
  const fk:VNode[]=[],uq:VNode[]=[]
  const rows=tables.filter(t=>t.name||t.attrs.length).map(t=>{
    const pk=t.attrs.filter(a=>a.pk),parts=grouped(t.attrs.filter(a=>!a.pk))
    if(pk.length)parts.unshift(pk.length===1?field(pk[0],true):group('pk',grouped(pk)))
    const name=t.name||'?'
    for(const f of nkSchemaExport.collectTableFkRefs(t)){
      const ref=(cols:string[])=>cols.length>1?' ('+cols.join(', ')+')':'.'+cols[0]
      fk.push(h('div',[h('code',name+ref(f.cols)),' → ',h('code',f.target+ref(f.refs))]))
    }
    for(const fields of [t.attrs.filter(a=>a._uniq).map(a=>a.name),...t._uniqueGroups||[]]){
      if(fields?.length)uq.push(h('div',[h('code',name+' ('+fields.join(', ')+')')]))
    }
    return h('div',{class:'tr-rel-line',key:t.id},[h('span',{class:'tr-rel-name'},name),' ',
      h('span',{class:'tr-rel-p'},'('),...comma(parts),h('span',{class:'tr-rel-p'},')')])
  })
  if(!rows.length)return h('div',{class:'tr-out-empty'},WS.t('(empty)','(vuoto)','（空）'))
  const meta=(label:string,children:VNode[])=>h('div',{class:'tr-out-meta'},[h('b',label),...children])
  if(fk.length)rows.push(meta(WS.t('Foreign keys','Chiavi esterne','外键'),fk))
  if(uq.length)rows.push(meta(WS.t('Unique','Univoco','唯一约束'),uq))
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
      !analysis.hasChanges
        ?h('p',{style:'margin:0;opacity:.85'},t('Relational schema is already synchronized with the ER model. Manual edits are preserved.','Lo schema relazionale è già sincronizzato con il modello ER. Le modifiche manuali sono conservate.','关系模式已与当前 ER 模型同步，现有手工修改均已保留。'))
        :h('div',{style:'display:grid;gap:10px;max-height:46vh;overflow:auto;padding-inline-end:4px'},[
          analysis.conflicts.length?h('div',{style:'display:grid;gap:6px'},[
            h('b',{style:'color:var(--danger);font-size:13px'},t('Conflicts requiring decision','Conflitti da risolvere','需要决策的冲突')),
            ...analysis.conflicts.map(renderItem)
          ]):null,
          analysis.safe.length?h('div',{style:'display:grid;gap:6px'},[
            h('b',{style:'font-size:13px'},t('Safe ER updates','Aggiornamenti ER sicuri','安全的 ER 自动更新')),
            ...analysis.safe.map(renderItem)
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
        }},t('Apply merge','Applica unione','应用三方合并'))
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
      dependencyDialog(t,WS.t,signal,()=>{
        if(state.tables.includes(t)){renderOut();clear()}
      },(mode,rels:AppliedRelation[])=>{
        const idx=state.tables.indexOf(t)
        if(idx<0||signal.aborted)return false
        const usedNames=new Set(state.tables.filter(x=>x!==t).map(x=>x.name.toUpperCase()))
        const nextTables:Table[]=rels.map((rel)=>{
          let name=rel.name.toUpperCase()
          let n=2
          while(usedNames.has(name)){name=(rel.name+'_'+n).toUpperCase();n++}
          usedNames.add(name)
          const pkSet=new Set(rel.pk)
          const attrs:Field[]=rel.attrs.map((attrName,ord)=>{
            const orig=t.attrs.find(a=>a.name===attrName)
            const isPk=pkSet.has(attrName)
            return {
              ...(orig?{
                _type:orig._type,_default:orig._default,_check:orig._check,_comment:orig._comment,
                _auto:orig._auto,sources:orig.sources?structuredClone(orig.sources):undefined
              }:{}),
              id:uid('a'),
              name:attrName,
              pk:isPk,
              fk:false,
              _nn:isPk||!!orig?._nn,
              _uniq:false,
              _ord:ord
            }
          })
          const created:Table={id:uid('t'),name,attrs}
          orderAttrs(created)
          return created
        })
        // Wire safe FK links between decomposed tables when one contains another's exact PK
        for(let i=0;i<nextTables.length;i++){
          const child=nextTables[i]
          for(let j=0;j<nextTables.length;j++){
            if(i===j)continue
            const parent=nextTables[j]
            const parentPk=parent.attrs.filter(a=>a.pk)
            if(!parentPk.length)continue
            const childCols=parentPk.map(p=>child.attrs.find(a=>a.name===p.name))
            if(childCols.some(c=>!c||c.fk))continue
            // Avoid linking identical PK tables in both directions
            const childPkNames=child.attrs.filter(a=>a.pk).map(a=>a.name)
            if(childPkNames.length===parentPk.length&&childPkNames.every((n,k)=>n===parentPk[k].name)&&i<j)continue
            const group=uid('fk')
            const prevFks=childCols.map(c=>({fk:c!.fk,_fk:c!._fk,_fkGroup:c!._fkGroup}))
            childCols.forEach((c,k)=>{
              c!.fk=true
              c!._fk={id:group,group,table:parent.name,column:parentPk[k].name,tableId:parent.id,columnId:parentPk[k].id}
            })
            if(checkReferences(nextTables,WS.t).length){
              childCols.forEach((c,k)=>{c!.fk=prevFks[k].fk;c!._fk=prevFks[k]._fk;c!._fkGroup=prevFks[k]._fkGroup})
            }else orderAttrs(child)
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
      })
    }

    function openFieldEditor(t:Table,a:Field,bind:boolean){
      const original=state.tables
      designField(original,t,a,WS.t,uid,signal,()=>{
        if(original!==state.tables)return
        orderAttrs(t);state.checked=false;renderTables();renderOut();clear()
      },bind)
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
          onDependencies:__EXAM__?undefined:(t)=>openDependenciesFor(t)
        })
      }else{
        tablesEl.style.removeProperty('position')
        pkLines=nkNodes.tables(tablesEl,state.tables,match,WS.t,attrInputs,!__EXAM__)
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
      for(const row of state.tables)for(const col of row.attrs){
        if(!col.fk||!col._fk)continue
        const {t,a}=targetOf(state.tables,col._fk)
        if(t===current.t&&a===current.a)Object.assign(col._fk,{tableId:t.id,columnId:a.id,column:name})
      }
      for(const group of current.t._uniqueGroups||[])for(const [i,key] of group.entries())if(key===before)group[i]=name
      for(const idx of current.t._indexes||[])idx.columns=idx.columns.map(v=>v===before?name:v)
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
    const exportDdl:TextExport=(tables,name,chosenDialect)=>{
      if(__EXAM__)return ''
      const d=chosenDialect||dialect?.value||'PostgreSQL'
      return generateDialectDdl(tables,name||'',d)
    }
    function draftSnapshot(){
      const snapshot:Snapshot={
        model:state.model,
        tables:state.tables,
        ...(state.syncBaseline?{syncBaseline:state.syncBaseline}:{})
      }
      if(!__EXAM__)snapshot.sql=DDB.sqlUnlocked?.()?exportDdl(state.tables,state.model?.name):''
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
    document.addEventListener('keydown',e=>{
      if(DDB.room.active||e.defaultPrevented||e.isComposing||e.altKey||!(e.ctrlKey||e.metaKey))return
      if(!root.isConnected||!root.offsetParent||root.inert||util.inField(e)||dialogOpen())return
      const key=e.key.toLowerCase()
      if(key!=='z'&&key!=='y')return
      e.preventDefault()
      runHistory(key==='y'||e.shiftKey)
    },{signal})
    function renderOut(animateSwitch=false,initial=false){
      if(signal.aborted)return
      const sample=window.nkRenderSample,start=sample?performance.now():0
      for(const row of state.tables)for(const col of row.attrs){
        if(!col.fk||!col._fk?.columnId)continue
        const {t,a}=targetOf(state.tables,col._fk)
        if(t&&a){col._fk.table=t.name;col._fk.column=a.name}
      }
      DDB.room.change('translater')
      trackTables(initial)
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
      state.model = nextModel;
      if(!state.syncBaseline && Array.isArray(nextModel?.syncBaseline)){
        state.syncBaseline = structuredClone(nextModel.syncBaseline);
      }
      // Changing the ER source must not discard a manually edited schema or prior syncBaseline.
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
      clear,renderTables,renderOut,openSaved,importJson,textOf,markdownOf,addTable}
    if(!__EXAM__){
      const isSqlUnlocked=()=>!!DDB.sqlUnlocked?.()
      async function translateAll() {
        if (!state.model || !state.model.entities || !state.model.entities.length) { ui.toast(WS.t('Load an ER model first','Carica prima un modello ER','请先加载 ER 模型'), 'warn'); return; }
        var built;
        try { built = ERSCHEMA.build(state.model,true); } catch (e) { ui.toast(WS.t('Translate failed','Traduzione non riuscita','转换失败'), 'err'); return; }
        const previousTables=state.tables.filter(t=>t.name||t.attrs.length);
        const generated:Table[] = (built.tables || []).map(function (t) {
          const tb:Table = { id: uid('t'), sources:t.sources, name: String(t.name || ''), attrs: [], _uniqueGroups: (t.uniqueGroups || []).slice() };
          (t.columns || []).forEach(function (c) {
            tb.attrs.push({
              id: uid('a'),
              name: c.name, sources:c.sources,
              pk: !!c.pk,
              fk: !!c.fk,
              _uniq: !!c.uniq,
              _type: c.type || '',
              _nn: !!c.nn,
              _fk: (c.fk && typeof c.fk === 'object') ? { table: c.fk.table || '', column: c.fk.column || '', group: c.fk.group || '' } : null,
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
          if(mode==='replace'){
            nextTables=mergeSchema(previousTables,generated,false,uid)
            nextBaseline=structuredClone(nextTables)
          }else{
            const merged=applyMerge3Way(baseline,previousTables,generated,decisions,uid)
            nextTables=merged.tables
            nextBaseline=merged.nextBaseline
          }
          for(const tb of nextTables)orderAttrs(tb)
          // Commit as ONE undoable history entry (keep state.model object identity intact)
          state.tables=nextTables
          state.syncBaseline=nextBaseline
          if(state.model)state.model.syncBaseline=structuredClone(nextBaseline)
          state.checked = false
          renderTables(); renderOut(); clear()
          ui.toast(WS.t(
            'Synced '+state.tables.length+' tables',
            'Sincronizzate '+state.tables.length+' tabelle',
            '已同步 '+state.tables.length+' 张表'
          ), 'ok')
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
        const iss:Issue[]=[], seen:Record<string,boolean> = Object.create(null), idx = names();
        for(const diag of inspectReferences(state.tables,WS.t))iss.push({lv:diag.level,msg:diag.message})
        state.tables.forEach(function (t, i) {
          var label = t.name || (WS.t('Table ','Tabella ','表 ') + (i + 1)), up = (t.name || '').toUpperCase();
          if (!t.name) iss.push({ lv: 'err', msg: WS.t('Table ' + (i + 1) + ' has no name.','La tabella ' + (i + 1) + ' non ha nome.','第 ' + (i + 1) + ' 张表未命名。') });
          else if (seen[up]) iss.push({ lv: 'err', msg: WS.t('Table name "' + t.name + '" is duplicated.','Il nome tabella "' + t.name + '" è duplicato.','表名“' + t.name + '”重复。') });
          seen[up] = true;
          if (state.model && !match(t.name)) iss.push({ lv: 'warn', msg: WS.t('Table "' + label + '" has no matching entity or relationship in the ER model (case-insensitive).','La tabella "' + label + '" non corrisponde ad alcuna entità o associazione ER.','表“' + label + '”在 ER 模型中没有对应的实体或关系（不区分大小写）。') });
          if (!t.attrs.length) iss.push({ lv: 'err', msg: WS.t('Table "' + label + '" has no attributes yet.','La tabella "' + label + '" non ha ancora attributi.','表“' + label + '”还没有属性。') });
          const as:Record<string,boolean>=Object.create(null);
          t.attrs.forEach(function (a) {
            var au = (a.name || '').toUpperCase();
            if (!a.name) iss.push({ lv: 'err', msg: WS.t('Table "' + label + '" contains an empty attribute name.','La tabella "' + label + '" contiene un attributo senza nome.','表“' + label + '”包含未命名的属性。') });
            else if (as[au]) iss.push({ lv: 'err', msg: WS.t('Table "' + label + '": attribute "' + a.name + '" is duplicated.','Tabella "' + label + '": l\'attributo "' + a.name + '" è duplicato.','表“' + label + '”中属性“' + a.name + '”重复。') });
            as[au] = true;
          });
          if (!t.attrs.some(function (a) { return a.pk; })) iss.push({ lv: 'warn', msg: WS.t('Table "' + label + '" has no primary key (PK) yet.','La tabella "' + label + '" non ha ancora una chiave primaria (PK).','表“' + label + '”尚未设置主键 (PK)。') });
          /* 与 ER 模型对比：多出的属性报错（FK 属性名例外），缺少的属性报错 */
          var m = state.model ? match(t.name) : null;
          if (m && m.attrs && m.attrs.length) {
            const modelNames:Record<string,string>=Object.create(null);
            m.attrs.forEach(function (ma) { modelNames[String(ma.name || '').toUpperCase()] = ma.name; });
            const own:Record<string,boolean>=Object.create(null);
            t.attrs.forEach(function (a) {
              var au = String(a.name || '').toUpperCase();
              own[au] = true;
              if (!modelNames[au] && !a.fk) iss.push({ lv: 'err', msg: WS.t('Table "' + label + '": attribute "' + a.name + '" does not exist in the ER entity/relationship. (FK columns are exempt.)','Tabella "' + label + '": l\'attributo "' + a.name + '" non esiste nell\'entità/associazione ER (le FK sono escluse).','表“' + label + '”的属性“' + a.name + '”不在 ER 实体/关系中（外键列除外）。') });
            });
            Object.keys(modelNames).forEach(function (k) {
              if (!own[k]) iss.push({ lv: 'err', msg: WS.t('Table "' + label + '" is missing attribute "' + modelNames[k] + '" from the ER model.','Alla tabella "' + label + '" manca l\'attributo "' + modelNames[k] + '" dal modello ER.','表“' + label + '”缺少 ER 模型中的属性“' + modelNames[k] + '”。') });
            });
          }
        });
        if (state.model) {
          var miss = idx.filter(function (x) { return !state.tables.some(function (t) { return t.name.toUpperCase() === x.name.toUpperCase(); }); });
          if (miss.length) iss.push({ lv: 'info', msg: WS.t('The model has ' + miss.length + ' names not present in the schema: ','Nel modello ci sono ' + miss.length + ' elementi non presenti nello schema: ','ER 模型中还有 ' + miss.length + ' 个对象未出现在关系模式中：') + miss.map(function (x) { return x.name; }).join(', ') + '.' });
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
      window.addEventListener('ddb:sql-unlock',()=>{ddlButton.hidden=!isSqlUnlocked()},{signal})
      ddlButton.addEventListener('click',()=>{
        if(!isSqlUnlocked())return
        importDDL(()=>state.tables,uid,WS.t,signal,tables=>{
          if(signal.aborted||!isSqlUnlocked())return false
          state.tables=[...state.tables.filter(t=>t.name||t.attrs.length),...tables]
          state.checked=false
          renderTables();renderOut();clear()
          return true
        })
      },{signal})
      root.querySelector('[data-tr="import"]')?.after(ddlButton)
      signal.addEventListener('abort',()=>ddlButton.remove(),{once:true})

      dialect=document.createElement('select')
      dialect.hidden=true
      dialect.setAttribute('aria-label',WS.t('SQL dialect','Dialetto SQL','SQL 方言'))
      for(const name of SQL_DIALECTS)dialect.add(new Option(name,name))
      dialect.addEventListener('change',()=>{
        if(isSqlUnlocked())renderOut(false)
      },{signal})
      viewRefs.out_sql?.parentElement?.after(dialect)
      signal.addEventListener('abort',()=>dialect?.remove(),{once:true})
      window.addEventListener('ddb:lang',()=>{
        ddlButton.textContent=WS.t('Import DDL','Importa DDL','导入 DDL')
        dialect?.setAttribute('aria-label',WS.t('SQL dialect','Dialetto SQL','SQL 方言'))
        if(state.checked){state.issues=validate();renderDone()}
      },{signal})
      Object.assign(commands,{isSqlUnlocked,translateAll,renderDone,validate,loadModel,sampleModel,ddlOf:exportDdl})
    }
    window.addEventListener('ddb:lang',()=>{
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
    }else addTable('');
    renderTables(); renderSrc(); renderOut(false, true);
    DDB.room.attach('translater',{
      root,
      read:()=>structuredClone({tables:state.tables}),
      snapshot:()=>structuredClone({tables:state.tables,model:state.model,...(state.syncBaseline?{syncBaseline:state.syncBaseline}:{})}),
      write(value){state.tables=value?.tables||[];clear();renderTables();renderOut()},
      source(m){state.model=norm(m);renderSrc();clear()},
      restore(saved){state.model=saved.model;state.tables=saved.tables;state.syncBaseline=saved.syncBaseline||saved.model?.syncBaseline||null;clear();renderSrc();renderTables();renderOut()},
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
