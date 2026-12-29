import type {Translate} from './projects'
import {SAFE_TYPE_RE} from './reference-model'

export type Tool='er'|'translater'|'noer'|'ra'
type Source={id:string,name:string,type?:string,tool:Tool}
type TableFk={
  id?:string,name?:string,columns:string[],columnIds?:string[],
  refTable:string,refTableId?:string,refColumns:string[],refColumnIds?:string[]
}
export type Item={
  domainId?:string,description?:string,pattern?:string,defaultValue?:unknown,
  minimum?:number,maximum?:number,minLength?:number,maxLength?:number,enumValues?:unknown[],
  _indexes?:{name?:string,columns:string[],include?:string[],where?:string}[],_uniqueGroups?:string[][],
  _checks?:(string|{name?:string,expr:string})[],_comment?:string,
  _default?:string,_check?:string,_generated?:{expr:string,stored:boolean},
  foreignKeys?:TableFk[],
  dependencies?:{left:string[],right:string[]}[],
  candidateKeys?:{id:string,name:string,members:string[]}[],
  derived?:{expression:string,sources:string[],stored?:boolean},
  cols?:string,pred?:string,map?:string,cond?:string,groupBy?:string,aggs?:string,
  id:string,name:string,type?:string,_type?:string,itemType?:string,kind?:string,ref?:string,
  children?:Item[],fields?:Item[],attributes?:Item[],attrs?:Item[],
  sources?:Source[],key?:boolean,pk?:boolean,required?:boolean,_nn?:boolean,unique?:boolean,_uniq?:boolean,
  _fk?:{table:string,column:string,tableId?:string,columnId?:string,name?:string,group?:string}
}
export type Row={root:Item,tool:Tool,item:Item,path:string,owner?:Item,scope:Item[],issues:string[],links:Row[]}
type Data=Partial<Record<Tool,{tables?:Item[],model?:{domains?:{id:string,name:string,type:string}[],annotations?:{id:string,name:string}[],entities?:Item[],relationships?:Item[],root?:Item,collections?:Item[]}}>>&{
  report?:Record<string,unknown>
  sql?:{code?:string}
  notes?:unknown
}
export const titles:Record<Tool,string>={er:'designER',translater:'translatER',noer:'noER',ra:'designQT'}
export const NOER_VALID_TYPES=/*#__PURE__*/new Set(['string','integer','long','double','decimal128','number','boolean','date','timestamp','objectId','uuid','binary','null','mixed','object','array','ref'])
const list=<T>(a?:T[])=>Array.isArray(a)?a:[]
export const dataType=(item:Item)=>item._type||item.type||item.kind||''
const token=(name:string)=>name.trim().toLowerCase()
const sqlType=(name:string)=>token(name).replace(/\s/g,'').replace(/^integer$/,'int')

export function sqlDomainToNoerType(rawSqlType:string):string{
  const upper=String(rawSqlType||'').trim().toUpperCase().replace(/\s+/g,' ')
  const base=upper.replace(/\(.*\)$/,'').replace(/\s+(?:UNSIGNED|ZEROFILL|WITH\s+TIME\s+ZONE|WITHOUT\s+TIME\s+ZONE)$/,'').trim()
  if(['INT','INTEGER','SMALLINT','TINYINT','MEDIUMINT','INT2','INT4','SERIAL','SMALLSERIAL','SERIAL4'].includes(base))return 'integer'
  if(['BIGINT','INT8','BIGSERIAL','SERIAL8','LONG'].includes(base))return 'long'
  if(['DECIMAL','NUMERIC','NUMBER','MONEY'].includes(base))return 'decimal128'
  if(['REAL','FLOAT','FLOAT4','FLOAT8','DOUBLE','DOUBLE PRECISION'].includes(base))return 'double'
  if(['BOOL','BOOLEAN','BIT'].includes(base))return 'boolean'
  if(['DATE','DATETIME','DATETIME2','TIMESTAMP','TIMESTAMPTZ'].includes(base))return 'date'
  if(['UUID','UNIQUEIDENTIFIER'].includes(base))return 'uuid'
  if(['BLOB','BINARY','VARBINARY','BYTEA'].includes(base))return 'binary'
  if(['JSON','JSONB'].includes(base))return 'object'
  return 'string'
}

export function itemDescription(row:Pick<Row,'tool'|'item'>):string{
  if(row.tool==='translater')return String(row.item._comment||'')
  return String(row.item.description||'')
}

export function setItemDescription(row:Pick<Row,'tool'|'item'>,value:string):boolean{
  if(row.tool==='ra')return false
  const clean=String(value??'').trim()
  if(row.tool==='translater'){
    if(clean)row.item._comment=clean
    else delete row.item._comment
    return true
  }
  if(clean)row.item.description=clean
  else delete row.item.description
  return true
}

export function designIndex(raw:unknown,t:Translate){
  const data=(raw&&typeof raw==='object'?raw:{}) as Data
  const rows:Row[]=[],index=new Map<string,Row|null>()
  function collect(tool:Tool,scope:Item[],parent?:Row){
    for(const item of scope){
      if(!item||typeof item!=='object')continue
      const label=String(item.name||item.kind||item.id||'?')
      const row:Row={root:parent?.root||item,tool,item,path:parent?parent.path+' / '+label:label,scope,owner:parent?.item,issues:[],links:[]}
      rows.push(row)
      const key=tool+':'+item.id
      if(!item.id)row.issues.push(t('Missing ID','ID mancante','缺少 ID'))
      else if(index.has(key)){
        const issue=t('Ambiguous ID','ID ambiguo','ID 不唯一')
        index.get(key)?.issues.push(issue)
        row.issues.push(issue)
        index.set(key,null)
      }else index.set(key,row)
      if(tool==='ra'||parent)collect(tool,list(item.children),row)
      else collect(tool,list(tool==='er'?item.attributes:tool==='noer'?item.fields:item.attrs),row)
    }
  }
  collect('er',list(data.er?.model?.entities))
  collect('er',list(data.er?.model?.relationships))
  const tables=list(data.translater?.tables)
  collect('translater',tables)
  collect('noer',list(data.noer?.model?.collections))
  if(data.ra?.model?.root)collect('ra',[data.ra.model.root])
  const domains=new Map(list(data.er?.model?.domains).map(d=>[d.id,d]))
  const missing=t('Source unavailable','Origine non disponibile','来源不可用')
  for(const row of rows){
    const {item,tool,issues}=row
    if(item.domainId){
      const domain=domains.get(item.domainId)
      const expected=domain?(tool==='noer'?sqlDomainToNoerType(domain.type):domain.type):''
      if(!domain||dataType(item)!==expected)issues.push('Domain · '+(domain?.name||missing))
    }
    for(const base of list(item.sources)){
      if(!base||!base.id||!Object.hasOwn(titles,base.tool))continue
      const from=index.get(base.tool+':'+base.id)
      if(!from){issues.push(missing+' · '+base.name);continue}
      row.links.push(from)
      if(from.item.name!==base.name)issues.push(base.name+' → '+from.item.name)
      if(base.type&&dataType(from.item)!==base.type)issues.push(base.type+' → '+dataType(from.item))
    }
    if(tool==='noer'&&item.ref&&!index.get('noer:'+item.ref)?.item.fields)
      issues.push(t('Invalid reference','Riferimento non valido','引用无效'))
    if(tool==='translater'&&!row.owner&&list(item.foreignKeys).length){
      for(const tfk of list(item.foreignKeys)){
        const refTable=tfk.refTableId?index.get('translater:'+tfk.refTableId)?.item:tables.find(v=>v.name===tfk.refTable)
        if(!refTable||!tfk.columns?.length||tfk.columns.length!==tfk.refColumns?.length){
          issues.push(t('Missing FK target','Destinazione FK assente','外键目标缺失'))
          continue
        }
        let stale=tfk.refTable!==refTable.name
        for(let i=0;i<tfk.columns.length;i++){
          const srcCol=list(item.attrs).find(v=>tfk.columnIds?.[i]?v.id===tfk.columnIds[i]:v.name===tfk.columns[i])
          const dstCol=list(refTable.attrs).find(v=>tfk.refColumnIds?.[i]?v.id===tfk.refColumnIds[i]:v.name===tfk.refColumns[i])
          if(!srcCol||!dstCol){issues.push(t('Missing FK target','Destinazione FK assente','外键目标缺失'));break}
          if(srcCol.name!==tfk.columns[i]||dstCol.name!==tfk.refColumns[i])stale=true
          if(srcCol._type&&dstCol._type&&sqlType(srcCol._type)!==sqlType(dstCol._type))
            issues.push('FK · '+srcCol._type+' ≠ '+dstCol._type)
        }
        if(stale)issues.push(t('Stale FK name','Nome FK obsoleto','外键名称过期'))
      }
    }
    const fk=item._fk
    if(tool!=='translater'||!fk?.table||!fk.column)continue
    const table=fk.tableId?index.get('translater:'+fk.tableId)?.item:tables.find(v=>v.name===fk.table)
    const field=list(table?.attrs).find(v=>fk.columnId?v.id===fk.columnId:v.name===fk.column)
    if(!field)issues.push(t('Missing FK target','Destinazione FK assente','外键目标缺失'))
    else{
      if(fk.table!==table?.name||fk.column!==field.name)issues.push(t('Stale FK name','Nome FK obsoleto','外键名称过期'))
      if(item._type&&field._type&&sqlType(item._type)!==sqlType(field._type))issues.push('FK · '+item._type+' ≠ '+field._type)
    }
  }
  return rows
}

/* ---------------- Categorized Cross-Model Rename Impact Preview ---------------- */
export type RenameImpactCategory='direct'|'indirect'|'blocking'|'indeterminate'
export type RenameImpactItem={
  category:RenameImpactCategory
  tool:Tool|'report'|'sql'|'notes'
  path:string
  detail:string
}
export type RenameImpact={
  direct:RenameImpactItem[]
  indirect:RenameImpactItem[]
  blocking:RenameImpactItem[]
  indeterminate:RenameImpactItem[]
}

function escapeRegExp(s:string){return s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}
function mentionsIdentifier(text:string,ident:string):boolean{
  const q=ident.trim()
  if(!q||!text)return false
  try{
    const re=new RegExp('(?<![\\p{L}\\p{N}_])'+escapeRegExp(q)+'(?![\\p{L}\\p{N}_])','iu')
    return re.test(text)
  }catch{
    return text.toLowerCase().includes(q.toLowerCase())
  }
}

export function canRenameRow(r:Row):boolean{
  return r.tool!=='ra'&&!!r.item.id&&!!r.item.name
}

export function renameImpact(raw:unknown,rows:Row[],selected:Set<Row>,next:string,t:Translate):RenameImpact{
  const data=(raw&&typeof raw==='object'?raw:{}) as Data
  const name=next.trim()
  const direct:RenameImpactItem[]=[]
  const indirect:RenameImpactItem[]=[]
  const blocking:RenameImpactItem[]=[]
  const indeterminate:RenameImpactItem[]=[]
  const seenKey=new Set<string>()
  const push=(arr:RenameImpactItem[],item:RenameImpactItem)=>{
    const k=item.category+'|'+item.tool+'|'+item.path+'|'+item.detail
    if(seenKey.has(k))return
    seenKey.add(k)
    arr.push(item)
  }

  if(!name){
    push(blocking,{category:'blocking',tool:'er',path:'—',detail:t('Enter a non-empty name.','Inserisci un nome non vuoto.','请输入非空名称。')})
  }
  if(!selected.size){
    push(blocking,{category:'blocking',tool:'er',path:'—',detail:t('Select at least one item to rename.','Seleziona almeno un elemento da rinominare.','请至少选择一个待重命名对象或字段。')})
  }

  const scopes=new Set<Item[]>()
  for(const r of selected){
    push(direct,{category:'direct',tool:r.tool,path:r.path,detail:r.item.name+' → '+(name||'?')})
    if(scopes.has(r.scope)){
      push(blocking,{category:'blocking',tool:r.tool,path:r.path,detail:t('Multiple items selected in the same scope.','Più elementi selezionati nello stesso ambito.','同一作用域内不能同时重命名多个对象或字段为相同名称。')})
    }
    scopes.add(r.scope)
    if(!canRenameRow(r)){
      push(blocking,{category:'blocking',tool:r.tool,path:r.path,detail:t('Target cannot be renamed here.','Elemento non rinominabile da qui.','此对象不支持在此处重命名。')})
    }
    if(name&&r.scope.some(v=>v!==r.item&&token(v.name||'')===token(name))){
      push(blocking,{category:'blocking',tool:r.tool,path:r.path,detail:t('Name already exists in scope','Nome già presente nello stesso ambito','同级中已存在同名项')+' · '+name})
    }
    if(rows.some(other=>other!==r&&other.tool===r.tool&&other.item.id===r.item.id)){
      push(blocking,{category:'blocking',tool:r.tool,path:r.path,detail:t('Ambiguous duplicate ID','ID duplicato ambiguo','存在重复 ID，已阻止重命名')})
    }
  }

  // Indirect structured references across all 4 tools.
  for(const r of rows){
    const fk=r.item._fk
    for(const changed of selected){
      // Top-level translatER table rename cascades
      if(!changed.owner&&changed.tool==='translater'){
        if(fk&&r.tool==='translater'&&
          (fk.tableId?fk.tableId===changed.item.id:fk.table===changed.item.name)){
          push(indirect,{category:'indirect',tool:'translater',path:r.path,
            detail:t('FK target table updated automatically','Tabella destinazione FK aggiornata automaticamente','外键目标表名将自动同步更新')+' ('+fk.table+'.'+fk.column+' → '+(name||'?')+'.'+fk.column+')'})
        }
        if(r.tool==='translater'&&!r.owner&&list(r.item.foreignKeys).length){
          for(const tfk of list(r.item.foreignKeys)){
            const sameRefTable=tfk.refTableId?tfk.refTableId===changed.item.id:tfk.refTable===changed.item.name
            if(sameRefTable){
              push(indirect,{category:'indirect',tool:'translater',path:r.path,
                detail:t('Table FK target updated automatically','Destinazione FK tabella aggiornata','表级外键目标表名将同步更新')+' ('+tfk.refTable+' → '+(name||'?')+')'})
            }
          }
        }
        if(r.tool==='ra'&&list(r.item.sources).some(s=>s.tool==='translater'&&s.id===changed.item.id)){
          push(indirect,{category:'indirect',tool:'ra',path:r.path,
            detail:t('designQT provenance source updated automatically','Origine designQT aggiornata automaticamente','designQT 来源溯源信息将自动同步更新')+' ('+changed.item.name+' → '+(name||'?')+')'})
        }
      }

      // Top-level noER collection rename cascades (ID-based refs + provenance)
      if(!changed.owner&&changed.tool==='noer'){
        if(r.tool==='noer'&&r.owner&&r.item.ref===changed.item.id&&(r.item.type==='ref'||(r.item.type==='array'&&r.item.itemType==='ref'))){
          push(indirect,{category:'indirect',tool:'noer',path:r.path,
            detail:t('Collection reference uses ID (kept in sync automatically)','Il riferimento alla collezione usa l’ID (sincronizzato automaticamente)','集合引用基于 ID 关联，重命名后自动保持一致')+' (→ '+(name||'?')+')'})
        }
        if(r.tool==='ra'&&list(r.item.sources).some(s=>s.tool==='noer'&&s.id===changed.item.id)){
          push(indirect,{category:'indirect',tool:'ra',path:r.path,
            detail:t('designQT provenance source updated automatically','Origine designQT aggiornata automaticamente','designQT 来源溯源信息将自动同步更新')+' ('+changed.item.name+' → '+(name||'?')+')'})
        }
      }

      // Column-level translatER rename cascades
      if(fk&&r.tool==='translater'&&changed.tool==='translater'&&changed.owner&&
        (fk.tableId?fk.tableId===changed.owner.id:fk.table===changed.owner.name)&&
        (fk.columnId?fk.columnId===changed.item.id:fk.column===changed.item.name)){
        push(indirect,{category:'indirect',tool:'translater',path:r.path,
          detail:t('FK reference updated automatically','Riferimento FK aggiornato automaticamente','外键引用将自动同步更新')+' ('+fk.table+'.'+fk.column+' → '+fk.table+'.'+(name||'?')+')'})
      }
      if(r.tool==='translater'&&!r.owner&&list(r.item.foreignKeys).length&&changed.tool==='translater'&&changed.owner){
        for(const tfk of list(r.item.foreignKeys)){
          const sameRefTable=tfk.refTableId?tfk.refTableId===changed.owner.id:tfk.refTable===changed.owner.name
          if(sameRefTable&&tfk.refColumns.some((col,i)=>tfk.refColumnIds?.[i]?tfk.refColumnIds[i]===changed.item.id:col===changed.item.name)){
            push(indirect,{category:'indirect',tool:'translater',path:r.path,
              detail:t('Composite FK target updated automatically','Destinazione FK composta aggiornata','复合外键目标列将同步更新')+' ('+tfk.refTable+'.'+changed.item.name+' → '+(name||'?')+')'})
          }
        }
      }
      if(!selected.has(r)&&(r.links.includes(changed)||changed.links.includes(r))){
        push(indirect,{category:'indirect',tool:r.tool,path:r.path,
          detail:t('Linked across tools (not selected; will show name drift)','Collegato tra strumenti (non selezionato; mostrerà scostamento)','跨工具关联对象（未勾选，重命名后将产生名称漂移提示）')})
      }
    }
  }

  for(const changed of selected){
    if(changed.tool==='translater'&&changed.owner){
      if(changed.owner._uniqueGroups?.some(g=>g.includes(changed.item.name))){
        push(indirect,{category:'indirect',tool:'translater',path:changed.owner.name,
          detail:t('Composite UNIQUE group updated automatically','Vincolo UNIQUE composto aggiornato','复合唯一约束将同步更新')})
      }
      if(changed.owner._indexes?.some(idx=>idx.columns.includes(changed.item.name)||idx.include?.includes(changed.item.name))){
        push(indirect,{category:'indirect',tool:'translater',path:changed.owner.name,
          detail:t('Index definition updated automatically','Definizione indice aggiornata','索引列定义将同步更新')})
      }
      if(changed.owner.foreignKeys?.some(tfk=>tfk.columns.some((col,i)=>tfk.columnIds?.[i]?tfk.columnIds[i]===changed.item.id:col===changed.item.name))){
        push(indirect,{category:'indirect',tool:'translater',path:changed.owner.name,
          detail:t('Composite FK source column updated automatically','Colonna sorgente FK composta aggiornata','复合外键源列将同步更新')})
      }
      if(changed.owner.dependencies?.some(dep=>dep.left.includes(changed.item.id)||dep.right.includes(changed.item.id))){
        push(indirect,{category:'indirect',tool:'translater',path:changed.owner.name,
          detail:t('Functional dependency references ID (kept in sync)','Dipendenza funzionale collegata tramite ID','函数依赖通过字段 ID 关联，自动保持一致')})
      }
    }
    if(changed.tool==='er'&&changed.owner){
      if(changed.owner.candidateKeys?.some(k=>k.members.includes(changed.item.id))){
        push(indirect,{category:'indirect',tool:'er',path:changed.owner.name,
          detail:t('Candidate key references attribute ID (kept in sync)','Chiave candidata collegata tramite ID','候选键通过属性 ID 关联，自动保持一致')})
      }
      for(const attr of list(changed.owner.attributes)){
        if(attr.derived?.sources?.includes(changed.item.id)){
          push(indirect,{category:'indirect',tool:'er',path:changed.owner.name+' / '+attr.name,
            detail:t('Derived attribute source ID kept; check expression manually','Origine attributo derivato mantenuta; verifica espressione','派生属性来源 ID 保持有效，请核对公式文本')})
        }
      }
    }
  }

  // Indeterminate free-text / expression / report mentions (NEVER modified automatically!).
  const oldNames=[...new Set([...selected].map(r=>r.item.name.trim()).filter(Boolean))]
  const freeTextNote=t('Free text / expression — not modified automatically','Testo libero / espressione — non modificato automaticamente','自由文本或表达式 — 不会自动修改，请人工复核')
  for(const oldName of oldNames){
    if(oldName.toLowerCase()===name.toLowerCase())continue
    for(const r of rows){
      if(r.tool==='translater'){
        if(r.item._check&&mentionsIdentifier(r.item._check,oldName))
          push(indeterminate,{category:'indeterminate',tool:'translater',path:r.path,detail:'CHECK: '+r.item._check+' · '+freeTextNote})
        if(r.item._generated?.expr&&mentionsIdentifier(r.item._generated.expr,oldName))
          push(indeterminate,{category:'indeterminate',tool:'translater',path:r.path,detail:'GENERATED: '+r.item._generated.expr+' · '+freeTextNote})
        for(const chk of list(r.item._checks)){
          const expr=typeof chk==='string'?chk:chk?.expr||''
          if(expr&&mentionsIdentifier(expr,oldName))
            push(indeterminate,{category:'indeterminate',tool:'translater',path:r.path,detail:'CHECK: '+expr+' · '+freeTextNote})
        }
        for(const ix of list(r.item._indexes)){
          if(ix.where&&mentionsIdentifier(ix.where,oldName))
            push(indeterminate,{category:'indeterminate',tool:'translater',path:r.path,detail:'INDEX WHERE: '+ix.where+' · '+freeTextNote})
        }
      }
      if(r.tool==='er'&&r.item.derived?.expression&&mentionsIdentifier(r.item.derived.expression,oldName)){
        push(indeterminate,{category:'indeterminate',tool:'er',path:r.path,detail:'ƒ '+r.item.derived.expression+' · '+freeTextNote})
      }
      if(r.tool==='noer'){
        if(r.item.description&&mentionsIdentifier(r.item.description,oldName))
          push(indeterminate,{category:'indeterminate',tool:'noer',path:r.path,detail:t('Field description','Descrizione campo','字段说明')+' · '+freeTextNote})
      }
      if(r.tool==='ra'){
        for(const [k,v] of [['name',r.item.name],['cols',r.item.cols],['pred',r.item.pred],['cond',r.item.cond],['map',r.item.map],['groupBy',r.item.groupBy],['aggs',r.item.aggs]] as const){
          if(v&&mentionsIdentifier(v,oldName)){
            push(indeterminate,{category:'indeterminate',tool:'ra',path:r.path,detail:k+': '+v+' · '+freeTextNote})
          }
        }
      }
    }
    for(const ann of list(data.er?.model?.annotations)){
      if(ann?.name&&mentionsIdentifier(ann.name,oldName)){
        push(indeterminate,{category:'indeterminate',tool:'er',path:t('Annotation','Annotazione','批注'),detail:ann.name.slice(0,80)+' · '+freeTextNote})
      }
    }
    if(data.report&&typeof data.report==='object'){
      for(const key of ['requirements','manualNotes','cover']){
        const val=data.report[key]
        if(typeof val==='string'&&mentionsIdentifier(val,oldName)){
          push(indeterminate,{category:'indeterminate',tool:'report',path:'Report / '+key,detail:freeTextNote})
        }
      }
    }
    if(typeof data.sql?.code==='string'&&mentionsIdentifier(data.sql.code,oldName)){
      push(indeterminate,{category:'indeterminate',tool:'sql',path:'SQL',detail:freeTextNote})
    }
    if(typeof data.notes==='string'&&mentionsIdentifier(data.notes,oldName)){
      push(indeterminate,{category:'indeterminate',tool:'notes',path:'Notes',detail:freeTextNote})
    }
  }

  return {direct,indirect,blocking,indeterminate}
}

// Operates exclusively on the caller's private preview copy. Never edits free text.
// Supports both fields (r.owner) and top-level objects (!r.owner) across ER, translatER, and noER.
export function renameFields(rows:Row[],selected:Set<Row>,next:string){
  const name=next.trim()
  const scopes=new Set<Item[]>()
  for(const r of selected){
    if(scopes.has(r.scope))return false
    scopes.add(r.scope)
  }
  if(!name||!selected.size)return false
  for(const r of selected){
    if(r.tool==='noer'&&r.owner&&(name.startsWith('$')||name.includes('.')||name.includes('\0')))return false
    if(!canRenameRow(r)||r.scope.some(v=>v!==r.item&&token(v.name||'')===token(name)))return false
    if(rows.some(other=>other!==r&&other.tool===r.tool&&other.item.id===r.item.id))return false
  }
  // Display paths use " / " and may include punctuation in collection names.
  // Walk the actual owners and rewrite each dotted key once, even when a
  // parent and one of its descendants are selected together.
  const byItem=new Map(rows.map(row=>[row.item,row]))
  const roots=new Set([...selected].filter(r=>r.tool==='noer'&&r.owner).map(r=>r.root))
  for(const root of roots){
    const paths=new Map<string,string>()
    for(const row of rows){
      if(row.root!==root||!selected.has(row)||!row.owner)continue
      const parts:string[]=[]
      let current:Row|undefined=row
      while(current?.owner){
        parts.unshift(current.item.name)
        current=byItem.get(current.owner)
      }
      paths.set(parts.join('.'),name)
    }
    function rewrite(key:{field?:string}){
      if(typeof key.field!=='string')return
      const parts=key.field.split('.')
      let prefix=''
      key.field=parts.map(part=>{
        prefix=prefix?prefix+'.'+part:part
        return paths.get(prefix)??part
      }).join('.')
    }
    const collection=root as Item&{indexes?:{keys?:{field?:string}[]}[],shardKey?:{fields?:{field?:string}[]}}
    for(const idx of collection.indexes||[])for(const field of idx.keys||[])rewrite(field)
    for(const field of collection.shardKey?.fields||[])rewrite(field)
  }
  for(const r of rows){
    const fk=r.item._fk
    for(const changed of selected){
      // Top-level translatER table rename -> cascade column _fk.table, table.foreignKeys[].refTable, and designQT sources
      if(!changed.owner&&changed.tool==='translater'){
        if(fk&&r.tool==='translater'&&
          (fk.tableId?fk.tableId===changed.item.id:fk.table===changed.item.name)){
          fk.table=name
        }
        if(r.tool==='translater'&&!r.owner&&list(r.item.foreignKeys).length){
          for(const tfk of list(r.item.foreignKeys)){
            const sameRefTable=tfk.refTableId?tfk.refTableId===changed.item.id:tfk.refTable===changed.item.name
            if(sameRefTable)tfk.refTable=name
          }
        }
        if(r.tool==='ra'){
          for(const base of list(r.item.sources)){
            if(base.tool==='translater'&&base.id===changed.item.id)base.name=name
          }
        }
      }
      // Top-level noER collection rename -> cascade designQT provenance sources (refs are already ID-based)
      if(!changed.owner&&changed.tool==='noer'&&r.tool==='ra'){
        for(const base of list(r.item.sources)){
          if(base.tool==='noer'&&base.id===changed.item.id)base.name=name
        }
      }
      // Column-level translatER rename -> cascade column _fk.column and table.foreignKeys[].refColumns
      if(fk&&r.tool==='translater'&&changed.tool==='translater'&&changed.owner&&
        (fk.tableId?fk.tableId===changed.owner.id:fk.table===changed.owner.name)&&
        (fk.columnId?fk.columnId===changed.item.id:fk.column===changed.item.name))fk.column=name
      if(r.tool==='translater'&&!r.owner&&list(r.item.foreignKeys).length&&changed.tool==='translater'&&changed.owner){
        for(const tfk of list(r.item.foreignKeys)){
          const sameRefTable=tfk.refTableId?tfk.refTableId===changed.owner.id:tfk.refTable===changed.owner.name
          if(sameRefTable){
            tfk.refColumns=tfk.refColumns.map((col,i)=>(tfk.refColumnIds?.[i]?tfk.refColumnIds[i]===changed.item.id:col===changed.item.name)?name:col)
          }
        }
      }
      // Update provenance sources on co-selected items (e.g. ER entity + linked translatER table / noER collection)
      if(selected.has(r))for(const base of list(r.item.sources))
        if(base.tool===changed.tool&&base.id===changed.item.id)base.name=name
    }
  }
  for(const r of selected){
    if(r.tool==='translater'&&r.owner?._uniqueGroups)
      r.owner._uniqueGroups=r.owner._uniqueGroups.map(group=>group.map(v=>v===r.item.name?name:v))
    if(r.tool==='translater'&&r.owner){
      for(const idx of r.owner._indexes||[]){
        idx.columns=idx.columns.map(v=>v===r.item.name?name:v)
        if(idx.include)idx.include=idx.include.map(v=>v===r.item.name?name:v)
      }
      for(const tfk of r.owner.foreignKeys||[]){
        tfk.columns=tfk.columns.map((v,i)=>(tfk.columnIds?.[i]?tfk.columnIds[i]===r.item.id:v===r.item.name)?name:v)
      }
    }
    r.item.name=name
  }
  return true
}

export const renameObjects=renameFields

/* ---------------- Bidirectional CSV / TSV Data Dictionary Import ---------------- */
export type DictionaryImportRow={
  line:number
  tool?:string
  path:string
  type?:string
  description?:string
}

export type DictionaryImportChange={
  line:number
  tool:Tool
  path:string
  rowIndex:number
  field:'type'|'description'
  before:string
  after:string
}

export type DictionaryImportPreview={
  delimiter:','|'\t'
  headers:string[]
  totalRows:number
  matchedRows:number
  changes:DictionaryImportChange[]
  unmatched:{line:number,path:string,reason:string}[]
  invalid:{line:number,path:string,reason:string}[]
  error?:string
}

function stripFormulaGuard(s:string):string{
  return /^'[=+@-]/.test(s)?s.slice(1):s
}

function parseDelimitedRecords(raw:string,delimiter:','|'\t'):string[][]{
  const text=raw.replace(/^\uFEFF/,'')
  const rows:string[][]=[]
  let row:string[]=[],cell='',inQuotes=false
  for(let i=0;i<text.length;i++){
    const ch=text[i],next=text[i+1]
    if(inQuotes){
      if(ch==='"'&&next==='"'){cell+='"';i++;continue}
      if(ch==='"'){inQuotes=false;continue}
      cell+=ch
      continue
    }
    if(ch==='"'&&cell===''){inQuotes=true;continue}
    if(ch===delimiter){row.push(stripFormulaGuard(cell));cell='';continue}
    if(ch==='\r'||ch==='\n'){
      if(ch==='\r'&&next==='\n')i++
      row.push(stripFormulaGuard(cell));cell=''
      if(row.some(c=>c.trim()!==''))rows.push(row)
      row=[]
      continue
    }
    cell+=ch
  }
  row.push(stripFormulaGuard(cell))
  if(row.some(c=>c.trim()!==''))rows.push(row)
  return rows
}

function detectDelimiter(text:string):','|'\t'{
  const firstLine=(text.replace(/^\uFEFF/,'').split(/\r?\n/,1)[0])||''
  let commas=0,tabs=0,inQuotes=false
  for(let i=0;i<firstLine.length;i++){
    const ch=firstLine[i]
    if(ch==='"'){inQuotes=!inQuotes;continue}
    if(inQuotes)continue
    if(ch===',')commas++
    else if(ch==='\t')tabs++
  }
  return tabs>commas?'\t':','
}

function headerKey(raw:string):'tool'|'path'|'type'|'description'|null{
  const h=raw.trim().toLowerCase()
  if(['tool','strumento','工具'].includes(h))return 'tool'
  if(['path','field','campo','字段','路径','name','object','对象'].includes(h))return 'path'
  if(['type','tipo','类型','datatype','data_type'].includes(h))return 'type'
  if(['description','desc','comment','notes','note','descrizione','commento','说明','描述','注释','备注'].includes(h))return 'description'
  return null
}

function parseToolName(raw?:string):Tool|null{
  const v=String(raw||'').trim().toLowerCase()
  if(!v)return null
  if(v==='er'||v==='designer')return 'er'
  if(v==='translater'||v==='sql'||v==='relational')return 'translater'
  if(v==='noer'||v==='nosql'||v==='document'||v==='mongodb')return 'noer'
  if(v==='ra'||v==='designqt'||v==='algebra')return 'ra'
  return null
}

function normalizePath(p:string):string{
  return p.trim().split(/\s*\/\s*|\s*\.\s*/).map(s=>s.trim().toLowerCase()).filter(Boolean).join('/')
}

export function parseDictionaryTable(text:string):{rows:DictionaryImportRow[],delimiter:','|'\t',headers:string[],error?:string}{
  const delimiter=detectDelimiter(text)
  const records=parseDelimitedRecords(text,delimiter)
  if(records.length<2){
    return {rows:[],delimiter,headers:records[0]||[],error:'Provide a header row and at least one data row.'}
  }
  const headers=records[0].map(h=>h.trim())
  const colMap=new Map<'tool'|'path'|'type'|'description',number>()
  headers.forEach((h,i)=>{
    const k=headerKey(h)
    if(k&&!colMap.has(k))colMap.set(k,i)
  })
  if(!colMap.has('path')){
    return {rows:[],delimiter,headers,error:'Missing required "path" / "field" column in header.'}
  }
  if(!colMap.has('description')&&!colMap.has('type')){
    return {rows:[],delimiter,headers,error:'Header must include at least a "description" or "type" column.'}
  }
  const rows:DictionaryImportRow[]=[]
  for(let i=1;i<records.length;i++){
    const rec=records[i]
    const path=(rec[colMap.get('path')!]||'').trim()
    if(!path)continue
    rows.push({
      line:i+1,
      tool:colMap.has('tool')?(rec[colMap.get('tool')!]||'').trim():undefined,
      path,
      type:colMap.has('type')?(rec[colMap.get('type')!]||'').trim():undefined,
      description:colMap.has('description')?(rec[colMap.get('description')!]||'').trim():undefined
    })
  }
  return {rows,delimiter,headers}
}

export function previewDictionaryImport(raw:unknown,text:string,t:Translate):DictionaryImportPreview{
  const parsed=parseDictionaryTable(text)
  if(parsed.error){
    return {
      delimiter:parsed.delimiter,headers:parsed.headers,totalRows:0,matchedRows:0,
      changes:[],unmatched:[],invalid:[],error:parsed.error
    }
  }
  const indexRows=designIndex(raw,t)
  const byToolPath=new Map<string,{row:Row,idx:number}[]>()
  const byPathOnly=new Map<string,{row:Row,idx:number}[]>()
  indexRows.forEach((row,idx)=>{
    const np=normalizePath(row.path)
    const tk=row.tool+':'+np
    if(!byToolPath.has(tk))byToolPath.set(tk,[])
    byToolPath.get(tk)!.push({row,idx})
    if(!byPathOnly.has(np))byPathOnly.set(np,[])
    byPathOnly.get(np)!.push({row,idx})
  })

  const changes:DictionaryImportChange[]=[]
  const unmatched:{line:number,path:string,reason:string}[]=[]
  const invalid:{line:number,path:string,reason:string}[]=[]
  let matchedRows=0

  for(const entry of parsed.rows){
    const np=normalizePath(entry.path)
    let candidates:{row:Row,idx:number}[]
    if(entry.tool){
      const toolKey=parseToolName(entry.tool)
      if(!toolKey){
        invalid.push({line:entry.line,path:entry.path,reason:t('Unknown tool','Strumento sconosciuto','未知工具')+': '+entry.tool})
        continue
      }
      candidates=byToolPath.get(toolKey+':'+np)||[]
    }else{
      candidates=byPathOnly.get(np)||[]
    }
    if(!candidates.length){
      unmatched.push({line:entry.line,path:entry.path,reason:t('No matching object or field','Nessun oggetto o campo corrispondente','未找到匹配对象或字段')})
      continue
    }
    if(candidates.length>1){
      invalid.push({line:entry.line,path:entry.path,reason:t('Ambiguous match across tools; specify tool column','Corrispondenza ambigua tra strumenti; specifica la colonna tool','跨工具存在重名歧义，请指定 tool 列')})
      continue
    }
    const {row,idx}=candidates[0]
    if(row.tool==='ra'){
      invalid.push({line:entry.line,path:entry.path,reason:t('designQT expressions are not editable from CSV','Le espressioni designQT non sono modificabili da CSV','不支持通过 CSV 修改 designQT 表达式')})
      continue
    }
    // Validate type BEFORE staging any changes for this row so malformed rows never partially apply.
    let pendingTypeChange:DictionaryImportChange|null=null
    if(entry.type!==undefined&&entry.type!==''){
      if(!row.owner){
        invalid.push({line:entry.line,path:entry.path,reason:t('Top-level objects do not have a field data type','Gli oggetti di primo livello non hanno un tipo di campo','顶层对象不支持设置字段数据类型')})
        continue
      }else if(row.tool==='noer'){
        const nextType=entry.type.trim()
        if(!NOER_VALID_TYPES.has(nextType)){
          invalid.push({line:entry.line,path:entry.path,reason:t('Invalid noER type','Tipo noER non valido','无效的 noER 类型')+': '+nextType})
          continue
        }else if(dataType(row.item)!==nextType){
          pendingTypeChange={line:entry.line,tool:row.tool,path:row.path,rowIndex:idx,field:'type',before:dataType(row.item),after:nextType}
        }
      }else{
        const nextType=entry.type.trim().replace(/\s+/g,' ').toUpperCase()
        if(!(row.tool==='er'&&nextType==='AUTO')&&!SAFE_TYPE_RE.test(nextType)){
          invalid.push({line:entry.line,path:entry.path,reason:t('Invalid SQL type','Tipo SQL non valido','无效的 SQL 类型')+': '+entry.type})
          continue
        }else if(dataType(row.item)!==nextType){
          pendingTypeChange={line:entry.line,tool:row.tool,path:row.path,rowIndex:idx,field:'type',before:dataType(row.item),after:nextType}
        }
      }
    }
    matchedRows++
    if(pendingTypeChange)changes.push(pendingTypeChange)
    if(entry.description!==undefined){
      const before=itemDescription(row)
      const after=entry.description.trim()
      if(before!==after){
        changes.push({line:entry.line,tool:row.tool,path:row.path,rowIndex:idx,field:'description',before,after})
      }
    }
  }

  return {
    delimiter:parsed.delimiter,
    headers:parsed.headers,
    totalRows:parsed.rows.length,
    matchedRows,
    changes,
    unmatched,
    invalid
  }
}

export function applyDictionaryImport<T>(original:T,text:string,t:Translate):{data:T,applied:number,preview:DictionaryImportPreview}{
  const copy=structuredClone(original)
  const preview=previewDictionaryImport(copy,text,t)
  if(preview.error||!preview.changes.length){
    return {data:copy,applied:0,preview}
  }
  const indexRows=designIndex(copy,t)
  let applied=0
  for(const change of preview.changes){
    const row=indexRows[change.rowIndex]
    if(!row)continue
    if(change.field==='description'){
      if(setItemDescription(row,change.after))applied++
    }else if(change.field==='type'&&row.owner){
      if(row.tool==='translater')row.item._type=change.after
      else if(row.tool==='er'||row.tool==='noer')row.item.type=change.after
      applied++
    }
  }
  return {data:copy,applied,preview}
}
