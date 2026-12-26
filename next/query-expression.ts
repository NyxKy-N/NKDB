import {column,type Column,type Row,type Value} from './algebra-predicate'
import type {Translate} from './projects'

const identRe=/^[\p{L}_][\p{L}\d_]*(?:\.[\p{L}_][\p{L}\d_]*)?$/u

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

export function compileArithmetic(source:string,columns:Column[],t:Translate):(row:Row)=>Value{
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
    if(!identRe.test(tok))throw syntax()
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
