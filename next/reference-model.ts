export type Translate=(en:string,it:string,zh:string)=>string
export type IndexDirection='ASC'|'DESC'
export type IndexMethod='BTREE'|'HASH'|'GIN'|'GIST'
export type IndexDef={
 name:string
 columns:string[]
 directions?:IndexDirection[]
 unique?:boolean
 method?:IndexMethod
 where?:string
 include?:string[]
}
export type CheckDef={name?:string,expr:string}
export type TableCheck=string|CheckDef
export type GeneratedDef={expr:string,stored:boolean}
export type FkMatch='SIMPLE'|'FULL'
export type TableForeignKey={
 id:string
 name?:string
 columns:string[]
 columnIds?:string[]
 refTable:string
 refTableId?:string
 refColumns:string[]
 refColumnIds?:string[]
 onDelete?:string
 onUpdate?:string
 deferrable?:boolean
 initiallyDeferred?:boolean
 match?:FkMatch
 notValid?:boolean
}
export type Reference={
 table:string,column:string,group?:string,order?:number,tableId?:string,columnId?:string,id?:string,name?:string,
 onDelete?:string,onUpdate?:string,description?:string,
 deferrable?:boolean,initiallyDeferred?:boolean,match?:FkMatch,notValid?:boolean
}
// Stable sort keeps legacy column order for keys without an explicit rank.
export function primaryFields<T extends object>(attrs:readonly T[]):T[]{
 const rank=(a:T)=>Number((a as RefAttr)._pkOrder??Number.MAX_SAFE_INTEGER)
 return attrs.filter(a=>(a as RefAttr).pk).sort((a,b)=>rank(a)-rank(b))
}
export type RefAttr={
 id?:string,name:string,pk?:boolean,_pkOrder?:number,fk?:boolean,_fk?:Reference|null,_type?:string,_nn?:boolean,_uniq?:boolean,
 _fkGroup?:string,_default?:string,_check?:string,_auto?:boolean,_comment?:string,
 domainId?:string,_generated?:GeneratedDef
}
export type RefTable={
 id?:string,name:string,attrs:RefAttr[],_uniqueGroups?:string[][],
 _indexes?:(Omit<IndexDef,'name'>&{name?:string})[],
 _checks?:TableCheck[],_comment?:string,
 foreignKeys?:TableForeignKey[]
}
export type RefDiagnostic={level:'err'|'warn',code:string,table?:string,columns?:string[],message:string}
export const actions=['NO ACTION','CASCADE','RESTRICT','SET NULL','SET DEFAULT']
export const SAFE_TYPE_RE=/^[A-Z][A-Z0-9_]*(?:\s+[A-Z][A-Z0-9_]*)*(?:\(\s*(?:\d{1,5}(?:\s*,\s*\d{1,5})?|MAX)\s*\))?(?:\s+(?:UNSIGNED|ZEROFILL|WITH\s+TIME\s+ZONE|WITHOUT\s+TIME\s+ZONE))*(?:\[\])*$/i

export function safeSqlExpr(expr:string,opts?:{allowTopLevelComma?:boolean}):boolean{
 const trimmed=String(expr??'').trim()
 if(!trimmed||trimmed.includes('\0'))return false
 let depth=0,inSingle=false
 for(let i=0;i<trimmed.length;i++){
  const ch=trimmed[i],next=trimmed[i+1]
  if(inSingle){
   if(ch==='\\'){
    // Reject odd-backslash-before-quote to prevent MySQL backslash-escape breakout
    let slashes=1
    while(trimmed[i+slashes]==='\\')slashes++
    if(trimmed[i+slashes]==="'"&&slashes%2===1)return false
    i+=slashes-1
    continue
   }
   if(ch==="'"&&next==="'"){i++;continue}
   if(ch==="'")inSingle=false
   continue
  }
  if(ch==="'"){inSingle=true;continue}
  if(ch===';'||ch==='#')return false
  if(!opts?.allowTopLevelComma&&depth===0&&ch===',')return false
  if(ch==='-'&&next==='-')return false
  if(ch==='/'&&next==='*')return false
  if(ch==='*'&&next==='/')return false
  if(ch==='(')depth++
  else if(ch===')'){depth--;if(depth<0)return false}
 }
 return !inSingle&&depth===0
}

export function targetOf(tables:RefTable[],r?:Reference|null){
 const matches=tables.filter(t=>r?.tableId?t.id===r.tableId:t.name===r?.table)
 const t=matches.length===1?matches[0]:undefined
 const fields=t?.attrs.filter(a=>r?.columnId?a.id===r.columnId:a.name===r?.column)
 return {t,a:fields?.length===1?fields[0]:undefined}
}

export function resolveTableFk(tables:RefTable[],owner:RefTable,fk:TableForeignKey){
 const cols=fk.columns||[]
 const refCols=fk.refColumns||[]
 const sourceCols=cols.map((name,i)=>{
  const cid=fk.columnIds?.[i]
  const matches=owner.attrs.filter(a=>cid?a.id===cid:a.name===name)
  return matches.length===1?matches[0]:undefined
 })
 const tMatches=tables.filter(t=>fk.refTableId?t.id===fk.refTableId:t.name===fk.refTable)
 const target=tMatches.length===1?tMatches[0]:undefined
 const targetCols=refCols.map((name,i)=>{
  const cid=fk.refColumnIds?.[i]
  const matches=target?.attrs.filter(a=>cid?a.id===cid:a.name===name)
  return matches?.length===1?matches[0]:undefined
 })
 return {sourceCols,target,targetCols}
}

function normalizeSqlType(raw:string){
 const clean=raw.trim().toUpperCase().replace(/\s+/g,' ')
 const arrMatch=/((?:\[\])+)$/.exec(clean)
 const arrSuffix=arrMatch?arrMatch[1]:''
 const noArr=arrSuffix?clean.slice(0,-arrSuffix.length).trim():clean
 const m=/^([A-Z0-9_ ]+?)(?:\(\s*(\d+(?:\s*,\s*\d+)?|MAX)\s*\))?(?:\s+(?:UNSIGNED|ZEROFILL|WITH\s+TIME\s+ZONE|WITHOUT\s+TIME\s+ZONE))*$/.exec(noArr)
 const baseRaw=(m?m[1]:noArr).trim()
 const params=m?.[2]?m[2].replace(/\s+/g,''):''
 const aliases:Record<string,string>={
  INTEGER:'INT',INT4:'INT',SMALLINT:'SMALLINT',INT2:'SMALLINT',BIGINT:'BIGINT',INT8:'BIGINT',
  SERIAL:'INT',SERIAL4:'INT',BIGSERIAL:'BIGINT',SERIAL8:'BIGINT',SMALLSERIAL:'SMALLINT',
  BOOL:'BOOLEAN',BOOLEAN:'BOOLEAN',BIT:'BOOLEAN',
  'CHARACTER VARYING':'VARCHAR',VARCHAR2:'VARCHAR',NVARCHAR:'VARCHAR',NVARCHAR2:'VARCHAR',
  CHAR:'CHAR',CHARACTER:'CHAR',NCHAR:'CHAR',
  NUMERIC:'DECIMAL',DECIMAL:'DECIMAL',NUMBER:'DECIMAL',
  REAL:'FLOAT',FLOAT4:'FLOAT','DOUBLE PRECISION':'DOUBLE',FLOAT8:'DOUBLE',DOUBLE:'DOUBLE',
  BYTEA:'BLOB',VARBINARY:'BLOB',BINARY:'BLOB',BLOB:'BLOB',
  TEXT:'TEXT',CLOB:'TEXT',NCLOB:'TEXT',
  UUID:'UUID',UNIQUEIDENTIFIER:'UUID',
  DATETIME2:'TIMESTAMP',DATETIME:'TIMESTAMP',TIMESTAMP:'TIMESTAMP',TIMESTAMPTZ:'TIMESTAMP',
  'TIMESTAMP WITH TIME ZONE':'TIMESTAMP','TIMESTAMP WITHOUT TIME ZONE':'TIMESTAMP',
  DATE:'DATE',TIME:'TIME',TIMETZ:'TIME',JSON:'JSON',JSONB:'JSON'
 }
 const canonical=(aliases[baseRaw]||baseRaw)+arrSuffix
 const family=arrSuffix?'array:'+canonical:(
  ['TINYINT','SMALLINT','MEDIUMINT','INT','BIGINT'].includes(canonical)?'int':
  ['DECIMAL','FLOAT','DOUBLE'].includes(canonical)?'num':
  ['VARCHAR','CHAR','TEXT'].includes(canonical)?'str':
  ['DATE','TIME','TIMESTAMP'].includes(canonical)?'time':
  canonical
 )
 return {canonical,params,family,full:params?canonical+'('+params+')':canonical}
}

export function compareSqlTypes(a?:string,b?:string):'same'|'compatible'|'incompatible'{
 if(!a||!b)return 'same'
 const na=normalizeSqlType(a),nb=normalizeSqlType(b)
 if(na.full===nb.full)return 'same'
 if(na.family===nb.family)return 'compatible'
 return 'incompatible'
}

type FkEdge={to:number,nonNull:boolean}
type FkCycle={path:string[],self:boolean,allNotNull:boolean,representative?:boolean}

// Iterative Kosaraju. Remove cross-component edges once, so an exponential
// DAG never enters path enumeration and unrelated chains spend no budget.
function fkComponents(graph:FkEdge[][]){
 const reverse=graph.map(()=>[] as number[])
 const visited=new Set<number>(),done:number[]=[]
 for(const [from,edges] of graph.entries())for(const {to} of edges)reverse[to].push(from)
 for(const root of graph.keys()){
  if(visited.has(root))continue
  visited.add(root)
  const stack=[{key:root,i:0}]
  while(stack.length){
   const top=stack[stack.length-1],edge=graph[top.key][top.i++]
   if(!edge){done.push(top.key);stack.pop();continue}
   if(!visited.has(edge.to)){visited.add(edge.to);stack.push({key:edge.to,i:0})}
  }
 }
 const owner=new Int32Array(graph.length).fill(-1)
 const components:number[][]=[]
 for(const root of done.reverse()){
  if(owner[root]!==-1)continue
  const index=components.length,queue=[root]
  owner[root]=index
  components.push([])
  for(const node of queue)for(const from of reverse[node]){
   if(owner[from]===-1){owner[from]=index;queue.push(from)}
  }
 }
 const local=graph.map((edges,i)=>{
  // Preserve table and FK insertion order even for interleaved components.
  components[owner[i]].push(i)
  return edges.filter(e=>owner[i]===owner[e.to])
 })
 return {components,local}
}

function fkCycles(tables:RefTable[],graph:FkEdge[][]){
 const {components,local}=fkComponents(graph)
 const results=graph.map(()=>[] as FkCycle[])
 const labels=tables.map(t=>t.id||t.name)
 function record(start:number,path:number[],allNotNull:boolean,seen?:Set<string>,representative=false){
  let first=0
  for(let i=1;i<path.length;i++){
   const a=path[i],b=path[first]
   if(labels[a]<labels[b]||(labels[a]===labels[b]&&a<b))first=i
  }
  const keys=[...path.slice(first),...path.slice(0,first)]
  if(seen){
   const sig=JSON.stringify(keys)+(allNotNull?'#nn':'#opt')
   if(seen.has(sig))return
   seen.add(sig)
  }
  results[start].push({path:[...keys,keys[0]].map(k=>tables[k].name),self:keys.length===1,allNotNull,
   ...(representative?{representative:true}:{})})
 }

 // A shared reserve preserves complete small-model diagnostics. Each
 // component may also spend linear work in its own edges, up to 4096 total
 // per component. Many dense islands cannot each consume the full reserve.
 let reserve=4096
 function enumerate(members:number[]){
  const seen=new Set<string>()
  const allowance=32*members.reduce((n,key)=>n+local[key].length,0)
  let work=0
  for(const start of members){
   const stack=[{node:start,path:[start],allNN:true}]
   while(stack.length){
    const cur=stack.pop()!
    for(const edge of local[cur.node]){
     if(++work>4096)return false
     if(work>allowance){
      if(!reserve)return false
      reserve--
     }
     const allNN=cur.allNN&&edge.nonNull
     if(edge.to===start)record(start,cur.path,allNN,seen)
     else if(!cur.path.includes(edge.to)){
      if(cur.path.length>=32)return false
      stack.push({node:edge.to,path:[...cur.path,edge.to],allNN})
     }
    }
   }
  }
  return true
 }
 // Every internal edge in a strongly connected component has a return
 // path. Require a nullable first edge in the mixed graph, then search
 // the mandatory-only graph separately to keep each NOT NULL warning.
 function example(members:number[],edges:FkEdge[][],required:boolean){
  for(const start of members){
   const first=edges[start].find(e=>e.to!==start&&e.nonNull===required)
   if(!first)continue
   const prev=new Map([[first.to,start]])
   const queue=[first.to]
   for(const node of queue){
    for(const edge of edges[node])if(!prev.has(edge.to)){
     prev.set(edge.to,node)
     queue.push(edge.to)
    }
    if(prev.has(start))break
   }
   const path=[start]
   for(let n=prev.get(start)!;n!==start;n=prev.get(n)!)path.push(n)
   record(start,path.reverse(),required,undefined,true)
   return
  }
 }
 const deferred=new Set<number>()
 for(const members of components){
  if(enumerate(members))continue
  for(const key of members){
   results[key].length=0
   deferred.add(key)
   for(const edge of local[key])if(edge.to===key)record(key,[key],edge.nonNull)
  }
  example(members,local,false)
 }
 if(deferred.size){
  const mandatory=fkComponents(local.map((edges,i)=>deferred.has(i)?edges.filter(e=>e.nonNull&&e.to!==i):[]))
  for(const members of mandatory.components)if(members.length>1)example(members,mandatory.local,true)
 }
 return results.flat()
}

export function detectFkCycles(tables:RefTable[]){
 return fkCycles(tables,validatedReferences(tables,en=>en).graph)
}

// Use the same FK resolution and validation for diagnostics and cycle
// edges. In particular a missing column cannot turn into a live cycle.
function validatedReferences(tables:RefTable[],tr:Translate){
 const out:RefDiagnostic[]=[]
 const graph=tables.map(()=>[] as FkEdge[])
 // Table IDs and legacy names may contain the same text. Only the resolved
 // table object identifies a vertex. Labels never serve as internal keys.
 const vertices=new Map(tables.map((t,i)=>[t,i] as const))
 for(const t of tables){
  const edges=graph[vertices.get(t)!],seen=new Set<number>()
  function addEdge(target:RefTable,cols:RefAttr[],firstDiagnostic:number){
   for(let i=firstDiagnostic;i<out.length;i++)if(out[i].level==='err')return
   const to=vertices.get(target)!,nonNull=cols.every(c=>!!(c.pk||c._nn))
   const key=to*2+Number(nonNull)
   if(!seen.has(key)){seen.add(key);edges.push({to,nonNull})}
  }
  const groups=new Map<string|RefAttr,RefAttr[]>()
  for(const a of t.attrs)if(a.fk){
   const key=a._fkGroup||a._fk?.group||a
   if(!groups.has(key))groups.set(key,[])
   groups.get(key)!.push(a)
  }
  for(const rawCols of groups.values()){
   const firstDiagnostic=out.length
   const cols=rawCols.length>1&&rawCols.some(a=>typeof a._fk?.order==='number')
    ? rawCols.slice().sort((a,b)=>(a._fk?.order??Number.MAX_SAFE_INTEGER)-(b._fk?.order??Number.MAX_SAFE_INTEGER))
    : rawCols
   const colNames=cols.map(a=>a.name)
   const pairs=cols.map(a=>targetOf(tables,a._fk)),target=pairs[0].t
   const push=(level:'err'|'warn',code:string,msg:string)=>
    out.push({level,code,table:t.name,columns:colNames,message:t.name+' ('+colNames.join(', ')+') — '+msg})
   if(!target||!target.name||pairs.some(p=>p.t!==target||!p.a?.name)){
    push('err','target-missing',tr('FK target missing or ambiguous','Destinazione FK assente o ambigua','外键目标缺失或不明确'))
    continue
   }
   if(new Set(pairs.map(p=>p.a)).size!==pairs.length){
    push('err','duplicate-target-col',tr('Composite FK references the same target column twice','La FK composta riferisce due volte la stessa colonna','复合外键重复引用了同一目标列'))
   }
   if(cols.some((col,i)=>col._fk?.column!==pairs[i].a!.name||col._fk?.table!==target.name)){
    push('err','stale-name',tr('Stale FK names','Nomi FK obsoleti','外键名称过期'))
   }
   const targetCols=pairs.map(p=>p.a!.name)
   const uniqueKeys=[
    primaryFields(target.attrs).map(a=>a.name),
    ...(target._uniqueGroups||[]),
    ...(target._indexes||[]).filter(ix=>ix.unique&&!(ix.where&&ix.where.trim())).map(ix=>ix.columns)
   ].filter(k=>k.length>0)
   const singleUnique=pairs.length===1&&!!pairs[0].a?._uniq
   const exactMatch=singleUnique||uniqueKeys.some(k=>k.length===targetCols.length&&k.every((n,i)=>n===targetCols[i]))
   if(!exactMatch){
    const targetSet=new Set(targetCols)
    const wrongOrder=uniqueKeys.some(k=>k.length===targetCols.length&&k.every(n=>targetSet.has(n)))
    const wrongArity=uniqueKeys.some(k=>k.length>targetCols.length&&targetCols.every(n=>k.includes(n)))
    if(wrongOrder){
     push('err','composite-order',tr('Composite FK column order does not match target key order','Ordine delle colonne FK composta diverso dalla chiave di destinazione','复合外键列序与目标键列序不一致'))
    }else if(wrongArity){
     push('err','composite-arity',tr('Composite FK arity mismatch: must reference all columns of target PK/UNIQUE key','Numero di colonne FK composta errato: occorre riferire l’intera chiave PK/UNIQUE','复合外键列数不匹配：必须完整引用目标主键或唯一键的所有列'))
    }else{
     push('err','target-not-unique',tr('Reference a complete ordered PK or unique key','Indica una chiave primaria o univoca completa e ordinata','请按顺序引用完整主键或唯一键'))
    }
   }
   for(let i=0;i<cols.length;i++){
    const a=cols[i],b=pairs[i].a!
    const cmp=compareSqlTypes(a._type,b._type)
    if(cmp==='incompatible'){
     push('err','type-mismatch',tr('FK type mismatch','Tipi FK incompatibili','外键类型不匹配')+': '+a._type+' ≠ '+b._type)
    }else if(cmp==='compatible'){
     push('warn','type-compat',tr('FK type width/family differs','Lunghezza o variante di tipo FK diversa','外键类型长度或子类型存在差异')+': '+a._type+' ↔ '+b._type)
    }
   }
   for(const action of ['onDelete','onUpdate'] as const){
    const rules=new Set(cols.map(a=>a._fk?.[action]||'NO ACTION'))
    const clause=action==='onDelete'?'ON DELETE':'ON UPDATE'
    if(rules.size>1){
     push('err','action-mixed',tr('Composite FK columns have conflicting actions','Azioni FK composta incoerenti','复合外键各列动作不一致')+' ('+clause+')')
    }else if([...rules].some(r=>!actions.includes(r))){
     push('err','action-invalid',tr('Invalid FK action','Azione FK non valida','外键动作无效')+' ('+clause+')')
    }else if(rules.has('SET NULL')&&cols.some(a=>a.pk||a._nn)){
     push('err','set-null-conflict',tr('NOT NULL / PK column conflicts with','Colonna NOT NULL / PK in conflitto con','NOT NULL / 主键列与动作冲突')+' '+clause+' SET NULL')
    }else if(rules.has('SET DEFAULT')&&cols.some(a=>!a._default)){
     push('warn','set-default-missing',tr('SET DEFAULT used without column DEFAULT value','SET DEFAULT senza valore DEFAULT sulla colonna','设置了 SET DEFAULT 但字段未定义 DEFAULT 默认值')+' ('+clause+')')
    }
   }
   addEdge(target,cols,firstDiagnostic)
  }
  for(const fk of t.foreignKeys||[]){
   const firstDiagnostic=out.length
   const colNames=(fk.columns||[]).slice()
   const label=colNames.length?colNames.join(', '):(fk.name||'?')
   const push=(level:'err'|'warn',code:string,msg:string)=>
    out.push({level,code,table:t.name,columns:colNames,message:t.name+' ('+label+') — '+msg})
   if(!colNames.length||!(fk.refColumns?.length)||colNames.length!==fk.refColumns.length){
    push('err','fk-arity-mismatch',tr('FK column count does not match referenced columns','Il numero di colonne FK non corrisponde alle colonne referenziate','外键列数与目标引用列数不一致'))
    continue
   }
   const {sourceCols,target,targetCols}=resolveTableFk(tables,t,fk)
   if(sourceCols.some(c=>!c)){
    push('err','source-missing',tr('FK source column missing or ambiguous','Colonna sorgente FK assente o ambigua','外键源列缺失或不明确'))
    continue
   }
   const resolvedSrc=sourceCols as RefAttr[]
   if(new Set(resolvedSrc).size!==resolvedSrc.length){
    push('err','duplicate-source-col',tr('Composite FK repeats the same source column','La FK composta ripete la stessa colonna sorgente','复合外键重复引用了同一源列'))
   }
   if(!target||!target.name||targetCols.some(c=>!c?.name)){
    push('err','target-missing',tr('FK target missing or ambiguous','Destinazione FK assente o ambigua','外键目标缺失或不明确'))
    continue
   }
   const resolvedDst=targetCols as RefAttr[]
   if(new Set(resolvedDst).size!==resolvedDst.length){
    push('err','duplicate-target-col',tr('Composite FK references the same target column twice','La FK composta riferisce due volte la stessa colonna','复合外键重复引用了同一目标列'))
   }
   if(fk.refTable!==target.name||fk.columns.some((n,i)=>n!==resolvedSrc[i].name)||fk.refColumns.some((n,i)=>n!==resolvedDst[i].name)){
    push('err','stale-name',tr('Stale FK names','Nomi FK obsoleti','外键名称过期'))
   }
   const targetColNames=resolvedDst.map(a=>a.name)
   const uniqueKeys=[
    primaryFields(target.attrs).map(a=>a.name),
    ...(target._uniqueGroups||[]),
    ...(target._indexes||[]).filter(ix=>ix.unique&&!(ix.where&&ix.where.trim())).map(ix=>ix.columns)
   ].filter(k=>k.length>0)
   const singleUnique=resolvedDst.length===1&&!!resolvedDst[0]._uniq
   const exactMatch=singleUnique||uniqueKeys.some(k=>k.length===targetColNames.length&&k.every((n,i)=>n===targetColNames[i]))
   if(!exactMatch){
    const targetSet=new Set(targetColNames)
    const wrongOrder=uniqueKeys.some(k=>k.length===targetColNames.length&&k.every(n=>targetSet.has(n)))
    const wrongArity=uniqueKeys.some(k=>k.length>targetColNames.length&&targetColNames.every(n=>k.includes(n)))
    if(wrongOrder){
     push('err','composite-order',tr('Composite FK column order does not match target key order','Ordine delle colonne FK composta diverso dalla chiave di destinazione','复合外键列序与目标键列序不一致'))
    }else if(wrongArity){
     push('err','composite-arity',tr('Composite FK arity mismatch: must reference all columns of target PK/UNIQUE key','Numero di colonne FK composta errato: occorre riferire l’intera chiave PK/UNIQUE','复合外键列数不匹配：必须完整引用目标主键或唯一键的所有列'))
    }else{
     push('err','target-not-unique',tr('Reference a complete ordered PK or unique key','Indica una chiave primaria o univoca completa e ordinata','请按顺序引用完整主键或唯一键'))
    }
   }
   for(let i=0;i<resolvedSrc.length;i++){
    const a=resolvedSrc[i],b=resolvedDst[i]
    const cmp=compareSqlTypes(a._type,b._type)
    if(cmp==='incompatible'){
     push('err','type-mismatch',tr('FK type mismatch','Tipi FK incompatibili','外键类型不匹配')+': '+a._type+' ≠ '+b._type)
    }else if(cmp==='compatible'){
     push('warn','type-compat',tr('FK type width/family differs','Lunghezza o variante di tipo FK diversa','外键类型长度或子类型存在差异')+': '+a._type+' ↔ '+b._type)
    }
   }
   if(fk.match&&fk.match!=='SIMPLE'&&fk.match!=='FULL'){
    push('err','match-invalid',tr('Invalid FK MATCH mode','Modalità MATCH FK non valida','无效的外键 MATCH 模式')+': '+fk.match)
   }
   for(const action of ['onDelete','onUpdate'] as const){
    const rule=fk[action]||'NO ACTION'
    const clause=action==='onDelete'?'ON DELETE':'ON UPDATE'
    if(!actions.includes(rule)){
     push('err','action-invalid',tr('Invalid FK action','Azione FK non valida','外键动作无效')+' ('+clause+')')
    }else if(rule==='SET NULL'&&resolvedSrc.some(a=>a.pk||a._nn)){
     push('err','set-null-conflict',tr('NOT NULL / PK column conflicts with','Colonna NOT NULL / PK in conflitto con','NOT NULL / 主键列与动作冲突')+' '+clause+' SET NULL')
    }else if(rule==='SET DEFAULT'&&resolvedSrc.some(a=>!a._default)){
     push('warn','set-default-missing',tr('SET DEFAULT used without column DEFAULT value','SET DEFAULT senza valore DEFAULT sulla colonna','设置了 SET DEFAULT 但字段未定义 DEFAULT 默认值')+' ('+clause+')')
    }
   }
   addEdge(target,resolvedSrc,firstDiagnostic)
  }
 }
 return {out,graph}
}

export function inspectReferences(tables:RefTable[],tr:Translate):RefDiagnostic[]{
 const {out,graph}=validatedReferences(tables,tr)
 for(const cyc of fkCycles(tables,graph)){
  const label=cyc.path.join(' → ')
  out.push({
   level:'warn',
   code:'fk-cycle',
   table:cyc.path[0],
   message:cyc.self
    ?tr('Self-referential FK','FK autoriferita','自引用外键')+' ('+label+')'+(cyc.allNotNull?' · '+tr('NOT NULL self-reference requires deferred constraints','Autoriferimento NOT NULL richiede vincoli differiti','NOT NULL 自引用需延迟约束才能插入首行'):'')
    :(cyc.representative?tr('Cyclic FK dependency (example)','Dipendenza FK ciclica (esempio)','循环外键依赖（示例路径）'):tr('Cyclic FK dependency','Dipendenza FK ciclica','存在循环外键依赖'))+': '+label+(cyc.allNotNull?' · '+tr('All cycle edges are NOT NULL','Tutti i lati del ciclo sono NOT NULL','循环中全部外键均为 NOT NULL，插入将受阻'):'')
  })
 }
 return out
}

export function checkReferences(tables:RefTable[],tr:Translate){
 return inspectReferences(tables,tr).filter(d=>d.level==='err').map(d=>d.message)
}
