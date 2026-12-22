import type {Translate} from './projects'
import {column,predicate,type Column,type Row,type Value} from './algebra-predicate'
import {formatAlgebra} from './algebra-text'

export type Expression={id:string,kind:string,name:string,cols:string,pred:string,map:string,cond:string,groupBy:string,aggs:string,children:Expression[]}
export type Relation={
  columns:Column[],rows:Row[],
  join?:{pairs:number,probes:number,matches:number},
  pushdown?:{left:boolean,before:number,after:number}
}
const key=(row:Row)=>JSON.stringify(row)
const identRe=/^[\p{L}_][\p{L}\d_]*(?:\.[\p{L}_][\p{L}\d_]*)?$/u
const aliasRe=/^[\p{L}_][\p{L}\d_]*$/u
const defaultT:Translate=(en)=>en

export function splitTopLevel(s:string,delim=','):string[]{
  const out:string[]=[]
  let buf='',depth=0,quote=''
  const text=String(s||'')
  for(let i=0;i<text.length;i++){
    const ch=text[i]
    if(quote){
      buf+=ch
      if(ch===quote){
        if(text[i+1]===quote){buf+=text[++i]}
        else quote=''
      }
      continue
    }
    if(ch==="'"||ch==='"'){quote=ch;buf+=ch;continue}
    if(ch==='('){depth++;buf+=ch;continue}
    if(ch===')'){depth=Math.max(0,depth-1);buf+=ch;continue}
    if(depth===0&&ch===delim){
      if(buf.trim())out.push(buf.trim())
      buf=''
      continue
    }
    buf+=ch
  }
  if(buf.trim())out.push(buf.trim())
  return out
}

export const list=(s:string)=>splitTopLevel(s,',')

export function renameRule(s:string){
  const m=/^([\p{L}_][\p{L}\d_]*)(?:\s*\(([^()]*)\))?$/u.exec(String(s||'').trim())
  return m?{src:m[1],names:m[2]===undefined?undefined:list(m[2])}:null
}

export type ProjectionItem={
  raw:string
  expr:string
  alias?:string
  simpleRef?:string
  refs:string[]
  computed:boolean
}

export function parseProjectionItem(raw:string):ProjectionItem{
  const trimmed=raw.trim()
  let expr=trimmed,alias:string|undefined
  const asMatch=/^(.*?)\s+AS\s+([\p{L}_][\p{L}\d_]*)$/iu.exec(trimmed)
  if(asMatch){
    expr=asMatch[1].trim()
    alias=asMatch[2].trim()
  }
  if(identRe.test(expr)){
    return {raw:trimmed,expr,alias,simpleRef:expr,refs:[expr],computed:false}
  }
  const refs:string[]=[]
  const tok=/'[^']*'|"[^"]*"|-?(?:\d+(?:\.\d*)?|\.\d+)|([\p{L}_][\p{L}\d_]*(?:\.[\p{L}_][\p{L}\d_]*)?)/gu
  let m:RegExpExecArray|null
  while((m=tok.exec(expr))){
    if(m[1]&&!/^(?:null|true|false|and|or|not|as)$/i.test(m[1]))refs.push(m[1])
  }
  return {raw:trimmed,expr,alias,refs:[...new Set(refs)],computed:true}
}

export type SortSpec={col:string,dir:'ASC'|'DESC'}
export function parseSortSpecs(raw:string):SortSpec[]|null{
  const items=list(raw)
  if(!items.length)return null
  const out:SortSpec[]=[]
  for(const item of items){
    const m=/^([\p{L}_][\p{L}\d_]*(?:\.[\p{L}_][\p{L}\d_]*)?)(?:\s+(ASC|DESC))?$/iu.exec(item)
    if(!m)return null
    out.push({col:m[1],dir:(m[2]?.toUpperCase()==='DESC'?'DESC':'ASC')})
  }
  return out
}

function compileArithmetic(source:string,columns:Column[],t:Translate):(row:Row)=>Value{
  const tokens:string[]=[]
  const syntax=()=>Error(t('Check projection expression','Controlla espressione di proiezione','请检查投影表达式')+' · '+source)
  const pat=/\s*([()+\-*/]|(?:\d+(?:\.\d*)?|\.\d+)|'(?:[^']|'')*'|"(?:[^"]|"")*"|[\p{L}_][\p{L}\d_]*(?:\.[\p{L}_][\p{L}\d_]*)?)/uy
  const text=source.trim()
  if(!text||text.length>400)throw syntax()
  while(pat.lastIndex<text.length){
    const m=pat.exec(text)
    if(!m||tokens.length>=80)throw syntax()
    tokens.push(m[1])
  }
  let at=0
  function primary():(r:Row)=>Value{
    const tok=tokens[at++]
    if(!tok)throw syntax()
    if(tok==='('){
      const inner=addSub()
      if(tokens[at++]!==')')throw syntax()
      return inner
    }
    if(tok==='-'){
      const inner=primary()
      return r=>{
        const v=inner(r)
        if(v===null)return null
        if(typeof v!=='number')throw syntax()
        return -v
      }
    }
    if(tok[0]==="'"||tok[0]==='"'){
      const s=tok.slice(1,-1).replaceAll(tok[0]+tok[0],tok[0])
      return ()=>s
    }
    if(/^\d|^\.\d/.test(tok)&&Number.isFinite(Number(tok))){
      const n=Number(tok)
      return ()=>n
    }
    if(/^null$/i.test(tok))return ()=>null
    if(/^(true|false)$/i.test(tok))return ()=>/^true$/i.test(tok)
    const idx=column(columns,tok,t)
    return r=>r[idx]
  }
  function mulDiv():(r:Row)=>Value{
    let fn=primary()
    while(tokens[at]==='*'||tokens[at]==='/'){
      const op=tokens[at++]
      const rhs=primary(),lhs=fn
      fn=r=>{
        const a=lhs(r),b=rhs(r)
        if(a===null||b===null)return null
        if(typeof a!=='number'||typeof b!=='number')throw Error(t('Expected numeric operands','Servono operandi numerici','需要数值操作数')+' · '+source)
        if(op==='/'&&b===0)throw Error(t('Division by zero','Divisione per zero','除数不能为零')+' · '+source)
        const v=op==='*'?a*b:a/b
        if(!Number.isFinite(v))throw Error(t('Expected finite numbers','Servono valori numerici finiti','需要有限数值')+' · '+source)
        return v
      }
    }
    return fn
  }
  function addSub():(r:Row)=>Value{
    let fn=mulDiv()
    while(tokens[at]==='+'||tokens[at]==='-'){
      const op=tokens[at++]
      const rhs=mulDiv(),lhs=fn
      fn=r=>{
        const a=lhs(r),b=rhs(r)
        if(a===null||b===null)return null
        if(typeof a!=='number'||typeof b!=='number')throw Error(t('Expected numeric operands','Servono operandi numerici','需要数值操作数')+' · '+source)
        const v=op==='+'?a+b:a-b
        if(!Number.isFinite(v))throw Error(t('Expected finite numbers','Servono valori numerici finiti','需要有限数值')+' · '+source)
        return v
      }
    }
    return fn
  }
  const fn=addSub()
  if(at!==tokens.length)throw syntax()
  return fn
}

const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)
const unique=<T>(values:T[])=>new Set(values).size===values.length

function aggregate(source:string,columns:Column[],t:Translate){
  const match=/^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*([^()\s]+)\s*\)(?:\s+AS\s+([\p{L}_][\p{L}\d_]*))?$/iu.exec(source)
  if(!match||match[2]==='*'&&match[1].toUpperCase()!=='COUNT')
    throw Error(t('Expected COUNT, SUM, AVG, MIN or MAX','Usa COUNT, SUM, AVG, MIN o MAX','请输入 COUNT、SUM、AVG、MIN 或 MAX')+' · '+source)
  const fn=match[1].toUpperCase(),name=match[3]||fn.toLowerCase()
  const at=match[2]==='*'?-1:column(columns,match[2],t)
  function apply(rows:Row[]):Value{
    if(at<0)return rows.length
    const values=rows.map(row=>row[at]).filter(v=>v!==null)
    if(fn==='COUNT')return values.length
    if(!values.length)return null
    if(fn==='MIN')return values.reduce((a,b)=>a<b?a:b)
    if(fn==='MAX')return values.reduce((a,b)=>a>b?a:b)
    let sum=0
    for(const v of values){
      if(typeof v!=='number'||!Number.isFinite(sum+=v))
        throw Error(t('Expected finite numbers','Servono valori numerici finiti','需要有限数值')+' · '+source)
    }
    return fn==='AVG'?sum/values.length:sum
  }
  return {name,apply}
}

function typeOf(rows:Row[],i:number){
  return typeof rows.find(row=>row[i]!==null)?.[i]
}
function compatible(left:Relation,right:Relation,i:number,j:number,t:Translate){
  const a=typeOf(left.rows,i),b=typeOf(right.rows,j)
  if(a!=='undefined'&&b!=='undefined'&&a!==b)throw Error(t('Column types do not match','Tipi delle colonne incompatibili','列类型不匹配')+' · '+left.columns[i].name)
}

function refParts(s:string):Column{
  const dot=s.lastIndexOf('.')
  return {name:s.slice(dot+1),src:dot<0?'':s.slice(0,dot)}
}

function naturalSharedPairs(a:Column[],b:Column[]):[number,number][]{
  const pairs:[number,number][]=[]
  const rightUsed=new Set<number>()
  for(let i=0;i<a.length;i++){
    const j=b.findIndex((c,idx)=>!rightUsed.has(idx)&&c.name===a[i].name)
    if(j>=0){pairs.push([i,j]);rightUsed.add(j)}
  }
  return pairs
}

export function inferSchema(n:Expression|undefined,depth=0):Column[]|null{
  if(!n||n.kind==='slot'||depth>40)return null
  const c=n.children||[]
  switch(n.kind){
    case 'relation':
      return list(n.cols).map(name=>({name,src:n.name||'?'}))
    case 'select':
    case 'sort':
    case 'distinct':
      return inferSchema(c[0],depth+1)
    case 'project':{
      const source=inferSchema(c[0],depth+1)
      return list(n.cols).map(raw=>{
        const item=parseProjectionItem(raw)
        if(item.computed){
          return {name:item.alias||item.expr,src:''}
        }
        const ref=refParts(item.simpleRef!)
        if(item.alias){
          return {name:item.alias,src:''}
        }
        if(!source||ref.src)return ref
        const candidates=source.filter(x=>x.name===ref.name)
        return candidates.length===1?candidates[0]:ref
      })
    }
    case 'rename':{
      const sub=inferSchema(c[0],depth+1)
      const rule=renameRule(n.map)
      if(!rule)return sub
      const names=rule.names??sub?.map(col=>col.name)
      return names?.map(name=>({name,src:rule.src}))??null
    }
    case 'join':
    case 'product':{
      const a=inferSchema(c[0],depth+1),b=inferSchema(c[1],depth+1)
      if(!a&&!b)return null
      return (a||[]).concat(b||[])
    }
    case 'njoin':{
      const a=inferSchema(c[0],depth+1),b=inferSchema(c[1],depth+1)
      if(!a&&!b)return null
      const left=a||[],right=b||[]
      const shared=new Set(naturalSharedPairs(left,right).map(([,j])=>j))
      return left.concat(right.filter((_,j)=>!shared.has(j)))
    }
    case 'ljoin':
    case 'rjoin':
    case 'fjoin':{
      const a=inferSchema(c[0],depth+1),b=inferSchema(c[1],depth+1)
      if(!a&&!b)return null
      const left=a||[],right=b||[]
      if(n.cond?.trim())return left.concat(right)
      const shared=new Set(naturalSharedPairs(left,right).map(([,j])=>j))
      return left.concat(right.filter((_,j)=>!shared.has(j)))
    }
    case 'lsemi':
    case 'anti':
      return inferSchema(c[0],depth+1)
    case 'rsemi':
      return inferSchema(c[1],depth+1)
    case 'union':
    case 'intersect':
    case 'diff':
      return inferSchema(c[0],depth+1)
    case 'group':{
      const source=inferSchema(c[0],depth+1)
      const out=list(n.groupBy).map(name=>{
        const ref=refParts(name)
        if(!source||ref.src)return ref
        const candidates=source.filter(x=>x.name===name)
        return candidates.length===1?candidates[0]:ref
      })
      for(const a of list(n.aggs)){
        const mm=a.match(/\bas\s+([\p{L}_][\p{L}\d_]*)$/iu)
        out.push({name:mm?mm[1]:a.split('(')[0].trim().toLowerCase()||'agg',src:''})
      }
      return out
    }
    case 'division':{
      const a=inferSchema(c[0],depth+1)||[],b=inferSchema(c[1],depth+1)||[]
      const bn=new Set(b.map(x=>x.name))
      return a.filter(x=>!bn.has(x.name))
    }
    default:return null
  }
}

// Bounded, local set algebra. These snapshots are transient lesson data and
// never participate in a draft, shared edit, undo record or project export.
export function evaluate(tree:Expression,text:string,t:Translate){
  const limit=()=>Error(t('Use a smaller teaching dataset','Usa meno dati per la dimostrazione','请减少教学数据量'))
  if(text.length>500000)throw limit()
  let input:unknown
  try{input=JSON.parse(text)}catch{throw Error(t('Invalid JSON','JSON non valido','JSON 格式无效'))}
  if(!record(input))throw Error(t('Expected an object with relation names','Inserisci un oggetto con i nomi delle relazioni','请使用关系名作为 JSON 对象的键'))
  const data=input
  const results=new Map<Expression,Relation>()
  const comparisons:(()=>void)[]=[]
  let cost=0,volume=0,nodes=0
  function charge(count:number){
    if((cost+=count)>800000)throw limit()
  }
  function materialize(columns:Column[],rows:Row[]):Relation{
    if(columns.length>100)throw limit()
    const seen=new Set<string>(),out:Row[]=[]
    charge(rows.length*(columns.length+1))
    for(const row of rows){
      const k=key(row)
      if((volume+=k.length)>4000000)throw limit()
      if(seen.has(k))continue
      seen.add(k)
      out.push(row)
      if(out.length>5000)throw limit()
    }
    return {columns,rows:out}
  }
  function base(n:Expression){
    const src=n.name.trim()
    const values=Object.hasOwn(data,src)?data[src]:null
    if(!src||!Array.isArray(values))throw Error(t('Supply an array of rows','Inserisci un elenco di righe','请提供行数组')+' · '+(src||'?'))
    const names=list(n.cols)
    if(!names.length&&record(values[0]))names.push(...Object.keys(values[0]))
    if(!names.length||!unique(names))throw Error(t('Specify unique columns','Definisci colonne univoche','请指定不重复的列名')+' · '+src)
    if(names.length>100||values.length>5000)throw limit()
    const types=new Map<string,string>()
    const rows=values.map(entry=>{
      if(!record(entry)||Object.keys(entry).length!==names.length)
        throw Error(t('Row does not match the columns','Riga non conforme alle colonne','行与列不匹配')+' · '+src)
      return names.map(name=>{
        const v=entry[name]
        if(!Object.hasOwn(entry,name)||!(v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v)))
          throw Error(t('Missing or invalid value','Valore mancante o non valido','缺少值或值无效')+' · '+src+'.'+name)
        if(v!==null){
          if(types.has(name)&&types.get(name)!==typeof v)throw Error(t('Mixed column types','Tipi diversi nella stessa colonna','同列中存在多种类型')+' · '+src+'.'+name)
          types.set(name,typeof v)
        }
        if(typeof v==='string'&&v.length>2000)throw limit()
        return v
      })
    })
    return materialize(names.map(name=>({src,name})),rows)
  }
  function combine(n:Expression,a:Relation,b:Relation){
    const columns=a.columns.concat(b.columns)
    if(columns.length>100)throw limit()
    const filter=n.kind==='join'?predicate(n.cond,columns,t):null
    const rows:Row[]=[]
    let indexed:Relation['join']
    function pair(x:Row,y:Row){
      charge(columns.length+1)
      const row=x.concat(y)
      if(!filter||filter.test(row)===true)rows.push(row)
      if(rows.length>5000)throw limit()
    }
    const cut=a.columns.length
    if(filter?.equi&&Math.min(...filter.equi)<cut&&Math.max(...filter.equi)>=cut){
      const i=Math.min(...filter.equi),j=Math.max(...filter.equi)-cut
      compatible(a,b,i,j,t)
      const lookup=new Map<Value,Row[]>()
      for(const row of b.rows){
        if(row[j]===null)continue
        const bucket=lookup.get(row[j])
        if(bucket)bucket.push(row)
        else lookup.set(row[j],[row])
      }
      for(const row of a.rows)for(const match of lookup.get(row[i])||[])pair(row,match)
      indexed={pairs:a.rows.length*b.rows.length,probes:a.rows.length,matches:rows.length}
    }else{
      if(a.rows.length*b.rows.length>50000)throw limit()
      for(const x of a.rows)for(const y of b.rows)pair(x,y)
    }
    return {...materialize(columns,rows),join:indexed}
  }
  function naturalJoin(a:Relation,b:Relation,mode:'inner'|'left'|'right'|'full'){
    const pairs=naturalSharedPairs(a.columns,b.columns)
    for(const [i,j] of pairs)compatible(a,b,i,j,t)
    const sharedRight=new Set(pairs.map(([,j])=>j))
    const rightKeep=b.columns.map((_,j)=>j).filter(j=>!sharedRight.has(j))
    const columns=a.columns.concat(rightKeep.map(j=>b.columns[j]))
    if(columns.length>100)throw limit()
    if(a.rows.length*b.rows.length>50000)throw limit()
    const rows:Row[]=[]
    const leftMatched=new Uint8Array(a.rows.length)
    const rightMatched=new Uint8Array(b.rows.length)
    const matches=(x:Row,y:Row)=>pairs.every(([i,j])=>x[i]!==null&&y[j]!==null&&x[i]===y[j])
    for(let li=0;li<a.rows.length;li++){
      const x=a.rows[li]
      for(let ri=0;ri<b.rows.length;ri++){
        const y=b.rows[ri]
        charge(columns.length+1)
        if(matches(x,y)){
          leftMatched[li]=1;rightMatched[ri]=1
          rows.push(x.concat(rightKeep.map(j=>y[j])))
          if(rows.length>5000)throw limit()
        }
      }
    }
    if(mode==='left'||mode==='full'){
      const pad=Array<Value>(rightKeep.length).fill(null)
      for(let li=0;li<a.rows.length;li++)if(!leftMatched[li]){
        rows.push(a.rows[li].concat(pad))
        if(rows.length>5000)throw limit()
      }
    }
    if(mode==='right'||mode==='full'){
      const sharedByLeft=new Map(pairs)
      for(let ri=0;ri<b.rows.length;ri++)if(!rightMatched[ri]){
        const y=b.rows[ri]
        const leftPart=a.columns.map((_,i)=>sharedByLeft.has(i)?y[sharedByLeft.get(i)!]:null)
        rows.push(leftPart.concat(rightKeep.map(j=>y[j])))
        if(rows.length>5000)throw limit()
      }
    }
    return materialize(columns,rows)
  }
  function thetaOuterJoin(n:Expression,a:Relation,b:Relation,mode:'left'|'right'|'full'){
    const columns=a.columns.concat(b.columns)
    if(columns.length>100)throw limit()
    if(a.rows.length*b.rows.length>50000)throw limit()
    const filter=predicate(n.cond,columns,t)
    const rows:Row[]=[]
    const leftMatched=new Uint8Array(a.rows.length)
    const rightMatched=new Uint8Array(b.rows.length)
    for(let li=0;li<a.rows.length;li++){
      const x=a.rows[li]
      for(let ri=0;ri<b.rows.length;ri++){
        const y=b.rows[ri]
        charge(columns.length+1)
        const combined=x.concat(y)
        if(filter.test(combined)===true){
          leftMatched[li]=1;rightMatched[ri]=1
          rows.push(combined)
          if(rows.length>5000)throw limit()
        }
      }
    }
    if(mode==='left'||mode==='full'){
      const pad=Array<Value>(b.columns.length).fill(null)
      for(let li=0;li<a.rows.length;li++)if(!leftMatched[li]){
        rows.push(a.rows[li].concat(pad))
        if(rows.length>5000)throw limit()
      }
    }
    if(mode==='right'||mode==='full'){
      const pad=Array<Value>(a.columns.length).fill(null)
      for(let ri=0;ri<b.rows.length;ri++)if(!rightMatched[ri]){
        rows.push(pad.concat(b.rows[ri]))
        if(rows.length>5000)throw limit()
      }
    }
    return materialize(columns,rows)
  }
  function semiAntiJoin(n:Expression,a:Relation,b:Relation,mode:'lsemi'|'rsemi'|'anti'){
    if(a.rows.length*b.rows.length>50000)throw limit()
    const useCond=!!n.cond?.trim()
    const allCols=a.columns.concat(b.columns)
    const filter=useCond?predicate(n.cond,allCols,t):null
    const pairs=useCond?[]:naturalSharedPairs(a.columns,b.columns)
    for(const [i,j] of pairs)compatible(a,b,i,j,t)
    const match=(x:Row,y:Row)=>{
      charge(2)
      if(filter)return filter.test(x.concat(y))===true
      return pairs.every(([i,j])=>x[i]!==null&&y[j]!==null&&x[i]===y[j])
    }
    if(mode==='rsemi'){
      return materialize(b.columns,b.rows.filter(y=>a.rows.some(x=>match(x,y))))
    }
    const want=mode==='lsemi'
    return materialize(a.columns,a.rows.filter(x=>b.rows.some(y=>match(x,y))===want))
  }
  function calculate(n:Expression,kids:Relation[]):Relation{
    if(n.kind==='relation')return base(n)
    const [a,b]=kids
    if(!a)throw Error(t('Complete the tree','Completa l’albero','请补全查询树'))
    const find=(s:string)=>column(a.columns,s,t)
    if(n.kind==='select'){
      const {test,referenced}=predicate(n.pred,a.columns,t)
      const answer=materialize(a.columns,a.rows.filter(row=>test(row)===true))
      const input=n.children[0]
      if(referenced.length&&(input.kind==='join'||input.kind==='product')){
        const x=results.get(input.children[0])!,y=results.get(input.children[1])!
        const left=referenced.every(i=>i<x.columns.length)
        if(left||referenced.every(i=>i>=x.columns.length))comparisons.push(()=>{
          // Re-evaluate the alternative plan only when all referenced columns
          // come from the same input. Never rewrite the student's expression.
          const side=left?x:y,local=predicate(n.pred,side.columns,t)
          charge(side.rows.length)
          const filtered={...side,rows:side.rows.filter(row=>local.test(row)===true)}
          if(filtered.rows.length===side.rows.length)return
          const plan=left?combine(input,filtered,y):combine(input,x,filtered)
          if(plan.rows.length===answer.rows.length&&plan.rows.every((row,i)=>key(row)===key(answer.rows[i])))
            answer.pushdown={left,before:x.rows.length+y.rows.length,after:filtered.rows.length+(left?y:x).rows.length}
        })
      }
      return answer
    }
    if(n.kind==='project'){
      const items=list(n.cols).map(parseProjectionItem)
      if(!items.length)throw Error(t('Select distinct columns','Scegli colonne distinte','请选择不重复的列'))
      const simpleOnly=items.every(item=>!item.computed&&!item.alias)
      if(simpleOnly){
        const indices=items.map(item=>find(item.simpleRef!))
        if(!unique(indices))throw Error(t('Select distinct columns','Scegli colonne distinte','请选择不重复的列'))
        return materialize(indices.map(i=>a.columns[i]),a.rows.map(row=>indices.map(i=>row[i])))
      }
      const outCols:Column[]=[]
      const evaluators:((row:Row)=>Value)[]=[]
      const seenOut=new Set<string>()
      for(const item of items){
        if(item.computed){
          if(!item.alias||!aliasRe.test(item.alias))
            throw Error(t('Computed projection requires AS alias','La proiezione calcolata richiede AS alias','计算投影需要 AS 别名')+' · '+item.raw)
          const fn=compileArithmetic(item.expr,a.columns,t)
          if(seenOut.has(item.alias))throw Error(t('Select distinct columns','Scegli colonne distinte','请选择不重复的列'))
          seenOut.add(item.alias)
          outCols.push({name:item.alias,src:''})
          evaluators.push(fn)
        }else{
          const idx=find(item.simpleRef!)
          const col=item.alias?{name:item.alias,src:''}:a.columns[idx]
          const outKey=col.src?col.src+'.'+col.name:col.name
          if(seenOut.has(outKey))throw Error(t('Select distinct columns','Scegli colonne distinte','请选择不重复的列'))
          seenOut.add(outKey)
          outCols.push(col)
          evaluators.push(row=>row[idx])
        }
      }
      return materialize(outCols,a.rows.map(row=>evaluators.map(fn=>fn(row))))
    }
    if(n.kind==='rename'){
      const rule=renameRule(n.map)
      const names=rule?.names??a.columns.map(c=>c.name)
      if(!rule||names.length!==a.columns.length||!unique(names))throw Error(t('Check the new column names','Verifica i nuovi nomi delle colonne','请检查新列名'))
      return materialize(names.map(name=>({src:rule.src,name})),a.rows)
    }
    if(n.kind==='sort'){
      const specs=parseSortSpecs(n.cols)
      if(!specs)throw Error(t('Specify sort columns (e.g. age DESC, name ASC)','Specifica colonne di ordinamento (es. age DESC)','请指定排序列（例如 age DESC, name ASC）'))
      const keys=specs.map(s=>({idx:find(s.col),dir:s.dir==='DESC'?-1:1}))
      const sorted=a.rows.slice().sort((r1,r2)=>{
        for(const {idx,dir} of keys){
          const v1=r1[idx],v2=r2[idx]
          if(v1===v2)continue
          if(v1===null)return 1
          if(v2===null)return -1
          if(typeof v1==='number'&&typeof v2==='number')return (v1-v2)*dir
          return String(v1).localeCompare(String(v2))*dir
        }
        return 0
      })
      return materialize(a.columns,sorted)
    }
    if(n.kind==='distinct'){
      return materialize(a.columns,a.rows)
    }
    if(n.kind==='group'){
      const by=list(n.groupBy).map(find),functions=list(n.aggs).map(s=>aggregate(s,a.columns,t))
      const groupedNames=new Set(by.map(i=>a.columns[i].name))
      if(!functions.length||!unique(by)||functions.some(f=>groupedNames.has(f.name))||!unique(functions.map(f=>f.name)))
        throw Error(t('Specify aggregates with unique aliases','Specifica aggregati con alias univoci','请指定聚合函数并使用不同别名'))
      const groups=new Map<string,{values:Row,rows:Row[]}>()
      if(!by.length)groups.set('[]',{values:[],rows:[]})
      for(const row of a.rows){
        const values=by.map(i=>row[i]),k=key(values)
        const group=groups.get(k)
        if(group)group.rows.push(row)
        else groups.set(k,{values,rows:[row]})
      }
      const cols=by.map(i=>a.columns[i]).concat(functions.map(f=>({name:f.name,src:''})))
      charge(functions.length*(a.rows.length+1))
      return materialize(cols,[...groups.values()].map(g=>g.values.concat(functions.map(f=>f.apply(g.rows)))))
    }
    if(!b)throw Error(t('Missing second relation','Manca la seconda relazione','缺少第二个关系'))
    if(n.kind==='join'||n.kind==='product')return combine(n,a,b)
    if(n.kind==='njoin')return naturalJoin(a,b,'inner')
    if(n.kind==='ljoin'||n.kind==='rjoin'||n.kind==='fjoin'){
      const mode=n.kind==='ljoin'?'left':n.kind==='rjoin'?'right':'full'
      return n.cond?.trim()?thetaOuterJoin(n,a,b,mode):naturalJoin(a,b,mode)
    }
    if(n.kind==='lsemi'||n.kind==='rsemi'||n.kind==='anti'){
      return semiAntiJoin(n,a,b,n.kind)
    }
    if(n.kind==='division'){
      const shared=b.columns.map((c,i)=>{
        const j=find(c.name)
        compatible(a,b,j,i,t)
        return j
      })
      if(!unique(shared))throw Error(t('Check divisor columns','Verifica le colonne del divisore','请检查除数的列'))
      const keep=a.columns.map((_,i)=>i).filter(i=>!shared.includes(i))
      const divisor=new Set(b.rows.map(key))
      const groups=new Map<string,{values:Row,matches:number}>()
      for(const row of a.rows){
        const values=keep.map(i=>row[i]),k=key(values)
        const g=groups.get(k)||{values,matches:0}
        if(divisor.has(key(shared.map(i=>row[i]))))g.matches++
        groups.set(k,g)
      }
      return materialize(keep.map(i=>a.columns[i]),[...groups.values()].filter(g=>g.matches===divisor.size).map(g=>g.values))
    }
    if(!['union','intersect','diff'].includes(n.kind)||a.columns.length!==b.columns.length)
      throw Error(t('Check operand schemas','Verifica gli schemi degli operandi','请检查两侧关系的列数'))
    a.columns.forEach((_,i)=>compatible(a,b,i,i,t))
    if(n.kind==='union')return materialize(a.columns,a.rows.concat(b.rows))
    const right=new Set(b.rows.map(key))
    return materialize(a.columns,a.rows.filter(row=>right.has(key(row))===(n.kind==='intersect')))
  }
  function visit(n:Expression,depth:number):Relation{
    if(depth>70||++nodes>300)throw limit()
    const children=n.children.map(c=>visit(c,depth+1))
    const relation=calculate(n,children)
    results.set(n,relation)
    return relation
  }
  visit(tree,0)
  // Optional comparison shares the remaining budget. A rejected alternative
  // (e.g. unmatched rows of an incompatible type) cannot invalidate a result.
  for(const compare of comparisons){
    if(cost>=800000||volume>=4000000)break
    try{compare()}catch(error){if(!(error instanceof Error)||error.constructor!==Error)throw error}
  }
  return results
}

/* ---------------- Pure Column Lineage Tracer ---------------- */
export type LineageStep={
  nodeId:string
  kind:string
  role:'origin'|'pass'|'rename'|'aggregate'|'compute'|'drop'|'join'|'set'
  columnIn?:string
  columnOut?:string
  detail?:string
}
export type ColumnLineage={
  targetColumn:string
  found:boolean
  origins:{table:string,nodeId:string,column:string}[]
  steps:LineageStep[]
  nodeIds:string[]
  renames:{nodeId:string,from:string,to:string}[]
  aggregationSources:{nodeId:string,expr:string,sourceColumns:string[]}[]
  projectionDrops:{nodeId:string,droppedAt:string,reason:string}[]
}

function matchColumnIndex(cols:Column[],target:string):number{
  const exact=cols.flatMap((c,i)=>c.src&&c.src+'.'+c.name===target?[i]:[])
  if(exact.length===1)return exact[0]
  const byName=cols.flatMap((c,i)=>c.name===target?[i]:[])
  if(byName.length===1)return byName[0]
  const ref=refParts(target)
  const fallback=cols.flatMap((c,i)=>(!ref.src||c.src===ref.src)&&c.name===ref.name?[i]:[])
  return fallback.length?fallback[0]:-1
}

export function traceColumnLineage(root:Expression,colName:string):ColumnLineage{
  const target=colName.trim()
  const origins:{table:string,nodeId:string,column:string}[]=[]
  const originKeys=new Set<string>()
  const steps:LineageStep[]=[]
  const nodeIdSet=new Set<string>()
  const renames:{nodeId:string,from:string,to:string}[]=[]
  const aggregationSources:{nodeId:string,expr:string,sourceColumns:string[]}[]=[]
  const projectionDrops:{nodeId:string,droppedAt:string,reason:string}[]=[]

  const addOrigin=(table:string,nodeId:string,col:string)=>{
    const k=nodeId+':'+col
    if(originKeys.has(k))return
    originKeys.add(k)
    origins.push({table,nodeId,column:col})
  }
  const collectLeafRelations=(n:Expression|undefined,depth=0)=>{
    if(!n||n.kind==='slot'||depth>40)return
    if(n.kind==='relation'){
      nodeIdSet.add(n.id)
      addOrigin(n.name||'?',n.id,'*')
      steps.push({nodeId:n.id,kind:n.kind,role:'origin',columnOut:'*',detail:n.name||'?'})
      return
    }
    for(const ch of n.children||[])collectLeafRelations(ch,depth+1)
  }

  function trace(n:Expression|undefined,col:string,depth=0):boolean{
    if(!n||n.kind==='slot'||depth>40)return false
    const schema=inferSchema(n)
    if(!schema)return false
    const idx=matchColumnIndex(schema,col)
    if(idx<0)return false
    nodeIdSet.add(n.id)
    const matched=schema[idx]
    const outLabel=matched.src?matched.src+'.'+matched.name:matched.name
    const [left,right]=n.children||[]

    switch(n.kind){
      case 'relation':
        addOrigin(n.name||'?',n.id,matched.name)
        steps.push({nodeId:n.id,kind:n.kind,role:'origin',columnOut:outLabel,detail:n.name+'.'+matched.name})
        return true
      case 'select':
      case 'sort':
      case 'distinct':
        steps.push({nodeId:n.id,kind:n.kind,role:'pass',columnIn:col,columnOut:outLabel})
        return trace(left,col,depth+1)
      case 'project':{
        const items=list(n.cols).map(parseProjectionItem)
        const item=items[idx]
        if(!item)return false
        if(item.computed){
          steps.push({nodeId:n.id,kind:n.kind,role:'compute',columnIn:item.refs.join(', '),columnOut:outLabel,detail:item.expr})
          if(item.alias)renames.push({nodeId:n.id,from:item.expr,to:item.alias})
          for(const r of item.refs)trace(left,r,depth+1)
          return true
        }
        if(item.alias){
          renames.push({nodeId:n.id,from:item.simpleRef!,to:item.alias})
          steps.push({nodeId:n.id,kind:n.kind,role:'rename',columnIn:item.simpleRef!,columnOut:item.alias})
          return trace(left,item.simpleRef!,depth+1)
        }
        steps.push({nodeId:n.id,kind:n.kind,role:'pass',columnIn:item.simpleRef!,columnOut:outLabel})
        return trace(left,item.simpleRef!,depth+1)
      }
      case 'rename':{
        const childSchema=inferSchema(left)
        const srcCol=childSchema?.[idx]
        const srcLabel=srcCol?(srcCol.src?srcCol.src+'.'+srcCol.name:srcCol.name):matched.name
        renames.push({nodeId:n.id,from:srcLabel,to:outLabel})
        steps.push({nodeId:n.id,kind:n.kind,role:'rename',columnIn:srcLabel,columnOut:outLabel})
        return srcCol?trace(left,srcLabel,depth+1):false
      }
      case 'group':{
        const by=list(n.groupBy)
        if(idx<by.length){
          steps.push({nodeId:n.id,kind:n.kind,role:'pass',columnIn:by[idx],columnOut:outLabel,detail:'GROUP BY'})
          return trace(left,by[idx],depth+1)
        }
        const aggExpr=list(n.aggs)[idx-by.length]||''
        const m=/^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*([^()\s]+)\s*\)/iu.exec(aggExpr)
        const arg=m?m[2]:''
        const sourceColumns=arg&&arg!=='*'?[arg]:[]
        aggregationSources.push({nodeId:n.id,expr:aggExpr,sourceColumns})
        steps.push({nodeId:n.id,kind:n.kind,role:'aggregate',columnIn:arg||'*',columnOut:outLabel,detail:aggExpr})
        if(arg==='*'){collectLeafRelations(left,depth+1);return true}
        return arg?trace(left,arg,depth+1):true
      }
      case 'join':
      case 'product':{
        const ls=inferSchema(left)||[]
        steps.push({nodeId:n.id,kind:n.kind,role:'join',columnIn:outLabel,columnOut:outLabel})
        if(idx<ls.length)return trace(left,col,depth+1)||trace(left,matched.name,depth+1)
        return trace(right,col,depth+1)||trace(right,matched.name,depth+1)
      }
      case 'njoin':
      case 'ljoin':
      case 'rjoin':
      case 'fjoin':{
        const ls=inferSchema(left)||[],rs=inferSchema(right)||[]
        steps.push({nodeId:n.id,kind:n.kind,role:'join',columnIn:outLabel,columnOut:outLabel})
        if(n.kind!=='njoin'&&n.cond?.trim()){
          if(idx<ls.length)return trace(left,col,depth+1)||trace(left,matched.name,depth+1)
          return trace(right,col,depth+1)||trace(right,matched.name,depth+1)
        }
        const pairs=naturalSharedPairs(ls,rs)
        const sharedPair=pairs.find(([i])=>i===idx)
        if(sharedPair){
          const rCol=rs[sharedPair[1]]
          const aOk=trace(left,matched.src?matched.src+'.'+matched.name:matched.name,depth+1)
          const bOk=trace(right,rCol.src?rCol.src+'.'+rCol.name:rCol.name,depth+1)
          return aOk||bOk
        }
        if(idx<ls.length)return trace(left,col,depth+1)||trace(left,matched.name,depth+1)
        return trace(right,col,depth+1)||trace(right,matched.name,depth+1)
      }
      case 'lsemi':
      case 'anti':
      case 'division':
        steps.push({nodeId:n.id,kind:n.kind,role:'join',columnIn:outLabel,columnOut:outLabel})
        return trace(left,col,depth+1)||trace(left,matched.name,depth+1)
      case 'rsemi':
        steps.push({nodeId:n.id,kind:n.kind,role:'join',columnIn:outLabel,columnOut:outLabel})
        return trace(right,col,depth+1)||trace(right,matched.name,depth+1)
      case 'union':
      case 'intersect':
      case 'diff':{
        const ls=inferSchema(left)||[],rs=inferSchema(right)||[]
        const lCol=ls[idx],rCol=rs[idx]
        steps.push({nodeId:n.id,kind:n.kind,role:'set',columnIn:outLabel,columnOut:outLabel})
        const lOk=lCol?trace(left,lCol.src?lCol.src+'.'+lCol.name:lCol.name,depth+1):false
        const rOk=n.kind!=='diff'&&rCol?trace(right,rCol.src?rCol.src+'.'+rCol.name:rCol.name,depth+1):false
        return lOk||rOk
      }
      default:return false
    }
  }

  const found=trace(root,target,0)

  // If the requested column is not present at root, search for where it was dropped (e.g. by π, γ, ÷, semi-join).
  if(!found){
    const findDrops=(n:Expression|undefined,depth=0)=>{
      if(!n||n.kind==='slot'||depth>40)return
      const mySchema=inferSchema(n)||[]
      const hasHere=matchColumnIndex(mySchema,target)>=0
      if(!hasHere){
        for(const ch of n.children||[]){
          const chSchema=inferSchema(ch)||[]
          if(matchColumnIndex(chSchema,target)>=0){
            projectionDrops.push({
              nodeId:n.id,
              droppedAt:n.kind,
              reason:n.kind==='project'?'Dropped by projection π'
                :n.kind==='group'?'Dropped by grouping γ'
                :n.kind==='division'?'Consumed by division ÷'
                :'Dropped by '+n.kind
            })
            steps.push({nodeId:n.id,kind:n.kind,role:'drop',columnIn:target,detail:'Dropped at '+n.kind})
            nodeIdSet.add(n.id)
            trace(ch,target,depth+1)
            return
          }
        }
      }
      for(const ch of n.children||[])findDrops(ch,depth+1)
    }
    findDrops(root,0)
  }

  return {
    targetColumn:target,
    found,
    origins,
    steps,
    nodeIds:[...nodeIdSet],
    renames,
    aggregationSources,
    projectionDrops
  }
}

/* ---------------- Safe Equivalence Transformation Engine ---------------- */
export type EquivalenceRule='selection-split'|'selection-combine'|'selection-pushdown'|'projection-merge'|'redundant-distinct'
export type EquivalenceSuggestion={
  id:string
  rule:EquivalenceRule
  ruleName:{en:string,it:string,zh:string}
  nodeId:string
  precondition:{en:string,it:string,zh:string}
  beforeExpr:string
  afterExpr:string
  before:Expression
  after:Expression
}

function splitTopConjunction(pred:string):string[]|null{
  const text=pred.trim()
  if(!text)return null
  const parts:string[]=[]
  let start=0,depth=0,quote=''
  for(let i=0;i<text.length;i++){
    const ch=text[i]
    if(quote){
      if(ch===quote){if(text[i+1]===quote)i++;else quote=''}
      continue
    }
    if(ch==="'"||ch==='"'){quote=ch;continue}
    if(ch==='('){depth++;continue}
    if(ch===')'){depth=Math.max(0,depth-1);continue}
    if(depth>0)continue
    // Top-level OR prevents safe conjunctive split.
    if(ch==='∨'||(/^or\b/i.test(text.slice(i))&&(i===0||!/[\p{L}\d_]/u.test(text[i-1])))){
      return null
    }
    if(ch==='∧'){
      parts.push(text.slice(start,i).trim())
      start=i+1
    }else if(/^and\b/i.test(text.slice(i))&&(i===0||!/[\p{L}\d_]/u.test(text[i-1]))){
      parts.push(text.slice(start,i).trim())
      i+=2
      start=i+1
    }
  }
  parts.push(text.slice(start).trim())
  return parts.length>=2&&parts.every(Boolean)?parts:null
}

function hasTopOr(pred:string):boolean{
  const text=pred.trim()
  let depth=0,quote=''
  for(let i=0;i<text.length;i++){
    const ch=text[i]
    if(quote){if(ch===quote){if(text[i+1]===quote)i++;else quote=''}continue}
    if(ch==="'"||ch==='"'){quote=ch;continue}
    if(ch==='('){depth++;continue}
    if(ch===')'){depth=Math.max(0,depth-1);continue}
    if(depth===0&&(ch==='∨'||(/^or\b/i.test(text.slice(i))&&(i===0||!/[\p{L}\d_]/u.test(text[i-1])))))return true
  }
  return false
}

function isNullUnsafePredicate(pred:string):boolean{
  // Strip quoted strings so string literals containing "null" don't falsely trigger.
  const stripped=pred.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"/g,"''")
  return /\bis\s+(?:not\s+)?null\b|\bnull\b/i.test(stripped)
}

function replaceAtPath(root:Expression,path:number[],make:(target:Expression)=>Expression):Expression{
  const copy=structuredClone(root)
  if(!path.length)return make(copy)
  let parent=copy
  for(let i=0;i<path.length-1;i++)parent=parent.children[path[i]]
  const last=path[path.length-1]
  parent.children[last]=make(parent.children[last])
  return copy
}

function applyCatalog(node:Expression,catalog?:Record<string,string[]>):Expression{
  if(!catalog)return node
  const copy=structuredClone(node)
  const fill=(n:Expression)=>{
    if(n.kind==='relation'&&!n.cols?.trim()&&n.name&&Array.isArray(catalog[n.name])){
      n.cols=catalog[n.name].join(', ')
    }
    for(const ch of n.children||[])fill(ch)
  }
  fill(copy)
  return copy
}

export function suggestEquivalences(root:Expression,catalog?:Record<string,string[]>):EquivalenceSuggestion[]{
  if(!root||root.kind==='slot')return []
  const working=applyCatalog(root,catalog)
  const out:EquivalenceSuggestion[]=[]
  let seq=0
  const mkId=(prefix:string)=>prefix+'_'+(++seq)

  function visit(n:Expression,path:number[],depth:number){
    if(!n||n.kind==='slot'||depth>40)return
    const child=n.children[0]

    // Rule 1: Selection Split: σ_{A ∧ B}(E) ≡ σ_A(σ_B(E))
    if(n.kind==='select'&&n.pred?.trim()&&child&&child.kind!=='slot'){
      const parts=splitTopConjunction(n.pred)
      if(parts&&parts.length>=2){
        const head=parts[0]
        const tail=parts.slice(1).join(' AND ')
        const after=replaceAtPath(working,path,target=>{
          const inner:Expression={
            id:target.id+'_split_'+(seq+1),kind:'select',name:'',cols:'',
            pred:tail,map:'',cond:'',groupBy:'',aggs:'',
            children:[target.children[0]]
          }
          return {...target,pred:head,children:[inner]}
        })
        out.push({
          id:mkId('eq'),
          rule:'selection-split',
          ruleName:{en:'Split selection (σ_{A∧B})',it:'Scomponi selezione (σ_{A∧B})',zh:'拆分合取选择 (σ_{A∧B})'},
          nodeId:n.id,
          precondition:{
            en:'Top-level conjunctive predicate (A AND B) splits equivalently into cascading selections.',
            it:'Un predicato congiuntivo (A AND B) equivale a selezioni in cascata.',
            zh:'顶层合取条件 (A AND B) 可等价拆分为级联选择。'
          },
          beforeExpr:formatAlgebra(working,'unicode'),
          afterExpr:formatAlgebra(after,'unicode'),
          before:structuredClone(working),
          after
        })
      }
    }

    // Rule 2: Selection Combine: σ_A(σ_B(E)) ≡ σ_{A ∧ B}(E)
    if(n.kind==='select'&&n.pred?.trim()&&child?.kind==='select'&&child.pred?.trim()){
      const a=hasTopOr(n.pred)?'('+n.pred.trim()+')':n.pred.trim()
      const b=hasTopOr(child.pred)?'('+child.pred.trim()+')':child.pred.trim()
      const after=replaceAtPath(working,path,target=>({
        ...target,
        pred:a+' AND '+b,
        children:[target.children[0].children[0]]
      }))
      out.push({
        id:mkId('eq'),
        rule:'selection-combine',
        ruleName:{en:'Combine selections (σ_A(σ_B))',it:'Unisci selezioni (σ_A(σ_B))',zh:'合并级联选择 (σ_A(σ_B))'},
        nodeId:n.id,
        precondition:{
          en:'Nested selections σ_A(σ_B(E)) combine into σ_{A AND B}(E).',
          it:'Selezioni annidate σ_A(σ_B(E)) si combinano in σ_{A AND B}(E).',
          zh:'嵌套选择 σ_A(σ_B(E)) 等价于单个合取选择 σ_{A AND B}(E)。'
        },
        beforeExpr:formatAlgebra(working,'unicode'),
        afterExpr:formatAlgebra(after,'unicode'),
        before:structuredClone(working),
        after
      })
    }

    // Rule 3: Safe Selection Pushdown
    // ONLY across inner/natural/theta join or cartesian product when referenced columns belong strictly to one side.
    // EXPLICITLY BLOCKED across outer joins (ljoin/rjoin/fjoin), group, division, diff, anti, semi joins, or NULL-unsafe predicates.
    if(n.kind==='select'&&n.pred?.trim()&&child&&(child.kind==='join'||child.kind==='njoin'||child.kind==='product')){
      const leftChild=child.children[0],rightChild=child.children[1]
      if(leftChild&&rightChild&&leftChild.kind!=='slot'&&rightChild.kind!=='slot'&&!isNullUnsafePredicate(n.pred)){
        const leftCols=inferSchema(leftChild),rightCols=inferSchema(rightChild),joinCols=inferSchema(child)
        if(leftCols?.length&&rightCols?.length&&joinCols?.length){
          try{
            const parsed=predicate(n.pred,joinCols,defaultT)
            if(parsed.referenced.length){
              let side:'left'|'right'|null=null
              if(child.kind==='njoin'){
                const sharedPairs=naturalSharedPairs(leftCols,rightCols)
                const sharedLeftIdx=new Set(sharedPairs.map(([i])=>i))
                const allLeftExclusive=parsed.referenced.every(i=>i<leftCols.length&&!sharedLeftIdx.has(i))
                const allRightExclusive=parsed.referenced.every(i=>i>=leftCols.length)
                if(allLeftExclusive)side='left'
                else if(allRightExclusive)side='right'
              }else{
                const allLeft=parsed.referenced.every(i=>i<leftCols.length)
                const allRight=parsed.referenced.every(i=>i>=leftCols.length)
                if(allLeft)side='left'
                else if(allRight)side='right'
              }
              if(side){
                const targetCols=side==='left'?leftCols:rightCols
                // Verify predicate resolves unambiguously on the single pushed-down side.
                predicate(n.pred,targetCols,defaultT)
                const idx=side==='left'?0:1
                const after=replaceAtPath(working,path,target=>{
                  const joinNode=target.children[0]
                  const pushed:Expression={...target,children:[joinNode.children[idx]]}
                  const kids=joinNode.children.slice()
                  kids[idx]=pushed
                  return {...joinNode,children:kids}
                })
                out.push({
                  id:mkId('eq'),
                  rule:'selection-pushdown',
                  ruleName:{
                    en:'Push selection down ('+(side==='left'?'left':'right')+')',
                    it:'Anticipa selezione ('+(side==='left'?'sinistra':'destra')+')',
                    zh:'选择下推（'+(side==='left'?'左侧':'右侧')+'）'
                  },
                  nodeId:n.id,
                  precondition:{
                    en:'Inner join / product with NULL-safe predicate referencing only '+(side==='left'?'left':'right')+' input columns.',
                    it:'Join interno / prodotto con predicato sicuro rispetto a NULL che usa solo colonne di '+(side==='left'?'sinistra':'destra')+'.',
                    zh:'内连接 / 笛卡尔积上的 NULL 安全谓词，仅引用'+(side==='left'?'左侧':'右侧')+'关系的列。'
                  },
                  beforeExpr:formatAlgebra(working,'unicode'),
                  afterExpr:formatAlgebra(after,'unicode'),
                  before:structuredClone(working),
                  after
                })
              }
            }
          }catch{/* invalid or ambiguous predicate: do not suggest pushdown */}
        }
      }
    }

    // Rule 4: Projection Merge: π_A(π_B(E)) ≡ π_A(E) when A ⊆ B and no alias/computed dependency in B.
    if(n.kind==='project'&&child?.kind==='project'&&n.cols?.trim()&&child.cols?.trim()){
      const outerItems=list(n.cols).map(parseProjectionItem)
      const innerItems=list(child.cols).map(parseProjectionItem)
      const innerHasComputedOrAlias=innerItems.some(i=>i.computed||!!i.alias)
      const outerPlain=outerItems.every(i=>!i.computed)
      const innerSchema=inferSchema(child)
      const grandChildSchema=inferSchema(child.children[0])
      if(!innerHasComputedOrAlias&&outerPlain&&outerItems.length&&innerSchema?.length&&grandChildSchema?.length){
        const subset=outerItems.every(item=>matchColumnIndex(innerSchema,item.simpleRef!)>=0&&matchColumnIndex(grandChildSchema,item.simpleRef!)>=0)
        if(subset){
          const after=replaceAtPath(working,path,target=>({
            ...target,
            children:[target.children[0].children[0]]
          }))
          out.push({
            id:mkId('eq'),
            rule:'projection-merge',
            ruleName:{en:'Merge projections (π_A(π_B))',it:'Fondi proiezioni (π_A(π_B))',zh:'合并级联投影 (π_A(π_B))'},
            nodeId:n.id,
            precondition:{
              en:'Outer projection columns are a subset of inner plain projection columns (A ⊆ B).',
              it:'Le colonne della proiezione esterna sono un sottoinsieme di quella interna (A ⊆ B).',
              zh:'外层投影列是内层普通投影列的子集 (A ⊆ B)。'
            },
            beforeExpr:formatAlgebra(working,'unicode'),
            afterExpr:formatAlgebra(after,'unicode'),
            before:structuredClone(working),
            after
          })
        }
      }
    }

    // Rule 5: Redundant Double-Dedup Removal: δ(δ(E)) ≡ δ(E)
    if(n.kind==='distinct'&&child?.kind==='distinct'){
      const after=replaceAtPath(working,path,target=>({
        ...target,
        children:[target.children[0].children[0]]
      }))
      out.push({
        id:mkId('eq'),
        rule:'redundant-distinct',
        ruleName:{en:'Remove redundant distinct (δ(δ))',it:'Rimuovi duplicazione ridondante (δ(δ))',zh:'移除冗余去重 (δ(δ))'},
        nodeId:n.id,
        precondition:{
          en:'Duplicate elimination is idempotent: δ(δ(E)) ≡ δ(E).',
          it:'L’eliminazione dei duplicati è idempotente: δ(δ(E)) ≡ δ(E).',
          zh:'去重算子满足幂等律：δ(δ(E)) ≡ δ(E)。'
        },
        beforeExpr:formatAlgebra(working,'unicode'),
        afterExpr:formatAlgebra(after,'unicode'),
        before:structuredClone(working),
        after
      })
    }

    n.children.forEach((ch,i)=>visit(ch,[...path,i],depth+1))
  }

  visit(working,[],0)
  return out
}
