import type {Translate} from './projects'
import {NOER_VALID_TYPES,type Item,type Tool} from './design-index'
import {SAFE_TYPE_RE} from './reference-model'
import {safePattern} from './noer-schema'

export type RefactorTool=Tool
export type RefactorScope='names'|'types'|'descriptions'|'all'

export type SearchQuery={
  pattern:string
  regex?:boolean
  caseSensitive?:boolean
  tools?:RefactorTool[]
  scope:RefactorScope
}

export type SearchMatch={
  id:string
  tool:RefactorTool
  field:'name'|'type'|'description'
  targetKind:'object'|'field'|'node'
  objectId:string
  ownerId?:string
  scopeKey:string
  path:string
  currentValue:string
  matchedText:string
  index:number
  /** Internal query parameters preserved so applyBatchReplace can compute exact replacements cleanly. */
  _query?:{pattern:string,regex:boolean,caseSensitive:boolean}
}

export type ReplaceDiffItem={
  match:SearchMatch
  before:string
  after:string
  valid:boolean
  collision?:string
  invalidReason?:string
}

export type BatchReplacePreview={
  diffs:ReplaceDiffItem[]
  validCount:number
  blockedCount:number
  error?:string
}

type ProjectData=Partial<Record<RefactorTool,{
  tables?:Item[]
  model?:{
    entities?:Item[]
    relationships?:Item[]
    collections?:Item[]
    root?:Item
  }
}>>

type TargetEntry={
  tool:RefactorTool
  targetKind:'object'|'field'|'node'
  item:Item
  owner?:Item
  scope:Item[]
  scopeKey:string
  path:string
}

function escapeRegExp(s:string):string{
  return s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
}

function compileMatcher(query:Pick<SearchQuery,'pattern'|'regex'|'caseSensitive'>):RegExp{
  const pat=String(query.pattern??'')
  if(!pat)throw new Error('Search pattern is empty')
  if(query.regex){
    const safe=safePattern(pat)
    if(!safe.ok)throw new Error('Unsafe regex pattern: '+safe.reason)
    return new RegExp(pat,query.caseSensitive?'g':'gi')
  }
  return new RegExp(escapeRegExp(pat),query.caseSensitive?'g':'gi')
}

function applyStringReplace(value:string,re:RegExp,replacement:string,isRegex:boolean):string{
  const flags=re.flags.includes('g')?re.flags:re.flags+'g'
  const copy=new RegExp(re.source,flags)
  if(isRegex)return value.replace(copy,replacement)
  // Literal replacement avoids special $-pattern surprises when regex is false.
  return value.replace(copy,()=>replacement)
}

function collectTargets(raw:unknown,tools?:RefactorTool[]):TargetEntry[]{
  const data=(raw&&typeof raw==='object'?raw:{}) as ProjectData
  const allowed=new Set<RefactorTool>(tools?.length?tools:['er','translater','noer','ra'])
  const out:TargetEntry[]=[]

  const walkChildren=(tool:RefactorTool,items:Item[]|undefined,owner:Item,parentPath:string,scopeKey:string)=>{
    if(!Array.isArray(items))return
    for(const item of items){
      if(!item||typeof item!=='object')continue
      const path=parentPath+' / '+(item.name||item.kind||item.id||'?')
      out.push({tool,targetKind:'field',item,owner,scope:items,scopeKey,path})
      if(Array.isArray(item.children)&&item.children.length){
        walkChildren(tool,item.children,owner,path,scopeKey+'/'+item.id)
      }
    }
  }

  if(allowed.has('er')){
    const entities=Array.isArray(data.er?.model?.entities)?data.er!.model!.entities!:[]
    for(const e of entities){
      out.push({tool:'er',targetKind:'object',item:e,scope:entities,scopeKey:'er:entities',path:e.name||e.id})
      walkChildren('er',e.attributes,e,e.name||e.id,'er:ent:'+e.id)
    }
    const rels=Array.isArray(data.er?.model?.relationships)?data.er!.model!.relationships!:[]
    for(const r of rels){
      out.push({tool:'er',targetKind:'object',item:r,scope:rels,scopeKey:'er:relationships',path:r.name||r.id})
      walkChildren('er',r.attributes,r,r.name||r.id,'er:rel:'+r.id)
    }
  }

  if(allowed.has('translater')){
    const tables=Array.isArray(data.translater?.tables)?data.translater!.tables!:[]
    for(const tbl of tables){
      out.push({tool:'translater',targetKind:'object',item:tbl,scope:tables,scopeKey:'translater:tables',path:tbl.name||tbl.id})
      walkChildren('translater',tbl.attrs,tbl,tbl.name||tbl.id,'translater:tbl:'+tbl.id)
    }
  }

  if(allowed.has('noer')){
    const cols=Array.isArray(data.noer?.model?.collections)?data.noer!.model!.collections!:[]
    for(const col of cols){
      out.push({tool:'noer',targetKind:'object',item:col,scope:cols,scopeKey:'noer:collections',path:col.name||col.id})
      walkChildren('noer',col.fields,col,col.name||col.id,'noer:col:'+col.id)
    }
  }

  if(allowed.has('ra')&&data.ra?.model?.root){
    const walkRa=(node:Item,parentPath:string,scope:Item[],scopeKey:string)=>{
      const label=node.name||node.kind||node.id||'?'
      const path=parentPath?parentPath+' / '+label:label
      out.push({tool:'ra',targetKind:'node',item:node,scope,scopeKey,path})
      if(Array.isArray(node.children)){
        node.children.forEach((child,idx)=>{
          if(child&&typeof child==='object')walkRa(child,path,node.children!,scopeKey+'/'+idx)
        })
      }
    }
    walkRa(data.ra.model.root,'',[data.ra.model.root],'ra:root')
  }

  return out
}

function readFieldValue(entry:TargetEntry,field:'name'|'type'|'description'):string|null{
  if(field==='name')return typeof entry.item.name==='string'&&entry.item.name.length>0?entry.item.name:null
  if(field==='type'){
    if(entry.targetKind!=='field')return null
    if(entry.tool==='translater')return typeof entry.item._type==='string'?entry.item._type:null
    if(entry.tool==='er'||entry.tool==='noer')return typeof entry.item.type==='string'?entry.item.type:null
    return null
  }
  if(field==='description'){
    if(entry.tool==='translater')return typeof entry.item._comment==='string'?entry.item._comment:null
    return typeof entry.item.description==='string'?entry.item.description:null
  }
  return null
}

function activeFields(scope:RefactorScope):('name'|'type'|'description')[]{
  if(scope==='names')return ['name']
  if(scope==='types')return ['type']
  if(scope==='descriptions')return ['description']
  return ['name','type','description']
}

export function searchProject(data:unknown,query:SearchQuery):SearchMatch[]{
  const pattern=String(query?.pattern??'')
  if(!pattern)return []
  const re=compileMatcher(query)
  const targets=collectTargets(data,query.tools)
  const fields=activeFields(query.scope||'all')
  const matches:SearchMatch[]=[]
  let seq=0

  for(const entry of targets){
    for(const field of fields){
      const val=readFieldValue(entry,field)
      if(!val)continue
      re.lastIndex=0
      const hit=re.exec(val)
      if(!hit)continue
      matches.push({
        id:'m-'+(++seq),
        tool:entry.tool,
        field,
        targetKind:entry.targetKind,
        objectId:entry.item.id,
        ownerId:entry.owner?.id,
        scopeKey:entry.scopeKey,
        path:entry.path,
        currentValue:val,
        matchedText:hit[0],
        index:hit.index,
        _query:{pattern,regex:!!query.regex,caseSensitive:!!query.caseSensitive}
      })
    }
  }
  return matches
}

function validateProposedValue(
  match:SearchMatch,
  after:string,
  t:Translate
):string|undefined{
  if(match.field==='name'){
    if(!after.trim())return t('Name cannot be empty','Il nome non può essere vuoto','名称不能为空')
    if(match.tool==='noer'&&match.targetKind==='field'&&(after.trim().startsWith('$')||after.includes('.')||after.includes('\0'))){
      return t('Invalid MongoDB field name','Nome campo MongoDB non valido','无效的 MongoDB 字段名')
    }
    return undefined
  }
  if(match.field==='type'){
    const cleaned=after.trim()
    if(!cleaned)return t('Type cannot be empty','Il tipo non può essere vuoto','类型不能为空')
    if(match.tool==='noer'){
      if(!NOER_VALID_TYPES.has(cleaned)){
        return t('Invalid NoSQL type','Tipo NoSQL non valido','无效的 NoSQL 类型')+': '+cleaned
      }
      return undefined
    }
    if(match.tool==='er'||match.tool==='translater'){
      const normalized=cleaned.replace(/\s+/g,' ').toUpperCase()
      if(match.tool==='er'&&normalized==='AUTO')return undefined
      if(!SAFE_TYPE_RE.test(normalized)){
        return t('Invalid SQL type','Tipo SQL non valido','无效的 SQL 类型')+': '+cleaned
      }
      return undefined
    }
  }
  return undefined
}

function evaluateMatches(
  data:unknown,
  matches:readonly SearchMatch[],
  replacement:string,
  t:Translate
):ReplaceDiffItem[]{
  const targets=collectTargets(data)
  const targetByKey=new Map<string,TargetEntry>()
  const scopeItems=new Map<string,Item[]>()
  targets.forEach((entry,idx)=>{
    const itemKey=entry.item.id||`#idx:${idx}`
    const key=entry.tool+'|'+entry.scopeKey+'|'+itemKey
    targetByKey.set(key,entry)
    if(!scopeItems.has(entry.scopeKey))scopeItems.set(entry.scopeKey,entry.scope)
  })

  // First pass: compute raw after values and single-item validity.
  const pending:{match:SearchMatch,entry?:TargetEntry,before:string,after:string,invalidReason?:string}[]=[]
  const proposedNamesByScope=new Map<string,Map<Item,string>>()

  for(const match of matches){
    const key=match.tool+'|'+match.scopeKey+'|'+match.objectId
    const entry=targetByKey.get(key)
    const before=entry?readFieldValue(entry,match.field)??match.currentValue:match.currentValue
    let after:string
    if(match._query){
      const re=compileMatcher(match._query)
      after=applyStringReplace(before,re,replacement,match._query.regex)
    }else{
      after=before.replace(match.matchedText,replacement)
    }
    if(match.field==='type'&&(match.tool==='er'||match.tool==='translater')){
      after=after.trim().replace(/\s+/g,' ').toUpperCase()
    }else if(match.field==='name'||match.field==='type'){
      after=after.trim()
    }
    if(after===before)continue
    const invalidReason=!entry
      ?t('Target no longer exists','Elemento non più presente','目标对象已不存在')
      :validateProposedValue(match,after,t)
    pending.push({match,entry,before,after,invalidReason})

    if(!invalidReason&&entry&&match.field==='name'&&match.tool!=='ra'){
      if(!proposedNamesByScope.has(match.scopeKey))proposedNamesByScope.set(match.scopeKey,new Map())
      proposedNamesByScope.get(match.scopeKey)!.set(entry.item,after)
    }
  }

  // Second pass: detect post-replacement name collisions within every affected scope.
  const scopeCollisions=new Map<string,Set<string>>()
  for(const [scopeKey,proposed] of proposedNamesByScope){
    const siblings=scopeItems.get(scopeKey)||[]
    const counts=new Map<string,number>()
    for(const item of siblings){
      const finalName=(proposed.get(item)??item.name??'').trim().toLowerCase()
      if(!finalName)continue
      counts.set(finalName,(counts.get(finalName)||0)+1)
    }
    const dupes=new Set<string>()
    for(const [lower,cnt] of counts)if(cnt>1)dupes.add(lower)
    if(dupes.size)scopeCollisions.set(scopeKey,dupes)
  }

  return pending.map(p=>{
    if(p.invalidReason){
      return {match:p.match,before:p.before,after:p.after,valid:false,invalidReason:p.invalidReason}
    }
    if(p.match.field==='name'&&p.match.tool!=='ra'){
      const dupes=scopeCollisions.get(p.match.scopeKey)
      if(dupes?.has(p.after.trim().toLowerCase())){
        return {
          match:p.match,
          before:p.before,
          after:p.after,
          valid:false,
          collision:t('Name collision in scope','Conflitto di nome nello stesso ambito','同级作用域内存在名称冲突')+': '+p.after
        }
      }
    }
    return {match:p.match,before:p.before,after:p.after,valid:true}
  })
}

export function previewBatchReplace(
  data:unknown,
  query:SearchQuery,
  replacement:string,
  t:Translate=(en)=>en
):BatchReplacePreview{
  if(!query.pattern){
    return {diffs:[],validCount:0,blockedCount:0}
  }
  let matches:SearchMatch[]
  try{
    matches=searchProject(data,query)
  }catch(err){
    return {
      diffs:[],
      validCount:0,
      blockedCount:0,
      error:err instanceof Error?err.message:String(err)
    }
  }
  const diffs=evaluateMatches(data,matches,replacement,t)
  const validCount=diffs.filter(d=>d.valid).length
  const blockedCount=diffs.length-validCount
  return {diffs,validCount,blockedCount}
}

export function applyBatchReplace<T>(
  original:T,
  matches:readonly SearchMatch[],
  replacement:string,
  t:Translate=(en)=>en
):{data:T,applied:ReplaceDiffItem[],skipped:ReplaceDiffItem[]}{
  const copy=structuredClone(original)
  const diffs=evaluateMatches(copy,matches,replacement,t)
  const targets=collectTargets(copy)
  const targetByKey=new Map<string,TargetEntry>()
  targets.forEach((entry,idx)=>{
    const itemKey=entry.item.id||`#idx:${idx}`
    targetByKey.set(entry.tool+'|'+entry.scopeKey+'|'+itemKey,entry)
  })

  const applied:ReplaceDiffItem[]=[]
  const skipped:ReplaceDiffItem[]=[]
  const allTables=(copy as ProjectData).translater?.tables||[]
  const allCollections=(copy as ProjectData).noer?.model?.collections||[]
  const oldTableNames=new Map<Item,string>()
  for(const tbl of allTables)oldTableNames.set(tbl,tbl.name)

  // Track old names before mutation so cascades stay accurate.
  const renamedItems:{tool:RefactorTool,id:string,oldName:string,newName:string,isTable:boolean,owner?:Item,ownerOldName?:string,path?:string}[]=[]
  const retypedItems:{tool:RefactorTool,id:string,newType:string}[]=[]

  for(const diff of diffs){
    if(!diff.valid){
      skipped.push(diff)
      continue
    }
    const key=diff.match.tool+'|'+diff.match.scopeKey+'|'+diff.match.objectId
    const entry=targetByKey.get(key)
    if(!entry){
      skipped.push({...diff,valid:false,invalidReason:'Target not found'})
      continue
    }
    if(diff.match.field==='name'){
      const oldName=entry.item.name
      const ownerOldName=entry.owner?(oldTableNames.get(entry.owner)??entry.owner.name):undefined
      entry.item.name=diff.after
      renamedItems.push({
        tool:entry.tool,
        id:entry.item.id,
        oldName,
        newName:diff.after,
        isTable:entry.tool==='translater'&&entry.targetKind==='object',
        owner:entry.owner,
        ownerOldName,
        path:entry.path
      })
      applied.push(diff)
    }else if(diff.match.field==='type'){
      if(entry.tool==='translater')entry.item._type=diff.after
      else if(entry.tool==='er'||entry.tool==='noer')entry.item.type=diff.after
      retypedItems.push({tool:entry.tool,id:entry.item.id,newType:diff.after})
      applied.push(diff)
    }else if(diff.match.field==='description'){
      if(entry.tool==='translater'){
        if(diff.after)entry.item._comment=diff.after
        else delete entry.item._comment
      }else{
        if(diff.after)entry.item.description=diff.after
        else delete entry.item.description
      }
      applied.push(diff)
    }
  }

  // Build simultaneous rename maps so swapped/chained renames (a->a1, a1->a2) do not clobber each other.
  const tableRenameById=new Map<string,string>()
  const tableRenameByOldName=new Map<string,string>()
  const colRenamesByOwner=new Map<Item,{byId:Map<string,string>,byOldName:Map<string,string>,ownerOldName:string}>()
  const noerRenamesByOwner=new Map<Item,Map<string,string>>()

  for(const rn of renamedItems){
    if(rn.isTable){
      if(rn.id)tableRenameById.set(rn.id,rn.newName)
      tableRenameByOldName.set(rn.oldName,rn.newName)
    }else if(rn.tool==='translater'&&rn.owner){
      let bucket=colRenamesByOwner.get(rn.owner)
      if(!bucket){
        bucket={byId:new Map(),byOldName:new Map(),ownerOldName:rn.ownerOldName??rn.owner.name}
        colRenamesByOwner.set(rn.owner,bucket)
      }
      if(rn.id)bucket.byId.set(rn.id,rn.newName)
      bucket.byOldName.set(rn.oldName,rn.newName)
    }else if(rn.tool==='noer'&&rn.owner){
      const parts=(rn.path||'').split(' / ')
      const oldRel=parts.length>1?parts.slice(1).join('.'):rn.oldName
      const newRel=parts.length>2?parts.slice(1,-1).join('.')+'.'+rn.newName:rn.newName
      let map=noerRenamesByOwner.get(rn.owner)
      if(!map){map=new Map();noerRenamesByOwner.set(rn.owner,map)}
      map.set(oldRel,newRel)
    }
  }

  // Cascade translatER table/column renames simultaneously across FKs, indexes, and unique groups.
  for(const [owner,bucket] of colRenamesByOwner){
    const mapCol=(v:string)=>bucket.byOldName.get(v)??v
    if(owner._uniqueGroups){
      owner._uniqueGroups=owner._uniqueGroups.map(g=>g.map(mapCol))
    }
    for(const ix of owner._indexes||[]){
      ix.columns=ix.columns.map(mapCol)
      if(ix.include)ix.include=ix.include.map(mapCol)
    }
    for(const tfk of owner.foreignKeys||[]){
      tfk.columns=tfk.columns.map((v,i)=>(tfk.columnIds?.[i]?bucket.byId.get(tfk.columnIds[i]):undefined)??bucket.byOldName.get(v)??v)
    }
  }
  for(const tbl of allTables){
    for(const col of tbl.attrs||[]){
      if(!col._fk)continue
      const fk=col._fk
      // Resolve column rename using pre-mutation table name or tableId first
      for(const [owner,bucket] of colRenamesByOwner){
        const sameOwner=fk.tableId?fk.tableId===owner.id:fk.table===bucket.ownerOldName
        if(sameOwner){
          const nextCol=(fk.columnId?bucket.byId.get(fk.columnId):undefined)??bucket.byOldName.get(fk.column||'')
          if(nextCol)fk.column=nextCol
        }
      }
      const nextTbl=(fk.tableId?tableRenameById.get(fk.tableId):undefined)??tableRenameByOldName.get(fk.table||'')
      if(nextTbl)fk.table=nextTbl
    }
    for(const tfk of tbl.foreignKeys||[]){
      for(const [owner,bucket] of colRenamesByOwner){
        const sameOwner=tfk.refTableId?tfk.refTableId===owner.id:tfk.refTable===bucket.ownerOldName
        if(sameOwner&&Array.isArray(tfk.refColumns)){
          tfk.refColumns=tfk.refColumns.map((v,i)=>(tfk.refColumnIds?.[i]?bucket.byId.get(tfk.refColumnIds[i]):undefined)??bucket.byOldName.get(v)??v)
        }
      }
      const nextTbl=(tfk.refTableId?tableRenameById.get(tfk.refTableId):undefined)??tableRenameByOldName.get(tfk.refTable||'')
      if(nextTbl)tfk.refTable=nextTbl
    }
  }

  // Cascade noER field renames to indexes and shardKey
  for(const col of allCollections){
    const map=noerRenamesByOwner.get(col)
    if(!map?.size)continue
    const rewrite=(p:string)=>{
      if(map.has(p))return map.get(p)!
      for(const [oldP,newP] of map){
        if(p.startsWith(oldP+'.'))return newP+p.slice(oldP.length)
      }
      return p
    }
    const cObj=col as Item&{indexes?:{keys?:{field?:string}[]}[],shardKey?:{fields?:{field?:string}[]}}
    for(const idx of cObj.indexes||[]){
      for(const k of idx.keys||[]){
        if(typeof k.field==='string')k.field=rewrite(k.field)
      }
    }
    for(const sf of cObj.shardKey?.fields||[]){
      if(typeof sf.field==='string')sf.field=rewrite(sf.field)
    }
  }

  // Cascade sources[] provenance names and types across all tools.
  if(renamedItems.length||retypedItems.length){
    const nameMap=new Map(renamedItems.map(r=>[r.tool+':'+r.id,r.newName]))
    const typeMap=new Map(retypedItems.map(r=>[r.tool+':'+r.id,r.newType]))
    for(const entry of targets){
      for(const src of entry.item.sources||[]){
        if(!src?.id)continue
        const k=src.tool+':'+src.id
        if(nameMap.has(k))src.name=nameMap.get(k)!
        if(typeMap.has(k)&&src.type)src.type=typeMap.get(k)!
      }
    }
  }

  return {data:copy,applied,skipped}
}
