declare const __EXAM__:boolean
import {checkReferences,type Reference} from './tr-reference'
type IndexDef={name?:string,columns:string[],unique?:boolean}
type Attr={
  name:string,pk?:boolean,fk?:boolean,_fkGroup?:string,_fk?:Reference,_uniq?:boolean,_nn?:boolean,_type?:string,
  _default?:string,_check?:string,_auto?:boolean,autoIncrement?:boolean,_autoIncrement?:boolean,_comment?:string,comment?:string
}
type Table={
  name:string,attrs:Attr[],_uniqueGroups?:string[][],
  _indexes?:IndexDef[],_checks?:string[],_comment?:string,comment?:string
}
type ModelColumn={
  name:string,type?:string,pk?:boolean,fk?:Reference|boolean|null,uniq?:boolean,nn?:boolean,
  default?:string,check?:string,autoIncrement?:boolean,comment?:string
}
type Model={
  tables:{
    name:string,columns:ModelColumn[],uniqueGroups?:(string|{name:string})[][],
    indexes?:IndexDef[],checks?:string[],comment?:string
  }[]
}
type Group={type:'fkGroup',attrs:Attr[],table:string}
type Ref={rule?:Reference,target:string,cols:string[],refs:string[]}
type DialectId='PostgreSQL'|'MySQL'|'SQLite'|'MariaDB'|'SQL Server'|'Oracle'

const DIALECTS:readonly DialectId[]=['PostgreSQL','MySQL','SQLite','MariaDB','SQL Server','Oracle']
const SAFE_TYPE_RE=/^[A-Z][A-Z0-9_ ]*(?:\((?:\d{1,5}(?:,\s*\d{1,5})?|MAX)\))?$/i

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
  formatComments:(t:Table,q:(s:string)=>string)=>string[]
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

function safeSqlExpr(expr:string):boolean{
  const trimmed=String(expr??'').trim()
  if(!trimmed||trimmed.includes('\0'))return false
  let depth=0,inSingle=false
  for(let i=0;i<trimmed.length;i++){
    const ch=trimmed[i],next=trimmed[i+1]
    if(inSingle){
      if(ch==="'"&&next==="'"){i++;continue}
      if(ch==="'")inSingle=false
      continue
    }
    if(ch==="'"){inSingle=true;continue}
    if(ch===';')return false
    if(ch==='-'&&next==='-')return false
    if(ch==='/'&&next==='*')return false
    if(ch==='*'&&next==='/')return false
    if(ch==='(')depth++
    else if(ch===')'){depth--;if(depth<0)return false}
  }
  return !inSingle&&depth===0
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
  const vc=/^N?VARCHAR\((\d+|MAX)\)$/.exec(type)
  const ch=/^N?CHAR\((\d+)\)$/.exec(type)
  const dec=/^(?:DECIMAL|NUMERIC)\((\d+,\s*\d+)\)$/.exec(type)
  if(dialect==='SQLite'){
    if(/^(INT|INTEGER|SMALLINT|TINYINT|BIGINT|BOOLEAN|BIT)$/.test(type))return 'INTEGER'
    if(/^(JSON|UUID|DATE|TIME|TIMESTAMP|DATETIME|CLOB)$/.test(type)||vc?.[1]==='MAX')return 'TEXT'
    if(/^(FLOAT|DOUBLE|DOUBLE PRECISION)$/.test(type))return 'REAL'
    if(/^(BINARY|BYTEA|BLOB)$/.test(type)||/^VARBINARY\(/.test(type))return 'BLOB'
    return type
  }
  if(dialect==='MySQL'||dialect==='MariaDB'){
    if(type==='UUID')return 'CHAR(36)'
    if(type==='BYTEA')return 'BLOB'
    if(type==='DOUBLE PRECISION')return 'DOUBLE'
    if(type==='CLOB'||vc?.[1]==='MAX')return 'LONGTEXT'
    if(type.startsWith('NVARCHAR(')&&vc)return 'VARCHAR('+vc[1]+')'
    return type
  }
  if(dialect==='SQL Server'){
    if(type==='BOOLEAN')return 'BIT'
    if(type==='INTEGER')return 'INT'
    if(type==='TEXT'||type==='CLOB'||type==='JSON')return 'NVARCHAR(MAX)'
    if(vc)return 'NVARCHAR('+vc[1]+')'
    if(type==='VARCHAR')return 'NVARCHAR(255)'
    if(ch)return 'NCHAR('+ch[1]+')'
    if(type==='UUID')return 'UNIQUEIDENTIFIER'
    if(type==='TIMESTAMP'||type==='DATETIME')return 'DATETIME2'
    if(type==='DOUBLE'||type==='DOUBLE PRECISION')return 'FLOAT'
    if(/^(BLOB|BYTEA|BINARY)$/.test(type))return 'VARBINARY(MAX)'
    return type
  }
  if(dialect==='Oracle'){
    if(type==='BOOLEAN'||type==='BIT')return 'NUMBER(1)'
    if(type==='TINYINT')return 'NUMBER(3)'
    if(type==='SMALLINT')return 'NUMBER(5)'
    if(type==='INT'||type==='INTEGER')return 'NUMBER(10)'
    if(type==='BIGINT')return 'NUMBER(19)'
    if(type==='FLOAT')return 'BINARY_FLOAT'
    if(type==='DOUBLE'||type==='DOUBLE PRECISION')return 'BINARY_DOUBLE'
    if(dec)return 'NUMBER('+dec[1]+')'
    if(type==='TEXT'||type==='CLOB'||type==='JSON'||vc?.[1]==='MAX')return 'CLOB'
    if(vc)return 'VARCHAR2('+vc[1]+')'
    if(type==='VARCHAR')return 'VARCHAR2(255)'
    if(type==='UUID')return 'VARCHAR2(36)'
    if(type==='DATETIME')return 'TIMESTAMP'
    if(type==='TIME')return 'VARCHAR2(16)'
    if(type==='BYTEA'||type==='BINARY'||/^VARBINARY\(/.test(type))return 'BLOB'
    return type
  }
  // PostgreSQL
  if(type==='DOUBLE')return 'DOUBLE PRECISION'
  if(type==='BLOB'||type==='BINARY'||/^VARBINARY\(/.test(type))return 'BYTEA'
  if(type==='DATETIME')return 'TIMESTAMP'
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
        if(!isAuto(a)&&a._default!==undefined&&a._default.trim()!=='')parts.push('DEFAULT '+normalizeDefault(a._default,id))
        if(singlePk){
          if(isAuto(a))parts.push('AUTO_INCREMENT')
          parts.push('PRIMARY KEY')
        }else{
          if(a._nn)parts.push('NOT NULL')
          if(isAuto(a))parts.push('AUTO_INCREMENT')
        }
        if(a._uniq)parts.push('UNIQUE')
        if(a._check!==undefined&&a._check.trim()!=='')parts.push('CHECK ('+a._check.trim()+')')
        const c=attrComment(a)
        if(c)parts.push('COMMENT '+sqlString(c))
        return '  '+parts.join(' ')
      },
      formatTableTail(t){
        const c=tableComment(t)
        return c?' COMMENT='+sqlString(c):''
      },
      formatFkAction:(op,action)=>' ON '+op+' '+action,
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
        const effType=auto&&singlePk?'INTEGER':type
        const parts=[q(a.name),effType]
        if(singlePk){
          parts.push('PRIMARY KEY')
          if(auto)parts.push('AUTOINCREMENT')
        }else{
          if(a._nn)parts.push('NOT NULL')
          if(auto)notes.push('-- Note (SQLite): AUTOINCREMENT requires a single INTEGER PRIMARY KEY column ('+safeLine(a.name)+')')
        }
        if(a._uniq)parts.push('UNIQUE')
        if(!(auto&&singlePk)&&a._default!==undefined&&a._default.trim()!=='')parts.push('DEFAULT '+normalizeDefault(a._default,id))
        if(a._check!==undefined&&a._check.trim()!=='')parts.push('CHECK ('+a._check.trim()+')')
        return '  '+parts.join(' ')
      },
      formatTableTail:()=>'',
      formatFkAction:(op,action)=>' ON '+op+' '+action,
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
        const parts=[q(a.name),type]
        if(isAuto(a))parts.push('IDENTITY(1,1)')
        else if(a._default!==undefined&&a._default.trim()!=='')parts.push('DEFAULT '+normalizeDefault(a._default,id))
        if(singlePk)parts.push('PRIMARY KEY')
        else if(a._nn||inCompositePk)parts.push('NOT NULL')
        if(a._uniq)parts.push('UNIQUE')
        if(a._check!==undefined&&a._check.trim()!=='')parts.push('CHECK ('+a._check.trim()+')')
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
      formatColumn(a,type,singlePk,_inCompositePk,q){
        const parts=[q(a.name),type]
        if(isAuto(a))parts.push('GENERATED BY DEFAULT AS IDENTITY')
        else if(a._default!==undefined&&a._default.trim()!=='')parts.push('DEFAULT '+normalizeDefault(a._default,id))
        if(singlePk)parts.push('PRIMARY KEY')
        else if(a._nn)parts.push('NOT NULL')
        if(a._uniq)parts.push('UNIQUE')
        if(a._check!==undefined&&a._check.trim()!=='')parts.push('CHECK ('+a._check.trim()+')')
        return '  '+parts.join(' ')
      },
      formatTableTail:()=>'',
      formatFkAction(op,action,notes){
        if(op==='UPDATE'){
          if(action!=='NO ACTION')notes.push('-- Note (Oracle): ON UPDATE '+action+' is not supported natively')
          return ''
        }
        if(action==='CASCADE'||action==='SET NULL')return ' ON DELETE '+action
        if(action==='RESTRICT')notes.push('-- Note (Oracle): ON DELETE RESTRICT is enforced by default when omitted')
        return ''
      },
      formatComments(t,q){
        const out:string[]=[]
        const tc=tableComment(t)
        if(tc)out.push('COMMENT ON TABLE '+q(t.name)+' IS '+sqlString(tc)+';')
        for(const a of t.attrs){
          const ac=attrComment(a)
          if(ac)out.push('COMMENT ON COLUMN '+q(t.name)+'.'+q(a.name)+' IS '+sqlString(ac)+';')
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
    formatColumn(a,type,singlePk,_inCompositePk,q){
      const parts=[q(a.name),type]
      if(isAuto(a))parts.push('GENERATED BY DEFAULT AS IDENTITY')
      else if(a._default!==undefined&&a._default.trim()!=='')parts.push('DEFAULT '+normalizeDefault(a._default,'PostgreSQL'))
      if(singlePk)parts.push('PRIMARY KEY')
      else if(a._nn)parts.push('NOT NULL')
      if(a._uniq)parts.push('UNIQUE')
      if(a._check!==undefined&&a._check.trim()!=='')parts.push('CHECK ('+a._check.trim()+')')
      return '  '+parts.join(' ')
    },
    formatTableTail:()=>'',
    formatFkAction:(op,action)=>' ON '+op+' '+action,
    formatComments(t,q){
      const out:string[]=[]
      const tc=tableComment(t)
      if(tc)out.push('COMMENT ON TABLE '+q(t.name)+' IS '+sqlString(tc)+';')
      for(const a of t.attrs){
        const ac=attrComment(a)
        if(ac)out.push('COMMENT ON COLUMN '+q(t.name)+'.'+q(a.name)+' IS '+sqlString(ac)+';')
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
  return {ordered:cycle?tables:ordered,cycle}
}

function ddlType(a:Attr){
  const schema=(window as Window&{ERSCHEMA?:{inferType?:(name:string)=>string}}).ERSCHEMA
  return a._type?String(a._type).toUpperCase():schema?.inferType?.(a.name)||'VARCHAR(255)'
}
function fromModel(schema:Model):Table[]{
  return (schema?.tables||[]).map(t=>({
    name:t.name,
    _uniqueGroups:(t.uniqueGroups||[]).map(g=>(g||[]).map(x=>typeof x==='string'?x:x.name)),
    _indexes:t.indexes,
    _checks:t.checks,
    _comment:t.comment,
    attrs:(t.columns||[]).map(a=>{
      const ref=typeof a.fk==='object'&&a.fk?a.fk:undefined
      return {
        name:a.name,pk:a.pk,fk:!!a.fk,_fk:ref,_uniq:a.uniq,_nn:a.nn,_type:a.type,
        _default:a.default,_check:a.check,_auto:a.autoIncrement,_comment:a.comment,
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
  const byKey:Record<string,Ref> = {};
  (t.attrs || []).forEach(function (a) {
    if (!(a.fk && a._fk && a._fk.table && a._fk.column)) return;
    const target = a._fk.table;
    const k = (fkGroupKey(a) || ('col:' + a.name)) + '|' + target;
    if (!byKey[k]) {
      byKey[k] = { rule:a._fk,target, cols: [], refs: [] };
      order.push(byKey[k]);
    }
    byKey[k].cols.push(a.name);
    byKey[k].refs.push(a._fk.column);
  });
  return order;
}
function tableNotationParts(t:Table) {
  const attrs = t.attrs || [];
  const pkAttrs = attrs.filter(function (a) { return a.pk; });
  const restAttrs = attrs.filter(function (a) { return !a.pk; });
  const parts:string[] = [];
  if (pkAttrs.length === 1) {
    const p = pkAttrs[0];
    parts.push(p.name + '(PK)' + (p.fk ? '(FK)' : '') + (p._uniq ? '(UQ)' : ''));
  } else if (pkAttrs.length > 1) {
    const pkInner = groupAttrsByFk(pkAttrs).map(function (item) {
      if (item.type === 'fkGroup') {
        return '(' + item.attrs.map(function (a) { return a.name; }).join(', ') + ')(FK)';
      }
      return item.attr.name + (item.attr.fk ? '(FK)' : '');
    }).join(', ');
    parts.push('(' + pkInner + ')(PK)');
  }
  groupAttrsByFk(restAttrs).forEach(function (item) {
    if (item.type === 'fkGroup') {
      parts.push('(' + item.attrs.map(function (a) { return a.name; }).join(', ') + ')(FK)');
    } else {
      const a = item.attr;
      parts.push(a.name + (a.fk ? '(FK)' : '') + (a._uniq ? '(UQ)' : ''));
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
function ddlOf(tables:Table[], modelName='', dialect='PostgreSQL') {
  const valid = (tables || []).filter(function (t) { return t.name && t.attrs.length; });
  if (tables?.some(t=>t.name&&!t.attrs.length)) return '-- ERROR: A named table has no columns';
  if (!valid.length) return '';
  const adapter=adapterFor(dialect)
  const q=adapter.quote
  const header=['-- SQL DDL generated by NKDB translatER']
  if(modelName)header.push('-- Model: '+safeLine(modelName))
  if(adapter.pragma)header.push(adapter.pragma)
  const errors=checkReferences(valid,en=>en)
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
    const keys=t.attrs.filter(a=>a.pk)
    const lines=t.attrs.map(a=>{
      const rawType=ddlType(a).trim()
      if(!SAFE_TYPE_RE.test(rawType))errors.push('Invalid type: '+t.name+'.'+a.name)
      if(a._default!==undefined&&a._default.trim()!==''&&!safeSqlExpr(a._default))errors.push('Invalid DEFAULT: '+t.name+'.'+a.name)
      if(a._check!==undefined&&a._check.trim()!==''&&!safeSqlExpr(a._check))errors.push('Invalid CHECK: '+t.name+'.'+a.name)
      const type=adapter.mapType(rawType)
      return adapter.formatColumn(a,type,!!a.pk&&keys.length===1,!!a.pk&&keys.length>1,q,notes)
    })
    if(keys.length>1)lines.push('  PRIMARY KEY ('+keys.map(a=>q(a.name)).join(', ')+')')
    for(const g of t._uniqueGroups||[])if(g.length){
      if(!distinct(g)||g.some(name=>!t.attrs.some(a=>a.name===name)))errors.push('Invalid UNIQUE: '+t.name)
      else lines.push('  UNIQUE ('+g.map(q).join(', ')+')')
    }
    for(const expr of t._checks||[])if(expr&&expr.trim()){
      if(!safeSqlExpr(expr))errors.push('Invalid CHECK: '+t.name)
      else lines.push('  CHECK ('+expr.trim()+')')
    }
    const names=new Set<string>()
    for(const f of collectTableFkRefs(t)){
      const r=f.rule
      if(r?.name&&names.has(r.name))errors.push('Duplicate constraint: '+r.name)
      if(r?.name){
        names.add(r.name)
        if(adapter.tooLong(r.name))errors.push('Identifier too long: '+r.name)
      }
      const fkNotes:string[]=[]
      const delClause=r?.onDelete?adapter.formatFkAction('DELETE',r.onDelete,fkNotes):''
      const updClause=r?.onUpdate?adapter.formatFkAction('UPDATE',r.onUpdate,fkNotes):''
      const clause=(r?.name?'CONSTRAINT '+q(r.name)+' ':'')+
        'FOREIGN KEY ('+f.cols.map(q).join(', ')+') REFERENCES '+q(f.target)+' ('+f.refs.map(q).join(', ')+')'+
        delClause+updClause
      if(adapter.inlineFk){
        notes.push(...fkNotes)
        lines.push('  '+clause)
      }else{
        if(fkNotes.length)constraints.push(...fkNotes)
        constraints.push('ALTER TABLE '+q(t.name)+' ADD '+clause+';')
      }
    }
    for(const idx of t._indexes||[]){
      const cols=idx?.columns||[]
      if(!cols.length||!distinct(cols)||cols.some(name=>!t.attrs.some(a=>a.name===name))){
        errors.push('Invalid INDEX: '+t.name)
        continue
      }
      const baseName=(idx.name&&idx.name.trim())||('idx_'+t.name+'_'+cols.join('_'))
      let idxName=baseName,n=2
      while(indexNames.has(idxName))idxName=baseName+'_'+(n++)
      indexNames.add(idxName)
      if(adapter.tooLong(idxName))errors.push('Identifier too long: '+idxName)
      indexes.push('CREATE '+(idx.unique?'UNIQUE ':'')+'INDEX '+q(idxName)+' ON '+q(t.name)+' ('+cols.map(q).join(', ')+');')
    }
    comments.push(...adapter.formatComments(t,q))
    return 'CREATE TABLE '+q(t.name)+' (\n'+lines.join(',\n')+'\n)'+adapter.formatTableTail(t)+';'
  })
  if(errors.length)return errors.map(e=>'-- ERROR: '+safeLine(e)).join('\n')
  const sections=[...notes,...stmts,...constraints,...indexes,...comments]
  return header.join('\n')+'\n\n'+sections.join('\n\n')
}
function markdownOf(tables:Table[], modelName:string) {
  const valid = (tables || []).filter(function (t) { return t.name || t.attrs.length; });
  if (!valid.length) return '';
  const out = ['# Relational Schema' + (modelName ? ': ' + modelName : ''), ''];
  const plain = valid.map(function (t) { return (t.name || '?') + ' (' + tableNotationParts(t).join(', ') + ')'; }).join('\n');
  out.push('```text', plain, '```', '');
  valid.forEach(function (t) {
    const attrs = t.attrs || [];
    const pkAttrs = attrs.filter(function (a) { return a.pk; });
    const restAttrs = attrs.filter(function (a) { return !a.pk; });
    const segs:string[] = [];
    if (pkAttrs.length === 1) {
      const p = pkAttrs[0];
      segs.push('<u>' + p.name + '</u><sup>PK' + (p.fk ? ', FK' : '') + '</sup>');
    } else if (pkAttrs.length > 1) {
      const pkList = groupAttrsByFk(pkAttrs).map(function (item) {
        if (item.type === 'fkGroup') {
          return '(<u>' + item.attrs.map(function (a) { return a.name; }).join(', ') + '</u>)<sup>FK</sup>';
        }
        return '<u>' + item.attr.name + '</u>' + (item.attr.fk ? '<sup>FK</sup>' : '');
      }).join(', ');
      segs.push('(' + pkList + ')<sup>PK</sup>');
    }
    groupAttrsByFk(restAttrs).forEach(function (item) {
      if (item.type === 'fkGroup') {
        segs.push('(' + item.attrs.map(function (a) { return a.name; }).join(', ') + ')<sup>FK</sup>');
      } else {
        const a = item.attr;
        segs.push(a.name + (a.fk ? '<sup>FK</sup>' : '') + (a._uniq ? '<sup>UQ</sup>' : ''));
      }
    });
    out.push('- **' + (t.name || '?') + '** (' + segs.join(', ') + ')');
  });
  const fkLines:string[] = [];
  valid.forEach(function (t) {
    collectTableFkRefs(t).forEach(function (f) {
      if (f.cols.length > 1) {
        fkLines.push('- `' + (t.name || '?') + ' (' + f.cols.join(', ') + ')` -> `' + f.target + ' (' + f.refs.join(', ') + ')`');
      } else {
        fkLines.push('- `' + (t.name || '?') + '.' + f.cols[0] + '` -> `' + f.target + '.' + f.refs[0] + '`');
      }
    });
  });
  if (fkLines.length) out.push('', '## Foreign Keys', '', fkLines.join('\n'));
  if (!__EXAM__ && (window as Window&{DDB?:{sqlUnlocked?:()=>boolean}}).DDB?.sqlUnlocked?.()) {
    const ddl = ddlOf(tables, modelName);
    if (ddl) out.push('', '## SQL DDL', '', '```sql', ddl, '```');
  }
  return out.join('\n');
}
Object.assign(window,{nkSchemaExport:{safeFileBase,sqlName,fkGroupKey,groupAttrsByFk,collectTableFkRefs,tableNotationParts,textOf,markdownOf,
  ...(__EXAM__?{}:{ddlType,ddlOf,schemaTextOf,schemaSqlOf,dialects:DIALECTS})}})
export {}
