import {dependencies} from './project-dependencies'
import {archiveWarning} from './archive-compatibility'
import {reactElement,nativeRef,mount as mountRoot} from './react-ui'
import {checkSyncGraph,type GraphProblem} from './sync-graph'
import {inspectKeys,keyMessage} from './er-identifiers'
import {derivationError} from './er-derivation'
import {fields as flattenErFields} from './field-tree'
import {inspectReferences,type RefTable} from './reference-model'
import type {Entity,Model as ErModel,Relation} from './er-types'
import type {Translate} from './projects'

type NoerFieldLike={
  id?:string
  name?:string
  type?:string
  itemType?:string
  ref?:string
  children?:NoerFieldLike[]
}
type NoerCollectionLike={
  id?:string
  name?:string
  fields?:NoerFieldLike[]
  variants?:{fields?:NoerFieldLike[]}[]
}
type RaSourceLike={tool?:string,id?:string,name?:string}
type RaNodeLike={
  id?:string
  kind?:string
  name?:string
  children?:RaNodeLike[]
  sources?:RaSourceLike[]
}
type ProjectToolData={
  er?:{model?:ErModel}
  translater?:{tables?:RefTable[]}
  noer?:{model?:{collections?:NoerCollectionLike[]}}
  ra?:{model?:{root?:RaNodeLike}}
  [key:string]:unknown
}
export type Project={name:string,data:ProjectToolData}
export type CompatibilityLevel='error'|'warning'|'ok'
export type CompatibilityTool='er'|'translater'|'noer'|'ra'
export type CompatibilityLine={tool:CompatibilityTool,level:CompatibilityLevel,code:string,text:string}
export type ProjectInspection={name:string,lines:CompatibilityLine[],errors:number,warnings:number}

type Button={label:string,primary?:boolean,onClick:(close:()=>void)=>void}
declare const DDB:{ui:{modal:(opts:{title:string,onMount:(panel:HTMLElement)=>void,onDismiss:()=>void,actions:Button[]})=>void}}

const RA_ARITY:Record<string,number>={
  relation:0,slot:0,unit:0,
  select:1,project:1,rename:1,group:1,sort:1,distinct:1,fixpoint:1,
  join:2,njoin:2,ljoin:2,rjoin:2,fjoin:2,lsemi:2,rsemi:2,anti:2,product:2,union:2,intersect:2,diff:2,division:2
}
const MAX_NOER_DEPTH=32
const MAX_RA_DEPTH=128

const isObj=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)

function inspectEr(draft:unknown,t:Translate,importing:boolean,add:(tool:CompatibilityTool,level:CompatibilityLevel,code:string,text:string)=>void){
  const messages:Record<GraphProblem,string>={
    structure:t('Invalid ER structure','Struttura ER non valida','ER 数据结构异常'),
    reference:t('Missing entity or field reference','Riferimento a entità o attributo mancante','实体或属性引用失效'),
    duplicate:t('Duplicate identifier','Identificatore duplicato','标识符重复'),
    cycle:t('Circular ISA hierarchy','Ciclo nella gerarchia ISA','ISA 层次中存在循环')
  }
  let graphStats:{fields:number,unassigned:number}|null=null
  try{
    graphStats=checkSyncGraph(draft)
  }catch(error){
    const {reason,at}=error as {reason?:GraphProblem,at?:string}
    if(!reason)throw error
    add('er','error','er-'+reason,['ER',messages[reason],typeof at==='string'?at.slice(0,120):''].filter(Boolean).join(' · '))
    return
  }
  const model=(draft as {model?:ErModel}|undefined)?.model
  if(!model){
    if(!importing)add('er','warning','er-empty',t('No ER diagram in this project.','Nessun diagramma ER in questo progetto.','此项目没有 ER 图。'))
    return
  }

  let erIssues=0
  const ents:Entity[]=Array.isArray(model.entities)?model.entities:[]
  const rels:Relation[]=Array.isArray(model.relationships)?model.relationships:[]
  const isas=Array.isArray(model.isas)?model.isas:[]

  // Candidate key integrity
  for(const ent of ents){
    if(!ent.candidateKeys?.length)continue
    for(const {key,error} of inspectKeys(ent)){
      if(!error)continue
      erIssues++
      add('er','error','er-candidate-key',
        `ER · ${ent.name||ent.id} · ${key.name||t('Candidate key','Chiave candidata','候选键')} — ${keyMessage(error,t)}`)
    }
  }

  // Derived attribute cycle & missing-source checks
  for(const owner of [...ents,...rels]){
    const attrs=Array.isArray(owner.attributes)?owner.attributes:[]
    for(const field of flattenErFields(attrs)){
      if(!field.derived)continue
      const sources=Array.isArray(field.derived.sources)?field.derived.sources:[]
      const err=derivationError(attrs,field,sources)
      if(err==='cycle'){
        erIssues++
        add('er','error','er-derived-cycle',
          `ER · ${owner.name||owner.id}.${field.name||field.id} — `+
          t('Circular derived attribute dependency','Dipendenza circolare in attributo derivato','派生属性存在循环依赖'))
      }else if(err==='missing'){
        erIssues++
        add('er','error','er-derived-missing',
          `ER · ${owner.name||owner.id}.${field.name||field.id} — `+
          t('Derived attribute references missing field','L’attributo derivato riferisce un campo mancante','派生属性引用了不存在的字段'))
      }
    }
  }

  // Dangling semantic constraints targets
  if(Array.isArray(model.constraints)&&model.constraints.length){
    const validTargets=new Set<string>()
    for(const e of ents)if(e.id)validTargets.add(e.id)
    for(const r of rels)if(r.id)validTargets.add(r.id)
    for(const isa of isas)if(isa.id)validTargets.add(isa.id)
    for(const c of model.constraints){
      if(!c||typeof c!=='object'||!Array.isArray(c.targets)){
        erIssues++
        add('er','error','er-constraint-invalid',
          'ER · '+t('Invalid semantic constraint structure','Struttura vincolo semantico non valida','语义约束结构异常'))
        continue
      }
      const missing=c.targets.filter(id=>!validTargets.has(id))
      if(missing.length){
        erIssues++
        const cname=(c.name||'').trim()||c.kind||t('Constraint','Vincolo','约束')
        add('er','error','er-constraint-target',
          `ER · ${cname} — `+
          t('Constraint references missing target(s)','Il vincolo riferisce obiettivi mancanti','语义约束引用了不存在的目标元素')+
          ` (${missing.slice(0,4).join(', ')})`)
      }
    }
  }

  if(!importing){
    add('er','ok','er-summary',
      [ents.length+' '+t('entities','entità','个实体'),rels.length+' '+t('relationships','associazioni','个关系'),(graphStats?.fields||0)+' '+t('fields','attributi','个属性')].join(' · '))
    if(!erIssues)add('er','ok','er-ok',t('ER references checked.','Riferimenti ER verificati.','ER 引用检查通过。'))
    if(graphStats?.unassigned)add('er','warning','er-unassigned',t('Legacy objects without IDs','Oggetti precedenti senza ID','旧格式中缺少标识符的对象')+' · '+graphStats.unassigned)
  }
}

function inspectTranslater(draft:unknown,t:Translate,importing:boolean,add:(tool:CompatibilityTool,level:CompatibilityLevel,code:string,text:string)=>void){
  if(draft==null)return
  if(!isObj(draft)){
    add('translater','error','tr-structure','translatER · '+t('Invalid relational schema structure','Struttura schema relazionale non valida','关系模式数据结构异常'))
    return
  }
  const tables=draft.tables
  if(tables==null)return
  if(!Array.isArray(tables)){
    add('translater','error','tr-structure','translatER · '+t('Invalid tables list','Elenco tabelle non valido','关系表列表格式无效'))
    return
  }
  if(!tables.length)return

  const tableNames=new Set<string>()
  let colCount=0
  let trErrors=0
  const validTables:RefTable[]=[]

  for(let ti=0;ti<tables.length;ti++){
    const tbl=tables[ti]
    if(!isObj(tbl)||!Array.isArray(tbl.attrs)){
      trErrors++
      add('translater','error','tr-table-structure',`translatER · #${ti+1} — `+t('Invalid table definition','Definizione tabella non valida','表结构定义异常'))
      continue
    }
    const rawName=typeof tbl.name==='string'?tbl.name.trim():''
    if(!rawName){
      trErrors++
      add('translater','error','tr-table-empty-name',`translatER · #${ti+1} — `+t('Table has an empty name','Tabella senza nome','存在未命名的表'))
    }else{
      const key=rawName.toLowerCase()
      if(tableNames.has(key)){
        trErrors++
        add('translater','error','tr-table-duplicate',`translatER · ${rawName} — `+t('Duplicate table name','Nome tabella duplicato','表名重复'))
      }else tableNames.add(key)
    }

    if(rawName&&tbl.attrs.length===0){
      add('translater','warning','tr-table-empty',`translatER · ${rawName} — `+t('Table has no columns','Tabella priva di colonne','表未包含任何列'))
    }

    const colNames=new Set<string>()
    for(let ci=0;ci<tbl.attrs.length;ci++){
      const attr=tbl.attrs[ci]
      if(!isObj(attr)){
        trErrors++
        add('translater','error','tr-col-structure',`translatER · ${rawName||'#'+(ti+1)} — `+t('Invalid column definition','Definizione colonna non valida','列定义异常'))
        continue
      }
      colCount++
      const cname=typeof attr.name==='string'?attr.name.trim():''
      if(!cname){
        trErrors++
        add('translater','error','tr-col-empty',`translatER · ${rawName||'#'+(ti+1)} — `+t('Column has an empty name','Colonna senza nome','存在未命名的列'))
      }else{
        const ckey=cname.toLowerCase()
        if(colNames.has(ckey)){
          trErrors++
          add('translater','error','tr-col-duplicate',`translatER · ${rawName||'?'} (${cname}) — `+t('Duplicate column name','Nome colonna duplicato','列名重复'))
        }else colNames.add(ckey)
      }
    }
    validTables.push(tbl as unknown as RefTable)
  }

  // FK target resolution via shared tr-reference engine
  for(const diag of inspectReferences(validTables,t)){
    if(diag.level==='err')trErrors++
    add('translater',diag.level==='err'?'error':'warning','tr-'+diag.code,'translatER · '+diag.message)
  }

  if(!importing){
    add('translater','ok','tr-summary',
      'translatER · '+[validTables.length+' '+t('tables','tabelle','张表'),colCount+' '+t('columns','colonne','列')].join(' · '))
    if(!trErrors)add('translater','ok','tr-ok',t('translatER references checked.','Riferimenti translatER verificati.','translatER 外键引用检查通过。'))
  }
}

function inspectNoer(draft:unknown,t:Translate,importing:boolean,add:(tool:CompatibilityTool,level:CompatibilityLevel,code:string,text:string)=>void){
  if(draft==null)return
  if(!isObj(draft)){
    add('noer','error','noer-structure','noER · '+t('Invalid noER structure','Struttura noER non valida','noER 数据结构异常'))
    return
  }
  const model=draft.model
  if(model==null)return
  if(!isObj(model)||!Array.isArray(model.collections)){
    add('noer','error','noer-structure','noER · '+t('Invalid collections list','Elenco collezioni non valido','文档集合列表格式无效'))
    return
  }
  const collections=model.collections as NoerCollectionLike[]
  if(!collections.length)return

  const colIds=new Set<string>()
  const colNames=new Set<string>()
  let noerErrors=0

  for(const col of collections){
    if(col&&typeof col==='object'&&typeof col.id==='string'&&col.id)colIds.add(col.id)
  }

  for(let ci=0;ci<collections.length;ci++){
    const col=collections[ci]
    if(!isObj(col)){
      noerErrors++
      add('noer','error','noer-col-structure',`noER · #${ci+1} — `+t('Invalid collection definition','Definizione collezione non valida','集合定义异常'))
      continue
    }
    const cname=typeof col.name==='string'?col.name.trim():''
    if(!cname){
      noerErrors++
      add('noer','error','noer-col-empty',`noER · #${ci+1} — `+t('Collection has an empty name','Collezione senza nome','集合名称为空'))
    }else{
      const key=cname.toLowerCase()
      if(colNames.has(key)){
        noerErrors++
        add('noer','error','noer-col-duplicate',`noER · ${cname} — `+t('Duplicate collection name','Nome collezione duplicato','集合名称重复'))
      }else colNames.add(key)
    }

    const label=cname||col.id||'#'+(ci+1)
    const visited=new Set<object>()

    function walkFields(list:unknown,depth:number,prefix:string){
      if(!Array.isArray(list))return
      if(depth>MAX_NOER_DEPTH){
        noerErrors++
        add('noer','error','noer-nesting-depth',
          `noER · ${label}${prefix?' / '+prefix:''} — `+
          t('Document nesting exceeds maximum depth (32)','Annidamento documento oltre il limite massimo (32)','文档嵌套深度超过上限（32 层）'))
        return
      }
      for(const rawField of list){
        if(!isObj(rawField))continue
        if(visited.has(rawField)){
          noerErrors++
          add('noer','error','noer-field-cycle',
            `noER · ${label} — `+t('Circular nested field structure','Struttura campi annidati ciclica','嵌套字段存在循环结构'))
          continue
        }
        visited.add(rawField)
        const field=rawField as NoerFieldLike
        const fname=typeof field.name==='string'?field.name:''
        const path=prefix?prefix+'.'+fname:fname
        if(fname.startsWith('$')||fname.includes('.')||fname.includes('\0')){
          noerErrors++
          add('noer','error','noer-invalid-field-name',
            `noER · ${label} (${fname}) — `+
            t('Invalid MongoDB field name (cannot start with "$" or contain ".")','Nome campo MongoDB non valido (non può iniziare con "$" o contenere ".")','无效的 MongoDB 字段名（不能以 "$" 开头或包含 "."）'))
        }
        const isRef=field.type==='ref'||(field.type==='array'&&field.itemType==='ref')||field.type==='array<ref>'
        if(isRef||field.ref){
          if(!field.ref||!colIds.has(field.ref)){
            noerErrors++
            add('noer','error','noer-broken-ref',
              `noER · ${label}.${path||'?'} — `+
              t('Broken collection reference target','Riferimento a collezione mancante','集合引用目标不存在')+
              (field.ref?` (${field.ref})`:''))
          }
        }
        if(Array.isArray(field.children)&&field.children.length){
          walkFields(field.children,depth+1,path||'?')
        }
        visited.delete(rawField)
      }
    }

    if(col.fields!=null&&!Array.isArray(col.fields)){
      noerErrors++
      add('noer','error','noer-fields-structure',`noER · ${label} — `+t('Invalid fields list','Elenco campi non valido','字段列表格式无效'))
    }else{
      walkFields(col.fields||[],1,'')
    }
    if(Array.isArray(col.variants)){
      for(const v of col.variants){
        if(isObj(v)&&Array.isArray(v.fields))walkFields(v.fields,1,'')
      }
    }
  }

  if(!importing){
    add('noer','ok','noer-summary','noER · '+collections.length+' '+t('collections','collezioni','个集合'))
    if(!noerErrors)add('noer','ok','noer-ok',t('noER schema checked.','Schema noER verificato.','noER 文档结构检查通过。'))
  }
}

function inspectRa(draft:unknown,translaterDraft:unknown,t:Translate,importing:boolean,add:(tool:CompatibilityTool,level:CompatibilityLevel,code:string,text:string)=>void){
  if(draft==null)return
  if(!isObj(draft)){
    add('ra','error','ra-structure','designQT · '+t('Invalid relational algebra structure','Struttura algebra relazionale non valida','关系代数数据结构异常'))
    return
  }
  const model=draft.model
  if(model==null)return
  if(!isObj(model)){
    add('ra','error','ra-structure','designQT · '+t('Invalid RA model','Modello RA non valido','关系代数模型格式异常'))
    return
  }
  const root=model.root
  if(root==null)return
  if(!isObj(root)){
    add('ra','error','ra-structure','designQT · '+t('Invalid expression tree root','Radice albero espressione non valida','表达式树根节点异常'))
    return
  }

  // Index translatER tables & columns for sources drift detection
  const trTables=isObj(translaterDraft)&&Array.isArray(translaterDraft.tables)?translaterDraft.tables as RefTable[]:[]
  const tableById=new Map<string,RefTable>()
  const colById=new Map<string,{table:RefTable,col:{id?:string,name:string}}>()
  for(const tbl of trTables){
    if(!isObj(tbl))continue
    if(typeof tbl.id==='string'&&tbl.id)tableById.set(tbl.id,tbl)
    if(Array.isArray(tbl.attrs)){
      for(const col of tbl.attrs){
        if(isObj(col)&&typeof col.id==='string'&&col.id)colById.set(col.id,{table:tbl,col:col as {id?:string,name:string}})
      }
    }
  }

  let nodeCount=0
  let slotCount=0
  let raErrors=0
  const ancestorObjs=new Set<object>()
  const ancestorIds=new Set<string>()
  const reportedDrift=new Set<string>()

  function walk(node:unknown,depth:number){
    if(!isObj(node)){
      raErrors++
      add('ra','error','ra-node-invalid','designQT · '+t('Broken expression tree node','Nodo albero espressione danneggiato','表达式树节点损坏'))
      return
    }
    const n=node as RaNodeLike
    if(depth>MAX_RA_DEPTH||ancestorObjs.has(node)||(typeof n.id==='string'&&n.id&&ancestorIds.has(n.id))){
      raErrors++
      add('ra','error','ra-tree-cycle','designQT · '+t('Cyclic or excessively deep RA expression tree','Albero RA ciclico o troppo profondo','关系代数表达式树存在循环或嵌套过深'))
      return
    }
    ancestorObjs.add(node)
    if(typeof n.id==='string'&&n.id)ancestorIds.add(n.id)
    nodeCount++

    const kind=typeof n.kind==='string'?n.kind:''
    if(!kind){
      raErrors++
      add('ra','error','ra-kind-missing','designQT · '+t('Expression node is missing operator kind','Operatore mancante nel nodo RA','表达式节点缺少运算符类型'))
    }
    if(kind==='slot'){
      slotCount++
    }else if(kind==='relation'){
      if(!String(n.name||'').trim()){
        raErrors++
        add('ra','error','ra-relation-unnamed','designQT · '+t('Base relation is missing a name','Relazione base senza nome','基本关系缺少名称'))
      }
    }

    if(n.children!=null&&!Array.isArray(n.children)){
      raErrors++
      add('ra','error','ra-children-invalid','designQT · '+t('Broken children list in RA node','Elenco figli non valido nel nodo RA','表达式节点子列表损坏'))
    }else{
      const kids=Array.isArray(n.children)?n.children:[]
      const expected=Object.hasOwn(RA_ARITY,kind)?RA_ARITY[kind]:undefined
      if(expected!==undefined&&expected>0&&kids.length<expected){
        raErrors++
        add('ra','error','ra-arity-mismatch',
          `designQT · ${kind} — `+
          t('Operator has missing child branch(es)','L’operatore ha rami figli mancanti','运算符缺少子节点分支'))
      }
      for(const child of kids)walk(child,depth+1)
    }

    // Check sources drift against translatER tables
    if(Array.isArray(n.sources)&&n.sources.length){
      for(const src of n.sources){
        if(!isObj(src)||src.tool!=='translater'||typeof src.id!=='string'||!src.id)continue
        const tbl=tableById.get(src.id)
        const colEntry=colById.get(src.id)
        const driftKey=src.id+':'+(src.name||'')
        if(reportedDrift.has(driftKey))continue
        if(tbl){
          if(typeof src.name==='string'&&src.name&&tbl.name!==src.name){
            reportedDrift.add(driftKey)
            add('ra','warning','ra-source-drift',
              `designQT · ${src.name} → ${tbl.name} — `+
              t('Linked translatER table was renamed','La tabella translatER collegata è stata rinominata','关联的 translatER 表已重命名'))
          }
        }else if(colEntry){
          if(typeof src.name==='string'&&src.name&&colEntry.col.name!==src.name){
            reportedDrift.add(driftKey)
            add('ra','warning','ra-source-drift',
              `designQT · ${src.name} → ${colEntry.col.name} — `+
              t('Linked translatER column was renamed','La colonna translatER collegata è stata rinominata','关联的 translatER 列已重命名'))
          }
        }else{
          reportedDrift.add(driftKey)
          add('ra','warning','ra-source-missing',
            `designQT · ${src.name||src.id} — `+
            t('Linked translatER source is no longer available','Origine translatER collegata non più disponibile','关联的 translatER 来源对象已不存在'))
        }
      }
    }

    ancestorObjs.delete(node)
    if(typeof n.id==='string'&&n.id)ancestorIds.delete(n.id)
  }

  walk(root,0)

  const emptyCanvas=nodeCount===1&&(root as RaNodeLike).kind==='slot'
  if(!emptyCanvas&&slotCount>0){
    add('ra','warning','ra-unfilled-slots',
      'designQT · '+t('Unfilled operator slots','Slot operatore non compilati','存在未填充的占位符槽位')+' · '+slotCount)
  }

  if(!importing&&!emptyCanvas){
    add('ra','ok','ra-summary','designQT · '+nodeCount+' '+t('nodes','nodi','个节点'))
    if(!raErrors)add('ra','ok','ra-ok',t('designQT expression tree checked.','Albero designQT verificato.','designQT 表达式树检查通过。'))
  }
}

/** Pure 4-tool static compatibility inspection (ER, translatER, noER, designQT/RA). */
export function inspectProject(project:Project,t:Translate,importing=false):ProjectInspection{
  const lines:CompatibilityLine[]=[]
  let errors=0,warnings=0
  const add=(tool:CompatibilityTool,level:CompatibilityLevel,code:string,text:string)=>{
    if(level==='error')errors++
    else if(level==='warning')warnings++
    lines.push({tool,level,code,text})
  }
  const data=project?.data||{}
  inspectEr(data.er,t,importing,add)
  inspectTranslater(data.translater,t,importing,add)
  inspectNoer(data.noer,t,importing,add)
  inspectRa(data.ra,data.translater,t,importing,add)
  return {name:project.name,lines,errors,warnings}
}

export function inspectProjects(projects:Project[],t:Translate,importing=false){
  const groups=projects.map(p=>inspectProject(p,t,importing))
  const errors=groups.reduce((s,g)=>s+g.errors,0)
  const warnings=groups.reduce((s,g)=>s+g.warnings,0)
  return {groups,errors,warnings}
}

// Reuse the static guards across all 4 tools without normalizing or saving any imported data.
export function reviewProjects(projects:Project[],t:Translate,importing:boolean){
  const levels:Record<CompatibilityLevel,string>={
    error:t('Error','Errore','错误'),
    warning:t('Warning','Avviso','警告'),
    ok:t('Passed','Superato','通过')
  }
  const report=inspectProjects(projects,t,importing)
  const groups=report.groups.filter(g=>g.lines.length>0)
  const blocking=report.errors
  const legacy=archiveWarning({format:'deepDB/batch',projects},t)
  if(importing&&!blocking&&!legacy)return true
  const advice=t('Keep the original file. Check the indicated objects before automatic sync.',
    'Conserva il file originale. Controlla gli elementi indicati prima della sincronizzazione automatica.',
    '请保留原文件，在自动同步前检查上述对象。')
  return new Promise<boolean>(resolve=>{
    let body:HTMLElement|null=null
    const actions:Button[]=[{label:importing?t('Cancel','Annulla','取消'):t('Close','Chiudi','关闭'),onClick:close=>close()}]
    if(importing)actions.push({label:t('Import as a copy','Importa come copia','导入为副本'),primary:true,onClick:close=>{resolve(true);close()}})
    DDB.ui.modal({
      title:importing?t('Project compatibility','Compatibilità progetto','项目兼容性检查'):t('Project diagnostics','Diagnostica progetto','模型诊断中心'),actions,
      onMount(panel){
        body=panel.querySelector<HTMLElement>('.modal-body')!
        const multi=groups.length>1
        let text='',severity='',tool=''
        const filter=()=>{
          if(!body)return
          let count=0
          for(const row of body.querySelectorAll<HTMLElement>('[data-diagnostic]')){
            row.hidden=!!(severity&&severity!==row.dataset.severity||tool&&tool!==row.dataset.tool||
              text&&!row.textContent?.toLocaleLowerCase().includes(text)&&!row.dataset.diagnostic?.includes(text))
            if(!row.hidden)count++
          }
          const total=body.querySelector<HTMLElement>('[data-count]')
          if(total)total.textContent=String(count)
        }
        const select=(title:string,items:Record<string,string>,set:(v:string)=>void)=>reactElement('select',{
          'aria-label':title,ref:nativeRef({events:{onChange:(e:Event)=>{set((e.target as HTMLSelectElement).value);filter()}}})
        },[reactElement('option',{value:''},title),...Object.entries(items).map(([key,label])=>reactElement('option',{value:key},label))])
        mountRoot(reactElement('div',{className:'nk-compatibility'},[
          legacy?reactElement('p',{'data-archive-warning':'',role:'note'},legacy):null,
          importing?null:reactElement('div',{className:'nk-diagnostic-tools'},[
            reactElement('input',{type:'search',placeholder:t('Search issues','Cerca problemi','搜索诊断项'),
              'aria-label':t('Search issues','Cerca problemi','搜索诊断项'),ref:nativeRef({events:{
              onInput:(e:Event)=>{text=(e.target as HTMLInputElement).value.trim().toLocaleLowerCase();filter()}}})}),
            select(t('All tools','Tutti gli strumenti','所有工具'),{er:'designER',translater:'translatER',noer:'noER',ra:'designQT'},v=>tool=v),
            select(t('All levels','Tutti i livelli','全部级别'),levels,v=>severity=v),
            reactElement('span',null,[t('Results','Risultati','结果')+' ',reactElement('output',{'data-count':''},String(groups.reduce((sum,g)=>sum+g.lines.length,0)))])
          ]),
          !importing&&projects.length===1?reactElement('details',{ref:nativeRef({events:{onToggle:(event:Event)=>{
            const box=event.target as HTMLDetailsElement
            const target=box.lastElementChild as HTMLElement
            if(box.open)dependencies(target,projects[0].data,t)
            else mountRoot(null,target)
          }}})},[reactElement('summary',null,t('Object dependencies','Dipendenze degli oggetti','对象依赖关系')),reactElement('div',null)]):null,
          ...groups.map(({name,lines})=>reactElement(multi?'details':'section',multi?{open:lines.some(l=>l.level==='error')}:{},[
              reactElement(multi?'summary':'strong',null,name),
              ...lines.map(({level,text,tool,code})=>reactElement('p',{'data-diagnostic':code,'data-tool':tool,'data-severity':level},[reactElement('span',{'data-level':level},levels[level]),text]))
            ])),
          blocking||report.warnings?reactElement('p',null,advice):null
        ]),body)
      },
      onDismiss(){if(body)mountRoot(null,body);resolve(false)}
    })
  })
}
