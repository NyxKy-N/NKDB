import type {Translate} from './projects'
import {column,predicate,type Column,type Row,type Value} from './algebra-predicate'

export type Expression={id:string,kind:string,name:string,cols:string,pred:string,map:string,cond:string,groupBy:string,aggs:string,children:Expression[]}
export type Relation={
  columns:Column[],rows:Row[],
  join?:{pairs:number,probes:number,matches:number},
  pushdown?:{left:boolean,before:number,after:number}
}
const key=(row:Row)=>JSON.stringify(row)
export const list=(s:string)=>String(s||'').split(',').map(x=>x.trim()).filter(Boolean)
export function renameRule(s:string){
  const m=/^([\p{L}_][\p{L}\d_]*)(?:\s*\(([^()]*)\))?$/u.exec(String(s||'').trim())
  return m?{src:m[1],names:m[2]===undefined?undefined:list(m[2])}:null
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
      const indices=list(n.cols).map(find)
      if(!indices.length||!unique(indices))throw Error(t('Select distinct columns','Scegli colonne distinte','请选择不重复的列'))
      return materialize(indices.map(i=>a.columns[i]),a.rows.map(row=>indices.map(i=>row[i])))
    }
    if(n.kind==='rename'){
      const rule=renameRule(n.map)
      const names=rule?.names??a.columns.map(c=>c.name)
      if(!rule||names.length!==a.columns.length||!unique(names))throw Error(t('Check the new column names','Verifica i nuovi nomi delle colonne','请检查新列名'))
      return materialize(names.map(name=>({src:rule.src,name})),a.rows)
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
