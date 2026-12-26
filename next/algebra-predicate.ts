import {compareValue} from './query-value'
import type {Translate} from './projects'
export type Value=string|number|boolean|null
export type Column={name:string,src:string}
export type Row=Value[]
type Truth=boolean|null
type Filter=(row:Row)=>Truth

export function column(columns:Column[],name:string,t:Translate){
  const indices=columns.flatMap((c,i)=>c.name===name||c.src&&c.src+'.'+c.name===name?[i]:[])
  if(indices.length===1)return indices[0]
  const message=indices.length?t('Ambiguous column. Qualify it with the relation name','Colonna ambigua. Specifica anche la relazione','列名有歧义，请加上关系名前缀'):
    t('Unknown column','Colonna sconosciuta','未知列')
  throw Error(message+' · '+name)
}

function compare(l:Value,op:string,r:Value,t:Translate):Truth{
  if(l===null||r===null)return null
  if(typeof l!==typeof r)throw Error(t('Cannot compare different types','Impossibile confrontare tipi diversi','无法比较不同类型'))
  switch(op){
    case '=':case '==':return l===r
    case '!=':case '<>':case '≠':return l!==r
    case '>':return compareValue(l,r)>0
    case '<':return compareValue(l,r)<0
    case '>=':case '≥':return compareValue(l,r)>=0
    case '<=':case '≤':return compareValue(l,r)<=0
    default:throw Error(t('Expected a comparison','Confronto mancante','缺少比较符'))
  }
}

// Only parse the supported relational predicates. Text from a project is never
// executed as JavaScript or SQL. NULL follows three-valued comparison rules.
export function predicate(source:string,columns:Column[],t:Translate){
  const tokens:string[]=[]
  const syntax=()=>Error(t('Check the condition','Controlla la condizione','请检查条件')+' · '+source.slice(0,100))
  const pattern=/\s*(<=|>=|<>|!=|==|[()<>≥≤≠=∧∨¬]|-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|'(?:[^']|'')*'|"(?:[^"]|"")*"|[\p{L}_][\p{L}\d_]*(?:\.[\p{L}_][\p{L}\d_]*)?)/uy
  const text=source.trim()
  if(text.length>2000)throw syntax()
  while(pattern.lastIndex<text.length){
    const match=pattern.exec(text)
    if(!match||tokens.length>=120)throw syntax()
    tokens.push(match[1])
  }
  let at=0
  const referenced=new Set<number>()
  function take(...terms:string[]){
    if(!terms.includes(tokens[at]?.toUpperCase()))return false
    at++
    return true
  }
  function operand():{read:(r:Row)=>Value,index?:number}{
    const s=tokens[at++]
    if(!s)throw syntax()
    if(s[0]==="'"||s[0]==='"'){
      const value=s.slice(1,-1).replaceAll(s[0]+s[0],s[0])
      return {read:()=>value}
    }
    if(Number.isFinite(Number(s)))return {read:()=>Number(s)}
    if(/^null$/i.test(s))return {read:()=>null}
    if(/^(true|false)$/i.test(s))return {read:()=>/^true$/i.test(s)}
    const index=column(columns,s,t)
    referenced.add(index)
    return {read:r=>r[index],index}
  }
  let equi:[number,number]|undefined
  function atom():Filter{
    if(take('NOT','¬')){
      const child=atom()
      return row=>{const x=child(row);return x===null?null:!x}
    }
    if(take('(')){
      const nested=or()
      if(!take(')'))throw syntax()
      return nested
    }
    const l=operand()
    if(take('IS')){
      const inverted=take('NOT')
      if(!take('NULL'))throw syntax()
      return row=>(l.read(row)===null)!==inverted
    }
    const op=tokens[at++]
    if(!['=','==','!=','<>','≠','>','<','>=','≥','<=','≤'].includes(op))throw syntax()
    const r=operand()
    if(tokens.length===3&&op==='='&&l.index!=null&&r.index!=null)equi=[l.index,r.index]
    return row=>compare(l.read(row),op,r.read(row),t)
  }
  function and():Filter{
    const parts=[atom()]
    while(take('AND','∧'))parts.push(atom())
    return row=>{
      let value:Truth=true
      for(const f of parts){const x=f(row);if(x===false)return false;if(x===null)value=null}
      return value
    }
  }
  function or():Filter{
    const parts=[and()]
    while(take('OR','∨'))parts.push(and())
    return row=>{
      let value:Truth=false
      for(const f of parts){const x=f(row);if(x===true)return true;if(x===null)value=null}
      return value
    }
  }
  const test=or()
  if(at!==tokens.length)throw syntax()
  return {test,equi,referenced:[...referenced]}
}
