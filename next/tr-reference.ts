import {h,render,ref,defineComponent} from 'vue'
import {showDialog,closeDialog} from './dialog-motion'
type Translate=(en:string,it:string,zh:string)=>string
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

export function detectFkCycles(tables:RefTable[]){
 const adj=new Map<string,{to:string,nonNull:boolean}[]>()
 const names=new Map<string,string>()
 for(const t of tables){
  const key=t.id||t.name
  names.set(key,t.name)
  const edges:{to:string,nonNull:boolean}[]=[]
  const groups=new Map<string|RefAttr,RefAttr[]>()
  for(const a of t.attrs)if(a.fk){
   const g=a._fkGroup||a._fk?.group||a
   if(!groups.has(g))groups.set(g,[])
   groups.get(g)!.push(a)
  }
  const edgeSeen=new Set<string>()
  for(const cols of groups.values()){
   const target=targetOf(tables,cols[0]._fk).t
   if(!target)continue
   const toKey=target.id||target.name
   const nonNull=cols.every(c=>!!(c.pk||c._nn))
   const ek=toKey+'#'+(nonNull?'1':'0')
   if(!edgeSeen.has(ek)){
    edgeSeen.add(ek)
    edges.push({to:toKey,nonNull})
   }
  }
  for(const fk of t.foreignKeys||[]){
   const {sourceCols,target}=resolveTableFk(tables,t,fk)
   if(!target||!sourceCols.length||sourceCols.some(c=>!c))continue
   const toKey=target.id||target.name
   const nonNull=sourceCols.every(c=>!!(c!.pk||c!._nn))
   const ek=toKey+'#'+(nonNull?'1':'0')
   if(!edgeSeen.has(ek)){
    edgeSeen.add(ek)
    edges.push({to:toKey,nonNull})
   }
  }
  adj.set(key,edges)
 }
 const cycles:{path:string[],self:boolean,allNotNull:boolean}[]=[]
 const seenSig=new Set<string>()
 const keys=[...adj.keys()]
 for(const start of keys){
  const stack:{node:string,path:string[],allNN:boolean}[]=[{node:start,path:[start],allNN:true}]
  while(stack.length){
   const cur=stack.pop()!
   for(const edge of adj.get(cur.node)||[]){
    const nextNN=cur.allNN&&edge.nonNull
    if(edge.to===start){
     const cycleKeys=cur.path
     let minIdx=0
     for(let i=1;i<cycleKeys.length;i++){
      if(cycleKeys[i]<cycleKeys[minIdx])minIdx=i
     }
     const rotated=[...cycleKeys.slice(minIdx),...cycleKeys.slice(0,minIdx)]
     const canonical=JSON.stringify(rotated)+(cycleKeys.length===1?'#self':'')+'#'+(nextNN?'nn':'opt')
     if(!seenSig.has(canonical)){
      seenSig.add(canonical)
      cycles.push({
       path:[...rotated.map(k=>names.get(k)||k),names.get(rotated[0])||rotated[0]],
       self:cycleKeys.length===1,
       allNotNull:nextNN
      })
     }
    }else if(!cur.path.includes(edge.to)&&cur.path.length<32){
     stack.push({node:edge.to,path:[...cur.path,edge.to],allNN:nextNN})
    }
   }
  }
 }
 return cycles
}

export function inspectReferences(tables:RefTable[],tr:Translate):RefDiagnostic[]{
 const out:RefDiagnostic[]=[]
 for(const t of tables){
  const groups=new Map<string|RefAttr,RefAttr[]>()
  for(const a of t.attrs)if(a.fk){
   const key=a._fkGroup||a._fk?.group||a
   if(!groups.has(key))groups.set(key,[])
   groups.get(key)!.push(a)
  }
  for(const rawCols of groups.values()){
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
  }
  for(const fk of t.foreignKeys||[]){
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
  }
 }
 for(const cyc of detectFkCycles(tables)){
  const label=cyc.path.join(' → ')
  out.push({
   level:'warn',
   code:'fk-cycle',
   table:cyc.path[0],
   message:cyc.self
    ?tr('Self-referential FK','FK autoriferita','自引用外键')+' ('+label+')'+(cyc.allNotNull?' · '+tr('NOT NULL self-reference requires deferred constraints','Autoriferimento NOT NULL richiede vincoli differiti','NOT NULL 自引用需延迟约束才能插入首行'):'')
    :tr('Cyclic FK dependency','Dipendenza FK ciclica','存在循环外键依赖')+': '+label+(cyc.allNotNull?' · '+tr('All cycle edges are NOT NULL','Tutti i lati del ciclo sono NOT NULL','循环中全部外键均为 NOT NULL，插入将受阻'):'')
  })
 }
 return out
}

export function checkReferences(tables:RefTable[],tr:Translate){
 return inspectReferences(tables,tr).filter(d=>d.level==='err').map(d=>d.message)
}

const commonTypes=['INT','INT UNSIGNED','BIGINT','BIGINT UNSIGNED','SMALLINT','VARCHAR(255)','VARCHAR(64)','NVARCHAR(MAX)','TEXT','TEXT[]','DECIMAL(10,2)','BOOLEAN','DATE','TIMESTAMP','TIMESTAMPTZ','UUID','JSON','JSONB','BLOB']

export function designField(tables:RefTable[],owner:RefTable,field:RefAttr,tr:Translate,uid:(s:string)=>string,signal:AbortSignal,commit:()=>void,bind:boolean){
 const d=document.createElement('dialog')
 d.className='ws-dialog tr-model-dialog tr-column-dialog'
 d.setAttribute('aria-labelledby','tr-column-title')
 const original=JSON.stringify(tables)
 const old=field._fk,initial=targetOf(tables,old)
 const table=ref(initial.t?.id||''),column=ref(initial.a?.id||''),error=ref(''),warn=ref('')
 const fkOn=ref(bind||!!field.fk)
 const pkOn=ref(!!field.pk),nnOn=ref(!!field._nn),uniqOn=ref(!!field._uniq),autoOn=ref(!!field._auto)
 const existingIdx=(owner._indexes||[]).find(ix=>ix.columns.length===1&&ix.columns[0]===field.name)
 const indexedOn=ref(!!existingIdx)
 const typeVal=ref(field._type||''),defVal=ref(field._default||''),chkVal=ref(field._check||''),commentVal=ref(field._comment||'')
 const delAction=ref(old?.onDelete||actions[0]),updAction=ref(old?.onUpdate||actions[0])

 const validateLive=()=>{
  warn.value=''
  if(fkOn.value){
   if((pkOn.value||nnOn.value)&&(delAction.value==='SET NULL'||updAction.value==='SET NULL')){
    warn.value=tr('Conflict: NOT NULL / PK cannot use SET NULL','Conflitto: NOT NULL / PK incompatibile con SET NULL','冲突：NOT NULL / 主键列不能使用 SET NULL')
    return
   }
   const tgt=tables.find(t=>t.id===table.value),a=tgt?.attrs.find(x=>x.id===column.value)
   if(tgt&&a){
    const cmp=compareSqlTypes(typeVal.value,a._type)
    if(cmp==='incompatible')warn.value=tr('Warning: incompatible FK type','Avviso: tipi FK incompatibili','警告：外键类型与目标列不兼容')+' ('+typeVal.value+' ≠ '+a._type+')'
    else if(cmp==='compatible')warn.value=tr('Note: FK type differs in width/family','Nota: lunghezza/variante tipo FK diversa','提示：外键类型宽度或子类型与目标列略有差异')+' ('+typeVal.value+' ↔ '+a._type+')'
   }
  }
 }
 validateLive()

 const listId='nk-sql-types-'+Math.random().toString(36).slice(2,7)
 const input=(key:string,label:string,value='',options?:string[][],extra?:Record<string,unknown>)=>
  h('label',{class:'tr-control'},[label,
   options?h('select',{name:key,value,onChange:(e:Event)=>{
    const v=(e.target as HTMLSelectElement).value
    if(key==='table'){table.value=v;column.value=''}
    if(key==='column')column.value=v
    if(key==='delete')delAction.value=v
    if(key==='update')updAction.value=v
    validateLive()
   }},options.map(([id,n])=>h('option',{value:id},n))):
   h('input',{name:key,value,maxlength:240,...extra})])

 const rule=actions.map(a=>[a,a])
 const submit=(e:Event)=>{
  e.preventDefault()
  const data=new FormData(e.target as HTMLFormElement),get=(k:string)=>String(data.get(k)||'').trim()
  if(original!==JSON.stringify(tables)){error.value=tr('Model changed. Reopen.','Modello modificato. Riapri.','模型已变更，请重新打开');return}
  const type=get('type').replace(/\s+/g,' ').toUpperCase()
  if(type&&!SAFE_TYPE_RE.test(type)){
   error.value=tr('Invalid type','Tipo non valido','类型无效');return
  }
  const defVal=get('default')
  if(defVal&&!safeSqlExpr(defVal)){
   error.value=tr('Invalid default expression','Valore predefinito non valido','默认值表达式无效');return
  }
  const chkVal=get('check')
  if(chkVal&&!safeSqlExpr(chkVal)){
   error.value=tr('Invalid CHECK expression','Espressione CHECK non valida','CHECK 约束表达式无效');return
  }
  const next:RefAttr={
   ...field,
   pk:pkOn.value,
   _type:type,
   _nn:nnOn.value||pkOn.value,
   _uniq:uniqOn.value,
   _auto:autoOn.value,
   _default:defVal||undefined,
   _check:chkVal||undefined,
   _comment:get('comment')||undefined
  }
  if(!next._auto)delete next._auto
  if(!next._default)delete next._default
  if(!next._check)delete next._check
  if(!next._comment)delete next._comment

  if(fkOn.value){
   const target=tables.find(t=>t.id===table.value),a=target?.attrs.find(x=>x.id===column.value)
   if(!target||!a){error.value=tr('Select a target table and column','Seleziona tabella e colonna di destinazione','请选择目标表和目标列');return}
   if((next.pk||next._nn)&&(delAction.value==='SET NULL'||updAction.value==='SET NULL')){
    error.value=tr('NOT NULL / PK conflicts with SET NULL','NOT NULL / PK in conflitto con SET NULL','NOT NULL / 主键与 SET NULL 冲突');return
   }
   next.fk=true
   next._fkGroup=get('group')
   next._fk={
    ...old,
    id:old?.id||uid('fk'),
    tableId:target.id,
    columnId:a.id,
    table:target.name,
    column:a.name,
    name:get('name'),
    description:get('note'),
    group:next._fkGroup,
    onDelete:delAction.value,
    onUpdate:updAction.value
   }
   if(!type&&a._type)next._type=a._type
  }else{
   next.fk=false
   delete next._fk
   next._fkGroup=''
  }

  Object.assign(field,next)
  if(!next._auto)delete field._auto
  if(!next._default)delete field._default
  if(!next._check)delete field._check
  if(!next._comment)delete field._comment
  if(!next.fk){delete field._fk;field._fkGroup=''}

  // Sync single-column index toggle on owner
  const indexes=owner._indexes??=[]
  const idxPos=indexes.findIndex(ix=>ix.columns.length===1&&ix.columns[0]===field.name)
  if(indexedOn.value&&idxPos<0){
   indexes.push({name:'idx_'+owner.name.toLowerCase()+'_'+field.name.toLowerCase(),columns:[field.name],unique:!!field._uniq})
  }else if(!indexedOn.value&&idxPos>=0){
   indexes.splice(idxPos,1)
  }

  commit()
  closeDialog(d)
 }

 const check=(name:string,label:string,state:{value:boolean})=>
  h('label',{class:'tr-flag'},[
   h('input',{type:'checkbox',name,checked:state.value,onChange:()=>{state.value=!state.value;validateLive()}}),
   label
  ])

 const app=defineComponent(()=>()=>h('form',{onSubmit:submit,class:'tr-dialog-body'},[
  h('h2',{id:'tr-column-title'},[tr('Column settings','Opzioni colonna','字段设置'),[owner.name.trim(),field.name.trim()].filter(Boolean).join('.')].filter(Boolean).join(' · ')),
  h('datalist',{id:listId},commonTypes.map(t=>h('option',{value:t}))),
  input('type',tr('Type','Tipo','类型'),typeVal.value,undefined,{placeholder:'AUTO',list:listId,onInput:(e:Event)=>{typeVal.value=(e.target as HTMLInputElement).value;validateLive()}}),
  h('div',{class:'tr-flags'},[
   check('pk','PK',pkOn),
   check('nn','NOT NULL',nnOn),
   check('unique','UNIQUE',uniqOn),
   check('auto',tr('Auto-increment / Identity','Auto-incremento / Identity','自增 / Identity'),autoOn),
   check('indexed',tr('Index','Indice','索引'),indexedOn),
   check('fkOn',tr('Foreign key','Chiave esterna','外键引用'),fkOn)
  ]),
  h('div',{class:'tr-control-pair'},[
   input('default',tr('DEFAULT value','Valore DEFAULT','默认值 DEFAULT'),defVal.value,undefined,{placeholder:"0 / 'active'",onInput:(e:Event)=>{defVal.value=(e.target as HTMLInputElement).value}}),
   input('check',tr('CHECK constraint','Vincolo CHECK','检查约束 CHECK'),chkVal.value,undefined,{placeholder:'price >= 0',onInput:(e:Event)=>{chkVal.value=(e.target as HTMLInputElement).value}})
  ]),
  input('comment',tr('Comment','Commento','字段注释'),commentVal.value,undefined,{placeholder:tr('Optional column comment','Commento opzionale','可选字段说明'),onInput:(e:Event)=>{commentVal.value=(e.target as HTMLInputElement).value}}),
  ...(fkOn.value?[
   h('fieldset',{style:'border:1px solid color-mix(in srgb,currentColor 18%,transparent);border-radius:10px;padding:10px;margin:4px 0'},[
    h('legend',{style:'padding:0 6px;font-weight:600;font-size:13px'},tr('Foreign key & Referential actions','Chiave esterna e azioni referenziali','外键与参照动作')),
    h('div',{class:'tr-control-pair'},[
     input('table',tr('Target table','Tabella di destinazione','目标表'),table.value,[['','—'],...tables.filter(t=>t.name&&t.id).map(t=>[t.id!,t.name])]),
     input('column',tr('Referenced column','Colonna referenziata','目标字段'),column.value,[['','—'],...(tables.find(t=>t.id===table.value)?.attrs||[]).map(a=>[a.id!,a.name])])
    ]),
    h('div',{class:'tr-control-pair'},[
     input('delete','ON DELETE',delAction.value,rule),
     input('update','ON UPDATE',updAction.value,rule)
    ]),
    h('div',{class:'tr-control-pair'},[
     input('group',tr('Composite group','Gruppo composto','复合外键分组'),field._fkGroup||old?.group||''),
     input('name',tr('Constraint name','Nome vincolo','约束名'),old?.name||'')
    ]),
    input('note',tr('FK description','Descrizione FK','外键说明'),old?.description||'')
   ])
  ]:[]),
  warn.value?h('p',{role:'status',style:'color:var(--accent);font-size:13px;margin:2px 0'},warn.value):null,
  error.value?h('p',{role:'alert',style:'color:var(--danger);font-size:13px;margin:2px 0'},error.value):null,
  h('div',{class:'ws-row tr-dialog-actions'},[
   h('button',{type:'button',class:'btn',onClick:()=>closeDialog(d)},tr('Cancel','Annulla','取消')),
   h('button',{type:'submit',class:'btn btn--primary'},tr('Apply','Applica','应用'))
  ])
 ]))
 const destroy=()=>{signal.removeEventListener('abort',destroy);render(null,d);d.remove()}
 d.onclose=destroy
 signal.addEventListener('abort',destroy,{once:true})
 document.body.append(d);render(h(app),d);showDialog(d)
}
