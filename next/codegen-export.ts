import {primaryFields} from './reference-model'
import type {Table,Field as TableField} from './tables'
import type {Collection,Field as NoerField} from './noer-schema'
import {targetOf,resolveTableFk} from './reference-model'

export type CodegenTarget=
  |'prisma'
  |'typescript'
  |'zod'
  |'drizzle'
  |'sqlalchemy'
  |'jpa'
  |'openapi'
  |'plantuml'
  |'dot'
  |'drawio'

export type CodegenTargetMeta={
  id:CodegenTarget
  label:string
  ext:string
  mime:string
  supportsTables:boolean
  supportsCollections:boolean
}

export const CODEGEN_TARGETS:readonly CodegenTargetMeta[]=[
  {id:'prisma',label:'Prisma Schema',ext:'.prisma',mime:'text/plain',supportsTables:true,supportsCollections:true},
  {id:'typescript',label:'TypeScript Interfaces',ext:'.ts',mime:'text/typescript',supportsTables:true,supportsCollections:true},
  {id:'zod',label:'Zod Schemas',ext:'.ts',mime:'text/typescript',supportsTables:true,supportsCollections:true},
  {id:'drizzle',label:'Drizzle ORM',ext:'.ts',mime:'text/typescript',supportsTables:true,supportsCollections:false},
  {id:'sqlalchemy',label:'Python SQLAlchemy 2.0',ext:'.py',mime:'text/x-python',supportsTables:true,supportsCollections:false},
  {id:'jpa',label:'Java JPA Entities',ext:'.java',mime:'text/x-java-source',supportsTables:true,supportsCollections:false},
  {id:'openapi',label:'OpenAPI 3.1 JSON',ext:'.openapi.json',mime:'application/json',supportsTables:true,supportsCollections:true},
  {id:'plantuml',label:'PlantUML ER',ext:'.puml',mime:'text/plain',supportsTables:true,supportsCollections:true},
  {id:'dot',label:'Graphviz DOT',ext:'.dot',mime:'text/vnd.graphviz',supportsTables:true,supportsCollections:true},
  {id:'drawio',label:'Draw.io (.drawio)',ext:'.drawio',mime:'application/xml',supportsTables:true,supportsCollections:true}
]

export type CodegenSource={
  tables?:Table[]
  collections?:Collection[]
  name?:string
}

export type CodegenOptions={
  dialect?:string
}

/* ---------------- Identifier & SQL Type Helpers ---------------- */

function cleanText(s:string):string{
  return String(s??'').replace(/[\r\n\u2028\u2029]+/g,' ').trim()
}

function escDocComment(s:string):string{
  return cleanText(s).replace(/\*\//g,'*\\/')
}

const JS_RESERVED=new Set(['break','case','catch','class','const','continue','debugger','default','delete','do','else','enum','export','extends','false','finally','for','function','if','import','in','instanceof','new','null','return','super','switch','this','throw','true','try','typeof','var','void','while','with','yield','let','static','implements','interface','package','private','protected','public','await','index','uniqueIndex','primaryKey','foreignKey','pgTable','mysqlTable','sqliteTable','serial','bigint','integer','int','boolean','numeric','decimal','doublePrecision','double','uuid','timestamp','date','jsonb','json','varchar','text','real','blob'])
const PY_RESERVED=new Set(['False','None','True','and','as','assert','async','await','break','class','continue','def','del','elif','else','except','finally','for','from','global','if','import','in','is','lambda','nonlocal','not','or','pass','raise','return','try','while','with','yield','metadata','registry'])
const JAVA_RESERVED=new Set(['abstract','assert','boolean','break','byte','case','catch','char','class','const','continue','default','do','double','else','enum','extends','final','finally','float','for','goto','if','implements','import','instanceof','int','interface','long','native','new','package','private','protected','public','return','short','static','strictfp','super','switch','synchronized','this','throw','throws','transient','try','void','volatile','while','true','false','null','var','record','sealed','permits','yield'])
const DOT_RESERVED=new Set(['node','edge','graph','digraph','subgraph','strict'])

function avoidReserved(name:string,reserved:Set<string>,suffix='_'):string{
  return reserved.has(name)?name+suffix:name
}

function asciiWords(raw:string):string[]{
  const cleaned=cleanText(raw)
    .replace(/([a-z0-9])([A-Z])/g,'$1 $2')
    .replace(/[^A-Za-z0-9]+/g,' ')
    .trim()
  return cleaned?cleaned.split(/\s+/):[]
}

function toPascal(raw:string,fallback='Model'):string{
  const words=asciiWords(raw)
  if(!words.length){
    const hex=Array.from(cleanText(raw)).slice(0,4).map(c=>c.codePointAt(0)!.toString(16)).join('')
    return fallback+(hex?'_'+hex:'')
  }
  const out=words.map(w=>w[0].toUpperCase()+w.slice(1).toLowerCase()).join('')
  return /^\d/.test(out)?fallback+'_'+out:out
}

function toCamel(raw:string,fallback='field'):string{
  const p=toPascal(raw,fallback)
  return p[0].toLowerCase()+p.slice(1)
}

function toSnake(raw:string,fallback='field'):string{
  const words=asciiWords(raw)
  if(!words.length){
    const hex=Array.from(cleanText(raw)).slice(0,4).map(c=>c.codePointAt(0)!.toString(16)).join('')
    return fallback+(hex?'_'+hex:'')
  }
  const out=words.map(w=>w.toLowerCase()).join('_')
  return /^\d/.test(out)?fallback+'_'+out:out
}

function uniqueNames<T>(items:T[],baseOf:(item:T,i:number)=>string):Map<T,string>{
  const used=new Set<string>()
  const map=new Map<T,string>()
  items.forEach((item,i)=>{
    let name=baseOf(item,i)
    if(used.has(name)){
      let n=2
      while(used.has(name+n))n++
      name=name+n
    }
    used.add(name)
    map.set(item,name)
  })
  return map
}

function escXml(s:string):string{
  return String(s??'')
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&#39;')
}

type SqlKind='int'|'bigint'|'float'|'decimal'|'bool'|'date'|'datetime'|'uuid'|'json'|'bytes'|'string'
type SqlTypeInfo={
  kind:SqlKind
  length?:number
  precision?:number
  scale?:number
  raw:string
}

function classifySqlType(raw?:string):SqlTypeInfo{
  const txt=(raw||'').trim()
  const up=txt.toUpperCase()
  const mLen=/\(\s*(\d+)(?:\s*,\s*(\d+))?\s*\)/.exec(up)
  const p1=mLen?Number(mLen[1]):undefined
  const p2=mLen&&mLen[2]!==undefined?Number(mLen[2]):undefined
  if(!up||up==='AUTO')return {kind:'string',raw:txt||'TEXT'}
  if(/BIGINT|INT8|BIGSERIAL/.test(up))return {kind:'bigint',raw:txt}
  if(/^(?:TINY|SMALL|MEDIUM)?INT|INTEGER|SERIAL|INT2|INT4/.test(up)||/\bINT\b/.test(up))return {kind:'int',raw:txt}
  if(/BOOL/.test(up))return {kind:'bool',raw:txt}
  if(/DECIMAL|NUMERIC|MONEY|NUMBER/.test(up))return {kind:'decimal',precision:p1,scale:p2,raw:txt}
  if(/FLOAT|DOUBLE|REAL/.test(up))return {kind:'float',raw:txt}
  if(/UUID|UNIQUEIDENTIFIER/.test(up))return {kind:'uuid',raw:txt}
  if(/TIMESTAMP|DATETIME/.test(up))return {kind:'datetime',raw:txt}
  if(/\bDATE\b/.test(up))return {kind:'date',raw:txt}
  if(/JSON/.test(up))return {kind:'json',raw:txt}
  if(/BLOB|BYTEA|BINARY|VARBINARY/.test(up))return {kind:'bytes',raw:txt}
  return {kind:'string',length:p1,raw:txt}
}

type ResolvedFk={
  sourceTable:Table
  sourceCols:TableField[]
  targetTable:Table
  targetCols:TableField[]
  name?:string
  onDelete?:string
  onUpdate?:string
}

function collectTableFks(tables:Table[],t:Table):ResolvedFk[]{
  const out:ResolvedFk[]=[]
  const byGroup=new Map<string,{items:{col:TableField,tcol:TableField,ord:number}[],target?:Table,name?:string,onDelete?:string,onUpdate?:string}>()
  ;(t.attrs||[]).forEach((a,idx)=>{
    if(!a.fk||!a._fk)return
    const {t:dest,a:col}=targetOf(tables,a._fk)
    if(!dest||!col)return
    const key=a._fkGroup||a._fk.group||a.id
    const ord=typeof a._fk.order==='number'?a._fk.order:1e6+idx
    const g=byGroup.get(key)
    if(g&&g.target===dest){
      g.items.push({col:a,tcol:col as TableField,ord})
    }else if(!g){
      byGroup.set(key,{items:[{col:a,tcol:col as TableField,ord}],target:dest as Table,name:a._fk.name,onDelete:a._fk.onDelete,onUpdate:a._fk.onUpdate})
    }
  })
  for(const g of byGroup.values()){
    if(g.target&&g.items.length){
      g.items.sort((x,y)=>x.ord-y.ord)
      out.push({sourceTable:t,sourceCols:g.items.map(i=>i.col),targetTable:g.target,targetCols:g.items.map(i=>i.tcol),name:g.name,onDelete:g.onDelete,onUpdate:g.onUpdate})
    }
  }
  for(const fk of t.foreignKeys||[]){
    const r=resolveTableFk(tables,t,fk)
    if(!r.target||!r.sourceCols.length||r.sourceCols.length!==r.targetCols.length)continue
    if(r.sourceCols.some(c=>!c)||r.targetCols.some(c=>!c))continue
    out.push({
      sourceTable:t,
      sourceCols:r.sourceCols as TableField[],
      targetTable:r.target as Table,
      targetCols:r.targetCols as TableField[],
      name:fk.name,
      onDelete:fk.onDelete,
      onUpdate:fk.onUpdate
    })
  }
  return out
}

function prismaAction(act?:string):string|undefined{
  const up=(act||'').toUpperCase()
  if(up==='CASCADE')return 'Cascade'
  if(up==='RESTRICT')return 'Restrict'
  if(up==='SET NULL')return 'SetNull'
  if(up==='SET DEFAULT')return 'SetDefault'
  if(up==='NO ACTION')return 'NoAction'
  return undefined
}

function isRequiredCol(a:TableField):boolean{
  return !!(a.pk||a._nn)
}

function tsPropKey(name:string):string{
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)?name:JSON.stringify(name)
}

/* ---------------- 1. Prisma Schema ---------------- */

function exportPrismaTables(tables:Table[],dialect?:string):string{
  const d=(dialect||'PostgreSQL').toLowerCase()
  const provider=d.includes('mysql')||d.includes('maria')?'mysql':d.includes('sqlite')?'sqlite':d.includes('server')?'sqlserver':'postgresql'
  const lines:string[]=[
    'generator client {',
    '  provider = "prisma-client-js"',
    '}',
    '',
    'datasource db {',
    `  provider = "${provider}"`,
    '  url      = env("DATABASE_URL")',
    '}',
    ''
  ]
  const modelNames=uniqueNames(tables,(t,i)=>toPascal(t.name,'Table'+(i+1)))
  const colNamesByTable=new Map<Table,Map<TableField,string>>()
  for(const t of tables){
    colNamesByTable.set(t,uniqueNames(t.attrs||[],(a,i)=>toCamel(a.name,'col'+(i+1))))
  }
  const backRefs=new Map<Table,string[]>()
  for(const t of tables)backRefs.set(t,[])
  const fkListByTable=new Map<Table,ResolvedFk[]>()
  const relNames=new Map<ResolvedFk,string>()
  let relIdx=0
  for(const t of tables){
    const fks=collectTableFks(tables,t)
    fkListByTable.set(t,fks)
    const targetCounts=new Map<Table,number>()
    for(const fk of fks)targetCounts.set(fk.targetTable,(targetCounts.get(fk.targetTable)||0)+1)
    for(const fk of fks){
      const needName=(targetCounts.get(fk.targetTable)||0)>1||fk.sourceTable===fk.targetTable
      const rname=needName?`Rel_${++relIdx}_${toPascal(fk.sourceCols[0].name,'Fk')}`:''
      if(rname)relNames.set(fk,rname)
    }
  }

  const usedFieldsByTable=new Map<Table,Set<string>>()
  for(const t of tables){
    const mName=modelNames.get(t)!
    const colMap=colNamesByTable.get(t)!
    const fks=fkListByTable.get(t)||[]
    const usedFieldNames=new Set<string>(colMap.values())
    usedFieldsByTable.set(t,usedFieldNames)
    const allocField=(base:string)=>{
      let n=base
      let k=2
      while(usedFieldNames.has(n))n=base+(k++)
      usedFieldNames.add(n)
      return n
    }
    const body:string[]=[]
    const pks=primaryFields((t.attrs||[]))
    if(t._comment)body.push(`  /// ${cleanText(t._comment)}`)
    for(const a of t.attrs||[]){
      const fname=colMap.get(a)!
      const info=classifySqlType(a._type)
      const pType=
        info.kind==='int'?'Int'
        :info.kind==='bigint'?'BigInt'
        :info.kind==='float'?'Float'
        :info.kind==='decimal'?'Decimal'
        :info.kind==='bool'?'Boolean'
        :info.kind==='date'||info.kind==='datetime'?'DateTime'
        :info.kind==='json'?'Json'
        :info.kind==='bytes'?'Bytes'
        :'String'
      const opt=isRequiredCol(a)?'':'?'
      const attrs:string[]=[]
      if(a.pk&&pks.length===1)attrs.push('@id')
      if(a._auto&&a.pk&&(info.kind==='int'||info.kind==='bigint'))attrs.push('@default(autoincrement())')
      else if(a._default!==undefined&&a._default!==''){
        const dv=a._default.trim()
        if(/^(?:true|false)$/i.test(dv))attrs.push(`@default(${dv.toLowerCase()})`)
        else if(/^-?\d+(?:\.\d+)?$/.test(dv))attrs.push(`@default(${dv})`)
        else if(/^'(?:[^']|'')*'$/.test(dv))attrs.push(`@default(${JSON.stringify(dv.slice(1,-1).replaceAll("''","'"))})`)
        else if(/now\(\)|current_timestamp/i.test(dv))attrs.push('@default(now())')
      }
      if(a._uniq&&!(a.pk&&pks.length===1))attrs.push('@unique')
      if(fname!==a.name)attrs.push(`@map(${JSON.stringify(a.name)})`)
      if(a._comment)body.push(`  /// ${cleanText(a._comment)}`)
      body.push(`  ${fname} ${pType}${opt}${attrs.length?' '+attrs.join(' '):''}`)
    }
    for(const fk of fks){
      const targetModel=modelNames.get(fk.targetTable)!
      const targetCols=colNamesByTable.get(fk.targetTable)!
      const srcFieldNames=fk.sourceCols.map(c=>colMap.get(c)!)
      const dstFieldNames=fk.targetCols.map(c=>targetCols.get(c)!)
      const relField=allocField(toCamel(fk.targetTable.name,'ref'))
      const req=fk.sourceCols.every(isRequiredCol)
      const rname=relNames.get(fk)
      const rParts:string[]=[]
      if(rname)rParts.push(JSON.stringify(rname))
      rParts.push(`fields: [${srcFieldNames.join(', ')}]`)
      rParts.push(`references: [${dstFieldNames.join(', ')}]`)
      const od=prismaAction(fk.onDelete)
      const ou=prismaAction(fk.onUpdate)
      if(od)rParts.push(`onDelete: ${od}`)
      if(ou)rParts.push(`onUpdate: ${ou}`)
      body.push(`  ${relField} ${targetModel}${req?'':'?'} @relation(${rParts.join(', ')})`)
      const backName=toCamel(t.name,'items')+(rname?'_'+toCamel(fk.sourceCols[0].name,'fk'):'')
      const backAttr=rname?` @relation(${JSON.stringify(rname)})`:''
      backRefs.get(fk.targetTable)!.push(`${backName}|${mName}[]${backAttr}`)
    }
    // Deferred placeholder for back-relations filled in pass 2
    lines.push(`model ${mName} {`)
    lines.push(...body)
    lines.push(`__BACKREFS_${mName}__`)
    if(pks.length>1){
      lines.push(`  @@id([${pks.map(a=>colMap.get(a)!).join(', ')}])`)
    }
    for(const uq of t._uniqueGroups||[]){
      const mapped=uq.map(n=>t.attrs.find(a=>a.name===n)).filter((a):a is TableField=>!!a).map(a=>colMap.get(a)!)
      if(mapped.length)lines.push(`  @@unique([${mapped.join(', ')}])`)
    }
    for(const ix of t._indexes||[]){
      const mapped=ix.columns.map(n=>t.attrs.find(a=>a.name===n)).filter((a):a is TableField=>!!a).map(a=>colMap.get(a)!)
      if(!mapped.length)continue
      lines.push(`  @@${ix.unique?'unique':'index'}([${mapped.join(', ')}])`)
    }
    if(mName!==t.name)lines.push(`  @@map(${JSON.stringify(t.name)})`)
    lines.push('}', '')
  }

  let out=lines.join('\n')
  for(const t of tables){
    const mName=modelNames.get(t)!
    const used=usedFieldsByTable.get(t)??new Set<string>(colNamesByTable.get(t)!.values())
    const refs=backRefs.get(t)||[]
    const rendered:string[]=[]
    for(const raw of refs){
      const [base,rest]=raw.split('|')
      let name=base
      let k=2
      while(used.has(name))name=base+(k++)
      used.add(name)
      rendered.push(`  ${name} ${rest}`)
    }
    out=out.replace(`__BACKREFS_${mName}__\n`,rendered.length?rendered.join('\n')+'\n':'')
  }
  return out.trimEnd()+'\n'
}

function exportPrismaCollections(collections:Collection[]):string{
  const lines:string[]=[
    'generator client {',
    '  provider = "prisma-client-js"',
    '}',
    '',
    'datasource db {',
    '  provider = "mongodb"',
    '  url      = env("DATABASE_URL")',
    '}',
    ''
  ]
  const colNames=uniqueNames(collections,(c,i)=>toPascal(c.name,'Collection'+(i+1)))
  const colById=new Map(collections.map(c=>[c.id,c]))
  const embeddedTypes:string[]=[]
  const usedTypeNames=new Set<string>(colNames.values())
  const allocType=(base:string)=>{
    let n=base,k=2
    while(usedTypeNames.has(n))n=base+(k++)
    usedTypeNames.add(n)
    return n
  }

  const mapFieldType=(ownerName:string,f:NoerField):{type:string,extra:string[]}=>{
    const extra:string[]=[]
    const scalar=(t:string)=>{
      if(t==='integer')return 'Int'
      if(t==='long'||t==='timestamp')return 'BigInt'
      if(t==='double'||t==='decimal128'||t==='number')return 'Float'
      if(t==='boolean')return 'Boolean'
      if(t==='date')return 'DateTime'
      if(t==='binary')return 'Bytes'
      if(t==='objectId'){extra.push('@db.ObjectId');return 'String'}
      return 'String'
    }
    if(f.type==='object'){
      if(f.children?.length){
        const subName=allocType(ownerName+toPascal(f.name,'Item'))
        embeddedTypes.push(buildEmbeddedType(subName,f.children))
        return {type:subName,extra}
      }
      return {type:'Json',extra}
    }
    if(f.type==='array'){
      if(f.itemType==='object'&&f.children?.length){
        const subName=allocType(ownerName+toPascal(f.name,'Item'))
        embeddedTypes.push(buildEmbeddedType(subName,f.children))
        return {type:subName+'[]',extra}
      }
      if(f.itemType==='ref'){
        extra.push('@db.ObjectId')
        return {type:'String[]',extra}
      }
      return {type:scalar(f.itemType||'string')+'[]',extra}
    }
    if(f.type==='ref'){
      extra.push('@db.ObjectId')
      return {type:'String',extra}
    }
    return {type:scalar(f.type),extra}
  }

  const buildEmbeddedType=(typeName:string,fields:NoerField[]):string=>{
    const body:string[]=[`type ${typeName} {`]
    const used=new Set<string>()
    for(const f of fields){
      let fname=toCamel(f.name,'field')
      let k=2
      while(used.has(fname))fname=toCamel(f.name,'field')+(k++)
      used.add(fname)
      const {type,extra}=mapFieldType(typeName,f)
      const isArr=type.endsWith('[]')
      const opt=!isArr&&(!f.required||f.nullable)?'?':''
      const attrs=[...extra]
      if(fname!==f.name)attrs.push(`@map(${JSON.stringify(f.name)})`)
      if(f.description)body.push(`  /// ${cleanText(f.description)}`)
      body.push(`  ${fname} ${type}${opt}${attrs.length?' '+attrs.join(' '):''}`)
    }
    body.push('}')
    return body.join('\n')
  }

  for(const col of collections){
    const mName=colNames.get(col)!
    lines.push(`model ${mName} {`)
    const hasId=(col.fields||[]).some(f=>f.name==='_id'||f.key)
    if(!hasId){
      lines.push('  id String @id @default(auto()) @map("_id") @db.ObjectId')
    }
    const used=new Set<string>(hasId?[]:['id'])
    for(const f of col.fields||[]){
      const isId=f.name==='_id'||!!f.key
      let fname=isId&&f.name==='_id'?'id':toCamel(f.name,'field')
      let k=2
      while(used.has(fname))fname=fname+(k++)
      used.add(fname)
      const {type,extra}=mapFieldType(mName,f)
      const isArr=type.endsWith('[]')
      const opt=!isId&&!isArr&&(!f.required||f.nullable)?'?':''
      const attrs:string[]=[]
      if(isId){
        attrs.push('@id')
        if(f.type==='objectId')attrs.push('@default(auto())')
      }
      if(f.unique&&!isId)attrs.push('@unique')
      if(fname!==f.name)attrs.push(`@map(${JSON.stringify(f.name)})`)
      attrs.push(...extra)
      if(f.description)lines.push(`  /// ${cleanText(f.description)}`)
      if((f.type==='ref'||(f.type==='array'&&f.itemType==='ref'))&&f.ref){
        const target=colById.get(f.ref)
        if(target)lines.push(`  /// References ${target.name}`)
      }
      lines.push(`  ${fname} ${type}${opt}${attrs.length?' '+attrs.join(' '):''}`)
    }
    for(const idx of col.indexes||[]){
      const keys=(idx.keys||[]).map(k=>k.field).filter(Boolean).map(k=>k==='_id'?'id':toCamel(k,'field')).filter(k=>used.has(k))
      if(keys.length)lines.push(`  @@${idx.unique?'unique':'index'}([${keys.join(', ')}])`)
    }
    if(mName!==col.name)lines.push(`  @@map(${JSON.stringify(col.name)})`)
    lines.push('}', '')
  }

  if(embeddedTypes.length){
    lines.push(...embeddedTypes.flatMap(t=>[t,'']))
  }
  return lines.join('\n').trimEnd()+'\n'
}

/* ---------------- 2. TypeScript Interfaces ---------------- */

function exportTsTables(tables:Table[]):string{
  const lines:string[]=['// Generated TypeScript interfaces from relational schema','']
  const names=uniqueNames(tables,(t,i)=>toPascal(t.name,'Table'+(i+1)))
  for(const t of tables){
    const iface=names.get(t)!
    if(t._comment)lines.push(`/** ${escDocComment(t._comment)} */`)
    lines.push(`export interface ${iface} {`)
    for(const a of t.attrs||[]){
      const info=classifySqlType(a._type)
      const base=
        info.kind==='int'||info.kind==='bigint'||info.kind==='float'?'number'
        :info.kind==='decimal'?'string | number'
        :info.kind==='bool'?'boolean'
        :info.kind==='date'||info.kind==='datetime'?'string | Date'
        :info.kind==='json'?'Record<string, unknown>'
        :info.kind==='bytes'?'Uint8Array'
        :'string'
      const nullable=!isRequiredCol(a)
      if(a._comment)lines.push(`  /** ${escDocComment(a._comment)} */`)
      lines.push(`  ${tsPropKey(a.name)}: ${base}${nullable?' | null':''};`)
    }
    lines.push('}', '')
  }
  return lines.join('\n').trimEnd()+'\n'
}

function tsTypeForNoerField(f:NoerField,indent:number):string{
  const pad=' '.repeat(indent)
  if(Array.isArray(f.enumValues)&&f.enumValues.length){
    return f.enumValues.map(v=>JSON.stringify(v)).join(' | ')
  }
  const scalar=(t:string)=>{
    if(t==='integer'||t==='long'||t==='double'||t==='number'||t==='timestamp')return 'number'
    if(t==='decimal128')return 'string | number'
    if(t==='boolean')return 'boolean'
    if(t==='date')return 'string | Date'
    if(t==='binary')return 'Uint8Array | string'
    if(t==='null')return 'null'
    return 'string'
  }
  if(f.type==='object'){
    if(!f.children?.length)return 'Record<string, unknown>'
    const props=f.children.map(c=>{
      const doc=c.description?`${pad}  /** ${escDocComment(c.description)} */\n`:''
      const opt=c.required?'':'?'
      const nul=c.nullable?' | null':''
      return `${doc}${pad}  ${tsPropKey(c.name)}${opt}: ${tsTypeForNoerField(c,indent+2)}${nul};`
    })
    return `{\n${props.join('\n')}\n${pad}}`
  }
  if(f.type==='array'){
    if(f.itemType==='object'&&f.children?.length){
      const obj=tsTypeForNoerField({...f,type:'object'},indent)
      return `Array<${obj}>`
    }
    const it=scalar(f.itemType||'string')
    return it.includes('|')?`Array<${it}>`:`${it}[]`
  }
  return scalar(f.type)
}

function exportTsCollections(collections:Collection[]):string{
  const lines:string[]=['// Generated TypeScript interfaces from document model','']
  const names=uniqueNames(collections,(c,i)=>toPascal(c.name,'Collection'+(i+1)))
  for(const col of collections){
    const iface=names.get(col)!
    const hasVariants=!!(col.discriminator&&col.variants?.length)
    const baseName=hasVariants?iface+'Base':iface
    lines.push(`export interface ${baseName} {`)
    for(const f of col.fields||[]){
      if(f.description)lines.push(`  /** ${escDocComment(f.description)} */`)
      const opt=f.required||f.key||f.name==='_id'?'':'?'
      const nul=f.nullable?' | null':''
      lines.push(`  ${tsPropKey(f.name)}${opt}: ${tsTypeForNoerField(f,2)}${nul};`)
    }
    lines.push('}', '')
    if(hasVariants){
      const variantNames:string[]=[]
      for(const v of col.variants!){
        const vName=iface+toPascal(v.value||v.label||'Variant','Variant')
        variantNames.push(vName)
        lines.push(`export interface ${vName} extends ${baseName} {`)
        lines.push(`  ${tsPropKey(col.discriminator!)}: ${JSON.stringify(v.value)};`)
        for(const f of v.fields||[]){
          if(f.description)lines.push(`  /** ${escDocComment(f.description)} */`)
          const opt=f.required?'':'?'
          const nul=f.nullable?' | null':''
          lines.push(`  ${tsPropKey(f.name)}${opt}: ${tsTypeForNoerField(f,2)}${nul};`)
        }
        lines.push('}', '')
      }
      lines.push(`export type ${iface} = ${variantNames.join(' | ')};`, '')
    }
  }
  return lines.join('\n').trimEnd()+'\n'
}

/* ---------------- 3. Zod Schemas ---------------- */

function exportZodTables(tables:Table[]):string{
  const lines:string[]=["import { z } from 'zod';", '']
  const names=uniqueNames(tables,(t,i)=>toPascal(t.name,'Table'+(i+1)))
  for(const t of tables){
    const name=names.get(t)!
    lines.push(`export const ${name}Schema = z.object({`)
    for(const a of t.attrs||[]){
      const info=classifySqlType(a._type)
      let expr=
        info.kind==='int'?'z.number().int()'
        :info.kind==='bigint'?'z.union([z.bigint(), z.number().int()])'
        :info.kind==='float'||info.kind==='decimal'?'z.number()'
        :info.kind==='bool'?'z.boolean()'
        :info.kind==='uuid'?'z.string().uuid()'
        :info.kind==='datetime'?'z.string().datetime()'
        :info.kind==='date'?'z.string().date()'
        :info.kind==='json'?'z.record(z.unknown())'
        :info.kind==='bytes'?'z.instanceof(Uint8Array)'
        :info.length?`z.string().max(${info.length})`:'z.string()'
      if(!isRequiredCol(a))expr+='.nullable().optional()'
      lines.push(`  ${tsPropKey(a.name)}: ${expr},`)
    }
    lines.push('});')
    lines.push(`export type ${name} = z.infer<typeof ${name}Schema>;`, '')
  }
  return lines.join('\n').trimEnd()+'\n'
}

function zodExprForNoerField(f:NoerField,indent:number):string{
  const pad=' '.repeat(indent)
  let expr=''
  if(Array.isArray(f.enumValues)&&f.enumValues.length){
    if(f.enumValues.every(v=>typeof v==='string')){
      expr=`z.enum([${f.enumValues.map(v=>JSON.stringify(v)).join(', ')}])`
    }else if(f.enumValues.length===1){
      expr=`z.literal(${JSON.stringify(f.enumValues[0])})`
    }else{
      expr=`z.union([${f.enumValues.map(v=>`z.literal(${JSON.stringify(v)})`).join(', ')}])`
    }
  }else if(f.type==='object'){
    if(f.children?.length){
      const entries=f.children.map(c=>`${pad}  ${tsPropKey(c.name)}: ${zodExprForNoerField(c,indent+2)},`)
      expr=`z.object({\n${entries.join('\n')}\n${pad}})`
      if(f.additionalProperties===false)expr+='.strict()'
    }else{
      expr='z.record(z.unknown())'
    }
  }else if(f.type==='array'){
    const itemExpr=f.itemType==='object'&&f.children?.length
      ?zodExprForNoerField({...f,type:'object',required:true,nullable:false},indent)
      :zodScalarExpr(f.itemType||'string')
    expr=`z.array(${itemExpr})`
    if(typeof f.minItems==='number')expr+=`.min(${f.minItems})`
    if(typeof f.maxItems==='number')expr+=`.max(${f.maxItems})`
  }else{
    expr=zodScalarExpr(f.type)
    if(f.type==='string'||f.type==='objectId'||f.type==='uuid'||f.type==='date'||f.type==='binary'){
      if(typeof f.minLength==='number')expr+=`.min(${f.minLength})`
      if(typeof f.maxLength==='number')expr+=`.max(${f.maxLength})`
      if(f.format==='email')expr+='.email()'
      else if(f.format==='uri'||f.format==='url')expr+='.url()'
      else if(f.format==='uuid'&&f.type!=='uuid')expr+='.uuid()'
      else if(f.format==='date-time')expr+='.datetime()'
      else if(f.format==='date'&&f.type!=='date')expr+='.date()'
      if(f.pattern)expr+=`.regex(new RegExp(${JSON.stringify(f.pattern)}))`
    }
    if(f.type==='integer'||f.type==='long'||f.type==='double'||f.type==='number'||f.type==='decimal128'||f.type==='timestamp'){
      if(typeof f.minimum==='number')expr+=`.min(${f.minimum})`
      if(typeof f.maximum==='number')expr+=`.max(${f.maximum})`
      if(typeof f.exclusiveMinimum==='number')expr+=`.gt(${f.exclusiveMinimum})`
      if(typeof f.exclusiveMaximum==='number')expr+=`.lt(${f.exclusiveMaximum})`
    }
  }
  if(f.nullable)expr+='.nullable()'
  if(!f.required&&!f.key&&f.name!=='_id')expr+='.optional()'
  if(f.description)expr+=`.describe(${JSON.stringify(cleanText(f.description))})`
  return expr
}

function zodScalarExpr(t:string):string{
  if(t==='integer'||t==='long'||t==='timestamp')return 'z.number().int()'
  if(t==='double'||t==='number'||t==='decimal128')return 'z.number()'
  if(t==='boolean')return 'z.boolean()'
  if(t==='uuid')return 'z.string().uuid()'
  if(t==='objectId')return 'z.string().regex(/^[0-9a-fA-F]{24}$/)'
  if(t==='date')return 'z.coerce.date()'
  if(t==='null')return 'z.null()'
  return 'z.string()'
}

function exportZodCollections(collections:Collection[]):string{
  const lines:string[]=["import { z } from 'zod';", '']
  const names=uniqueNames(collections,(c,i)=>toPascal(c.name,'Collection'+(i+1)))
  for(const col of collections){
    const name=names.get(col)!
    const hasVariants=!!(col.discriminator&&col.variants?.length)
    if(!hasVariants){
      lines.push(`export const ${name}Schema = z.object({`)
      for(const f of col.fields||[]){
        lines.push(`  ${tsPropKey(f.name)}: ${zodExprForNoerField(f,2)},`)
      }
      lines.push(col.additionalProperties===false?'}).strict();':'});')
      lines.push(`export type ${name} = z.infer<typeof ${name}Schema>;`, '')
    }else{
      const baseFields=(col.fields||[]).filter(f=>f.name!==col.discriminator)
      lines.push(`const ${name}BaseSchema = z.object({`)
      for(const f of baseFields){
        lines.push(`  ${tsPropKey(f.name)}: ${zodExprForNoerField(f,2)},`)
      }
      lines.push('});', '')
      lines.push(`export const ${name}Schema = z.discriminatedUnion(${JSON.stringify(col.discriminator!)}, [`)
      for(const v of col.variants!){
        lines.push(`  ${name}BaseSchema.extend({`)
        lines.push(`    ${tsPropKey(col.discriminator!)}: z.literal(${JSON.stringify(v.value)}),`)
        for(const f of v.fields||[]){
          lines.push(`    ${tsPropKey(f.name)}: ${zodExprForNoerField(f,4)},`)
        }
        lines.push('  }),')
      }
      lines.push(']);')
      lines.push(`export type ${name} = z.infer<typeof ${name}Schema>;`, '')
    }
  }
  return lines.join('\n').trimEnd()+'\n'
}

/* ---------------- 4. Drizzle ORM ---------------- */

function drizzleAction(act?:string):string|undefined{
  const up=(act||'').toUpperCase()
  if(up==='CASCADE')return 'cascade'
  if(up==='RESTRICT')return 'restrict'
  if(up==='SET NULL')return 'set null'
  if(up==='SET DEFAULT')return 'set default'
  if(up==='NO ACTION')return 'no action'
  return undefined
}

function exportDrizzle(tables:Table[],dialect?:string):string{
  const d=(dialect||'PostgreSQL').toLowerCase()
  const mode=d.includes('mysql')||d.includes('maria')?'mysql':d.includes('sqlite')?'sqlite':'pg'
  const corePkg=mode==='mysql'?'drizzle-orm/mysql-core':mode==='sqlite'?'drizzle-orm/sqlite-core':'drizzle-orm/pg-core'
  const tableFn=mode==='mysql'?'mysqlTable':mode==='sqlite'?'sqliteTable':'pgTable'
  const imports=new Set<string>([tableFn])
  const varNames=uniqueNames(tables,(t,i)=>avoidReserved(toCamel(t.name,'table'+(i+1)),JS_RESERVED,'Table'))
  const colNamesByTable=new Map<Table,Map<TableField,string>>()
  for(const t of tables){
    colNamesByTable.set(t,uniqueNames(t.attrs||[],(a,i)=>avoidReserved(toCamel(a.name,'col'+(i+1)),JS_RESERVED,'Col')))
  }

  const colExpr=(a:TableField,singlePk:boolean,inlineFk?:ResolvedFk):string=>{
    const info=classifySqlType(a._type)
    const qName=JSON.stringify(a.name)
    let expr=''
    if(mode==='pg'){
      if(info.kind==='int'&&a._auto){imports.add('serial');expr=`serial(${qName})`}
      else if(info.kind==='bigint'){imports.add('bigint');expr=`bigint(${qName}, { mode: 'number' })`}
      else if(info.kind==='int'){imports.add('integer');expr=`integer(${qName})`}
      else if(info.kind==='bool'){imports.add('boolean');expr=`boolean(${qName})`}
      else if(info.kind==='decimal'){imports.add('numeric');expr=`numeric(${qName}${info.precision?`, { precision: ${info.precision}${info.scale!==undefined?`, scale: ${info.scale}`:''} }`:''})`}
      else if(info.kind==='float'){imports.add('doublePrecision');expr=`doublePrecision(${qName})`}
      else if(info.kind==='uuid'){imports.add('uuid');expr=`uuid(${qName})`}
      else if(info.kind==='datetime'){imports.add('timestamp');expr=`timestamp(${qName})`}
      else if(info.kind==='date'){imports.add('date');expr=`date(${qName})`}
      else if(info.kind==='json'){imports.add('jsonb');expr=`jsonb(${qName})`}
      else if(info.length){imports.add('varchar');expr=`varchar(${qName}, { length: ${info.length} })`}
      else{imports.add('text');expr=`text(${qName})`}
    }else if(mode==='mysql'){
      if(info.kind==='bigint'){imports.add('bigint');expr=`bigint(${qName}, { mode: 'number' })`}
      else if(info.kind==='int'){imports.add('int');expr=`int(${qName})`}
      else if(info.kind==='bool'){imports.add('boolean');expr=`boolean(${qName})`}
      else if(info.kind==='decimal'){imports.add('decimal');expr=`decimal(${qName}${info.precision?`, { precision: ${info.precision}${info.scale!==undefined?`, scale: ${info.scale}`:''} }`:''})`}
      else if(info.kind==='float'){imports.add('double');expr=`double(${qName})`}
      else if(info.kind==='datetime'){imports.add('timestamp');expr=`timestamp(${qName})`}
      else if(info.kind==='date'){imports.add('date');expr=`date(${qName})`}
      else if(info.kind==='json'){imports.add('json');expr=`json(${qName})`}
      else if(info.length){imports.add('varchar');expr=`varchar(${qName}, { length: ${info.length} })`}
      else{imports.add('text');expr=`text(${qName})`}
      if(a._auto&&(info.kind==='int'||info.kind==='bigint'))expr+='.autoincrement()'
    }else{
      if(info.kind==='int'||info.kind==='bigint'){imports.add('integer');expr=`integer(${qName})`}
      else if(info.kind==='bool'){imports.add('integer');expr=`integer(${qName}, { mode: 'boolean' })`}
      else if(info.kind==='float'||info.kind==='decimal'){imports.add('real');expr=`real(${qName})`}
      else if(info.kind==='bytes'){imports.add('blob');expr=`blob(${qName})`}
      else{imports.add('text');expr=`text(${qName})`}
    }
    if(a.pk&&singlePk){
      expr+=mode==='sqlite'&&a._auto&&(info.kind==='int'||info.kind==='bigint')?'.primaryKey({ autoIncrement: true })':'.primaryKey()'
    }
    if(a._nn&&!a.pk)expr+='.notNull()'
    if(a._uniq&&!(a.pk&&singlePk))expr+='.unique()'
    if(inlineFk){
      const tVar=varNames.get(inlineFk.targetTable)!
      const tCol=colNamesByTable.get(inlineFk.targetTable)!.get(inlineFk.targetCols[0])!
      const opts:string[]=[]
      const od=drizzleAction(inlineFk.onDelete)
      const ou=drizzleAction(inlineFk.onUpdate)
      if(od)opts.push(`onDelete: '${od}'`)
      if(ou)opts.push(`onUpdate: '${ou}'`)
      const isSelfRef=inlineFk.sourceTable===inlineFk.targetTable
      const retType=isSelfRef?(mode==='mysql'?'AnyMySqlColumn':mode==='sqlite'?'AnySQLiteColumn':'AnyPgColumn'):''
      if(retType)imports.add(retType)
      const refArrow=retType?`(): ${retType} => ${tVar}.${tCol}`:`() => ${tVar}.${tCol}`
      expr+=`.references(${refArrow}${opts.length?`, { ${opts.join(', ')} }`:''})`
    }
    return expr
  }

  const blocks:string[]=[]
  for(const t of tables){
    const vName=varNames.get(t)!
    const colMap=colNamesByTable.get(t)!
    const pks=primaryFields((t.attrs||[]))
    const fks=collectTableFks(tables,t)
    const singleFkByCol=new Map<TableField,ResolvedFk>()
    const compositeFks:ResolvedFk[]=[]
    for(const fk of fks){
      if(fk.sourceCols.length===1&&!singleFkByCol.has(fk.sourceCols[0])){
        singleFkByCol.set(fk.sourceCols[0],fk)
      }else{
        compositeFks.push(fk)
      }
    }
    const colLines=(t.attrs||[]).map(a=>`  ${colMap.get(a)!}: ${colExpr(a,pks.length===1,singleFkByCol.get(a))},`)
    const extras:string[]=[]
    if(pks.length>1){
      imports.add('primaryKey')
      extras.push(`  pk: primaryKey({ columns: [${pks.map(a=>`table.${colMap.get(a)!}`).join(', ')}] }),`)
    }
    const usedExtraKeys=new Set<string>(pks.length>1?['pk']:[])
    for(const fk of compositeFks){
      imports.add('foreignKey')
      const tVar=varNames.get(fk.targetTable)!
      const tCols=colNamesByTable.get(fk.targetTable)!
      const src=fk.sourceCols.map(c=>`table.${colMap.get(c)!}`).join(', ')
      const dst=fk.targetCols.map(c=>`${tVar}.${tCols.get(c)!}`).join(', ')
      const baseKey=`fk_${toSnake(fk.name||fk.targetTable.name,'ref')}`
      let fkKey=baseKey
      let seq=2
      while(usedExtraKeys.has(fkKey))fkKey=`${baseKey}_${seq++}`
      usedExtraKeys.add(fkKey)
      let fkExpr=`foreignKey({ columns: [${src}], foreignColumns: [${dst}] })`
      const od=drizzleAction(fk.onDelete)
      const ou=drizzleAction(fk.onUpdate)
      if(od)fkExpr+=`.onDelete('${od}')`
      if(ou)fkExpr+=`.onUpdate('${ou}')`
      extras.push(`  ${fkKey}: ${fkExpr},`)
    }
    for(const [idx,uq] of (t._uniqueGroups||[]).entries()){
      const mapped=uq.map(n=>t.attrs.find(a=>a.name===n)).filter((a):a is TableField=>!!a).map(a=>`table.${colMap.get(a)!}`)
      if(!mapped.length)continue
      imports.add('uniqueIndex')
      extras.push(`  uq_${idx+1}: uniqueIndex(${JSON.stringify(`uq_${toSnake(t.name,'tbl')}_${idx+1}`)}).on(${mapped.join(', ')}),`)
    }
    for(const [idx,ix] of (t._indexes||[]).entries()){
      const mapped=ix.columns.map(n=>t.attrs.find(a=>a.name===n)).filter((a):a is TableField=>!!a).map(a=>`table.${colMap.get(a)!}`)
      if(!mapped.length)continue
      const fn=ix.unique?'uniqueIndex':'index'
      imports.add(fn)
      const ixName=ix.name||`idx_${toSnake(t.name,'tbl')}_${idx+1}`
      extras.push(`  idx_${idx+1}: ${fn}(${JSON.stringify(ixName)}).on(${mapped.join(', ')}),`)
    }
    if(extras.length){
      blocks.push(`export const ${vName} = ${tableFn}(${JSON.stringify(t.name)}, {\n${colLines.join('\n')}\n}, (table) => ({\n${extras.join('\n')}\n}));`)
    }else{
      blocks.push(`export const ${vName} = ${tableFn}(${JSON.stringify(t.name)}, {\n${colLines.join('\n')}\n});`)
    }
  }
  return `import { ${[...imports].sort().join(', ')} } from '${corePkg}';\n\n${blocks.join('\n\n')}\n`
}

/* ---------------- 5. Python SQLAlchemy 2.0 ---------------- */

function exportSqlAlchemy(tables:Table[]):string{
  const saImports=new Set<string>(['String'])
  const typingImports=new Set<string>()
  const extraImports=new Set<string>()
  const classNames=uniqueNames(tables,(t,i)=>{
    const raw=toPascal(t.name,'Table'+(i+1))
    return raw==='Base'||PY_RESERVED.has(raw)?raw+'Model':raw
  })
  const blocks:string[]=[]

  for(const t of tables){
    const cls=classNames.get(t)!
    const fks=collectTableFks(tables,t)
    const singleFkByCol=new Map<TableField,ResolvedFk>()
    const compositeFks:ResolvedFk[]=[]
    for(const fk of fks){
      if(fk.sourceCols.length===1&&!singleFkByCol.has(fk.sourceCols[0]))singleFkByCol.set(fk.sourceCols[0],fk)
      else compositeFks.push(fk)
    }
    const usedAttrs=new Set<string>()
    const colLines:string[]=[]
    for(const a of t.attrs||[]){
      const baseAttr=avoidReserved(toSnake(a.name,'col'),PY_RESERVED,'_')
      let pyAttr=baseAttr
      let k=2
      while(usedAttrs.has(pyAttr))pyAttr=baseAttr+'_'+(k++)
      usedAttrs.add(pyAttr)

      const info=classifySqlType(a._type)
      let pyType='str'
      let saType='String'
      if(info.kind==='int'){pyType='int';saType='Integer';saImports.add('Integer')}
      else if(info.kind==='bigint'){pyType='int';saType='BigInteger';saImports.add('BigInteger')}
      else if(info.kind==='float'){pyType='float';saType='Float';saImports.add('Float')}
      else if(info.kind==='decimal'){
        pyType='Decimal';extraImports.add('from decimal import Decimal')
        saImports.add('Numeric')
        saType=info.precision?`Numeric(${info.precision}${info.scale!==undefined?`, ${info.scale}`:''})`:'Numeric'
      }else if(info.kind==='bool'){pyType='bool';saType='Boolean';saImports.add('Boolean')}
      else if(info.kind==='date'){pyType='date';extraImports.add('from datetime import date');saType='Date';saImports.add('Date')}
      else if(info.kind==='datetime'){pyType='datetime';extraImports.add('from datetime import datetime');saType='DateTime';saImports.add('DateTime')}
      else if(info.kind==='json'){pyType='dict[str, object]';saType='JSON';saImports.add('JSON')}
      else if(info.kind==='bytes'){pyType='bytes';saType='LargeBinary';saImports.add('LargeBinary')}
      else if(info.length){saType=`String(${info.length})`}
      else{saType='Text';saImports.add('Text')}

      const req=isRequiredCol(a)
      if(!req)typingImports.add('Optional')
      const mappedType=req?`Mapped[${pyType}]`:`Mapped[Optional[${pyType}]]`
      const args:string[]=[]
      if(pyAttr!==a.name)args.push(JSON.stringify(a.name))
      args.push(saType)
      const fk=singleFkByCol.get(a)
      if(fk){
        saImports.add('ForeignKey')
        const fkOpts:string[]=[]
        if(fk.onDelete&&fk.onDelete!=='NO ACTION')fkOpts.push(`ondelete=${JSON.stringify(fk.onDelete)}`)
        if(fk.onUpdate&&fk.onUpdate!=='NO ACTION')fkOpts.push(`onupdate=${JSON.stringify(fk.onUpdate)}`)
        args.push(`ForeignKey(${JSON.stringify(`${fk.targetTable.name}.${fk.targetCols[0].name}`)}${fkOpts.length?', '+fkOpts.join(', '):''})`)
      }
      if(a.pk)args.push('primary_key=True')
      if(a._auto)args.push('autoincrement=True')
      if(a._uniq&&!a.pk)args.push('unique=True')
      args.push(`nullable=${req?'False':'True'}`)
      if(a._comment)args.push(`comment=${JSON.stringify(cleanText(a._comment))}`)
      colLines.push(`    ${pyAttr}: ${mappedType} = mapped_column(${args.join(', ')})`)
    }

    const tableArgs:string[]=[]
    for(const uq of t._uniqueGroups||[]){
      if(!uq.length)continue
      saImports.add('UniqueConstraint')
      tableArgs.push(`UniqueConstraint(${uq.map(c=>JSON.stringify(c)).join(', ')})`)
    }
    for(const fk of compositeFks){
      saImports.add('ForeignKeyConstraint')
      const src=fk.sourceCols.map(c=>JSON.stringify(c.name)).join(', ')
      const dst=fk.targetCols.map(c=>JSON.stringify(`${fk.targetTable.name}.${c.name}`)).join(', ')
      const opts:string[]=[]
      if(fk.onDelete&&fk.onDelete!=='NO ACTION')opts.push(`ondelete=${JSON.stringify(fk.onDelete)}`)
      if(fk.onUpdate&&fk.onUpdate!=='NO ACTION')opts.push(`onupdate=${JSON.stringify(fk.onUpdate)}`)
      tableArgs.push(`ForeignKeyConstraint([${src}], [${dst}]${opts.length?', '+opts.join(', '):''})`)
    }
    for(const ix of t._indexes||[]){
      if(!ix.columns.length)continue
      saImports.add('Index')
      const cols=ix.columns.map(c=>JSON.stringify(c)).join(', ')
      tableArgs.push(`Index(${JSON.stringify(ix.name||`idx_${toSnake(t.name,'tbl')}`)}, ${cols}${ix.unique?', unique=True':''})`)
    }
    const header=[`class ${cls}(Base):`,`    __tablename__ = ${JSON.stringify(t.name)}`]
    if(tableArgs.length){
      header.push(`    __table_args__ = (\n${tableArgs.map(a=>`        ${a},`).join('\n')}\n    )`)
    }
    blocks.push([...header,'',...(colLines.length?colLines:['    pass'])].join('\n'))
  }

  const head:string[]=['from __future__ import annotations']
  if(extraImports.size)head.push(...[...extraImports].sort())
  if(typingImports.size)head.push(`from typing import ${[...typingImports].sort().join(', ')}`)
  head.push(`from sqlalchemy import ${[...saImports].sort().join(', ')}`)
  head.push('from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column', '', 'class Base(DeclarativeBase):', '    pass', '')
  return head.join('\n')+'\n'+blocks.join('\n\n')+'\n'
}

/* ---------------- 6. Java JPA Entities ---------------- */

function exportJpa(tables:Table[]):string{
  const classNames=uniqueNames(tables,(t,i)=>toPascal(t.name,'Entity'+(i+1)))
  const lines:string[]=[
    'import jakarta.persistence.*;',
    'import java.math.BigDecimal;',
    'import java.time.LocalDate;',
    'import java.time.LocalDateTime;',
    'import java.util.UUID;',
    ''
  ]
  for(const t of tables){
    const cls=classNames.get(t)!
    const fks=collectTableFks(tables,t)
    const singleFkByCol=new Map<TableField,ResolvedFk>()
    for(const fk of fks){
      if(fk.sourceCols.length===1&&!singleFkByCol.has(fk.sourceCols[0]))singleFkByCol.set(fk.sourceCols[0],fk)
    }
    const uqGroups=[...(t._uniqueGroups||[]),...(t._indexes||[]).filter(ix=>ix.unique).map(ix=>ix.columns)].filter(g=>g.length)
    const tableParams:string[]=[`name = ${JSON.stringify(t.name)}`]
    if(uqGroups.length){
      const uqs=uqGroups.map(g=>`@UniqueConstraint(columnNames = {${g.map(c=>JSON.stringify(c)).join(', ')}})`).join(', ')
      tableParams.push(`uniqueConstraints = {${uqs}}`)
    }
    if(t._comment)lines.push(`/** ${escDocComment(t._comment)} */`)
    lines.push('@Entity')
    lines.push(`@Table(${tableParams.join(', ')})`)
    lines.push(`public class ${cls} {`)
    const pks=primaryFields((t.attrs||[]))
    if(pks.length>1){
      lines.push(`    // Composite primary key (${pks.map(p=>p.name).join(', ')}): pair with an @IdClass or @EmbeddedId`)
    }
    const usedFields=new Set<string>()
    for(const a of t.attrs||[]){
      const baseName=avoidReserved(toCamel(a.name,'field'),JAVA_RESERVED,'Field')
      let jName=baseName
      let k=2
      while(usedFields.has(jName))jName=baseName+(k++)
      const info=classifySqlType(a._type)
      const jType=
        info.kind==='int'?'Integer'
        :info.kind==='bigint'?'Long'
        :info.kind==='float'?'Double'
        :info.kind==='decimal'?'BigDecimal'
        :info.kind==='bool'?'Boolean'
        :info.kind==='date'?'LocalDate'
        :info.kind==='datetime'?'LocalDateTime'
        :info.kind==='uuid'?'UUID'
        :info.kind==='bytes'?'byte[]'
        :'String'
      const fk=singleFkByCol.get(a)
      if(a._comment)lines.push(`    /** ${escDocComment(a._comment)} */`)
      if(a.pk){
        lines.push('    @Id')
        if(a._auto&&pks.length===1)lines.push('    @GeneratedValue(strategy = GenerationType.IDENTITY)')
      }
      if(fk&&!a.pk){
        const targetCls=classNames.get(fk.targetTable)!
        const rawRel=jName.endsWith('Id')&&jName.length>2?jName.slice(0,-2):jName+'Ref'
        const baseRel=avoidReserved(rawRel,JAVA_RESERVED,'Ref')
        let relField=baseRel
        let rk=2
        while(usedFields.has(relField))relField=baseRel+(rk++)
        usedFields.add(relField)
        lines.push('    @ManyToOne(fetch = FetchType.LAZY)')
        lines.push(`    @JoinColumn(name = ${JSON.stringify(a.name)}, referencedColumnName = ${JSON.stringify(fk.targetCols[0].name)}${isRequiredCol(a)?', nullable = false':''})`)
        lines.push(`    private ${targetCls} ${relField};`)
        lines.push('')
        continue
      }
      usedFields.add(jName)
      const colOpts:string[]=[`name = ${JSON.stringify(a.name)}`]
      if(isRequiredCol(a))colOpts.push('nullable = false')
      if(a._uniq&&!a.pk)colOpts.push('unique = true')
      if(info.length&&jType==='String')colOpts.push(`length = ${info.length}`)
      lines.push(`    @Column(${colOpts.join(', ')})`)
      lines.push(`    private ${jType} ${jName};`)
      lines.push('')
    }
    lines.push('}', '')
  }
  return lines.join('\n').trimEnd()+'\n'
}

/* ---------------- 7. OpenAPI 3.1 JSON ---------------- */

function openApiFieldSchema(f:NoerField):Record<string,unknown>{
  const s:Record<string,unknown>={}
  if(f.description)s.description=cleanText(f.description)
  if(f.defaultValue!==undefined&&f.defaultValue!=='')s.default=f.defaultValue
  if(Array.isArray(f.enumValues)&&f.enumValues.length)s.enum=f.enumValues
  const baseType=(t:string)=>{
    if(t==='integer'||t==='long'||t==='timestamp')return {type:'integer',...(t==='long'?{format:'int64'}:{})}
    if(t==='double'||t==='number'||t==='decimal128')return {type:'number'}
    if(t==='boolean')return {type:'boolean'}
    if(t==='date')return {type:'string',format:'date-time'}
    if(t==='uuid')return {type:'string',format:'uuid'}
    if(t==='binary')return {type:'string',format:'byte'}
    if(t==='null')return {type:'null'}
    return {type:'string'}
  }
  if(f.type==='object'){
    s.type=f.nullable?['object','null']:'object'
    if(f.children?.length){
      const props:Record<string,unknown>={}
      const req:string[]=[]
      for(const c of f.children){
        props[c.name]=openApiFieldSchema(c)
        if(c.required)req.push(c.name)
      }
      s.properties=props
      if(req.length)s.required=req
    }
    if(typeof f.additionalProperties==='boolean')s.additionalProperties=f.additionalProperties
    return s
  }
  if(f.type==='array'){
    s.type=f.nullable?['array','null']:'array'
    s.items=f.itemType==='object'&&f.children?.length
      ?openApiFieldSchema({...f,type:'object',nullable:false})
      :baseType(f.itemType||'string')
    if(typeof f.minItems==='number')s.minItems=f.minItems
    if(typeof f.maxItems==='number')s.maxItems=f.maxItems
    if(f.uniqueItems)s.uniqueItems=true
    return s
  }
  const b=baseType(f.type)
  s.type=f.nullable&&b.type!=='null'?[b.type,'null']:b.type
  if(b.format)s.format=b.format
  if(f.format)s.format=f.format
  if(typeof f.minimum==='number')s.minimum=f.minimum
  if(typeof f.maximum==='number')s.maximum=f.maximum
  if(typeof f.exclusiveMinimum==='number')s.exclusiveMinimum=f.exclusiveMinimum
  if(typeof f.exclusiveMaximum==='number')s.exclusiveMaximum=f.exclusiveMaximum
  if(typeof f.minLength==='number')s.minLength=f.minLength
  if(typeof f.maxLength==='number')s.maxLength=f.maxLength
  if(f.pattern)s.pattern=f.pattern
  return s
}

function exportOpenApi(source:CodegenSource):string{
  const schemas:Record<string,unknown>={}
  if(source.tables?.length){
    const names=uniqueNames(source.tables,(t,i)=>toPascal(t.name,'Table'+(i+1)))
    for(const t of source.tables){
      const props:Record<string,unknown>={}
      const required:string[]=[]
      const pks:string[]=[]
      for(const a of t.attrs||[]){
        const info=classifySqlType(a._type)
        const base=
          info.kind==='int'?{type:'integer',format:'int32'}
          :info.kind==='bigint'?{type:'integer',format:'int64'}
          :info.kind==='float'||info.kind==='decimal'?{type:'number'}
          :info.kind==='bool'?{type:'boolean'}
          :info.kind==='uuid'?{type:'string',format:'uuid'}
          :info.kind==='date'?{type:'string',format:'date'}
          :info.kind==='datetime'?{type:'string',format:'date-time'}
          :info.kind==='json'?{type:'object'}
          :info.kind==='bytes'?{type:'string',format:'byte'}
          :{type:'string',...(info.length?{maxLength:info.length}:{})}
        const req=isRequiredCol(a)
        const prop:Record<string,unknown>={...base,type:req?base.type:[base.type,'null']}
        if(a._comment)prop.description=cleanText(a._comment)
        props[a.name]=prop
        if(req)required.push(a.name)
        if(a.pk)pks.push(a.name)
      }
      const fks=collectTableFks(source.tables,t).map(fk=>({
        columns:fk.sourceCols.map(c=>c.name),
        references:fk.targetTable.name,
        refColumns:fk.targetCols.map(c=>c.name)
      }))
      schemas[names.get(t)!]={
        type:'object',
        ...(t._comment?{description:cleanText(t._comment)}:{}),
        properties:props,
        ...(required.length?{required}:{}),
        ...(pks.length?{'x-primary-key':pks}:{}),
        ...(fks.length?{'x-foreign-keys':fks}:{})
      }
    }
  }else if(source.collections?.length){
    const names=uniqueNames(source.collections,(c,i)=>toPascal(c.name,'Collection'+(i+1)))
    for(const col of source.collections){
      const sName=names.get(col)!
      const props:Record<string,unknown>={}
      const required:string[]=[]
      for(const f of col.fields||[]){
        props[f.name]=openApiFieldSchema(f)
        if(f.required||f.key||f.name==='_id')required.push(f.name)
      }
      if(col.discriminator&&col.variants?.length){
        const variantRefs:Record<string,unknown>[]=[]
        const mapping:Record<string,string>={}
        for(const v of col.variants){
          const vName=sName+'_'+toPascal(v.value||v.label||'Variant','Variant')
          const vProps:Record<string,unknown>={...props,[col.discriminator]:{const:v.value,type:'string'}}
          const vReq=[...required]
          if(!vReq.includes(col.discriminator))vReq.push(col.discriminator)
          for(const f of v.fields||[]){
            vProps[f.name]=openApiFieldSchema(f)
            if(f.required)vReq.push(f.name)
          }
          schemas[vName]={type:'object',properties:vProps,required:vReq}
          variantRefs.push({$ref:`#/components/schemas/${vName}`})
          mapping[v.value]=`#/components/schemas/${vName}`
        }
        schemas[sName]={oneOf:variantRefs,discriminator:{propertyName:col.discriminator,mapping}}
      }else{
        schemas[sName]={
          type:'object',
          properties:props,
          ...(required.length?{required}:{}),
          ...(typeof col.additionalProperties==='boolean'?{additionalProperties:col.additionalProperties}:{})
        }
      }
    }
  }
  return JSON.stringify({
    openapi:'3.1.0',
    info:{title:source.name||'Database Schema',version:'1.0.0'},
    paths:{},
    components:{schemas}
  },null,2)+'\n'
}

/* ---------------- 8. PlantUML ER ---------------- */

function exportPlantUml(source:CodegenSource):string{
  const lines:string[]=['@startuml','hide circle','skinparam linetype ortho','']
  if(source.tables?.length){
    const aliases=uniqueNames(source.tables,(t,i)=>toSnake(t.name,'t'+(i+1)))
    const rels:string[]=[]
    for(const t of source.tables){
      const alias=aliases.get(t)!
      lines.push(`entity "${cleanText(t.name).replace(/"/g,"'")}" as ${alias} {`)
      const pks=primaryFields((t.attrs||[]))
      const rest=(t.attrs||[]).filter(a=>!a.pk)
      for(const a of pks){
        lines.push(`  * ${cleanText(a.name)} : ${cleanText(a._type||'TEXT')} <<PK>>`)
      }
      if(pks.length&&rest.length)lines.push('  --')
      for(const a of rest){
        const tags=[a.fk?'FK':'',a._uniq?'UQ':''].filter(Boolean)
        const star=a._nn?'* ':'  '
        lines.push(`  ${star}${cleanText(a.name)} : ${cleanText(a._type||'TEXT')}${tags.length?' <<'+tags.join(',')+'>>':''}`)
      }
      lines.push('}', '')
      for(const fk of collectTableFks(source.tables,t)){
        const dst=aliases.get(fk.targetTable)!
        const card=fk.sourceCols.every(isRequiredCol)?'||--o{':'|o--o{'
        rels.push(`${dst} ${card} ${alias} : "${cleanText(fk.sourceCols.map(c=>c.name).join(', ')).replace(/"/g,"'")}"`)
      }
    }
    lines.push(...rels)
  }else if(source.collections?.length){
    const aliases=uniqueNames(source.collections,(c,i)=>toSnake(c.name,'c'+(i+1)))
    const byId=new Map(source.collections.map(c=>[c.id,c]))
    const rels:string[]=[]
    for(const col of source.collections){
      const alias=aliases.get(col)!
      lines.push(`entity "${cleanText(col.name).replace(/"/g,"'")}" as ${alias} {`)
      const walk=(items:NoerField[],prefix:string,depth:number)=>{
        if(depth>16)return
        for(const f of items){
          const path=prefix?prefix+'.'+f.name:f.name
          const star=f.required||f.key||f.name==='_id'?'* ':'  '
          const tag=f.key||f.name==='_id'?' <<PK>>':f.unique?' <<UQ>>':''
          lines.push(`  ${star}${path} : ${f.type==='array'?`array<${f.itemType||'mixed'}>`:f.type}${tag}`)
          if((f.type==='ref'||(f.type==='array'&&f.itemType==='ref'))&&f.ref){
            const tgt=byId.get(f.ref)
            if(tgt)rels.push(`${aliases.get(tgt)!} ||--o{ ${alias} : "${path}"`)
          }
          if(f.children?.length)walk(f.children,path,depth+1)
        }
      }
      walk(col.fields||[],'',0)
      lines.push('}', '')
    }
    lines.push(...rels)
  }
  lines.push('@enduml')
  return lines.join('\n')+'\n'
}

/* ---------------- 9. Graphviz DOT ---------------- */

function exportDot(source:CodegenSource):string{
  const lines:string[]=[
    `digraph ${JSON.stringify(source.name||'Schema')} {`,
    '  graph [rankdir=LR, pad="0.4", nodesep="0.6", ranksep="0.9", fontname="Helvetica"];',
    '  node [shape=plaintext, fontname="Helvetica", fontsize=11];',
    '  edge [fontname="Helvetica", fontsize=10, color="#4f46e5", arrowhead=crow];',
    ''
  ]
  if(source.tables?.length){
    const ids=uniqueNames(source.tables,(t,i)=>{
      const raw=toSnake(t.name,'t'+(i+1))
      return DOT_RESERVED.has(raw.toLowerCase())?'tbl_'+raw:raw
    })
    const edges:string[]=[]
    for(const t of source.tables){
      const id=ids.get(t)!
      const rows=(t.attrs||[]).map((a,idx)=>{
        const badges=[a.pk?'PK':'',a.fk?'FK':'',a._uniq?'UQ':'',a._nn&&!a.pk?'NN':''].filter(Boolean).join(' ')
        return `      <TR><TD PORT="c${idx}" ALIGN="LEFT"><B>${escXml(a.name)}</B>${badges?' <FONT COLOR="#4f46e5">['+escXml(badges)+']</FONT>':''}</TD><TD ALIGN="RIGHT"><FONT COLOR="#64748b">${escXml(a._type||'TEXT')}</FONT></TD></TR>`
      }).join('\n')
      lines.push(`  ${id} [label=<\n    <TABLE BORDER="0" CELLBORDER="1" CELLSPACING="0" CELLPADDING="5" COLOR="#cbd5e1">\n      <TR><TD COLSPAN="2" BGCOLOR="#eef2ff"><B>${escXml(t.name)}</B></TD></TR>\n${rows||'      <TR><TD COLSPAN="2">(empty)</TD></TR>'}\n    </TABLE>\n  >];`)
      for(const fk of collectTableFks(source.tables,t)){
        const srcIdx=t.attrs.indexOf(fk.sourceCols[0])
        const dstId=ids.get(fk.targetTable)!
        const dstIdx=fk.targetTable.attrs.indexOf(fk.targetCols[0])
        edges.push(`  ${id}:c${Math.max(0,srcIdx)} -> ${dstId}:c${Math.max(0,dstIdx)} [label=${JSON.stringify(fk.sourceCols.map(c=>c.name).join(', '))}];`)
      }
    }
    if(edges.length){lines.push('',...edges)}
  }else if(source.collections?.length){
    const ids=uniqueNames(source.collections,(c,i)=>{
      const raw=toSnake(c.name,'c'+(i+1))
      return DOT_RESERVED.has(raw.toLowerCase())?'col_'+raw:raw
    })
    const byId=new Map(source.collections.map(c=>[c.id,c]))
    const edges:string[]=[]
    for(const col of source.collections){
      const id=ids.get(col)!
      const rows:string[]=[]
      const walk=(items:NoerField[],prefix:string,depth:number)=>{
        if(depth>16)return
        for(const f of items){
          const path=prefix?prefix+'.'+f.name:f.name
          const tLabel=f.type==='array'?`array&lt;${escXml(f.itemType||'mixed')}&gt;`:escXml(f.type)
          rows.push(`      <TR><TD ALIGN="LEFT">${escXml(path)}</TD><TD ALIGN="RIGHT"><FONT COLOR="#0f766e">${tLabel}</FONT></TD></TR>`)
          if((f.type==='ref'||(f.type==='array'&&f.itemType==='ref'))&&f.ref){
            const tgt=byId.get(f.ref)
            if(tgt)edges.push(`  ${id} -> ${ids.get(tgt)!} [label=${JSON.stringify(path)}];`)
          }
          if(f.children?.length)walk(f.children,path,depth+1)
        }
      }
      walk(col.fields||[],'',0)
      lines.push(`  ${id} [label=<\n    <TABLE BORDER="0" CELLBORDER="1" CELLSPACING="0" CELLPADDING="5" COLOR="#cbd5e1">\n      <TR><TD COLSPAN="2" BGCOLOR="#f0fdfa"><B>${escXml(col.name)}</B></TD></TR>\n${rows.join('\n')||'      <TR><TD COLSPAN="2">(empty)</TD></TR>'}\n    </TABLE>\n  >];`)
    }
    if(edges.length){lines.push('',...edges)}
  }
  lines.push('}')
  return lines.join('\n')+'\n'
}

/* ---------------- 10. Draw.io (.drawio mxGraph XML) ---------------- */

function exportDrawio(source:CodegenSource):string{
  const cells:string[]=[
    '        <mxCell id="0"/>',
    '        <mxCell id="1" parent="0"/>'
  ]
  let nextId=2
  const alloc=()=>String(nextId++)
  const COL_W=240
  const ROW_H=26
  const HEAD_H=32
  const GAP_X=90
  const GAP_Y=70

  if(source.tables?.length){
    const colsPerRow=Math.max(1,Math.min(3,Math.ceil(Math.sqrt(source.tables.length))))
    const tableCellId=new Map<Table,string>()
    const rowCellId=new Map<TableField,string>()
    const rowHeights:number[]=[]
    source.tables.forEach((t,i)=>{
      const row=Math.floor(i/colsPerRow)
      const h=HEAD_H+Math.max(1,t.attrs.length)*ROW_H+8
      rowHeights[row]=Math.max(rowHeights[row]||0,h)
    })
    source.tables.forEach((t,i)=>{
      const col=i%colsPerRow
      const row=Math.floor(i/colsPerRow)
      const x=40+col*(COL_W+GAP_X)
      let y=40
      for(let r=0;r<row;r++)y+=rowHeights[r]+GAP_Y
      const h=HEAD_H+Math.max(1,t.attrs.length)*ROW_H+8
      const tid=alloc()
      tableCellId.set(t,tid)
      cells.push(`        <mxCell id="${tid}" value="${escXml(t.name)}" style="shape=table;startSize=${HEAD_H};container=1;collapsible=1;childLayout=tableLayout;fixedRows=1;rowLines=0;fontStyle=1;align=center;resizeLast=1;fillColor=#eef2ff;strokeColor=#4f46e5;fontColor=#0f172a;rounded=1;" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${COL_W}" height="${h}" as="geometry"/></mxCell>`)
      ;(t.attrs||[]).forEach((a,idx)=>{
        const rid=alloc()
        rowCellId.set(a,rid)
        const badges=[a.pk?'PK':'',a.fk?'FK':'',a._uniq?'UQ':''].filter(Boolean).join('/')
        const label=(badges?`[${badges}] `:'')+a.name+(a._type?' : '+a._type:'')
        const bold=a.pk?'fontStyle=1;':''
        cells.push(`        <mxCell id="${rid}" value="${escXml(label)}" style="shape=partialRectangle;connectable=1;fillColor=#ffffff;top=0;left=0;bottom=0;right=0;align=left;spacingLeft=8;overflow=hidden;${bold}" vertex="1" parent="${tid}"><mxGeometry y="${HEAD_H+idx*ROW_H}" width="${COL_W}" height="${ROW_H}" as="geometry"/></mxCell>`)
      })
    })
    for(const t of source.tables){
      for(const fk of collectTableFks(source.tables,t)){
        const eid=alloc()
        const src=rowCellId.get(fk.sourceCols[0])||tableCellId.get(t)!
        const dst=rowCellId.get(fk.targetCols[0])||tableCellId.get(fk.targetTable)!
        const lbl=fk.sourceCols.map(c=>c.name).join(', ')
        cells.push(`        <mxCell id="${eid}" value="${escXml(lbl)}" style="edgeStyle=entityRelationEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;endArrow=ERone;startArrow=ERmany;strokeColor=#4f46e5;" edge="1" parent="1" source="${src}" target="${dst}"><mxGeometry relative="1" as="geometry"/></mxCell>`)
      }
    }
  }else if(source.collections?.length){
    const colsPerRow=Math.max(1,Math.min(3,Math.ceil(Math.sqrt(source.collections.length))))
    const colCellId=new Map<string,string>()
    const flatByCol=new Map<Collection,{path:string,type:string,ref?:string}[]>()
    for(const col of source.collections){
      const flat:{path:string,type:string,ref?:string}[]=[]
      const walk=(items:NoerField[],prefix:string,depth:number)=>{
        if(depth>16)return
        for(const f of items){
          const path=prefix?prefix+'.'+f.name:f.name
          const isRef=f.type==='ref'||(f.type==='array'&&f.itemType==='ref')
          flat.push({path,type:f.type==='array'?`array<${f.itemType||'mixed'}>`:f.type,ref:isRef?f.ref:undefined})
          if(f.children?.length)walk(f.children,path,depth+1)
        }
      }
      walk(col.fields||[],'',0)
      flatByCol.set(col,flat)
    }
    const rowHeights:number[]=[]
    source.collections.forEach((col,i)=>{
      const row=Math.floor(i/colsPerRow)
      const flat=flatByCol.get(col)||[]
      rowHeights[row]=Math.max(rowHeights[row]||0,HEAD_H+Math.max(1,flat.length)*ROW_H+8)
    })
    source.collections.forEach((col,i)=>{
      const cIdx=i%colsPerRow
      const rIdx=Math.floor(i/colsPerRow)
      const x=Number.isFinite(col.x)&&source.collections!.some(x=>x.x||x.y)?Math.round(col.x):40+cIdx*(COL_W+GAP_X)
      let y=40
      for(let r=0;r<rIdx;r++)y+=rowHeights[r]+GAP_Y
      if(Number.isFinite(col.y)&&source.collections!.some(x=>x.x||x.y))y=Math.round(col.y)
      const flat=flatByCol.get(col)||[]
      const h=HEAD_H+Math.max(1,flat.length)*ROW_H+8
      const cid=alloc()
      colCellId.set(col.id,cid)
      cells.push(`        <mxCell id="${cid}" value="${escXml(col.name)}" style="shape=table;startSize=${HEAD_H};container=1;collapsible=1;childLayout=tableLayout;fixedRows=1;rowLines=0;fontStyle=1;align=center;resizeLast=1;fillColor=#f0fdfa;strokeColor=#0f766e;fontColor=#0f172a;rounded=1;" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${COL_W}" height="${h}" as="geometry"/></mxCell>`)
      flat.forEach((item,idx)=>{
        const rid=alloc()
        cells.push(`        <mxCell id="${rid}" value="${escXml(item.path+' : '+item.type)}" style="shape=partialRectangle;connectable=0;fillColor=#ffffff;top=0;left=0;bottom=0;right=0;align=left;spacingLeft=8;overflow=hidden;" vertex="1" parent="${cid}"><mxGeometry y="${HEAD_H+idx*ROW_H}" width="${COL_W}" height="${ROW_H}" as="geometry"/></mxCell>`)
      })
    })
    for(const col of source.collections){
      const srcId=colCellId.get(col.id)!
      for(const item of flatByCol.get(col)||[]){
        if(!item.ref)continue
        const dstId=colCellId.get(item.ref)
        if(!dstId)continue
        const eid=alloc()
        cells.push(`        <mxCell id="${eid}" value="${escXml(item.path)}" style="edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;endArrow=classic;strokeColor=#0f766e;" edge="1" parent="1" source="${srcId}" target="${dstId}"><mxGeometry relative="1" as="geometry"/></mxCell>`)
      }
    }
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<mxfile host="NKDB" type="device">',
    `  <diagram id="nkdb-schema" name="${escXml(source.name||'Schema')}">`,
    '    <mxGraphModel dx="1200" dy="800" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827">',
    '      <root>',
    ...cells,
    '      </root>',
    '    </mxGraphModel>',
    '  </diagram>',
    '</mxfile>'
  ].join('\n')+'\n'
}

/* ---------------- Main Entrypoint ---------------- */

export function exportCode(source:CodegenSource,target:CodegenTarget,opts?:CodegenOptions):string{
  const tables=Array.isArray(source.tables)?source.tables.filter(t=>t.name||t.attrs?.length):[]
  const collections=Array.isArray(source.collections)?source.collections:[]
  const dialect=opts?.dialect||'PostgreSQL'
  if(target==='prisma'){
    if(tables.length)return exportPrismaTables(tables,dialect)
    if(collections.length)return exportPrismaCollections(collections)
    return '// Empty schema\n'
  }
  if(target==='typescript'){
    if(tables.length)return exportTsTables(tables)
    if(collections.length)return exportTsCollections(collections)
    return '// Empty schema\n'
  }
  if(target==='zod'){
    if(tables.length)return exportZodTables(tables)
    if(collections.length)return exportZodCollections(collections)
    return "import { z } from 'zod';\n// Empty schema\n"
  }
  if(target==='drizzle'){
    if(!tables.length)throw Error('Drizzle ORM export requires relational tables')
    return exportDrizzle(tables,dialect)
  }
  if(target==='sqlalchemy'){
    if(!tables.length)throw Error('SQLAlchemy export requires relational tables')
    return exportSqlAlchemy(tables)
  }
  if(target==='jpa'){
    if(!tables.length)throw Error('Java JPA export requires relational tables')
    return exportJpa(tables)
  }
  if(target==='openapi')return exportOpenApi({...source,tables:tables.length?tables:undefined,collections:collections.length?collections:undefined})
  if(target==='plantuml')return exportPlantUml({...source,tables:tables.length?tables:undefined,collections:collections.length?collections:undefined})
  if(target==='dot')return exportDot({...source,tables:tables.length?tables:undefined,collections:collections.length?collections:undefined})
  if(target==='drawio')return exportDrawio({...source,tables:tables.length?tables:undefined,collections:collections.length?collections:undefined})
  throw Error('Unsupported codegen target: '+String(target))
}
