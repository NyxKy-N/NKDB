import {inferType} from './field-type'
declare const __EXAM__:boolean
import {primaryFields,checkReferences,SAFE_TYPE_RE,safeSqlExpr,type GeneratedDef,type IndexDef as RefIndexDef,type Reference,type TableCheck,type TableForeignKey} from './reference-model'
export type IndexDef=Omit<RefIndexDef,'name'>&{name?:string}
export type DomainDef={
  id?:string,name:string,type:string,description?:string,min?:string,max?:string,values?:string,defaultValue?:string
}
export type Attr={
  id?:string,name:string,pk?:boolean,_pkOrder?:number,fk?:boolean,_fkGroup?:string,_fk?:Reference|null,_uniq?:boolean,_nn?:boolean,_type?:string,
  _checkName?:string,_charset?:string,_collate?:string,_default?:string,_check?:string,_auto?:boolean,autoIncrement?:boolean,_autoIncrement?:boolean,_comment?:string,comment?:string,
  domainId?:string,_generated?:GeneratedDef
}
export type Table={
  id?:string,name:string,attrs:Attr[],_uniqueGroups?:string[][],
  _namespace?:string[],_indexes?:IndexDef[],_checks?:TableCheck[],_comment?:string,comment?:string,
  foreignKeys?:TableForeignKey[],_options?:{engine?:string,charset?:string,collate?:string,autoIncrement?:string,rowFormat?:string,withoutRowid?:boolean,strict?:boolean}
}
type ModelColumn={
  name:string,type?:string,pk?:boolean,fk?:Reference|boolean|null,uniq?:boolean,nn?:boolean,
  default?:string,check?:string,autoIncrement?:boolean,comment?:string,generated?:GeneratedDef
}
type Model={
  tables:{
    name:string,columns:ModelColumn[],uniqueGroups?:(string|{name:string})[][],
    indexes?:IndexDef[],checks?:TableCheck[],comment?:string,foreignKeys?:TableForeignKey[]
  }[]
}
type Group={type:'fkGroup',attrs:Attr[],table:string}
type Ref={rule?:Reference,target:string,cols:string[],refs:string[]}
export type DialectId='PostgreSQL'|'MySQL'|'SQLite'|'MariaDB'|'SQL Server'|'Oracle'

export const DIALECTS=['PostgreSQL','MySQL','SQLite','MariaDB','SQL Server','Oracle'] as const

type DialectAdapter={
  id:DialectId
  quote:(name:string)=>string
  tooLong:(id:string)=>boolean
  mapType:(raw:string)=>string
  inlineFk:boolean
  pragma?:string
  formatColumn:(a:Attr,type:string,singlePk:boolean,inCompositePk:boolean,q:(s:string)=>string,notes:string[])=>string
  formatTableTail:(t:Table)=>string
  formatFkAction:(op:'DELETE'|'UPDATE',action:string,notes:string[])=>string
  formatFkMatch:(match:'SIMPLE'|'FULL',notes:string[])=>string
  formatFkDeferrable:(deferrable:boolean,initiallyDeferred:boolean|undefined,notes:string[])=>string
  formatIndex:(idxName:string,tName:string,idx:IndexDef,q:(s:string)=>string,notes:string[])=>string
  formatComments:(t:Table,q:(s:string)=>string,tableName:(s:string)=>string)=>string[]
}

const utf8Bytes=(s:string)=>new TextEncoder().encode(s).length
const quoteDouble=(s:string)=>'"'+s.replace(/"/g,'""')+'"'
const quoteBacktick=(s:string)=>'`'+s.replace(/`/g,'``')+'`'
const quoteBracket=(s:string)=>'['+s.replace(/\]/g,']]')+']'
const safeLine=(s:string)=>String(s).replace(/[\r\n\0]/g,' ')
const sqlString=(s:string)=>"'"+safeLine(s).replace(/'/g,"''")+"'"
const isAuto=(a:Attr)=>!!(a._auto||a.autoIncrement||a._autoIncrement)
const attrComment=(a:Attr)=>{
  const c=a._comment??a.comment
  return typeof c==='string'&&c.trim()?c.trim():''
}
const tableComment=(t:Table)=>{
  const c=t._comment??t.comment
  return typeof c==='string'&&c.trim()?c.trim():''
}
const normalizeCheck=(c:TableCheck):{name?:string,expr:string}|null=>{
  if(typeof c==='string'){
    const expr=c.trim()
    return expr?{expr}:null
  }
  if(!c||typeof c!=='object')return null
  const expr=String(c.expr||'').trim()
  if(!expr)return null
  const name=typeof c.name==='string'&&c.name.trim()?c.name.trim():undefined
  return name?{name,expr}:{expr}
}
const formatIndexCols=(idx:IndexDef,q:(s:string)=>string)=>
  idx.columns.map((col,i)=>{
    const dir=idx.directions?.[i]
    return q(col)+(dir==='ASC'||dir==='DESC'?' '+dir:'')
  }).join(', ')

const isDomainNumericType=(type:string)=>/^(?:TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT|DECIMAL|NUMERIC|NUMBER|FLOAT|DOUBLE|DOUBLE\s+PRECISION|REAL|SERIAL|BIGSERIAL|SMALLSERIAL)\b/i.test(type.trim())
const isDomainBoolType=(type:string)=>/^(?:BOOL|BOOLEAN|BIT)\b/i.test(type.trim())
const isDomainStringType=(type:string)=>/^(?:N?(?:VAR)?CHAR|VARCHAR2|NVARCHAR2|TEXT|CLOB|NCLOB|UUID|UNIQUEIDENTIFIER)\b/i.test(type.trim())
const isDomainSqlKeyword=(val:string)=>/^(?:TRUE|FALSE|NULL|CURRENT_TIMESTAMP|CURRENT_DATE|CURRENT_TIME|LOCALTIME|LOCALTIMESTAMP|CURRENT_USER|USER|SYSDATE)$/i.test(val)
const isDomainNumericLit=(val:string)=>/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(val)

function formatDomainLiteral(raw:string,sqlType:string,forDefault:boolean):string{
  const v=raw.trim()
  if(!v)return ''
  if(/^'(?:[^']|'')*'$/.test(v))return v
  if(forDefault&&(isDomainSqlKeyword(v)||/^[A-Z_][A-Z0-9_]*\s*\([^;]*\)$/i.test(v)))return v
  if(isDomainBoolType(sqlType)&&/^(?:TRUE|FALSE|0|1)$/i.test(v))return v.toUpperCase()
  if(isDomainNumericLit(v)&&(isDomainNumericType(sqlType)||!isDomainStringType(sqlType)))return v
  return sqlString(v)
}

function formatDomainsHeader(domains:DomainDef[]|undefined,adapter:DialectAdapter,q:(s:string)=>string,errors:string[]):string[]{
  if(!Array.isArray(domains)||!domains.length)return []
  const out:string[]=[]
  const nonPgNotes:string[]=[]
  for(const d of domains){
    const name=String(d?.name||'').trim()
    const rawType=String(d?.type||'').trim().replace(/\s+/g,' ')
    if(!name||!rawType)continue
    if(!SAFE_TYPE_RE.test(rawType)){
      errors.push('Invalid domain type: '+name)
      continue
    }
    const mappedType=adapter.mapType(rawType)
    const defRaw=String(d.defaultValue||'').trim()
    const defSql=defRaw?formatDomainLiteral(defRaw,rawType,true):''
    if(defSql&&!safeSqlExpr(defSql)){
      errors.push('Invalid domain DEFAULT: '+name)
      continue
    }
    const checks:string[]=[]
    const minStr=String(d.min||'').trim()
    const maxStr=String(d.max||'').trim()
    if(minStr&&Number.isFinite(Number(minStr)))checks.push('VALUE >= '+minStr)
    if(maxStr&&Number.isFinite(Number(maxStr)))checks.push('VALUE <= '+maxStr)
    const rawVals=String(d.values||'').split(',').map(s=>s.trim()).filter(Boolean)
    if(rawVals.length){
      const lits=rawVals.map(v=>formatDomainLiteral(v,rawType,false))
      checks.push('VALUE IN ('+lits.join(', ')+')')
    }
    const checkExpr=checks.join(' AND ')
    if(checkExpr&&!safeSqlExpr(checkExpr)){
      errors.push('Invalid domain CHECK: '+name)
      continue
    }
    const desc=String(d.description||'').trim()
    if(adapter.id==='PostgreSQL'){
      if(adapter.tooLong(name))errors.push('Identifier too long: '+name)
      const parts=['CREATE DOMAIN',q(name),'AS',mappedType]
      if(defSql)parts.push('DEFAULT '+normalizeDefault(defSql,'PostgreSQL'))
      if(checkExpr)parts.push('CHECK ('+checkExpr+')')
      out.push(parts.join(' ')+';')
      if(desc)out.push('COMMENT ON DOMAIN '+q(name)+' IS '+sqlString(desc)+';')
    }else{
      const meta=[mappedType]
      if(defSql)meta.push('DEFAULT '+normalizeDefault(defSql,adapter.id))
      if(checkExpr)meta.push('CHECK ('+checkExpr+')')
      if(desc)meta.push(safeLine(desc))
      nonPgNotes.push('-- Domain '+safeLine(name)+': '+meta.join(' · '))
    }
  }
  if(nonPgNotes.length){
    out.push('-- Note ('+adapter.id+'): CREATE DOMAIN is not supported natively; domain constraints are materialized on columns.',...nonPgNotes)
  }
  return out
}

function normalizeDefault(val:string,dialect:DialectId):string{
  const trimmed=val.trim()
  if(dialect==='SQL Server'||dialect==='Oracle'){
    if(/^TRUE$/i.test(trimmed))return '1'
    if(/^FALSE$/i.test(trimmed))return '0'
  }
  return trimmed
}

function normalizeDialect(dialect?:string):DialectId{
  const key=String(dialect||'PostgreSQL').trim().toLowerCase()
  if(key==='mysql')return 'MySQL'
  if(key==='mariadb')return 'MariaDB'
  if(key==='sqlite'||key==='sqlite3')return 'SQLite'
  if(key==='sql server'||key==='sqlserver'||key==='mssql'||key==='tsql'||key==='t-sql')return 'SQL Server'
  if(key==='oracle'||key==='plsql')return 'Oracle'
  return 'PostgreSQL'
}

function mapTypeFor(dialect:DialectId,raw:string):string{
  const type=raw.trim().replace(/\s+/g,' ').toUpperCase()
  const isArray=/(?:\[\])+$/.test(type)
  const unsignedMatch=/^(.+?)\s+UNSIGNED$/.exec(type)
  const baseNoUnsigned=unsignedMatch?unsignedMatch[1]:type
  const vc=/^N?VARCHAR\(\s*(\d+|MAX)\s*\)$/.exec(type)
  const ch=/^N?CHAR\(\s*(\d+)\s*\)$/.exec(type)
  const dec=/^(?:DECIMAL|NUMERIC)\(\s*(\d+\s*,\s*\d+)\s*\)$/.exec(baseNoUnsigned)
  if(dialect==='SQLite'){
    if(isArray)return 'TEXT'
    if(/^(INT|INTEGER|SMALLINT|TINYINT|MEDIUMINT|BIGINT|BOOLEAN|BOOL|BIT)$/.test(baseNoUnsigned))return 'INTEGER'
    if(/^(JSON|JSONB|UUID|DATE|TIME|TIMETZ|TIMESTAMP|TIMESTAMPTZ|TIMESTAMP WITH TIME ZONE|TIMESTAMP WITHOUT TIME ZONE|DATETIME|DATETIME2|CLOB)$/.test(type)||vc?.[1]==='MAX')return 'TEXT'
    if(/^(FLOAT|DOUBLE|DOUBLE PRECISION)$/.test(baseNoUnsigned))return 'REAL'
    if(/^(BINARY|BYTEA|BLOB)$/.test(type)||/^VARBINARY\(/.test(type))return 'BLOB'
    if(dec)return 'DECIMAL('+dec[1].replace(/\s+/g,'')+')'
    return baseNoUnsigned
  }
  if(dialect==='MySQL'||dialect==='MariaDB'){
    if(isArray)return 'JSON'
    if(type==='UUID')return 'CHAR(36)'
    if(type==='VARBINARY(MAX)')return 'LONGBLOB'
    if(type==='BYTEA')return 'BLOB'
    if(type==='DOUBLE PRECISION')return 'DOUBLE'
    if(type==='CLOB'||vc?.[1]==='MAX')return 'LONGTEXT'
    if(type==='JSONB')return 'JSON'
    if(type==='TIMESTAMPTZ'||type==='TIMESTAMP WITH TIME ZONE'||type==='TIMESTAMP WITHOUT TIME ZONE')return 'TIMESTAMP'
    if(type.startsWith('NVARCHAR(')&&vc)return 'VARCHAR('+vc[1]+')'
    return type
  }
  if(dialect==='SQL Server'){
    if(isArray)return 'NVARCHAR(MAX)'
    if(unsignedMatch){
      if(baseNoUnsigned==='TINYINT')return 'TINYINT'
      if(baseNoUnsigned==='SMALLINT')return 'INT'
      if(baseNoUnsigned==='INT'||baseNoUnsigned==='INTEGER')return 'BIGINT'
      if(baseNoUnsigned==='BIGINT')return 'DECIMAL(20,0)'
      if(dec)return 'DECIMAL('+dec[1].replace(/\s+/g,'')+')'
      return baseNoUnsigned
    }
    if(type==='BOOLEAN'||type==='BOOL')return 'BIT'
    if(type==='INTEGER')return 'INT'
    if(type==='TEXT'||type==='CLOB'||type==='JSON'||type==='JSONB')return 'NVARCHAR(MAX)'
    if(vc)return 'NVARCHAR('+vc[1]+')'
    if(type==='VARCHAR')return 'NVARCHAR(255)'
    if(ch)return 'NCHAR('+ch[1]+')'
    if(type==='UUID')return 'UNIQUEIDENTIFIER'
    if(type==='TIMESTAMPTZ'||type==='TIMESTAMP WITH TIME ZONE')return 'DATETIMEOFFSET'
    if(type==='TIMESTAMP'||type==='TIMESTAMP WITHOUT TIME ZONE'||type==='DATETIME')return 'DATETIME2'
    if(type==='DOUBLE'||type==='DOUBLE PRECISION')return 'FLOAT'
    if(/^(BLOB|BYTEA|BINARY)$/.test(type))return 'VARBINARY(MAX)'
    return type
  }
  if(dialect==='Oracle'){
    if(isArray)return 'CLOB'
    if(type==='BOOLEAN'||type==='BOOL'||type==='BIT')return 'NUMBER(1)'
    if(baseNoUnsigned==='TINYINT')return 'NUMBER(3)'
    if(baseNoUnsigned==='SMALLINT')return 'NUMBER(5)'
    if(baseNoUnsigned==='INT'||baseNoUnsigned==='INTEGER')return 'NUMBER(10)'
    if(baseNoUnsigned==='BIGINT')return unsignedMatch?'NUMBER(20)':'NUMBER(19)'
    if(type==='FLOAT')return 'BINARY_FLOAT'
    if(type==='DOUBLE'||type==='DOUBLE PRECISION')return 'BINARY_DOUBLE'
    if(dec)return 'NUMBER('+dec[1].replace(/\s+/g,'')+')'
    if(type==='TEXT'||type==='CLOB'||type==='JSON'||type==='JSONB'||vc?.[1]==='MAX')return 'CLOB'
    if(vc)return 'VARCHAR2('+vc[1]+')'
    if(type==='VARCHAR')return 'VARCHAR2(255)'
    if(type==='UUID')return 'VARCHAR2(36)'
    if(type==='TIMESTAMPTZ')return 'TIMESTAMP WITH TIME ZONE'
    if(type==='DATETIME'||type==='TIMESTAMP WITHOUT TIME ZONE')return 'TIMESTAMP'
    if(type==='TIME')return 'VARCHAR2(16)'
    if(type==='BYTEA'||type==='BINARY'||/^VARBINARY\(/.test(type))return 'BLOB'
    return unsignedMatch?baseNoUnsigned:type
  }
  // PostgreSQL
  if(unsignedMatch){
    if(baseNoUnsigned==='TINYINT')return 'SMALLINT'
    if(baseNoUnsigned==='SMALLINT')return 'INT'
    if(baseNoUnsigned==='INT'||baseNoUnsigned==='INTEGER')return 'BIGINT'
    if(baseNoUnsigned==='BIGINT')return 'NUMERIC(20,0)'
    if(dec)return 'DECIMAL('+dec[1].replace(/\s+/g,'')+')'
    return baseNoUnsigned
  }
  if(type==='BOOL')return 'BOOLEAN'
  if(type==='DOUBLE')return 'DOUBLE PRECISION'
  if(type==='BLOB'||type==='BINARY'||/^VARBINARY\(/.test(type))return 'BYTEA'
  if(type==='DATETIME'||type==='DATETIME2')return 'TIMESTAMP'
  if(type==='TINYINT')return 'SMALLINT'
  if(type==='BIT')return 'BOOLEAN'
  if(type==='CLOB'||vc?.[1]==='MAX')return 'TEXT'
  if(type.startsWith('NVARCHAR(')&&vc)return 'VARCHAR('+vc[1]+')'
  return type
}

function adapterFor(dialect?:string):DialectAdapter{
  const id=normalizeDialect(dialect)
  if(id==='MySQL'||id==='MariaDB'){
    return {
      id,
      quote:quoteBacktick,
      tooLong:name=>Array.from(name).length>64,
      mapType:raw=>mapTypeFor(id,raw),
      inlineFk:false,
      formatColumn(a,type,singlePk,_inCompositePk,q){
        const parts=[q(a.name),type]
        if(a._generated?.expr?.trim()){
          parts.push('GENERATED ALWAYS AS ('+a._generated.expr.trim()+') '+(a._generated.stored?'STORED':'VIRTUAL'))
          if(singlePk)parts.push('PRIMARY KEY')
          else if(a._nn)parts.push('NOT NULL')
        }else{
          if(!isAuto(a)&&a._default!==undefined&&a._default.trim()!=='')parts.push('DEFAULT '+normalizeDefault(a._default,id))
          if(singlePk){
            if(isAuto(a))parts.push('AUTO_INCREMENT')
            parts.push('PRIMARY KEY')
          }else{
            if(a._nn)parts.push('NOT NULL')
            if(isAuto(a))parts.push('AUTO_INCREMENT')
          }
        }
        if(a._uniq)parts.push('UNIQUE')
        if(a._check!==undefined&&a._check.trim()!=='')parts.push((a._checkName?'CONSTRAINT '+q(a._checkName)+' ':'')+'CHECK ('+a._check.trim()+')')
        const c=attrComment(a)
        if(c)parts.push('COMMENT '+sqlString(c))
        return '  '+parts.join(' ')
      },
      formatTableTail(t){
        const parts:string[]=[]
        if(t._options?.autoIncrement&&/^[0-9]+$/.test(t._options.autoIncrement))parts.push('AUTO_INCREMENT='+t._options.autoIncrement)
        if(t._options?.rowFormat&&/^[a-z_]+$/i.test(t._options.rowFormat))parts.push('ROW_FORMAT='+t._options.rowFormat)
        if(t._options?.engine&&/^[a-z0-9_]+$/i.test(t._options.engine))parts.push('ENGINE='+t._options.engine)
        if(t._options?.charset&&/^[a-z0-9_]+$/i.test(t._options.charset))parts.push('DEFAULT CHARSET='+t._options.charset)
        if(t._options?.collate&&/^[a-z0-9_]+$/i.test(t._options.collate))parts.push('COLLATE='+t._options.collate)
        const c=tableComment(t)
        if(c)parts.push('COMMENT='+sqlString(c))
        return parts.length?' '+parts.join(' '):''
      },
      formatFkAction:(op,action)=>' ON '+op+' '+action,
      formatFkMatch(match,notes){
        if(match==='FULL')notes.push('-- Note ('+id+'): MATCH FULL is parsed but not enforced natively')
        return ''
      },
      formatFkDeferrable(deferrable,_initiallyDeferred,notes){
        if(deferrable)notes.push('-- Note ('+id+'): DEFERRABLE foreign key constraints are not supported natively')
        return ''
      },
      formatIndex(idxName,tName,idx,q,notes){
        let using=''
        if(idx.method){
          if(idx.method==='BTREE'||idx.method==='HASH')using=' USING '+idx.method
          else notes.push('-- Note ('+id+'): Index method '+idx.method+' on '+safeLine(idxName)+' is not supported natively')
        }
        if(idx.include?.length)notes.push('-- Note ('+id+'): Covering index INCLUDE ('+idx.include.map(safeLine).join(', ')+') on '+safeLine(idxName)+' is not supported natively')
        if(idx.where?.trim())notes.push('-- Note ('+id+'): Partial index WHERE ('+safeLine(idx.where.trim())+') on '+safeLine(idxName)+' is not supported natively')
        return 'CREATE '+(idx.unique?'UNIQUE ':'')+'INDEX '+q(idxName)+' ON '+tName+' ('+formatIndexCols(idx,q)+')'+using+';'
      },
      formatComments:()=>[]
    }
  }
  if(id==='SQLite'){
    return {
      id,
      quote:quoteDouble,
      tooLong:()=>false,
      mapType:raw=>mapTypeFor(id,raw),
      inlineFk:true,
      pragma:'PRAGMA foreign_keys = ON;',
      formatColumn(a,type,singlePk,_inCompositePk,q,notes){
        const auto=isAuto(a)
        const hasGen=!!a._generated?.expr?.trim()
        const effType=!hasGen&&auto&&singlePk?'INTEGER':type
        const parts=[q(a.name),effType]
        if(hasGen){
          parts.push('GENERATED ALWAYS AS ('+a._generated!.expr.trim()+') '+(a._generated!.stored?'STORED':'VIRTUAL'))
          if(singlePk)parts.push('PRIMARY KEY')
          else if(a._nn)parts.push('NOT NULL')
        }else if(singlePk){
          parts.push('PRIMARY KEY')
          if(auto)parts.push('AUTOINCREMENT')
        }else{
          if(a._nn)parts.push('NOT NULL')
          if(auto)notes.push('-- Note (SQLite): AUTOINCREMENT requires a single INTEGER PRIMARY KEY column ('+safeLine(a.name)+')')
        }
        if(a._uniq)parts.push('UNIQUE')
        if(!hasGen&&!(auto&&singlePk)&&a._default!==undefined&&a._default.trim()!=='')parts.push('DEFAULT '+normalizeDefault(a._default,id))
        if(a._check!==undefined&&a._check.trim()!=='')parts.push((a._checkName?'CONSTRAINT '+q(a._checkName)+' ':'')+'CHECK ('+a._check.trim()+')')
        return '  '+parts.join(' ')
      },
      formatTableTail(t){
        const flags=[t._options?.withoutRowid?'WITHOUT ROWID':'',t._options?.strict?'STRICT':''].filter(Boolean)
        return flags.length?' '+flags.join(', '):''
      },
      formatFkAction:(op,action)=>' ON '+op+' '+action,
      formatFkMatch:(match)=>match==='FULL'?' MATCH FULL':'',
      formatFkDeferrable:(deferrable,initiallyDeferred)=>deferrable?' DEFERRABLE INITIALLY '+(initiallyDeferred===false?'IMMEDIATE':'DEFERRED'):'',
      formatIndex(idxName,tName,idx,q,notes){
        if(idx.method)notes.push('-- Note (SQLite): Index method '+idx.method+' on '+safeLine(idxName)+' is not supported natively')
        if(idx.include?.length)notes.push('-- Note (SQLite): Covering index INCLUDE ('+idx.include.map(safeLine).join(', ')+') on '+safeLine(idxName)+' is not supported natively')
        const where=idx.where?.trim()?' WHERE '+idx.where.trim():''
        return 'CREATE '+(idx.unique?'UNIQUE ':'')+'INDEX '+q(idxName)+' ON '+tName+' ('+formatIndexCols(idx,q)+')'+where+';'
      },
      formatComments(t){
        const out:string[]=[]
        const tc=tableComment(t)
        if(tc)out.push('-- Table '+safeLine(t.name)+': '+safeLine(tc))
        for(const a of t.attrs){
          const ac=attrComment(a)
          if(ac)out.push('-- Column '+safeLine(t.name)+'.'+safeLine(a.name)+': '+safeLine(ac))
        }
        return out
      }
    }
  }
  if(id==='SQL Server'){
    return {
      id,
      quote:quoteBracket,
      tooLong:name=>name.length>128,
      mapType:raw=>mapTypeFor(id,raw),
      inlineFk:false,
      formatColumn(a,type,singlePk,inCompositePk,q){
        if(a._generated?.expr?.trim()){
          const parts=[q(a.name),'AS ('+a._generated.expr.trim()+')']
          if(a._generated.stored)parts.push('PERSISTED')
          if(singlePk)parts.push('PRIMARY KEY')
          else if(a._nn||inCompositePk)parts.push('NOT NULL')
          if(a._uniq)parts.push('UNIQUE')
          if(a._check!==undefined&&a._check.trim()!=='')parts.push((a._checkName?'CONSTRAINT '+q(a._checkName)+' ':'')+'CHECK ('+a._check.trim()+')')
          return '  '+parts.join(' ')
        }
        const parts=[q(a.name),type]
        if(isAuto(a))parts.push('IDENTITY(1,1)')
        else if(a._default!==undefined&&a._default.trim()!=='')parts.push('DEFAULT '+normalizeDefault(a._default,id))
        if(singlePk)parts.push('PRIMARY KEY')
        else if(a._nn||inCompositePk)parts.push('NOT NULL')
        if(a._uniq)parts.push('UNIQUE')
        if(a._check!==undefined&&a._check.trim()!=='')parts.push((a._checkName?'CONSTRAINT '+q(a._checkName)+' ':'')+'CHECK ('+a._check.trim()+')')
        return '  '+parts.join(' ')
      },
      formatTableTail:()=>'',
      formatFkAction(op,action,notes){
        if(action==='RESTRICT'){
          notes.push('-- Note (SQL Server): ON '+op+' RESTRICT mapped to NO ACTION')
          return ' ON '+op+' NO ACTION'
        }
        return ' ON '+op+' '+action
      },
      formatFkMatch(match,notes){
        if(match==='FULL')notes.push('-- Note (SQL Server): MATCH FULL is not supported natively')
        return ''
      },
      formatFkDeferrable(deferrable,_initiallyDeferred,notes){
        if(deferrable)notes.push('-- Note (SQL Server): DEFERRABLE foreign key constraints are not supported natively')
        return ''
      },
      formatIndex(idxName,tName,idx,q,notes){
        if(idx.method)notes.push('-- Note (SQL Server): Index method '+idx.method+' on '+safeLine(idxName)+' is not supported natively')
        const inc=idx.include?.length?' INCLUDE ('+idx.include.map(q).join(', ')+')':''
        const where=idx.where?.trim()?' WHERE '+idx.where.trim():''
        return 'CREATE '+(idx.unique?'UNIQUE ':'')+'INDEX '+q(idxName)+' ON '+tName+' ('+formatIndexCols(idx,q)+')'+inc+where+';'
      },
      formatComments(t){
        const out:string[]=[]
        const tc=tableComment(t)
        if(tc)out.push("EXEC sp_addextendedproperty @name = N'MS_Description', @value = N"+sqlString(tc)+", @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N"+sqlString(t.name)+';')
        for(const a of t.attrs){
          const ac=attrComment(a)
          if(ac)out.push("EXEC sp_addextendedproperty @name = N'MS_Description', @value = N"+sqlString(ac)+", @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N"+sqlString(t.name)+", @level2type = N'COLUMN', @level2name = N"+sqlString(a.name)+';')
        }
        return out
      }
    }
  }
  if(id==='Oracle'){
    return {
      id,
      quote:quoteDouble,
      tooLong:name=>utf8Bytes(name)>128,
      mapType:raw=>mapTypeFor(id,raw),
      inlineFk:false,
      formatColumn(a,type,singlePk,_inCompositePk,q,notes){
        const parts=[q(a.name),type]
        if(a._generated?.expr?.trim()){
          if(a._generated.stored)notes.push('-- Note (Oracle): STORED generated column ('+safeLine(a.name)+') mapped to VIRTUAL')
          parts.push('GENERATED ALWAYS AS ('+a._generated.expr.trim()+') VIRTUAL')
          if(singlePk)parts.push('PRIMARY KEY')
          else if(a._nn)parts.push('NOT NULL')
        }else{
          if(isAuto(a))parts.push('GENERATED BY DEFAULT AS IDENTITY')
          else if(a._default!==undefined&&a._default.trim()!=='')parts.push('DEFAULT '+normalizeDefault(a._default,id))
          if(singlePk)parts.push('PRIMARY KEY')
          else if(a._nn)parts.push('NOT NULL')
        }
        if(a._uniq)parts.push('UNIQUE')
        if(a._check!==undefined&&a._check.trim()!=='')parts.push((a._checkName?'CONSTRAINT '+q(a._checkName)+' ':'')+'CHECK ('+a._check.trim()+')')
        return '  '+parts.join(' ')
      },
      formatTableTail:()=>'',
      formatFkAction(op,action,notes){
        if(op==='UPDATE'){
          if(action!=='NO ACTION')notes.push('-- Note (Oracle): Oracle does not support ON UPDATE '+action+' natively')
          return ''
        }
        if(action==='CASCADE'||action==='SET NULL')return ' ON DELETE '+action
        if(action==='RESTRICT')notes.push('-- Note (Oracle): ON DELETE RESTRICT is enforced by default when omitted')
        else if(action==='SET DEFAULT')notes.push('-- Note (Oracle): Oracle does not support ON DELETE SET DEFAULT natively')
        return ''
      },
      formatFkMatch(match,notes){
        if(match==='FULL')notes.push('-- Note (Oracle): MATCH FULL is not supported natively')
        return ''
      },
      formatFkDeferrable:(deferrable,initiallyDeferred)=>deferrable?' DEFERRABLE INITIALLY '+(initiallyDeferred===false?'IMMEDIATE':'DEFERRED'):'',
      formatIndex(idxName,tName,idx,q,notes){
        if(idx.method)notes.push('-- Note (Oracle): Index method '+idx.method+' on '+safeLine(idxName)+' is not supported natively')
        if(idx.include?.length)notes.push('-- Note (Oracle): Covering index INCLUDE ('+idx.include.map(safeLine).join(', ')+') on '+safeLine(idxName)+' is not supported natively')
        if(idx.where?.trim())notes.push('-- Note (Oracle): Partial index WHERE ('+safeLine(idx.where.trim())+') on '+safeLine(idxName)+' is not supported natively')
        return 'CREATE '+(idx.unique?'UNIQUE ':'')+'INDEX '+q(idxName)+' ON '+tName+' ('+formatIndexCols(idx,q)+');'
      },
      formatComments(t,q,tableName){
        const out:string[]=[]
        const tc=tableComment(t)
        if(tc)out.push('COMMENT ON TABLE '+tableName(t.name)+' IS '+sqlString(tc)+';')
        for(const a of t.attrs){
          const ac=attrComment(a)
          if(ac)out.push('COMMENT ON COLUMN '+tableName(t.name)+'.'+q(a.name)+' IS '+sqlString(ac)+';')
        }
        return out
      }
    }
  }
  // PostgreSQL
  return {
    id:'PostgreSQL',
    quote:quoteDouble,
    tooLong:name=>utf8Bytes(name)>63,
    mapType:raw=>mapTypeFor('PostgreSQL',raw),
    inlineFk:false,
    formatColumn(a,type,singlePk,_inCompositePk,q,notes){
      const parts=[q(a.name),type]
      if(a._generated?.expr?.trim()){
        if(!a._generated.stored)notes.push('-- Note (PostgreSQL): VIRTUAL generated column ('+safeLine(a.name)+') requires PostgreSQL 18+; use STORED on older versions')
        parts.push('GENERATED ALWAYS AS ('+a._generated.expr.trim()+') '+(a._generated.stored?'STORED':'VIRTUAL'))
        if(singlePk)parts.push('PRIMARY KEY')
        else if(a._nn)parts.push('NOT NULL')
      }else{
        if(isAuto(a))parts.push('GENERATED BY DEFAULT AS IDENTITY')
        else if(a._default!==undefined&&a._default.trim()!=='')parts.push('DEFAULT '+normalizeDefault(a._default,'PostgreSQL'))
        if(singlePk)parts.push('PRIMARY KEY')
        else if(a._nn)parts.push('NOT NULL')
      }
      if(a._uniq)parts.push('UNIQUE')
      if(a._check!==undefined&&a._check.trim()!=='')parts.push((a._checkName?'CONSTRAINT '+q(a._checkName)+' ':'')+'CHECK ('+a._check.trim()+')')
      return '  '+parts.join(' ')
    },
    formatTableTail:()=>'',
    formatFkAction:(op,action)=>' ON '+op+' '+action,
    formatFkMatch:(match)=>match==='FULL'?' MATCH FULL':'',
    formatFkDeferrable:(deferrable,initiallyDeferred)=>deferrable?' DEFERRABLE INITIALLY '+(initiallyDeferred===false?'IMMEDIATE':'DEFERRED'):'',
    formatIndex(idxName,tName,idx,q){
      const using=idx.method?' USING '+idx.method:''
      const inc=idx.include?.length?' INCLUDE ('+idx.include.map(q).join(', ')+')':''
      const where=idx.where?.trim()?' WHERE '+idx.where.trim():''
      return 'CREATE '+(idx.unique?'UNIQUE ':'')+'INDEX '+q(idxName)+' ON '+tName+using+' ('+formatIndexCols(idx,q)+')'+inc+where+';'
    },
    formatComments(t,q,tableName){
      const out:string[]=[]
      const tc=tableComment(t)
      if(tc)out.push('COMMENT ON TABLE '+tableName(t.name)+' IS '+sqlString(tc)+';')
      for(const a of t.attrs){
        const ac=attrComment(a)
        if(ac)out.push('COMMENT ON COLUMN '+tableName(t.name)+'.'+q(a.name)+' IS '+sqlString(ac)+';')
      }
      return out
    }
  }
}

function orderForInlineFks(tables:Table[]):{ordered:Table[],cycle:string[]|null}{
  const byName=new Map(tables.map(t=>[t.name,t]))
  const deps=new Map<string,string[]>()
  for(const t of tables){
    const seen=new Set<string>(),list:string[]=[]
    for(const f of collectTableFkRefs(t)){
      if(f.target!==t.name&&byName.has(f.target)&&!seen.has(f.target)){
        seen.add(f.target)
        list.push(f.target)
      }
    }
    deps.set(t.name,list)
  }
  const state=new Map<string,number>() // 0/undef=unvisited, 1=visiting, 2=done
  const stack:string[]=[]
  let cycle:string[]|null=null
  const ordered:Table[]=[]
  function visit(name:string){
    const s=state.get(name)||0
    if(s===2)return
    if(s===1){
      if(!cycle){
        const idx=stack.indexOf(name)
        cycle=idx>=0?[...stack.slice(idx),name]:[name,name]
      }
      return
    }
    state.set(name,1)
    stack.push(name)
    for(const dep of deps.get(name)||[])visit(dep)
    stack.pop()
    state.set(name,2)
    ordered.push(byName.get(name)!)
  }
  for(const t of tables)visit(t.name)
  return {ordered,cycle}
}

function ddlType(a:Attr){
  return inferType(a.name,a._type).toUpperCase()
}
function fromModel(schema:Model):Table[]{
  return (schema?.tables||[]).map(t=>({
    name:t.name,
    _uniqueGroups:(t.uniqueGroups||[]).map(g=>(g||[]).map(x=>typeof x==='string'?x:x.name)),
    _indexes:t.indexes,
    _checks:t.checks,
    _comment:t.comment,
    foreignKeys:t.foreignKeys,
    attrs:(t.columns||[]).map(a=>{
      const ref=typeof a.fk==='object'&&a.fk?a.fk:undefined
      return {
        name:a.name,pk:a.pk,fk:!!a.fk,_fk:ref,_uniq:a.uniq,_nn:a.nn,_type:a.type,
        _default:a.default,_check:a.check,_auto:a.autoIncrement,_comment:a.comment,
        _generated:a.generated,
        _fkGroup:ref?.group?'group:'+ref.group:undefined
      }
    })
  }))
}
function schemaTextOf(schema:Model){
  return fromModel(schema).map(t=>t.name+' ('+tableNotationParts(t).join(', ')+')').join('\n')
}
function schemaSqlOf(schema:Model,dialect='PostgreSQL'){
  return ddlOf(fromModel(schema),'',dialect)
}
function safeFileBase(name:string) {
  const v = String(name || '').trim().replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '-');
  return v ? v + '-' : '';
}
function sqlName(name:string){return String(name||'')}
function fkGroupKey(a:Attr) {
  if (!a || !a.fk) return null;
  if (a._fkGroup) return 'manual:' + a._fkGroup;
  if (a._fk && a._fk.group) return 'ref:' + a._fk.group;

  return null;
}
function groupAttrsByFk(attrs:Attr[]) {
  const counts:Record<string,number> = {};
  (attrs || []).forEach(function (a) {
    const k = fkGroupKey(a);
    if (k) counts[k] = (counts[k] || 0) + 1;
  });
  const groups:Record<string,Group> = {};
  const out:(Group|{type:'single',attr:Attr})[] = [];
  (attrs || []).forEach(function (a) {
    const k = fkGroupKey(a);
    if (k && counts[k] > 1) {
      if (!groups[k]) {
        groups[k] = { type: 'fkGroup', attrs: [], table: a._fk && a._fk.table ? sqlName(a._fk.table) : '' };
        out.push(groups[k]);
      }
      groups[k].attrs.push(a);
    } else {
      out.push({ type: 'single', attr: a });
    }
  });
  return out;
}
function collectTableFkRefs(t:Table) {
  const order:Ref[] = [];
  const byKey:Record<string,{ref:Ref,items:{col:string,target:string,ord:number}[]}> = {};
  (t.attrs || []).forEach(function (a,idx) {
    if (!(a.fk && a._fk && a._fk.table && a._fk.column)) return;
    const target = a._fk.table;
    const k = (fkGroupKey(a) || ('col:' + a.name)) + '|' + target;
    if (!byKey[k]) {
      const ref:Ref = { rule:a._fk,target, cols: [], refs: [] };
      byKey[k] = { ref, items: [] };
      order.push(ref);
    }
    byKey[k].items.push({ col: a.name, target: a._fk.column, ord: typeof a._fk.order === 'number' ? a._fk.order : 1e6 + idx });
  });
  Object.values(byKey).forEach(function (entry) {
    entry.items.sort(function (x, y) { return x.ord - y.ord; });
    entry.ref.cols = entry.items.map(function (x) { return x.col; });
    entry.ref.refs = entry.items.map(function (x) { return x.target; });
  });
  (t.foreignKeys || []).forEach(function (fk) {
    if (!fk || !fk.refTable || !fk.columns?.length || !fk.refColumns?.length || fk.columns.length !== fk.refColumns.length) return;
    order.push({
      rule: {
        id: fk.id,
        name: fk.name,
        table: fk.refTable,
        column: fk.refColumns[0],
        tableId: fk.refTableId,
        columnId: fk.refColumnIds?.[0],
        onDelete: fk.onDelete,
        onUpdate: fk.onUpdate,
        deferrable: fk.deferrable,
        initiallyDeferred: fk.initiallyDeferred,
        match: fk.match,
        notValid: fk.notValid
      },
      target: fk.refTable,
      cols: fk.columns.slice(),
      refs: fk.refColumns.slice()
    });
  });
  return order;
}
function tableNotationParts(t:Table) {
  const attrs = t.attrs || [];
  const tblFkSet = new Set<string>();
  (t.foreignKeys || []).forEach(function (fk) { (fk.columns || []).forEach(function (c) { tblFkSet.add(c); }); });
  const isFk = function (a:Attr) { return !!(a.fk || tblFkSet.has(a.name)); };
  const pkAttrs = primaryFields(attrs);
  const restAttrs = attrs.filter(function (a) { return !a.pk; });
  const parts:string[] = [];
  if (pkAttrs.length === 1) {
    const p = pkAttrs[0];
    parts.push(p.name + '(PK)' + (isFk(p) ? '(FK)' : '') + (p._uniq ? '(UQ)' : ''));
  } else if (pkAttrs.length > 1) {
    const pkInner = groupAttrsByFk(pkAttrs).map(function (item) {
      if (item.type === 'fkGroup') {
        return '(' + item.attrs.map(function (a) { return a.name; }).join(', ') + ')(FK)';
      }
      return item.attr.name + (isFk(item.attr) ? '(FK)' : '');
    }).join(', ');
    parts.push('(' + pkInner + ')(PK)');
  }
  groupAttrsByFk(restAttrs).forEach(function (item) {
    if (item.type === 'fkGroup') {
      parts.push('(' + item.attrs.map(function (a) { return a.name; }).join(', ') + ')(FK)');
    } else {
      const a = item.attr;
      parts.push(a.name + (isFk(a) ? '(FK)' : '') + (a._uniq ? '(UQ)' : ''));
    }
  });
  return parts;
}
function textOf(tables:Table[], modelName:string) {
  const list = (tables || []).filter(function (t) { return t.name || t.attrs.length; });
  if (!list.length) return '';
  const lines:string[] = [];
  if (modelName) lines.push('-- Relational Schema: ' + modelName, '');
  list.forEach(function (t) {
    lines.push((t.name || '?') + ' (' + tableNotationParts(t).join(', ') + ')');
  });
  const fkLines:string[] = [];
  const uqLines:string[] = [];
  list.forEach(function (t) {
    collectTableFkRefs(t).forEach(function (f) {
      if (f.cols.length > 1) {
        fkLines.push('  ' + (t.name || '?') + ' (' + f.cols.join(', ') + ') -> ' + f.target + ' (' + f.refs.join(', ') + ')');
      } else {
        fkLines.push('  ' + (t.name || '?') + '.' + f.cols[0] + ' -> ' + f.target + '.' + f.refs[0]);
      }
    });
    const singleUq = t.attrs.filter(function (a) { return a._uniq; }).map(function (a) { return a.name; });
    if (singleUq.length) uqLines.push('  ' + (t.name || '?') + ' (' + singleUq.join(', ') + ')');
    (t._uniqueGroups || []).forEach(function (grp) {
      if (grp && grp.length) uqLines.push('  ' + (t.name || '?') + ' (' + grp.join(', ') + ')');
    });
  });
  if (fkLines.length) lines.push('', 'Foreign Keys:', fkLines.join('\n'));
  if (uqLines.length) lines.push('', 'Unique Constraints:', uqLines.join('\n'));
  return lines.join('\n');
}
function ddlOf(tables:Table[], modelName='', dialect='PostgreSQL', domains?:DomainDef[]) {
  if (typeof __EXAM__ !== 'undefined' && __EXAM__) return '';
  const valid = (tables || []).filter(function (t) { return t.name && t.attrs.length; });
  if (tables?.some(t=>t.name&&!t.attrs.length)) return '-- ERROR: A named table has no columns';
  if (!valid.length) return '';
  const adapter=adapterFor(dialect)
  const q=adapter.quote
  const header=['-- SQL DDL generated by NKDB translatER']
  if(modelName)header.push('-- Model: '+safeLine(modelName))
  if(adapter.pragma)header.push(adapter.pragma)
  const errors=checkReferences(valid,en=>en)
  const scoped=new Map(valid.map(t=>[t.name,[...(t._namespace||[]),t.name].map(q).join('.')]))
  const qualified=(name:string)=>scoped.get(name)??q(name)
  for(const t of valid)if(t._namespace?.length&&adapter.id==='SQLite')
    errors.push('SQLite · verify attached schema before export: '+qualified(t.name))
  const domainStmts=formatDomainsHeader(domains,adapter,q,errors)
  const domainsById=new Map<string,DomainDef>()
  for(const domain of domains||[]){
    if(!domain?.id)continue
    if(domainsById.has(domain.id))errors.push('Duplicate domain ID: '+domain.id)
    domainsById.set(domain.id,domain)
  }
  for(const t of valid)for(const id of [t.name,...t.attrs.map(a=>a.name)]){
    if(adapter.tooLong(id))errors.push('Identifier too long: '+id)
  }
  const distinct=(values:string[])=>values.every(n=>n.trim()&&!n.includes('\0'))&&new Set(values).size===values.length
  if(!distinct(valid.map(t=>t.name)))errors.push('Duplicate or invalid table name')
  const {ordered,cycle}=adapter.inlineFk?orderForInlineFks(valid):{ordered:valid,cycle:null}
  const notes:string[]=[]
  if(cycle){
    notes.push('-- WARNING ('+adapter.id+'): Cyclic foreign key dependency detected ('+cycle.join(' -> ')+'). SQLite requires inline FOREIGN KEY declarations; defer enforcement during cyclic bulk loads.')
  }
  const constraints:string[]=[]
  const indexes:string[]=[]
  const comments:string[]=[]
  const indexNames=new Set<string>()
  const stmts=ordered.map(t=>{
    if(!distinct(t.attrs.map(a=>a.name)))errors.push('Duplicate or invalid column in '+t.name)
    const keys=primaryFields(t.attrs)
    const lines=t.attrs.map(a=>{
      const domain=a.domainId?domainsById.get(a.domainId):undefined
      if(domain){
        const field=q(a.name),conditions:string[]=[]
        const min=String(domain.min??'').trim(),max=String(domain.max??'').trim()
        for(const [op,value] of [['>=',min],['<=',max]]){
          if(!value)continue
          if(!isDomainNumericLit(value))errors.push('Invalid domain bound: '+domain.name)
          else conditions.push(field+' '+op+' '+value)
        }
        if(min&&max&&Number(min)>Number(max))errors.push('Conflicting domain bounds: '+domain.name)
        const values=String(domain.values||'').split(',').map(v=>v.trim()).filter(Boolean)
        if(values.length)conditions.push(field+' IN ('+values.map(v=>formatDomainLiteral(v,domain.type,false)).join(', ')+')')
        const check=conditions.join(' AND ')
        const manual=a._check?.trim()
        a={...a,_type:domain.type,
          _default:a._default?.trim()||(!a._generated&&!isAuto(a)&&domain.defaultValue?formatDomainLiteral(domain.defaultValue,domain.type,true):undefined),
          _check:manual&&check&&manual!==check?'('+manual+') AND ('+check+')':manual||check}
      }
      const rawType=ddlType(a).trim().replace(/\s+/g,' ')
      if(!SAFE_TYPE_RE.test(rawType))errors.push('Invalid type: '+t.name+'.'+a.name)
      if(a._default!==undefined&&a._default.trim()!==''&&!safeSqlExpr(a._default))errors.push('Invalid DEFAULT: '+t.name+'.'+a.name)
      if(a._check!==undefined&&a._check.trim()!==''&&!safeSqlExpr(a._check))errors.push('Invalid CHECK: '+t.name+'.'+a.name)
      if(a._generated?.expr!==undefined&&a._generated.expr.trim()!==''&&!safeSqlExpr(a._generated.expr))errors.push('Invalid GENERATED: '+t.name+'.'+a.name)
      const type=domain&&adapter.id==='PostgreSQL'&&!isAuto(a)?q(domain.name):adapter.mapType(rawType)
      let physical=type
      for(const [key,value] of [['CHARACTER SET',a._charset],['COLLATE',a._collate]] as const){
        if(!value)continue
        if(!/^[a-z0-9_]+$/i.test(value)||key==='CHARACTER SET'&&!['MySQL','MariaDB'].includes(adapter.id)){
          errors.push('Review '+key+': '+t.name+'.'+a.name+' · '+value)
          continue
        }
        physical+=' '+key+' '+(key==='COLLATE'&&adapter.id==='PostgreSQL'?q(value):value)
      }
      return adapter.formatColumn(a,physical,!!a.pk&&keys.length===1,!!a.pk&&keys.length>1,q,notes)
    })
    if(keys.length>1)lines.push('  PRIMARY KEY ('+keys.map(a=>q(a.name)).join(', ')+')')
    for(const g of t._uniqueGroups||[])if(g.length){
      if(!distinct(g)||g.some(name=>!t.attrs.some(a=>a.name===name)))errors.push('Invalid UNIQUE: '+t.name)
      else lines.push('  UNIQUE ('+g.map(q).join(', ')+')')
    }
    const names=new Set<string>()
    for(const a of t.attrs)if(a._checkName&&a._check?.trim()){
      if(names.has(a._checkName)||adapter.tooLong(a._checkName))errors.push('Invalid constraint name: '+a._checkName)
      names.add(a._checkName)
    }
    for(const rawCheck of t._checks||[]){
      const chk=normalizeCheck(rawCheck)
      if(!chk)continue
      if(!safeSqlExpr(chk.expr)){errors.push('Invalid CHECK: '+t.name);continue}
      if(chk.name){
        if(names.has(chk.name))errors.push('Duplicate constraint: '+chk.name)
        names.add(chk.name)
        if(adapter.tooLong(chk.name))errors.push('Identifier too long: '+chk.name)
        lines.push('  CONSTRAINT '+q(chk.name)+' CHECK ('+chk.expr+')')
      }else{
        lines.push('  CHECK ('+chk.expr+')')
      }
    }
    for(const f of collectTableFkRefs(t)){
      const r=f.rule
      if(r?.name&&names.has(r.name))errors.push('Duplicate constraint: '+r.name)
      if(r?.name){
        names.add(r.name)
        if(adapter.tooLong(r.name))errors.push('Identifier too long: '+r.name)
      }
      const fkNotes:string[]=[]
      const matchClause=r?.match?adapter.formatFkMatch(r.match,fkNotes):''
      const delClause=r?.onDelete?adapter.formatFkAction('DELETE',r.onDelete,fkNotes):''
      const updClause=r?.onUpdate?adapter.formatFkAction('UPDATE',r.onUpdate,fkNotes):''
      const deferClause=r?.deferrable?adapter.formatFkDeferrable(true,r.initiallyDeferred,fkNotes):''
      const notValidClause=r?.notValid&&adapter.id==='PostgreSQL'&&!adapter.inlineFk?' NOT VALID':''
      const clause=(r?.name?'CONSTRAINT '+q(r.name)+' ':'')+
        'FOREIGN KEY ('+f.cols.map(q).join(', ')+') REFERENCES '+qualified(f.target)+' ('+f.refs.map(q).join(', ')+')'+
        matchClause+delClause+updClause+deferClause+notValidClause
      if(adapter.inlineFk){
        notes.push(...fkNotes)
        lines.push('  '+clause)
      }else{
        if(fkNotes.length)constraints.push(...fkNotes)
        constraints.push('ALTER TABLE '+qualified(t.name)+' ADD '+clause+';')
      }
    }
    for(const idx of t._indexes||[]){
      const cols=idx?.columns||[]
      if(!cols.length||!distinct(cols)||cols.some(name=>!t.attrs.some(a=>a.name===name))){
        errors.push('Invalid INDEX: '+t.name)
        continue
      }
      if(idx.directions&&idx.directions.some(d=>d&&d!=='ASC'&&d!=='DESC')){
        errors.push('Invalid INDEX direction: '+t.name)
        continue
      }
      if(idx.method&&!['BTREE','HASH','GIN','GIST'].includes(idx.method)){
        errors.push('Invalid INDEX method: '+t.name)
        continue
      }
      if(idx.include?.length){
        if(!distinct(idx.include)||idx.include.some(name=>!t.attrs.some(a=>a.name===name))){
          errors.push('Invalid INDEX INCLUDE: '+t.name)
          continue
        }
      }
      if(idx.where&&idx.where.trim()&&!safeSqlExpr(idx.where)){
        errors.push('Invalid INDEX WHERE: '+t.name)
        continue
      }
      const baseName=(idx.name&&idx.name.trim())||('idx_'+t.name+'_'+cols.join('_'))
      let idxName=baseName,n=2
      while(indexNames.has(idxName))idxName=baseName+'_'+(n++)
      indexNames.add(idxName)
      if(adapter.tooLong(idxName))errors.push('Identifier too long: '+idxName)
      const idxNotes:string[]=[]
      const stmt=adapter.formatIndex(idxName,qualified(t.name),idx,q,idxNotes)
      if(idxNotes.length)indexes.push(...idxNotes)
      indexes.push(stmt)
    }
    comments.push(...adapter.formatComments(t,q,qualified))
    return 'CREATE TABLE '+qualified(t.name)+' (\n'+lines.join(',\n')+'\n)'+adapter.formatTableTail(t)+';'
  })
  if(errors.length)return errors.map(e=>'-- ERROR: '+safeLine(e)).join('\n')
  const sections=[...domainStmts,...notes,...stmts,...constraints,...indexes,...comments]
  return header.join('\n')+'\n\n'+sections.join('\n\n')
}
function markdownOf(tables:Table[], modelName='', dialect?:string) {
  const valid = (tables || []).filter(function (t) { return t.name || t.attrs.length; });
  if (!valid.length) return '';
  const escMdHtml = (s:string) => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const fenceFor = (body:string) => {
    let max = 2;
    const matches = body.match(/`+/g);
    if (matches) for (const m of matches) if (m.length > max) max = m.length;
    return '`'.repeat(max + 1);
  };
  const inlineCode = (s:string) => {
    const f = fenceFor(s);
    return f + (s.startsWith('`') || s.endsWith('`') ? ' ' + s + ' ' : s) + f;
  };
  const out = ['# Relational Schema' + (modelName ? ': ' + escMdHtml(modelName) : ''), ''];
  const plain = valid.map(function (t) { return (t.name || '?') + ' (' + tableNotationParts(t).join(', ') + ')'; }).join('\n');
  const plainFence = fenceFor(plain);
  out.push(plainFence + 'text', plain, plainFence, '');
  valid.forEach(function (t) {
    const attrs = t.attrs || [];
    const tblFkSet = new Set<string>();
    (t.foreignKeys || []).forEach(function (fk) { (fk.columns || []).forEach(function (c) { tblFkSet.add(c); }); });
    const isFk = function (a:Attr) { return !!(a.fk || tblFkSet.has(a.name)); };
    const pkAttrs = primaryFields(attrs);
    const restAttrs = attrs.filter(function (a) { return !a.pk; });
    const segs:string[] = [];
    if (pkAttrs.length === 1) {
      const p = pkAttrs[0];
      segs.push('<u>' + escMdHtml(p.name) + '</u><sup>PK' + (isFk(p) ? ', FK' : '') + '</sup>');
    } else if (pkAttrs.length > 1) {
      const pkList = groupAttrsByFk(pkAttrs).map(function (item) {
        if (item.type === 'fkGroup') {
          return '(<u>' + item.attrs.map(function (a) { return escMdHtml(a.name); }).join(', ') + '</u>)<sup>FK</sup>';
        }
        return '<u>' + escMdHtml(item.attr.name) + '</u>' + (isFk(item.attr) ? '<sup>FK</sup>' : '');
      }).join(', ');
      segs.push('(' + pkList + ')<sup>PK</sup>');
    }
    groupAttrsByFk(restAttrs).forEach(function (item) {
      if (item.type === 'fkGroup') {
        segs.push('(' + item.attrs.map(function (a) { return escMdHtml(a.name); }).join(', ') + ')<sup>FK</sup>');
      } else {
        const a = item.attr;
        segs.push(escMdHtml(a.name) + (isFk(a) ? '<sup>FK</sup>' : '') + (a._uniq ? '<sup>UQ</sup>' : ''));
      }
    });
    out.push('- **' + escMdHtml(t.name || '?') + '** (' + segs.join(', ') + ')');
  });
  const fkLines:string[] = [];
  valid.forEach(function (t) {
    collectTableFkRefs(t).forEach(function (f) {
      if (f.cols.length > 1) {
        fkLines.push('- ' + inlineCode((t.name || '?') + ' (' + f.cols.join(', ') + ')') + ' -> ' + inlineCode(f.target + ' (' + f.refs.join(', ') + ')'));
      } else {
        fkLines.push('- ' + inlineCode((t.name || '?') + '.' + f.cols[0]) + ' -> ' + inlineCode(f.target + '.' + f.refs[0]));
      }
    });
  });
  if (fkLines.length) out.push('', '## Foreign Keys', '', fkLines.join('\n'));
  const isExam=typeof __EXAM__!=='undefined'&&__EXAM__
  if (!isExam && typeof window!=='undefined' && (window as Window&{DDB?:{sqlUnlocked?:()=>boolean}}).DDB?.sqlUnlocked?.()) {
    const savedDialect=(window as Window&{DDB?:{draft?:{load?:(k:string)=>{dialect?:string}|null}}}).DDB?.draft?.load?.('translater')?.dialect
    const chosenDialect=(typeof dialect==='string'&&dialect.trim())?dialect.trim():(typeof savedDialect==='string'&&savedDialect.trim()?savedDialect.trim():'PostgreSQL')
    const ddl = ddlOf(tables, modelName, chosenDialect);
    if (ddl) {
      const ddlFence = fenceFor(ddl);
      out.push('', '## SQL DDL', '', ddlFence + 'sql', ddl, ddlFence);
    }
  }
  return out.join('\n');
}
if(typeof window!=='undefined'){
  const isExam=typeof __EXAM__!=='undefined'&&__EXAM__
  Object.assign(window,{nkSchemaExport:{safeFileBase,sqlName,fkGroupKey,groupAttrsByFk,collectTableFkRefs,tableNotationParts,textOf,markdownOf,
    ...(isExam?{}:{ddlType,ddlOf,schemaTextOf,schemaSqlOf,dialects:DIALECTS})}})
}
export {
  SAFE_TYPE_RE,safeSqlExpr,normalizeDialect,mapTypeFor,orderForInlineFks,
  safeFileBase,sqlName,fkGroupKey,groupAttrsByFk,collectTableFkRefs,tableNotationParts,
  textOf,markdownOf,ddlType,ddlOf,schemaTextOf,schemaSqlOf
}
