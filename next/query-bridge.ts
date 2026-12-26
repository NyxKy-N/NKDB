import {windowSpec} from './query-window'
import {list} from './algebra-engine'
import type {Expression} from './algebra-engine'

// Tokenize before recognizing clauses. Literals such as 'A AND B' must not
// become operators. Unsupported constructs fail before the editor replaces a tree.
const id=/^[\p{L}_][\p{L}\d_]*$/u
const ref=/^[\p{L}_][\p{L}\d_]*(?:\.[\p{L}_][\p{L}\d_]*)?$/u
const aggregate=/^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(\*|[\p{L}_][\p{L}\d_]*(?:\.[\p{L}_][\p{L}\d_]*)?)\s*\)(?:\s+AS\s+([\p{L}_][\p{L}\d_]*))?$/iu
function reject(at:string):never{throw Error('SQL ↔ RA · '+at)}
function check(value:string,pattern:RegExp){
  if(!pattern.test(value))reject(value)
  return value
}
function tokens(input:string){
  const scan=/\s+|'(?:''|[^'])*'|[\p{L}_][\p{L}\d_]*(?:\.[\p{L}_][\p{L}\d_]*)?|\d+(?:\.\d+)?|<=|>=|<>|!=|[-+*/=<>(),]/uy
  const result:string[]=[]
  while(scan.lastIndex<input.length){
    const at=scan.lastIndex
    const token=scan.exec(input)?.[0]
    if(!token||result.length>1500)reject(input.slice(at,at+30))
    if(token.trim())result.push(token)
  }
  return result
}
function predicate(raw:string){
  const ts=tokens(raw)
  let i=0
  const take=(s:string)=>ts[i]?.toUpperCase()===s&&!!ts[i++]
  function clause(depth:number):void{
    if(depth>32)reject('depth')
    do{
      take('NOT')
      if(take('(')){
        clause(depth+1)
        if(!take(')'))reject(')')
      }else{
        check(ts[i++]||'',ref)
        if(take('IS')){
          take('NOT')
          if(!take('NULL'))reject('NULL')
        }else{
          check(ts[i++]||'',/^(?:=|<>|!=|<=|>=|<|>)$/)
          const neg=take('-')
          const v=ts[i++]||''
          if(!/^\d+(?:\.\d+)?$/.test(v)&&(neg||(!ref.test(v)&&!v.startsWith("'"))||/^null$/i.test(v)))reject(v)
        }
      }
    }while(take('AND')||take('OR'))
  }
  clause(0)
  if(i!==ts.length)reject(ts[i])
  return raw.trim().replace(/'(?:''|[^'])*'|-\s+(?=\d)/g,s=>s.startsWith("'")?s:'-')
}
function items(s:string,pattern:RegExp){
  return s.split(',').map(x=>check(x.trim(),pattern))
}
const projection=/^[\p{L}_][\p{L}\d_.]*(?:\s+AS\s+[\p{L}_][\p{L}\d_]*)?$/iu
const ordering=/^[\p{L}_][\p{L}\d_.]*(?:\s+(?:ASC|DESC))?$/iu
function project(s:string){
  if(projection.test(s))return s
  if(/\bOVER\s*\(/i.test(s)){
    const parts=s.match(/^(.+?)\s+AS\s+[\p{L}_][\p{L}\d_]*$/iu)
    if(!parts)reject('Window AS alias')
    windowSpec(parts[1])
    return s
  }
  const m=s.match(/^(.+?)\s+AS\s+([\p{L}_][\p{L}\d_]*)$/iu)
  if(!m)reject(s)
  if(/^-\s*\d+(?:\.\d+)?$/.test(m[1]))return s.replace(/^-\s+/,'-')
  let depth=0,operand=true
  for(const t of tokens(m[1])){
    if(operand&&t==='('){if(++depth>24)reject(s)}
    else if(!operand&&t===')'){if(--depth<0)reject(s)}
    else if(operand&&(ref.test(t)||/^\d+(?:\.\d+)?$/.test(t)))operand=false
    else if(!operand&&['+','-','*','/'].includes(t))operand=true
    else reject(s)
  }
  if(depth||operand)reject(s)
  return s
}
function agg(s:string){
  const m=aggregate.exec(s)
  if(!m||(m[2]==='*'&&m[1].toUpperCase()!=='COUNT'))reject(s)
  return s
}
const joins:Record<string,string>={JOIN:'⋈','INNER JOIN':'⋈','LEFT JOIN':'⟕','RIGHT JOIN':'⟖','FULL JOIN':'⟗','CROSS JOIN':'×','NATURAL JOIN':'⋈'}
export function fromSql(raw:string){
  return parseQuery(tokens(raw.trim().replace(/;$/,'')),new Map(),0)
}
function parseQuery(ts:string[],outer:Map<string,string>,depth:number,recursiveCols?:string[]):string{
  if(depth>16)reject('CTE depth')
  const bindings=new Map(outer)
  let i=0
  const peek=()=>ts[i]?.toUpperCase()
  const take=(word:string)=>peek()===word&&!!ts[i++]
  const need=(word:string)=>{if(!take(word))reject(word)}
  const stops=['WHERE','GROUP','ORDER','UNION','INTERSECT','EXCEPT']
  const until=(end:string[])=>{
    const start=i
    let level=0
    while(i<ts.length){
      if(!level&&end.includes(peek()))break
      if(ts[i]==='(')level++
      if(ts[i]===')'&&--level<0)reject(')')
      i++
    }
    if(level||start===i)reject(ts[start]||'…')
    return ts.slice(start,i).join(' ')
  }
  function body(){
    need('(')
    const start=i
    let level=1
    while(i<ts.length){
      const token=ts[i++]
      if(token==='(')level++
      if(token===')'&&!--level)return ts.slice(start,i-1)
    }
    return reject(')')
  }
  const nested=()=>parseQuery(body(),bindings,depth+1)
  if(take('WITH')){
    const recursive=take('RECURSIVE')
    const local=new Set<string>()
    do{
      const name=check(ts[i++]||'',id).toLowerCase()
      if(local.has(name))reject(name)
      local.add(name)
      const names=peek()==='('?items(body().join(' '),id):[]
      need('AS')
      const parts=body()
      bindings.set(name,'')
      if(recursive&&parts.some((s,j)=>s.toLowerCase()===name&&/^(FROM|JOIN)$/i.test(parts[j-1]))){
        if(!names.length||new Set(names.map(s=>s.toLowerCase())).size!==names.length)reject('Recursive CTE needs column names')
        const union=parts.findIndex(s=>s.toUpperCase()==='UNION')
        if(union<0)reject('Missing recursive UNION')
        const all=parts[union+1]?.toUpperCase()==='ALL'
        const seed=parts.slice(0,union),step=parts.slice(union+(all?2:1))
        const self=step.filter((s,j)=>s.toLowerCase()===name&&/^(FROM|JOIN)$/i.test(step[j-1]))
        if(self.length!==1||step.some(s=>/^(UNION|EXCEPT|INTERSECT|GROUP|OVER|ORDER)$/i.test(s)))reject('Linear recursion only')
        // The exporter emits AS aliases even for a literal seed without FROM.
        const literals=seed.slice(1).join(' ').split(',').map(v=>
          /^\s*(-?\s*\d+(?:\.\d+)?)(?:\s+AS\s+[\p{L}_][\p{L}\d_]*)?\s*$/iu.exec(v))
        const constant=seed[0]?.toUpperCase()==='SELECT'&&literals.every(Boolean)
        if(constant&&literals.length!==names.length)reject('Recursive seed arity')
        const seedExpr=constant?'π['+literals.map((v,j)=>v![1].replace(/\s/g,'')+' AS '+names[j]).join(', ')+'](ι())':
          parseQuery(seed,bindings,depth+1,names)
        const scope=new Map(bindings)
        scope.delete(name)
        const stepExpr=parseQuery(step,scope,depth+1,names)
        bindings.set(name,'μ['+name+'('+names.join(',')+');'+(all?'ALL':'SET')+'](('+seedExpr+' ∪ '+stepExpr+'))')
      }else{
        const sub=parseQuery(parts,bindings,depth+1)
        if(names.length)reject('Nonrecursive CTE column list')
        bindings.set(name,sub)
      }
    }while(take(','))
  }
  function relation(){
    const sub=peek()==='('
    const name=sub?'':check(ts[i++]||'',id)
    const source=sub?nested():bindings.get(name.toLowerCase())
    if(source==='')reject('recursive reference '+name)
    const alias=take('AS')?check(ts[i++]||'',id):name
    if(!alias)reject('Derived table requires AS')
    if(sub&&source?.startsWith('ρ['+alias+'](μ['))return source
    return source!==undefined||alias!==name?'ρ['+alias+']('+(source??name)+')':name
  }
  function select(){
    need('SELECT')
    const distinct=take('DISTINCT')
    const cols=list(until(['FROM'])).map((s,j)=>recursiveCols?.[j]&&!projection.test(s)&&!/\sAS\s/i.test(s)&&s!=='*'?s+' AS '+recursiveCols[j]:s)
    if(recursiveCols&&cols[0]!=='*'&&cols.length!==recursiveCols.length)reject('Recursive projection arity')
    need('FROM')
    let expr=relation()
    const prefixes=['INNER','LEFT','RIGHT','FULL','CROSS','NATURAL','JOIN']
    while(prefixes.includes(peek())){
      const prefix=peek()==='JOIN'?'':ts[i++].toUpperCase()+' '
      if(['LEFT ','RIGHT ','FULL '].includes(prefix))take('OUTER')
      need('JOIN')
      const table=relation()
      let op=joins[prefix+'JOIN']
      if(prefix!=='CROSS '&&prefix!=='NATURAL '){
        need('ON')
        op+='['+predicate(until([...prefixes,...stops]))+']'
      }
      expr='('+expr+' '+op+' '+table+')'
      if(expr.length>12000)reject('Expanded CTE > 12000')
    }
    if(take('WHERE'))expr='σ['+predicate(until(stops))+']('+expr+')'
    const grouped=take('GROUP')
    if(grouped||cols.some(c=>aggregate.test(c))){
      let by:string[]=[]
      if(grouped){
        need('BY')
        by=items(until(stops),ref)
      }
      if(cols.length<=by.length||by.some((c,j)=>cols[j]!==c))reject('GROUP BY')
      expr='γ['+by.join(', ')+'; '+cols.slice(by.length).map(agg).join(', ')+']('+expr+')'
    }else if(cols.length!==1||cols[0]!=='*'){
      expr='π['+cols.map(project).join(', ')+']('+expr+')'
    }
    return distinct?'δ('+expr+')':expr
  }
  let expr=select()
  const ops=new Map([['UNION','∪'],['INTERSECT','∩'],['EXCEPT','−']])
  let first=''
  while(ops.has(peek())){
    const op=ts[i++].toUpperCase()
    if(first&&first!==op)reject('mixed set operations')
    first=op
    const all=take('ALL')
    if(!all)take('DISTINCT')
    const right=select()
    // EXCEPT needs both inputs deduplicated before subtraction.
    expr=all?'('+expr+' '+ops.get(op)+' '+right+')':
      op==='UNION'?'δ(('+expr+' ∪ '+right+'))':'(δ('+expr+') '+ops.get(op)+' δ('+right+'))'
    if(expr.length>12000)reject('Expanded CTE > 12000')
  }
  if(take('ORDER')){
    need('BY')
    expr='τ['+items(until([]),ordering).join(', ')+']('+expr+')'
  }
  if(i!==ts.length)reject(ts[i])
  return expr
}

export function toSql(root:Expression,bag:boolean):string{
  if(root.kind==='fixpoint'){
    const m=/^([\p{L}_][\p{L}\d_]*)\(([\p{L}\d_, ]+)\);(ALL|SET)$/u.exec(root.map)
    const union=root.children[0]
    if(!m||union.kind!=='union'||!bag&&m[3]==='ALL')reject('Invalid fixed point or UNION ALL in Set mode')
    const name=check(m[1],id),cols=items(m[2],id)
    const [seed,step]=union.children
    return 'WITH RECURSIVE '+name+'('+cols.join(', ')+') AS ('+toSql(seed,true)+' UNION '+(m[3]==='ALL'?'ALL ':'')+toSql(step,true)+') SELECT * FROM '+name
  }
  let node=root,order=''
  if(node.kind==='sort'){
    order=' ORDER BY '+items(node.cols,ordering).join(', ')
    node=node.children[0]
  }
  const ops=new Map([['union','UNION'],['intersect','INTERSECT'],['diff','EXCEPT']])
  const setUnion=node.kind==='distinct'&&node.children[0]?.kind==='union'
  if(setUnion)node=node.children[0]
  if(ops.has(node.kind)){
    const set=!bag||setUnion||node.kind!=='union'&&node.children.every(c=>c.kind==='distinct')
    if(bag&&!set&&node.kind!=='union')reject(ops.get(node.kind)+' ALL · dialect support required')
    const parts:string[]=[]
    const kind=node.kind
    while(node.kind===kind&&(!setUnion||!parts.length)){
      const right=node.children[1]
      if(ops.has(right.kind)||right.kind==='sort')reject('nested set')
      parts.unshift(toSql(right,bag))
      node=node.children[0]
    }
    if(ops.has(node.kind)||node.kind==='sort')reject('mixed set')
    return [toSql(node,bag),...parts].join(' '+ops.get(kind)+(set?' ':' ALL '))+order
  }
  const distinct=!bag||node.kind==='distinct'
  if(node.kind==='distinct')node=node.children[0]
  let cols='*',group=''
  if(node.kind==='project'){
    if(!bag&&/\bOVER\s*\(/i.test(node.cols))reject('Set windows require distinct input rows')
    cols=list(node.cols).map(project).join(', ')
    node=node.children[0]
  }else if(node.kind==='group'){
    if(!bag)reject('Set aggregation requires DISTINCT inputs')
    const by=node.groupBy.trim()?items(node.groupBy,ref):[]
    cols=[...by,...node.aggs.split(',').map(s=>agg(s.trim()))].join(', ')
    if(by.length)group=' GROUP BY '+by.join(', ')
    node=node.children[0]
  }
  const filters:string[]=[]
  while(node.kind==='select'){
    filters.push(predicate(node.pred))
    node=node.children[0]
  }
  function source(n:Expression):string{
    if(n.kind==='relation')return check(n.name,id)
    if(n.kind==='rename'){
      const inner=n.children[0]
      const text=inner.kind==='relation'?check(inner.name,id):'('+toSql(inner,bag)+')'
      return text+' AS '+check(n.map,id)
    }
    const join=new Map([['join','JOIN'],['ljoin','LEFT JOIN'],['rjoin','RIGHT JOIN'],['fjoin','FULL JOIN'],['product','CROSS JOIN'],['njoin','NATURAL JOIN']]).get(n.kind)
    if(!join||!['relation','rename'].includes(n.children[1]?.kind))reject(n.kind)
    if(['ljoin','rjoin','fjoin'].includes(n.kind)&&!n.cond?.trim()){
      return source(n.children[0])+' NATURAL '+join+' '+source(n.children[1])
    }
    return source(n.children[0])+' '+join+' '+source(n.children[1])+(['product','njoin'].includes(n.kind)?'':' ON '+predicate(n.cond))
  }
  if(node.kind==='unit'&&cols!=='*'&&!filters.length&&!group)return 'SELECT '+cols
  const where=filters.length?' WHERE '+(filters.length===1?filters[0]:filters.map(s=>'('+s+')').join(' AND ')):''
  return 'SELECT '+(distinct?'DISTINCT ':'')+cols+' FROM '+source(node)+where+group+order
}
