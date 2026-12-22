import type {Translate} from './projects'
type Tool='er'|'translater'|'noer'|'ra'
type Source={id:string,name:string,type?:string,tool:Tool}
type Item={
  domainId?:string,description?:string,pattern?:string,defaultValue?:unknown,
  _indexes?:{columns:string[]}[],_uniqueGroups?:string[][],
  dependencies?:{left:string[],right:string[]}[],
  candidateKeys?:{id:string,name:string,members:string[]}[],
  derived?:{expression:string,sources:string[],stored?:boolean},
  cols?:string,pred?:string,map?:string,cond?:string,groupBy?:string,aggs?:string,
  id:string,name:string,type?:string,_type?:string,kind?:string,ref?:string,
  children?:Item[],fields?:Item[],attributes?:Item[],attrs?:Item[],
  sources?:Source[],key?:boolean,pk?:boolean,required?:boolean,_nn?:boolean,unique?:boolean,_uniq?:boolean,
  _fk?:{table:string,column:string,tableId?:string,columnId?:string}
}
export type Row={root:Item,tool:Tool,item:Item,path:string,owner?:Item,scope:Item[],issues:string[],links:Row[]}
type Data=Partial<Record<Tool,{tables?:Item[],model?:{domains?:{id:string,name:string,type:string}[],annotations?:{id:string,name:string}[],entities?:Item[],relationships?:Item[],root?:Item,collections?:Item[]}}>>&{
  report?:Record<string,unknown>
  sql?:{code?:string}
  notes?:unknown
}
export const titles={er:'designER',translater:'translatER',noer:'noER',ra:'designQT'}
const list=<T>(a?:T[])=>Array.isArray(a)?a:[]
export const dataType=(item:Item)=>item._type||item.type||item.kind||''
const token=(name:string)=>name.trim().toLowerCase()
const sqlType=(name:string)=>token(name).replace(/\s/g,'').replace(/^integer$/,'int')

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
      if(!domain||dataType(item)!==domain.type)issues.push('Domain · '+(domain?.name||missing))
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
    push(blocking,{category:'blocking',tool:'er',path:'—',detail:t('Select at least one field to rename.','Seleziona almeno un campo da rinominare.','请至少选择一个待重命名字段。')})
  }

  const scopes=new Set<Item[]>()
  for(const r of selected){
    push(direct,{category:'direct',tool:r.tool,path:r.path,detail:r.item.name+' → '+(name||'?')})
    if(scopes.has(r.scope)){
      push(blocking,{category:'blocking',tool:r.tool,path:r.path,detail:t('Multiple fields selected in the same scope.','Più campi selezionati nello stesso ambito.','同一作用域内不能同时重命名多个字段为相同名称。')})
    }
    scopes.add(r.scope)
    if(!r.owner||r.tool==='ra'||!r.item.id||!r.item.name){
      push(blocking,{category:'blocking',tool:r.tool,path:r.path,detail:t('Target cannot be renamed here.','Elemento non rinominabile da qui.','此对象不支持在此处重命名。')})
    }
    if(name&&r.scope.some(v=>v!==r.item&&token(v.name||'')===token(name))){
      push(blocking,{category:'blocking',tool:r.tool,path:r.path,detail:t('Name already exists in scope','Nome già presente nello stesso ambito','同级中已存在同名字段')+' · '+name})
    }
    if(rows.some(other=>other!==r&&other.tool===r.tool&&other.item.id===r.item.id)){
      push(blocking,{category:'blocking',tool:r.tool,path:r.path,detail:t('Ambiguous duplicate ID','ID duplicato ambiguo','存在重复 ID，已阻止重命名')})
    }
  }

  // Indirect structured references across all 4 tools.
  for(const r of rows){
    const fk=r.item._fk
    for(const changed of selected){
      if(fk&&r.tool==='translater'&&changed.tool==='translater'&&changed.owner&&
        (fk.tableId?fk.tableId===changed.owner.id:fk.table===changed.owner.name)&&
        (fk.columnId?fk.columnId===changed.item.id:fk.column===changed.item.name)){
        push(indirect,{category:'indirect',tool:'translater',path:r.path,
          detail:t('FK reference updated automatically','Riferimento FK aggiornato automaticamente','外键引用将自动同步更新')+' ('+fk.table+'.'+fk.column+' → '+fk.table+'.'+(name||'?')+')'})
      }
      if(!selected.has(r)&&(r.links.includes(changed)||changed.links.includes(r))){
        push(indirect,{category:'indirect',tool:r.tool,path:r.path,
          detail:t('Linked across tools (not selected; will show name drift)','Collegato tra strumenti (non selezionato; mostrerà scostamento)','跨工具关联字段（未勾选，重命名后将产生名称漂移提示）')})
      }
    }
  }

  for(const changed of selected){
    if(changed.tool==='translater'&&changed.owner){
      if(changed.owner._uniqueGroups?.some(g=>g.includes(changed.item.name))){
        push(indirect,{category:'indirect',tool:'translater',path:changed.owner.name,
          detail:t('Composite UNIQUE group updated automatically','Vincolo UNIQUE composto aggiornato','复合唯一约束将同步更新')})
      }
      if(changed.owner._indexes?.some(idx=>idx.columns.includes(changed.item.name))){
        push(indirect,{category:'indirect',tool:'translater',path:changed.owner.name,
          detail:t('Index definition updated automatically','Definizione indice aggiornata','索引列定义将同步更新')})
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
      if(r.tool==='er'&&r.item.derived?.expression&&mentionsIdentifier(r.item.derived.expression,oldName)){
        push(indeterminate,{category:'indeterminate',tool:'er',path:r.path,detail:'ƒ '+r.item.derived.expression+' · '+freeTextNote})
      }
      if(r.tool==='noer'){
        if(r.item.description&&mentionsIdentifier(r.item.description,oldName))
          push(indeterminate,{category:'indeterminate',tool:'noer',path:r.path,detail:t('Field description','Descrizione campo','字段说明')+' · '+freeTextNote})
      }
      if(r.tool==='ra'){
        for(const [k,v] of [['cols',r.item.cols],['pred',r.item.pred],['cond',r.item.cond],['map',r.item.map],['groupBy',r.item.groupBy],['aggs',r.item.aggs]] as const){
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
export function renameFields(rows:Row[],selected:Set<Row>,next:string){
  const name=next.trim()
  const scopes=new Set<Item[]>()
  for(const r of selected){
    if(scopes.has(r.scope))return false
    scopes.add(r.scope)
  }
  if(!name||!selected.size)return false
  for(const r of selected){
    if(!r.owner||r.tool==='ra'||!r.item.id||!r.item.name||r.scope.some(v=>v!==r.item&&token(v.name||'')===token(name)))return false
    if(rows.some(other=>other!==r&&other.tool===r.tool&&other.item.id===r.item.id))return false
  }
  for(const r of rows){
    const fk=r.item._fk
    for(const changed of selected){
      if(fk&&r.tool==='translater'&&changed.tool==='translater'&&
        (fk.tableId?fk.tableId===changed.owner!.id:fk.table===changed.owner!.name)&&
        (fk.columnId?fk.columnId===changed.item.id:fk.column===changed.item.name))fk.column=name
      if(selected.has(r))for(const base of list(r.item.sources))
        if(base.tool===changed.tool&&base.id===changed.item.id)base.name=name
    }
  }
  for(const r of selected){
    if(r.tool==='translater'&&r.owner?._uniqueGroups)
      r.owner._uniqueGroups=r.owner._uniqueGroups.map(group=>group.map(v=>v===r.item.name?name:v))
    if(r.tool==='translater')for(const idx of r.owner?._indexes||[])idx.columns=idx.columns.map(v=>v===r.item.name?name:v)
    r.item.name=name
  }
  return true
}
