import {primaryFields,actions,checkReferences,SAFE_TYPE_RE,safeSqlExpr,type FkMatch,type GeneratedDef,type IndexDef,type IndexDirection,type IndexMethod,type Reference,type TableCheck,type TableForeignKey} from './reference-model'

type Field={
 id:string,name:string,pk:boolean,_pkOrder?:number,fk:boolean,_type:string,_nn:boolean,_uniq:boolean,
 _checkName?:string,_charset?:string,_collate?:string,_fk?:Reference,_default?:string,_check?:string,_auto?:boolean,_comment?:string,_generated?:GeneratedDef
}
export type Table={
 _namespace?:string[]
 id:string,name:string,_columnOrder?:boolean,attrs:Field[],_uniqueGroups:string[][],_indexes:IndexDef[],_checks:TableCheck[],
 _comment?:string,_options?:{engine?:string,charset?:string,collate?:string,autoIncrement?:string,rowFormat?:string,withoutRowid?:boolean,strict?:boolean},foreignKeys?:TableForeignKey[],_ddl?:string
}
export type UnsupportedStatement={line:number,col:number,sql:string,reason:string}
export type ImportDdlMode='append'|'merge'|'replace'
export type T=(en:string,it:string,zh:string)=>string
export type UID=(kind:string)=>string
type Tok={text:string,line:number,col:number,start:number,end:number}

const unquote=(s:string)=>{
 if(/^["`]/.test(s))return s.slice(1,-1).replaceAll(s[0]+s[0],s[0])
 if(s.startsWith('[')&&s.endsWith(']'))return s.slice(1,-1).replaceAll(']]',']')
 return s
}
const unquoteLiteral=(s:string)=>s.startsWith("'")&&s.endsWith("'")?s.slice(1,-1).replaceAll("''","'"):s
export const same=(a:string,b:string)=>a.toUpperCase()===b.toUpperCase()

function splitTokens(tokens:Tok[]){
 let depth=0
 const rows:Tok[][]=[[]]
 for(const token of tokens){
  if(token.text==='(')depth++
  if(token.text===')')depth--
  if(depth<0||depth>32)throw Error('L'+token.line+':'+token.col+' · ()')
  if(!depth&&token.text===',')rows.push([])
  else rows[rows.length-1].push(token)
 }
 if(depth)throw Error('()')
 return rows.filter(r=>r.length>0)
}

function cursor(tokens:Tok[]){
 let i=0
 const cur=()=>tokens[i]
 const peek=()=>tokens[i]?.text.toUpperCase()
 const peekAt=(offset:number)=>tokens[i+offset]?.text.toUpperCase()
 const read=()=>{if(!tokens[i])throw Error('…');return tokens[i++]}
 const eat=(s:string)=>peek()===s&&!!read()
 const need=(s:string)=>{if(!eat(s)){const tk=cur();throw Error((tk?'L'+tk.line+':'+tk.col+' · ':'')+s)}}
 const id=()=>{
  const token=read()
  if(!/^(?:["`\[]|[\p{L}_])/u.test(token.text)||!unquote(token.text).trim())
   throw Error('L'+token.line+':'+token.col+' · '+token.text)
  return unquote(token.text)
 }
 const qualifiedId=()=>{
  let name=id()
  while(eat('.'))name=id()
  return name
 }
 const qualifiedParts=()=>{
  const parts=[id()]
  while(eat('.'))parts.push(id())
  return parts
 }
 const group=()=>{
  need('(')
  const start=i
  let depth=1
  while(depth){const token=read();if(token.text==='(')depth++;if(token.text===')')depth--}
  return tokens.slice(start,i-1)
 }
 const orderedList=()=>{
  return splitTokens(group()).map(a=>{
   let len=a.length
   // Strip optional NULLS FIRST / NULLS LAST
   if(len>=3&&a[len-2].text.toUpperCase()==='NULLS'&&['FIRST','LAST'].includes(a[len-1].text.toUpperCase()))len-=2
   let dir:IndexDirection|undefined
   if(len===2&&(a[1].text.toUpperCase()==='ASC'||a[1].text.toUpperCase()==='DESC')){
    dir=a[1].text.toUpperCase() as IndexDirection
    len=1
   }
   if(len!==1)throw Error('L'+a[0].line+':'+a[0].col+' · '+a.map(t=>t.text).join(' '))
   return {name:unquote(a[0].text),dir}
  })
 }
 const list=()=>orderedList().map(x=>x.name)
 const str=()=>{
  if(peek()==='N'&&tokens[i+1]?.text.startsWith("'"))read()
  const tk=read()
  if(!tk.text.startsWith("'")||!tk.text.endsWith("'"))throw Error('L'+tk.line+':'+tk.col+' · '+tk.text)
  return unquoteLiteral(tk.text)
 }
 const end=()=>{if(peek()){const tk=read();throw Error('L'+tk.line+':'+tk.col+' · '+tk.text)}}
 const rest=()=>tokens.slice(i)
 return {cur,peek,peekAt,read,eat,need,id,qualifiedId,qualifiedParts,group,orderedList,list,str,end,rest}
}

function readDefaultExpr(r:ReturnType<typeof cursor>,sliceOf:(toks:Tok[])=>string){
 const stopWords=new Set(['NOT','NULL','PRIMARY','UNIQUE','CHECK','REFERENCES','CONSTRAINT','COMMENT','AUTO_INCREMENT','AUTOINCREMENT','IDENTITY','GENERATED','COLLATE','CHARACTER','ON'])
 if(r.peek()==='(')return '('+sliceOf(r.group())+')'
 if(r.peek()==='N'&&r.peekAt(1)?.startsWith("'")){
  r.read()
  return r.read().text
 }
 const parts:string[]=[]
 if(r.peek()==='-'||r.peek()==='+')parts.push(r.read().text)
 const first=r.read().text
 parts.push(first)
 // Handle decimal/float literals (e.g. 0.00, -12.5) and schema-qualified defaults (e.g. public.gen_id())
 if(r.peek()==='.'){
  const next=r.peekAt(1)
  if(next&&(/^\d+$/.test(next)||/^(?:["`\[]|[\p{L}_])/u.test(next))){
   parts.push(r.read().text)
   parts.push(r.read().text)
  }
 }
 // Handle function calls like NOW(), CURRENT_TIMESTAMP(), COALESCE(a, 0)
 if(r.peek()==='(')parts.push('('+sliceOf(r.group())+')')
 // Handle Postgres type casts like 'active'::text, 'a'::character varying(50), '{}'::text[]
 const multiWordCastNext=new Set(['VARYING','PRECISION','WITH','WITHOUT','TIME','ZONE','INT','INTEGER'])
 while(r.peek()==='::'){
  parts.push(r.read().text)
  if(r.peek()&&!stopWords.has(r.peek()!)){
   parts.push(r.read().text)
   while(r.peek()&&multiWordCastNext.has(r.peek()!)&&!stopWords.has(r.peek()!)){
    parts.push(' '+r.read().text)
   }
   if(r.peek()==='(')parts.push('('+sliceOf(r.group())+')')
   while(r.peek()==='[]'||(r.peek()==='['&&r.peekAt(1)===']')){
    parts.push(r.peek()==='[]'?r.read().text:r.read().text+r.read().text)
   }
  }
 }
 return parts.join('')
}

/** Static-only SQL DDL parser. Never executes SQL against any engine. */
export function parseDDL(sql:string,existing:{name:string}[],uid:UID,tr:T){
 if(sql.length>120000)throw Error('120 KB')
 type ColumnSpan={type?:[number,number],nullable?:[number,number],def?:[number,number],defaultStart?:number,check?:[number,number],end:number}
 const spans=new Map<string,ColumnSpan>()
 const statements:{line:number,col:number,start:number,end:number,raw:string,tokens:Tok[]}[]=[]
 const sqliteCommentHints:{table:string,column?:string,text:string}[]=[]
 let line=1,col=1,tokens:Tok[]=[],stmtStart=-1,stmtLine=1,stmtCol=1
 const lexer=/\s+|--[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[(?:[^\]]|\]\])*\]|'(?:[^']|'')*'|[\p{L}\p{M}\d_$]+|>=|<=|<>|!=|::|\|\||[^'"`\[\]]/guy
 while(lexer.lastIndex<sql.length){
  const start=lexer.lastIndex
  // Detect unclosed block comment before regex falls through to '/'
  if(sql[start]==='/'&&sql[start+1]==='*'&&sql.indexOf('*/',start+2)<0){
   throw Error('L'+line+':'+col+' · '+tr('Unclosed block comment','Commento di blocco non chiuso','块注释未闭合'))
  }
  // Dollar-quoted PostgreSQL bodies are opaque. Preserve semicolons,
  // comments and nested statement text without treating them as tables.
  const tag=sql[start]==='$'?/^\$(?:[a-z_]\w*)?\$/i.exec(sql.slice(start))?.[0]:undefined
  let text:string|undefined
  if(tag){
   const close=sql.indexOf(tag,start+tag.length)
   if(close<0)throw Error('L'+line+':'+col+' · '+tag)
   lexer.lastIndex=close+tag.length
   text=sql.slice(start,lexer.lastIndex)
  }else text=lexer.exec(sql)?.[0]
  if(!text)throw Error('L'+line+':'+col+' · '+tr('Unclosed quote or identifier','Virgolette o identificatore non chiuso','引号或标识符未闭合'))
  const end=lexer.lastIndex
  const tokLine=line,tokCol=col
  const lines=text.split('\n')
  if(lines.length>1){line+=lines.length-1;col=lines[lines.length-1].length+1}
  else col+=text.length

  const batch=/^(?:GO|\/)$/i.test(text)&&/^[ \t]*$/.test(sql.slice(start-tokCol+1,start))&&/^[ \t]*(?:--[^\n]*)?(?:\r?\n|$)/.test(sql.slice(end))
  if(text===';'||batch){
   if(tokens.length){
    statements.push({line:stmtLine,col:stmtCol,start:stmtStart,end:start,raw:sql.slice(stmtStart,start).trim(),tokens})
    tokens=[];stmtStart=-1
   }
  }else if(text.startsWith('--')){
   const tblHint=/^--\s*Table\s+([^:\r\n]+?):\s*(.+)$/i.exec(text.trim())
   if(tblHint){
    sqliteCommentHints.push({table:tblHint[1].trim(),text:tblHint[2].trim()})
   }else{
    const colHint=/^--\s*Column\s+([^.\r\n]+?)\.([^:\r\n]+?):\s*(.+)$/i.exec(text.trim())
    if(colHint)sqliteCommentHints.push({table:colHint[1].trim(),column:colHint[2].trim(),text:colHint[3].trim()})
   }
  }else if(!/^\s|^\/\*/.test(text)){
   if(!tokens.length){stmtStart=start;stmtLine=tokLine;stmtCol=tokCol}
   tokens.push({text,line:tokLine,col:tokCol,start,end})
  }
 }
 if(tokens.length){
  statements.push({line:stmtLine,col:stmtCol,start:stmtStart,end:sql.length,raw:sql.slice(stmtStart).trim(),tokens})
 }

 const sliceOf=(toks:Tok[])=>toks.length?sql.slice(toks[0].start,toks[toks.length-1].end).trim():''
 const tables:Table[]=[],warnings:string[]=[],unsupported:UnsupportedStatement[]=[],directives:string[]=[]
 const pass2Alters:{stmt:typeof statements[number],tableName:string,tokens:Tok[]}[]=[]
 const pass2Indexes:{stmt:typeof statements[number],unique:boolean,tokens:Tok[]}[]=[]
 const pass2InlineIndexes:(()=>void)[]=[]
 const laterPkUq:(()=>void)[]=[]
 const laterFk:(()=>void)[]=[]
 const pass2Comments:(()=>void)[]=[]

 const table=(n:string)=>{const t=tables.find(t=>same(t.name,n));if(!t)throw Error(n);return t}
 const columns=(t:Table,names:string[])=>names.map(n=>{const a=t.attrs.find(a=>same(a.name,n));if(!a)throw Error(n);return a})
 const addUnsupported=(s:{line:number,col:number,raw:string},reason:string)=>{
  unsupported.push({line:s.line,col:s.col,sql:s.raw,reason})
  warnings.push('L'+s.line+':'+s.col+' · '+s.raw)
 }

 const primaries=new WeakSet<Table>()
 const constraint=(t:Table,c:ReturnType<typeof cursor>,field?:Field)=>{
  const name=c.eat('CONSTRAINT')?c.id():''
  if(c.eat('CHECK')){
   const open=c.cur()
   const tokens=c.group()
   const expr=sliceOf(tokens)
   if(field&&field._check===undefined){
    if(name)field._checkName=name
    const span=spans.get(field.id)
    // Keep the first field check editable in place. Subsequent checks remain distinct.
    if(span&&open)span.check=[open.end,tokens.at(-1)?.end??open.end]
    field._check=expr
   }
   else t._checks.push(name?{name,expr}:expr)
   warnings.push('CHECK · '+expr);return
  }
  if(c.eat('PRIMARY')){
   c.need('KEY')
   if(primaries.has(t))throw Error('Multiple PRIMARY KEY · '+t.name)
   primaries.add(t)
   if(field){
    field.pk=true;field._nn=true
    if(c.eat('AUTOINCREMENT')||c.eat('AUTO_INCREMENT'))field._auto=true
    else if(c.peek()==='ASC'||c.peek()==='DESC')c.read()
   }else{
    const keys=c.list()
    laterPkUq.push(()=>{
     const attrs=columns(t,keys)
     attrs.forEach((a,i)=>{a.pk=true;a._nn=true;if(attrs.length>1)a._pkOrder=i})
    })
   }
   return
  }
  if(c.eat('UNIQUE')){
   if(field)field._uniq=true
   else{
    c.eat('KEY')||c.eat('INDEX')
    if(c.peek()!=='(')c.id()
    const names=c.list()
    laterPkUq.push(()=>t._uniqueGroups.push(columns(t,names).map(a=>a.name)))
   }
   return
  }
  if(!field){c.need('FOREIGN');c.need('KEY')}
  const from=field?[field.name]:c.list()
  c.need('REFERENCES')
  const scope=c.qualifiedParts()
  const target=scope.pop()!
  const refs=c.peek()==='('?c.list():null
  const group=uid('fk')
  if(refs&&from.length!==refs.length)throw Error('FK')
  const rules:Partial<Reference>={}
  while(true){
   if(c.eat('ON')){
    const op=c.read().text.toUpperCase()
    if(op!=='DELETE'&&op!=='UPDATE')throw Error(op)
    let action=c.read().text.toUpperCase()
    if(action==='SET'||action==='NO')action+=' '+c.read().text.toUpperCase()
    if(!actions.includes(action))throw Error(action)
    rules[op==='DELETE'?'onDelete':'onUpdate']=action
   }else if(c.eat('MATCH')){
    const m=c.read().text.toUpperCase()
    if(m==='FULL'||m==='SIMPLE')rules.match=m as FkMatch
    else if(m==='PARTIAL')rules.match='SIMPLE'
    else throw Error('MATCH '+m)
   }else if(c.eat('DEFERRABLE')){
    rules.deferrable=true
    if(c.eat('INITIALLY')){
     if(c.eat('DEFERRED'))rules.initiallyDeferred=true
     else if(c.eat('IMMEDIATE'))rules.initiallyDeferred=false
     else throw Error('INITIALLY')
    }
   }else if(c.peek()==='NOT'&&c.peekAt(1)==='DEFERRABLE'){
    c.read();c.read()
    rules.deferrable=false
    if(c.eat('INITIALLY')){
     if(c.eat('DEFERRED'))rules.initiallyDeferred=true
     else if(c.eat('IMMEDIATE'))rules.initiallyDeferred=false
     else throw Error('INITIALLY')
    }
   }else if(c.eat('INITIALLY')){
    if(c.eat('DEFERRED'))rules.initiallyDeferred=true
    else if(c.eat('IMMEDIATE'))rules.initiallyDeferred=false
    else throw Error('INITIALLY')
   }else if(c.peek()==='NOT'&&c.peekAt(1)==='VALID'){
    c.read();c.read()
    rules.notValid=true
   }else break
  }
  laterFk.push(()=>{
   const dest=table(target)
   if(scope.length&&JSON.stringify(scope)!==JSON.stringify(dest._namespace))throw Error('FK · '+[...scope,target].join('.'))
   const targetCols=refs?columns(dest,refs):primaryFields(dest.attrs)
   const sources=columns(t,from)
   if(!targetCols.length||sources.length!==targetCols.length)throw Error('FK · '+t.name)
   if(new Set(sources).size!==sources.length)throw Error('FK · '+t.name)
   if(sources.some(a=>a.fk)){
    // Overlapping composite or multi-FK column -> store cleanly as table-level TableForeignKey!
    const fkEntry:TableForeignKey={
     id:group,
     ...(name?{name}:{}),
     columns:sources.map(a=>a.name),
     columnIds:sources.map(a=>a.id),
     refTable:dest.name,
     refTableId:dest.id,
     refColumns:targetCols.map(c=>c.name),
     refColumnIds:targetCols.map(c=>c.id),
     ...(rules.onDelete?{onDelete:rules.onDelete}:{}),
     ...(rules.onUpdate?{onUpdate:rules.onUpdate}:{}),
     ...(rules.deferrable!==undefined?{deferrable:rules.deferrable}:{}),
     ...(rules.initiallyDeferred!==undefined?{initiallyDeferred:rules.initiallyDeferred}:{}),
     ...(rules.match?{match:rules.match}:{}),
     ...(rules.notValid?{notValid:rules.notValid}:{})
    }
    ;(t.foreignKeys??=[]).push(fkEntry)
   }else{
    sources.forEach((a,i)=>{
     a.fk=true
     a._fk={id:group,name,group,order:i,table:dest.name,column:targetCols[i].name,tableId:dest.id,columnId:targetCols[i].id,...rules}
    })
   }
  })
 }

 const parseExtendedProperty=(c:ReturnType<typeof cursor>)=>{
  const proc=c.qualifiedId()
  if(!same(proc,'sp_addextendedproperty'))return false
  const args=splitTokens(c.rest())
  const params:Record<string,string>={}
  const positional=['name','value','level0type','level0name','level1type','level1name','level2type','level2name']
  args.forEach((argToks,idx)=>{
   const ac=cursor(argToks)
   let key=''
   if(ac.eat('@')){
    key=ac.read().text.toLowerCase()
    ac.need('=')
   }else{
    key=positional[idx]||''
   }
   if(!key)return
   const val=ac.str()
   ac.end()
   params[key]=val
  })
  const l1Type=(params.level1type||'').toUpperCase()
  const l1Name=params.level1name||''
  const l2Type=(params.level2type||'').toUpperCase()
  const l2Name=params.level2name||''
  const val=params.value??''
  if(l1Type==='TABLE'&&l1Name&&val){
   if(l2Type==='COLUMN'&&l2Name){
    pass2Comments.push(()=>{
     const t=tables.find(x=>same(x.name,l1Name))
     const a=t?.attrs.find(x=>same(x.name,l2Name))
     if(a)a._comment=val
    })
    return true
   }
   if(!l2Type){
    pass2Comments.push(()=>{
     const t=tables.find(x=>same(x.name,l1Name))
     if(t)t._comment=val
    })
    return true
   }
  }
  return false
 }

 // Pass 1: parse CREATE TABLE, directives, and queue ALTER / INDEX / COMMENT statements
 for(const s of statements){
  const c=cursor(s.tokens)
  try{
   if(c.eat('PRAGMA')){
    directives.push(s.raw)
    continue
   }
   if(c.eat('EXEC')||c.eat('EXECUTE')){
    if(!parseExtendedProperty(c))addUnsupported(s,'EXEC')
    continue
   }
   if(c.eat('COMMENT')){
    if(c.eat('ON')){
     if(c.eat('DOMAIN')){
      directives.push(s.raw)
      continue
     }
     if(c.eat('TABLE')){
      const tblName=c.qualifiedId()
      c.need('IS')
      const text=c.str()
      c.end()
      pass2Comments.push(()=>{
       const t=tables.find(x=>same(x.name,tblName))
       if(t)t._comment=text
      })
      continue
     }
     if(c.eat('COLUMN')){
      const parts=c.qualifiedParts()
      if(parts.length<2)throw Error('COMMENT ON COLUMN')
      const colName=parts[parts.length-1]
      const tblName=parts[parts.length-2]
      c.need('IS')
      const text=c.str()
      c.end()
      pass2Comments.push(()=>{
       const t=tables.find(x=>same(x.name,tblName))
       const a=t?.attrs.find(x=>same(x.name,colName))
       if(a)a._comment=text
      })
      continue
     }
    }
    addUnsupported(s,'COMMENT')
    continue
   }
   if(c.eat('ALTER')){
    c.need('TABLE')
    if(c.eat('IF'))c.need('EXISTS')
    c.eat('ONLY')
    const n=c.qualifiedId()
    if(!c.eat('ADD')){addUnsupported(s,'ALTER TABLE');continue}
    const nextKw=c.peek()
    if(!['CONSTRAINT','FOREIGN','PRIMARY','UNIQUE','CHECK'].includes(nextKw||'')){
     addUnsupported(s,'ALTER TABLE ADD')
     continue
    }
    pass2Alters.push({stmt:s,tableName:n,tokens:c.rest()})
    continue
   }
   if(!c.eat('CREATE')){
    addUnsupported(s,s.tokens[0]?.text.toUpperCase()||'STATEMENT')
    continue
   }
   if(c.eat('DOMAIN')){
    directives.push(s.raw)
    continue
   }
   const unique=c.eat('UNIQUE')
   if(c.eat('INDEX')){
    pass2Indexes.push({stmt:s,unique,tokens:c.rest()})
    continue
   }
   if(c.peek()==='TEMPORARY'||c.peek()==='TEMP'||c.peek()==='UNLOGGED')c.read()
   if(!c.eat('TABLE')){
    addUnsupported(s,'CREATE '+(c.peek()||''))
    continue
   }
   if(c.eat('IF')){c.need('NOT');c.need('EXISTS')}
   const scope=c.qualifiedParts()
   const name=scope.pop()!
   if([...existing,...tables].some(t=>same(t.name,name)))throw Error(tr('Name in use','Nome in uso','重名')+' · '+name)
   const t:Table={id:uid('t'),name,...(scope.length?{_namespace:scope}:{}),attrs:[],_checks:[],_uniqueGroups:[],_indexes:[]}
   for(const row of splitTokens(c.group())){
    const r=cursor(row)
    const head=r.peek()
    if(['CONSTRAINT','FOREIGN','PRIMARY','UNIQUE','CHECK'].includes(head||'')){
     constraint(t,r);r.end();continue
    }
    if(head==='INDEX'||head==='KEY'){
     r.read()
     const idxName=r.peek()==='('?'idx_'+t.name.toLowerCase()+'_'+(t._indexes.length+1):r.id()
     let method:IndexMethod|undefined
     if(r.eat('USING')){
      const m=r.read().text.toUpperCase()
      if(m==='BTREE'||m==='HASH'||m==='GIN'||m==='GIST')method=m
     }
     const colSpecs=r.orderedList()
     if(r.eat('USING')){
      const m=r.read().text.toUpperCase()
      if(m==='BTREE'||m==='HASH'||m==='GIN'||m==='GIST')method=m
     }
     r.end()
     pass2InlineIndexes.push(()=>{
      const cols=columns(t,colSpecs.map(x=>x.name)).map(a=>a.name)
      const hasDirs=colSpecs.some(x=>!!x.dir)
      t._indexes.push({
       name:idxName,columns:cols,unique:false,
       ...(hasDirs?{directions:colSpecs.map(x=>x.dir||'ASC')}:{}),
       ...(method?{method}:{})
      })
     })
     warnings.push('INDEX · '+idxName)
     continue
    }
    const col=r.id()
    if(t.attrs.some(a=>same(a.name,col)))throw Error(col)
    let type=''
    let inlineGenerated:GeneratedDef|undefined
    // SQL Server computed column syntax: [col] AS (expr) [PERSISTED]
    if(r.peek()==='AS'&&r.peekAt(1)==='('){
     r.read()
     const expr=sliceOf(r.group())
     const stored=r.eat('PERSISTED')
     inlineGenerated={expr,stored}
    }else{
     type=r.id().toUpperCase()
     if(r.peek()==='PRECISION'||r.peek()==='VARYING')type+=' '+r.read().text.toUpperCase()
     if(r.peek()==='('){
      const args=r.group().map(tk=>tk.text).join('')
      type+='('+args+')'
     }
     if((r.peek()==='WITH'||r.peek()==='WITHOUT')&&r.peekAt(1)==='TIME'&&r.peekAt(2)==='ZONE'){
      type+=' '+[r.read().text,r.read().text,r.read().text].join(' ').toUpperCase()
     }
     if(r.eat('UNSIGNED'))type+=' UNSIGNED'
     while(r.eat('[]'))type+='[]'
     if(!SAFE_TYPE_RE.test(type))throw Error(type)
    }
    const a:Field={id:uid('a'),name:col,pk:false,fk:false,_uniq:false,_nn:false,_type:type,...(inlineGenerated?{_generated:inlineGenerated}:{})}
    const span:ColumnSpan={end:row[row.length-1].end}
    const lastEnd=()=>row[row.length-r.rest().length-1].end
    if(type)span.type=[row[1].start,lastEnd()]
    spans.set(a.id,span)
    while(r.peek()){
     const start=r.cur()!.start
     if(r.eat('NOT')){r.need('NULL');a._nn=true;span.nullable=[start,lastEnd()]}
     else if(r.eat('NULL')){a._nn=false;span.nullable=[start,lastEnd()]}
     else if(r.eat('AUTO_INCREMENT')||r.eat('AUTOINCREMENT')){a._auto=true}
     else if(r.eat('IDENTITY')){
      a._auto=true
      if(r.peek()==='(')r.group()
     }else if(r.eat('GENERATED')){
      if(r.eat('BY')){
       r.need('DEFAULT');r.need('AS');r.need('IDENTITY')
       if(r.peek()==='(')r.group()
       a._auto=true
      }else{
       r.need('ALWAYS');r.need('AS')
       if(r.eat('IDENTITY')){
        if(r.peek()==='(')r.group()
        a._auto=true
       }else if(r.peek()==='('){
        const expr=sliceOf(r.group())
        let stored=true
        if(r.eat('STORED'))stored=true
        else if(r.eat('VIRTUAL'))stored=false
        a._generated={expr,stored}
       }else throw Error('GENERATED')
      }
     }else if(r.peek()==='AS'&&r.peekAt(1)==='('){
      r.read()
      const expr=sliceOf(r.group())
      let stored=false
      if(r.eat('STORED')||r.eat('PERSISTED'))stored=true
      else if(r.eat('VIRTUAL'))stored=false
      a._generated={expr,stored}
     }else if(r.eat('DEFAULT')){
      span.defaultStart=start
      const valueStart=r.cur()?.start
      a._default=readDefaultExpr(r,sliceOf)
      if(valueStart!==undefined)span.def=[valueStart,lastEnd()]
      warnings.push('DEFAULT · '+col)
     }else if(r.eat('COMMENT')){
      a._comment=r.str()
     }else if(r.eat('CHARACTER')){
      r.need('SET');a._charset=r.id()
      warnings.push('CHARACTER SET · '+col+' · '+a._charset)
     }else if(r.eat('ON')){
      r.need('UPDATE');readDefaultExpr(r,sliceOf)
      warnings.push('ON UPDATE · '+col)
     }else if(r.eat('COLLATE')){
      a._collate=r.id()
      warnings.push('COLLATE · '+col+' · '+a._collate)
     }else constraint(t,r,a)
    }
    t.attrs.push(a)
   }
   // Parse recognized trailing table options cleanly (MySQL/MariaDB ENGINE, CHARSET, COLLATE, COMMENT; SQLite WITHOUT ROWID/STRICT)
   while(c.peek()){
    c.eat(',')
    if(c.eat('COMMENT')){
     c.eat('=')
     t._comment=c.str()
     continue
    }
    if(c.eat('ENGINE')){
     c.eat('=')
     ;(t._options??={}).engine=unquote(c.read().text)
     continue
    }
    if(c.peek()==='DEFAULT'&&(c.peekAt(1)==='CHARSET'||c.peekAt(1)==='CHARACTER'||c.peekAt(1)==='COLLATE')){
     c.read()
    }
    if(c.eat('CHARSET')){
     c.eat('=')
     ;(t._options??={}).charset=unquote(c.read().text)
     continue
    }
    if(c.peek()==='CHARACTER'&&c.peekAt(1)==='SET'){
     c.read();c.read();c.eat('=')
     ;(t._options??={}).charset=unquote(c.read().text)
     continue
    }
    if(c.eat('COLLATE')){
     c.eat('=')
     ;(t._options??={}).collate=unquote(c.read().text)
     continue
    }
    if(c.peek()==='AUTO_INCREMENT'||c.peek()==='ROW_FORMAT'){
     const key=c.peek()
     const value=c.peekAt(c.peekAt(1)==='='?2:1)||''
     if(!(key==='AUTO_INCREMENT'?/^[0-9]+$/:/^[A-Z_]+$/).test(value))break
     c.read();c.eat('=')
     const opts=t._options??={}
     if(key==='AUTO_INCREMENT')opts.autoIncrement=c.read().text
     else opts.rowFormat=c.read().text
     continue
    }
    if(c.peek()==='WITHOUT'&&c.peekAt(1)==='ROWID'){
     c.read();c.read()
     ;(t._options??={}).withoutRowid=true
     directives.push('WITHOUT ROWID')
     continue
    }
    if(c.eat('STRICT')){
     ;(t._options??={}).strict=true
     directives.push('STRICT')
     continue
    }
    break
   }
   if(c.peek()){
    const trailing=c.rest()
    const first=trailing[0]
    addUnsupported({line:first.line,col:first.col,raw:sql.slice(first.start,s.end).trim()},'TABLE OPTIONS')
   }
   tables.push(t)
  }catch(e){
   const msg=(e as Error).message
   throw Error(/^L\d+/.test(msg)?msg:'L'+s.line+':'+s.col+' · '+msg)
  }
 }

 // Pass 2a: deferred ALTER TABLE ... ADD CONSTRAINT
 for(const item of pass2Alters){
  const c=cursor(item.tokens)
  try{
   constraint(table(item.tableName),c)
   c.end()
  }catch(e){
   const msg=(e as Error).message
   throw Error(/^L\d+/.test(msg)?msg:'L'+item.stmt.line+':'+item.stmt.col+' · '+msg)
  }
 }

 // Pass 2b: resolve PK & UNIQUE constraints before indexes and FKs
 for(const fn of laterPkUq)fn()
 for(const fn of pass2InlineIndexes)fn()

 // Pass 2c: deferred CREATE [UNIQUE] INDEX (with ASC/DESC, USING method, INCLUDE, WHERE)
 for(const item of pass2Indexes){
  const c=cursor(item.tokens)
  try{
   c.eat('CONCURRENTLY')
   if(c.eat('IF')){c.need('NOT');c.need('EXISTS')}
   const name=c.qualifiedId()
   c.need('ON')
   c.eat('ONLY')
   const t=table(c.qualifiedId())
   let method:IndexMethod|undefined
   const readMethod=()=>{
    if(!c.eat('USING'))return false
    const m=c.read().text.toUpperCase()
    if(m==='BTREE'||m==='HASH'||m==='GIN'||m==='GIST'){method=m;return true}
    throw Error('USING '+m)
   }
   readMethod()
   const colSpecs=c.orderedList()
   const cols=columns(t,colSpecs.map(x=>x.name)).map(a=>a.name)
   const hasDirs=colSpecs.some(x=>!!x.dir)
   let include:string[]|undefined
   let where:string|undefined
   while(c.peek()){
    if(readMethod())continue
    if(c.eat('INCLUDE')){
     include=columns(t,c.list()).map(a=>a.name)
     continue
    }
    if(c.eat('WHERE')){
     const wToks=c.rest()
     if(!wToks.length)throw Error('WHERE')
     where=sliceOf(wToks)
     if(!safeSqlExpr(where))throw Error('WHERE')
     while(c.peek())c.read()
     break
    }
    break
   }
   if(c.peek()){
    addUnsupported(item.stmt,'INDEX CLAUSE')
   }
   // Keep CREATE UNIQUE INDEX solely in t._indexes (do NOT duplicate into t._uniqueGroups!)
   t._indexes.push({
    name,
    columns:cols,
    unique:item.unique,
    ...(hasDirs?{directions:colSpecs.map(x=>x.dir||'ASC')}:{}),
    ...(method?{method}:{}),
    ...(include?.length?{include}:{}),
    ...(where?{where}:{})
   })
   warnings.push('INDEX · '+name)
  }catch(e){
   const msg=(e as Error).message
   throw Error(/^L\d+/.test(msg)?msg:'L'+item.stmt.line+':'+item.stmt.col+' · '+msg)
  }
 }

 // Pass 2d: resolve FKs (now all PKs, UNIQUEs, and UNIQUE indexes exist!)
 for(const fn of laterFk)fn()

 // Pass 2e: apply COMMENT ON / sp_addextendedproperty / SQLite comment hints
 for(const fn of pass2Comments)fn()
 for(const hint of sqliteCommentHints){
  const t=tables.find(x=>same(x.name,hint.table))
  if(!t)continue
  if(hint.column){
   const a=t.attrs.find(x=>same(x.name,hint.column!))
   if(a&&!a._comment)a._comment=hint.text
  }else if(!t._comment){
   t._comment=hint.text
  }
 }

 if(!tables.length)throw Error('CREATE TABLE')
 const errors=checkReferences(tables,tr)
 if(errors.length)throw Error(errors.join('\n'))
 for(const t of tables)t._columnOrder=true
 if(tables.length)tables[0]._ddl=sql
 return {tables,warnings,unsupported,directives,spans}
}
