import {h,ref,render,defineComponent} from 'vue'
import {showDialog,closeDialog} from './dialog-motion'
import {actions,checkReferences,type Reference} from './tr-reference'

type Field={id:string,name:string,pk:boolean,fk:boolean,_type:string,_nn:boolean,_uniq:boolean,_fk?:Reference,_default?:string,_check?:string,_auto?:boolean,_comment?:string}
type Table={id:string,name:string,attrs:Field[],_uniqueGroups:string[][],_indexes:{name:string,columns:string[],unique:boolean}[],_checks:string[],_ddl?:string}
export type UnsupportedStatement={line:number,col:number,sql:string,reason:string}
type T=(en:string,it:string,zh:string)=>string
type UID=(kind:string)=>string
type Tok={text:string,line:number,col:number,start:number,end:number}

const unquote=(s:string)=>{
 if(/^["`]/.test(s))return s.slice(1,-1).replaceAll(s[0]+s[0],s[0])
 if(s.startsWith('[')&&s.endsWith(']'))return s.slice(1,-1).replaceAll(']]',']')
 return s
}
const unquoteLiteral=(s:string)=>s.startsWith("'")&&s.endsWith("'")?s.slice(1,-1).replaceAll("''","'"):s
const same=(a:string,b:string)=>a.toUpperCase()===b.toUpperCase()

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
 const group=()=>{
  need('(')
  const start=i
  let depth=1
  while(depth){const token=read();if(token.text==='(')depth++;if(token.text===')')depth--}
  return tokens.slice(start,i-1)
 }
 const list=()=>splitTokens(group()).map(a=>{
  // Allow optional ASC/DESC in PK/UNIQUE/INDEX column lists
  const cols=a.length===2&&['ASC','DESC'].includes(a[1].text.toUpperCase())?[a[0]]:a
  if(cols.length!==1)throw Error('L'+a[0].line+':'+a[0].col+' · '+a.map(t=>t.text).join(' '))
  return unquote(cols[0].text)
 })
 const end=()=>{if(peek()){const tk=read();throw Error('L'+tk.line+':'+tk.col+' · '+tk.text)}}
 const rest=()=>tokens.slice(i)
 return {cur,peek,peekAt,read,eat,need,id,qualifiedId,group,list,end,rest}
}

function readDefaultExpr(r:ReturnType<typeof cursor>){
 const stopWords=new Set(['NOT','NULL','PRIMARY','UNIQUE','CHECK','REFERENCES','CONSTRAINT','COMMENT','AUTO_INCREMENT','AUTOINCREMENT','IDENTITY','GENERATED','COLLATE','ON'])
 if(r.peek()==='(')return '('+r.group().map(t=>t.text).join(' ')+')'
 const parts:string[]=[]
 if(r.peek()==='-'||r.peek()==='+')parts.push(r.read().text)
 const first=r.read().text
 parts.push(first)
 // Handle function calls like NOW(), CURRENT_TIMESTAMP(), COALESCE(a, 0)
 if(r.peek()==='(')parts.push('('+r.group().map(t=>t.text).join(' ')+')')
 // Handle Postgres type casts like 'active'::text
 while(r.peek()==='::'){
  parts.push(r.read().text)
  if(r.peek()&&!stopWords.has(r.peek()!))parts.push(r.read().text)
 }
 return parts.join('')
}

/** Static-only SQL DDL parser. Never executes SQL against any engine. */
export function parseDDL(sql:string,existing:{name:string}[],uid:UID,tr:T){
 if(sql.length>120000)throw Error('120 KB')
 const statements:{line:number,col:number,start:number,end:number,raw:string,tokens:Tok[]}[]=[]
 let line=1,col=1,tokens:Tok[]=[],stmtStart=-1,stmtLine=1,stmtCol=1
 const lexer=/\s+|--[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[(?:[^\]]|\]\])*\]|'(?:[^']|'')*'|[\p{L}\p{M}\d_$]+|>=|<=|<>|!=|::|\|\||[^'"`\[\]]/guy
 while(lexer.lastIndex<sql.length){
  const start=lexer.lastIndex
  // Detect unclosed block comment before regex falls through to '/'
  if(sql[start]==='/'&&sql[start+1]==='*'&&sql.indexOf('*/',start+2)<0){
   throw Error('L'+line+':'+col+' · '+tr('Unclosed block comment','Commento di blocco non chiuso','块注释未闭合'))
  }
  const match=lexer.exec(sql)
  const text=match?.[0]
  if(!text)throw Error('L'+line+':'+col+' · '+tr('Unclosed quote or identifier','Virgolette o identificatore non chiuso','引号或标识符未闭合'))
  const end=lexer.lastIndex
  const tokLine=line,tokCol=col
  const lines=text.split('\n')
  if(lines.length>1){line+=lines.length-1;col=lines[lines.length-1].length+1}
  else col+=text.length

  if(text===';'){
   if(tokens.length){
    statements.push({line:stmtLine,col:stmtCol,start:stmtStart,end:start,raw:sql.slice(stmtStart,start).trim(),tokens})
    tokens=[];stmtStart=-1
   }
  }else if(!/^\s|^--|^\/\*/.test(text)){
   if(!tokens.length){stmtStart=start;stmtLine=tokLine;stmtCol=tokCol}
   tokens.push({text,line:tokLine,col:tokCol,start,end})
  }
 }
 if(tokens.length){
  statements.push({line:stmtLine,col:stmtCol,start:stmtStart,end:sql.length,raw:sql.slice(stmtStart).trim(),tokens})
 }

 const tables:Table[]=[],warnings:string[]=[],unsupported:UnsupportedStatement[]=[],later:(()=>void)[]=[]
 const table=(n:string)=>{const t=tables.find(t=>same(t.name,n));if(!t)throw Error(n);return t}
 const columns=(t:Table,names:string[])=>names.map(n=>{const a=t.attrs.find(a=>same(a.name,n));if(!a)throw Error(n);return a})
 const addUnsupported=(s:{line:number,col:number,raw:string},reason:string)=>{
  unsupported.push({line:s.line,col:s.col,sql:s.raw,reason})
  warnings.push('L'+s.line+':'+s.col+' · '+s.raw)
 }

 const constraint=(t:Table,c:ReturnType<typeof cursor>,field?:Field)=>{
  const name=c.eat('CONSTRAINT')?c.id():''
  if(c.eat('CHECK')){
   const expr=c.group().map(tk=>tk.text).join(' ')
   if(field)field._check=expr
   else t._checks.push(expr)
   warnings.push('CHECK · '+expr);return
  }
  if(c.eat('PRIMARY')){
   c.need('KEY')
   if(field){
    field.pk=true;field._nn=true
    if(c.eat('AUTOINCREMENT')||c.eat('AUTO_INCREMENT'))field._auto=true
    else if(c.peek()==='ASC'||c.peek()==='DESC')c.read()
   }else{
    const keys=c.list()
    later.push(()=>{
     const attrs=columns(t,keys)
     attrs.forEach(a=>{a.pk=true;a._nn=true})
     t.attrs=[...attrs,...t.attrs.filter(a=>!attrs.includes(a))]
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
    later.push(()=>t._uniqueGroups.push(columns(t,names).map(a=>a.name)))
   }
   return
  }
  if(!field){c.need('FOREIGN');c.need('KEY')}
  const from=field?[field.name]:c.list()
  c.need('REFERENCES')
  const target=c.qualifiedId()
  const refs=c.peek()==='('?c.list():null
  const group=uid('fk')
  if(refs&&from.length!==refs.length)throw Error('FK')
  const rules:Partial<Reference>={}
  while(c.eat('ON')){
   const op=c.read().text.toUpperCase()
   if(op!=='DELETE'&&op!=='UPDATE')throw Error(op)
   let action=c.read().text.toUpperCase()
   if(action==='SET'||action==='NO')action+=' '+c.read().text.toUpperCase()
   if(!actions.includes(action))throw Error(action)
   rules[op==='DELETE'?'onDelete':'onUpdate']=action
  }
  later.push(()=>{
   const dest=table(target)
   const targetCols=refs?columns(dest,refs):dest.attrs.filter(a=>a.pk)
   const sources=columns(t,from)
   if(!targetCols.length||sources.length!==targetCols.length)throw Error('FK · '+t.name)
   if(sources.some(a=>a.fk)||new Set(sources).size!==sources.length)throw Error('FK · '+t.name)
   sources.forEach((a,i)=>{
    a.fk=true
    a._fk={id:group,name,group,table:dest.name,column:targetCols[i].name,tableId:dest.id,columnId:targetCols[i].id,...rules}
   })
  })
 }

 for(const s of statements){
  const c=cursor(s.tokens)
  try{
   if(c.eat('COMMENT')){
    if(c.eat('ON')&&c.eat('COLUMN')){
     const tblName=c.id()
     c.need('.')
     const colName=c.id()
     c.need('IS')
     const text=unquoteLiteral(c.read().text)
     c.end()
     later.push(()=>{
      const t=tables.find(x=>same(x.name,tblName))
      const a=t?.attrs.find(x=>same(x.name,colName))
      if(a)a._comment=text
     })
     continue
    }
    addUnsupported(s,'COMMENT')
    continue
   }
   if(c.eat('ALTER')){
    c.need('TABLE')
    if(c.eat('IF'))c.need('EXISTS')
    const n=c.qualifiedId()
    if(!c.eat('ADD')){addUnsupported(s,'ALTER TABLE');continue}
    const nextKw=c.peek()
    if(!['CONSTRAINT','FOREIGN','PRIMARY','UNIQUE','CHECK'].includes(nextKw||'')){
     addUnsupported(s,'ALTER TABLE ADD')
     continue
    }
    constraint(table(n),c)
    c.end()
    continue
   }
   if(!c.eat('CREATE')){
    addUnsupported(s,s.tokens[0]?.text.toUpperCase()||'STATEMENT')
    continue
   }
   const unique=c.eat('UNIQUE')
   if(c.eat('INDEX')){
    if(c.eat('IF')){c.need('NOT');c.need('EXISTS')}
    const name=c.id()
    c.need('ON')
    const t=table(c.qualifiedId())
    const cols=columns(t,c.list()).map(a=>a.name)
    if(c.peek()){
     // Trailing WHERE/USING clauses preserved as warning while keeping index columns
     addUnsupported(s,'INDEX CLAUSE')
    }
    t._indexes.push({name,columns:cols,unique})
    if(unique)t._uniqueGroups.push(cols)
    warnings.push('INDEX · '+name)
    continue
   }
   if(!c.eat('TABLE')){
    addUnsupported(s,'CREATE '+(c.peek()||''))
    continue
   }
   if(c.eat('IF')){c.need('NOT');c.need('EXISTS')}
   const name=c.qualifiedId()
   if([...existing,...tables].some(t=>same(t.name,name)))throw Error(tr('Name in use','Nome in uso','重名')+' · '+name)
   const t:Table={id:uid('t'),name,attrs:[],_checks:[],_uniqueGroups:[],_indexes:[]}
   for(const row of splitTokens(c.group())){
    const r=cursor(row)
    const head=r.peek()
    if(['CONSTRAINT','FOREIGN','PRIMARY','UNIQUE','CHECK'].includes(head||'')){
     constraint(t,r);r.end();continue
    }
    if(head==='INDEX'||head==='KEY'){
     r.read()
     const idxName=r.peek()==='('?'idx_'+t.name.toLowerCase()+'_'+(t._indexes.length+1):r.id()
     const idxCols=r.list()
     r.end()
     later.push(()=>{
      const cols=columns(t,idxCols).map(a=>a.name)
      t._indexes.push({name:idxName,columns:cols,unique:false})
     })
     warnings.push('INDEX · '+idxName)
     continue
    }
    const col=r.id()
    if(t.attrs.some(a=>same(a.name,col)))throw Error(col)
    let type=r.id().toUpperCase()
    if(r.peek()==='PRECISION'||r.peek()==='VARYING')type+=' '+r.read().text.toUpperCase()
    if(r.peek()==='('){
     const args=r.group().map(tk=>tk.text).join('')
     type+='('+args+')'
    }
    if((r.peek()==='WITH'||r.peek()==='WITHOUT')&&r.peekAt(1)==='TIME'&&r.peekAt(2)==='ZONE'){
     r.read();r.read();r.read()
    }
    if(r.eat('UNSIGNED'))type+=' UNSIGNED'
    if(!/^[A-Z][A-Z0-9_ ]*(?:\(\s*(?:\d{1,5}(?:,\s*\d{1,5})?|MAX)\s*\))?(?:\s+UNSIGNED)?$/i.test(type))throw Error(type)
    const a:Field={id:uid('a'),name:col,pk:false,fk:false,_uniq:false,_nn:false,_type:type}
    while(r.peek()){
     if(r.eat('NOT')){r.need('NULL');a._nn=true}
     else if(r.eat('NULL'))a._nn=false
     else if(r.eat('AUTO_INCREMENT')||r.eat('AUTOINCREMENT')){a._auto=true}
     else if(r.eat('IDENTITY')){
      a._auto=true
      if(r.peek()==='(')r.group()
     }else if(r.eat('GENERATED')){
      if(r.eat('BY'))r.need('DEFAULT')
      else r.need('ALWAYS')
      r.need('AS')
      if(r.eat('IDENTITY'))a._auto=true
      else throw Error('GENERATED')
     }else if(r.eat('DEFAULT')){
      a._default=readDefaultExpr(r)
      warnings.push('DEFAULT · '+col)
     }else if(r.eat('COMMENT')){
      a._comment=unquoteLiteral(r.read().text)
     }else if(r.eat('COLLATE')){
      r.read()
     }else constraint(t,r,a)
    }
    t.attrs.push(a)
   }
   // Trailing table options (e.g. ENGINE=InnoDB, WITHOUT ROWID): preserve as warning instead of failing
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
 for(const fn of later)fn()
 if(!tables.length)throw Error('CREATE TABLE')
 const errors=checkReferences(tables,tr)
 if(errors.length)throw Error(errors.join('\n'))
 if(warnings.length||unsupported.length)tables[0]._ddl=sql
 return {tables,warnings,unsupported}
}

export function importDDL(current:()=>{name:string}[],uid:UID,tr:T,signal:AbortSignal,commit:(tables:Table[])=>boolean){
 const dialog=document.createElement('dialog')
 dialog.className='ws-dialog'
 const text=ref(''),status=ref(''),err=ref('')
 const parsedTables=ref<Table[]>([]),parsedWarnings=ref<string[]>([]),parsedUnsupported=ref<UnsupportedStatement[]>([])
 let pending:Table[]|undefined,revision=0
 const reset=(s:string)=>{
  revision++;text.value=s;status.value='';err.value='';pending=undefined
  parsedTables.value=[];parsedWarnings.value=[];parsedUnsupported.value=[]
 }
 const preview=()=>{
  try{
   const {tables,warnings,unsupported}=parseDDL(text.value,current(),uid,tr)
   pending=tables
   err.value=''
   parsedTables.value=tables
   parsedWarnings.value=warnings
   parsedUnsupported.value=unsupported
   status.value=[
    ...tables.map(t=>t.name+' ('+t.attrs.map(a=>a.name+' '+a._type+(a.pk?' PK':'')+(a._auto?' AI':'')+(a._default?' DEFAULT '+a._default:'')+(a._fk?' → '+a._fk.table+'.'+a._fk.column+(a._fk.onDelete?' ON DELETE '+a._fk.onDelete:''):'')).join(', ')+')'),
    ...(warnings.length?[tr('Review manually · preserved as source only where unsupported','Verificare · le clausole non supportate sono conservate solo come sorgente','请手动复核 · 未支持语句仅保留原文及行列号，不会执行'),...warnings]:[])
   ].join('\n')
  }catch(e){
   pending=undefined;parsedTables.value=[];parsedWarnings.value=[];parsedUnsupported.value=[]
   err.value=(e as Error).message
   status.value=err.value
  }
 }
 const app=defineComponent(()=>()=>h('div',{style:'display:grid;gap:12px;min-width:min(540px,88vw)'},[
  h('h2',tr('Import SQL DDL (Static Reverse Modeling)','Importa DDL SQL (Analisi statica)','导入 SQL DDL（静态逆向建模）')),
  h('p',{style:'margin:0;font-size:13px;opacity:.8'},tr(
   'Parsed statically only — SQL is never executed. Supports CREATE TABLE, ALTER TABLE ADD, CREATE INDEX, DEFAULT, CHECK, and quoted identifiers ("", ``, []).',
   'Analisi esclusivamente statica: l’SQL non viene mai eseguito. Supporta CREATE TABLE, ALTER TABLE ADD, CREATE INDEX, DEFAULT, CHECK e identificatori delimitati ("", ``, []).',
   '仅静态解析预览，绝不执行 SQL。支持 CREATE TABLE、ALTER TABLE ADD、CREATE INDEX、DEFAULT、CHECK 及引号标识符（""、``、[]）。'
  )),
  h('input',{type:'file',accept:'.sql,.txt',onChange:async(e:Event)=>{
   const file=(e.target as HTMLInputElement).files?.[0]
   if(!file)return
   reset('')
   const id=revision
   if(file.size>120000){err.value='120 KB';status.value='120 KB';return}
   try{const source=await file.text();if(id===revision)reset(source)}
   catch{if(id===revision){err.value=tr('Read failed','Lettura fallita','读取失败');status.value=err.value}}
  }}),
  h('textarea',{rows:8,placeholder:'CREATE TABLE "Users" (id INT PRIMARY KEY, email VARCHAR(255) UNIQUE);',value:text.value,onInput:(e:Event)=>reset((e.target as HTMLTextAreaElement).value)}),
  parsedUnsupported.value.length?h('div',{style:'border:1px solid color-mix(in srgb,var(--accent) 45%,transparent);border-radius:10px;padding:8px 10px;font-size:12px;display:grid;gap:4px'},[
   h('b',tr('Preserved unsupported statements','Istruzioni non supportate conservate','已保留未支持语句（附行列号）')),
   ...parsedUnsupported.value.map(u=>h('div',{style:'font-family:monospace;white-space:pre-wrap;overflow-wrap:anywhere'},`L${u.line}:${u.col} · ${u.sql}`))
  ]):null,
  h('div',{role:'status',style:'white-space:pre-wrap;overflow-wrap:anywhere;max-height:28vh;overflow:auto;font-size:13px;'+(err.value?'color:var(--danger)':'')},status.value),
  h('div',{class:'ws-row',style:'justify-content:flex-end'},[
   h('button',{class:'btn',onClick:()=>closeDialog(dialog)},tr('Cancel','Annulla','取消')),
   h('button',{class:'btn',onClick:preview},tr('Preview','Anteprima','预览')),
   h('button',{class:'btn btn--primary',disabled:!pending,onClick:()=>{
    if(!pending)return
    if(pending.some(t=>current().some(u=>same(u.name,t.name)))){preview();return}
    if(commit(pending)){pending=undefined;closeDialog(dialog)}
   }},tr('Add tables','Aggiungi tabelle','追加表'))
  ])
 ]))
 const destroy=()=>{revision++;signal.removeEventListener('abort',destroy);render(null,dialog);dialog.remove()}
 dialog.onclose=destroy;signal.addEventListener('abort',destroy,{once:true})
 document.body.append(dialog);render(h(app),dialog);showDialog(dialog)
}
