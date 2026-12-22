import type {Expression} from './algebra-engine'

const unary=new Map(Object.entries({
  'π':'project',project:'project',
  'σ':'select',select:'select',
  'ρ':'rename',rename:'rename',
  'γ':'group',group:'group',
  'τ':'sort',sort:'sort',order:'sort',
  'δ':'distinct',distinct:'distinct',dedup:'distinct'
}))
const unaryNoParam=new Set(['distinct'])

const symbols:Record<string,string>={
  njoin:'⋈',join:'⋈',
  ljoin:'⟕',rjoin:'⟖',fjoin:'⟗',
  lsemi:'⋉',rsemi:'⋊',anti:'▷',
  product:'×',division:'÷',
  intersect:'∩',diff:'−',union:'∪',
  project:'π',select:'σ',rename:'ρ',group:'γ',sort:'τ',distinct:'δ'
}
const precedence:Record<string,number>={
  union:1,diff:1,
  intersect:2,
  njoin:3,join:3,ljoin:3,rjoin:3,fjoin:3,lsemi:3,rsemi:3,anti:3,product:3,division:3
}
const optionalCondOps=new Set(['ljoin','rjoin','fjoin','lsemi','rsemi','anti'])
const binary=new Map<string,string>([
  ['*','product'],['/','division'],['-','diff'],['difference','diff'],
  ['natural_join','njoin'],['naturaljoin','njoin'],
  ['left_join','ljoin'],['left_outer_join','ljoin'],
  ['right_join','rjoin'],['right_outer_join','rjoin'],
  ['full_join','fjoin'],['full_outer_join','fjoin'],
  ['semi','lsemi'],['left_semi','lsemi'],['semi_join','lsemi'],
  ['right_semi','rsemi'],
  ['antijoin','anti'],['anti_join','anti']
])
for(const k of Object.keys(precedence)){
  binary.set(k,k)
  if(k!=='njoin')binary.set(symbols[k],k)
}
binary.set('⋈','join')

export class ParseFailure extends Error{
  constructor(public position:number){super(String(position+1))}
}

// Bounded precedence climbing. Only the operator parameter scanner consumes
// strings, so punctuation inside quoted predicate values is never a delimiter.
// Never mutates `existing`; throws ParseFailure cleanly on syntax error.
export function parseAlgebra<T extends Expression>(source:string,create:(kind:string)=>T,existing:T[]){
  let pos=0,count=0
  const fail=():never=>{throw new ParseFailure(pos)}
  if(source.length>12000)fail()
  const skip=()=>{while(pos<source.length&&/\s/.test(source[pos]))pos++}
  function take(s:string){skip();if(!source.startsWith(s,pos))return false;pos+=s.length;return true}
  function hasSubscript(){
    skip()
    const ch=source[pos]
    return ch==='_'||ch==='{'||ch==='['
  }
  function token(){
    skip()
    const m=/^(?:[πσργτδ⋈⟕⟖⟗⋉⋊▷×÷∩−∪*\/-]|[\p{L}_][\p{L}\p{N}_.]*)/u.exec(source.slice(pos))
    if(!m)return ''
    pos+=m[0].length
    return m[0]
  }
  function parameter(mustBracket:boolean){
    take('_')
    const end=take('{')?'}':take('[')?']':''
    if(!end&&mustBracket)fail()
    const start=pos
    let quote=''
    let depth=0
    while(pos<source.length){
      const ch=source[pos]
      if(quote){
        if(ch===quote){
          if(source[pos+1]===quote)pos++
          else quote=''
        }
      }else if(ch==="'"||ch==='"')quote=ch
      else if(end&&((end==='}'&&ch==='{')||(end===']'&&ch==='['))){depth++}
      else if(end&&ch===end&&depth>0){depth--}
      else if(ch===(end||'(')){
        const value=source.slice(start,pos).trim()
        if(!value||value==='?')fail()
        if(end)pos++
        return value
      }
      pos++
    }
    return fail()
  }
  function parse(min:number,depth:number):T{
    if(depth>40||++count>180)fail()
    let node:T
    if(take('(')){
      node=parse(1,depth+1)
      if(!take(')'))fail()
    }else{
      const name=token()
      const op=unary.get(name.toLowerCase())
      if(op){
        node=create(op)
        if(!unaryNoParam.has(op)){
          const arg=parameter(false)
          if(op==='project'||op==='sort')node.cols=arg
          if(op==='select')node.pred=arg
          if(op==='rename')node.map=arg
          if(op==='group'){
            const split=arg.indexOf(';')
            if(split>=0)node.groupBy=arg.slice(0,split).trim()
            node.aggs=arg.slice(split+1).trim()
            if(!node.aggs)fail()
          }
        }
        if(!take('('))fail()
        node.children=[parse(1,depth+1)]
        if(!take(')'))fail()
      }else{
        if(!name||binary.has(name.toLowerCase()))fail()
        node=create('relation')
        node.name=name
        const base=existing.find(n=>n.name===name)
        if(base){
          node.cols=base.cols
          const metadata=(base as Expression&{sources?:unknown}).sources
          if(metadata)Object.assign(node,{sources:structuredClone(metadata)})
        }
      }
    }
    while(true){
      const save=pos
      const rawTok=token()
      let op=binary.get(rawTok.toLowerCase())
      if(!op||precedence[op]<min){pos=save;return node}
      let cond:string|undefined
      if(op==='join'){
        if(rawTok==='⋈'&&!hasSubscript()){
          op='njoin'
        }else{
          cond=parameter(true)
        }
      }else if(optionalCondOps.has(op)&&hasSubscript()){
        cond=parameter(true)
      }
      const parent=create(op)
      if(cond!==undefined)parent.cond=cond
      parent.children=[node,parse(precedence[op]+1,depth+1)]
      node=parent
    }
  }
  const root=parse(1,0)
  skip()
  if(pos!==source.length)fail()
  function checkDepth(node:Expression,d:number){
    if(d>40)fail()
    for(const n of node.children)checkDepth(n,d+1)
  }
  checkDepth(root,0)
  return root
}

const tex:Record<string,string>={
  njoin:'\\bowtie',
  join:'\\bowtie',
  ljoin:'\\mathbin{\\text{⟕}}',
  rjoin:'\\mathbin{\\text{⟖}}',
  fjoin:'\\mathbin{\\text{⟗}}',
  lsemi:'\\ltimes',
  rsemi:'\\rtimes',
  anti:'\\triangleright',
  product:'\\times',
  division:'\\div',
  union:'\\cup',
  intersect:'\\cap',
  diff:'\\setminus',
  select:'\\sigma',
  project:'\\pi',
  rename:'\\rho',
  group:'\\gamma',
  sort:'\\tau',
  distinct:'\\delta'
}

export function formatAlgebra(node:Expression,format:'unicode'|'ascii'|'latex'|'mathml'){
  const math=format==='mathml',latex=format==='latex',unicode=format==='unicode'
  function text(s:string){
    if(math)return '<mtext>'+s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'</mtext>'
    if(latex)return '\\text{'+s.replace(/[{}#$%&_\\^~]/g,c=>c==='\\'?'\\textbackslash{}':c==='^'?'\\textasciicircum{}':c==='~'?'\\textasciitilde{}':'\\'+c)+'}'
    return s
  }
  const parens=(s:string)=>math?'<mrow><mo>(</mo>'+s+'<mo>)</mo></mrow>':'('+s+')'
  function walk(n:Expression,depth:number):string{
    if(!n||n.kind==='slot'||depth>40)return text('?')
    if(n.kind==='relation')return text(n.name||'?')
    const requiredArgs:Record<string,string>={
      select:n.pred,
      project:n.cols,
      join:n.cond,
      rename:n.map,
      sort:n.cols,
      group:[n.groupBy,n.aggs].filter(Boolean).join('; ')
    }
    const sym=symbols[n.kind]||n.kind
    let op=math?'<mo>'+sym+'</mo>':latex?(tex[n.kind]||text(sym)):unicode?sym:n.kind.toUpperCase()
    const hasRequired=Object.hasOwn(requiredArgs,n.kind)
    const hasOptional=optionalCondOps.has(n.kind)&&!!n.cond?.trim()
    if(hasRequired||hasOptional){
      const rawArg=hasRequired?(requiredArgs[n.kind]||'?'):n.cond.trim()
      const arg=text(rawArg)
      op=math?'<msub>'+op+arg+'</msub>':(latex||unicode)?op+'_{'+arg+'}':op+'['+arg+']'
    }
    const a=walk(n.children[0],depth+1)
    return n.children.length===1?op+parens(a):parens(a+' '+op+' '+walk(n.children[1],depth+1))
  }
  const body=walk(node,0)
  return math?'<math xmlns="http://www.w3.org/1998/Math/MathML"><mrow>'+body+'</mrow></math>':latex?'\\['+body+'\\]':body
}
