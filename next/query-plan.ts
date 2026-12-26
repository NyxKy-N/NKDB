import type {Expression} from './algebra-engine'
type Stats=Record<string,{rows?:number,indexes?:string[],distinct?:Record<string,number>}>
type Plan={rows:number,cost:number,method:string,children:Plan[]}
const equality=/^([\w.]+)\s*=\s*(?:-?\d+(?:\.\d+)?|'(?:[^']|'')*')$/
const log=(n:number)=>Math.log2(2+n)
const cap=(n:number)=>Math.min(1e15,Math.ceil(n))

// Relative work units, not DBMS timings. Account for both input scans and
// output cardinality, including the preserved side of outer joins.
export function estimatePlan(root:Expression,stats:Stats={}):Plan{
  function stat(n:Expression){
    const s=Object.hasOwn(stats,n.name)?stats[n.name]:undefined
    const rows=s?.rows??1000
    if(!Number.isSafeInteger(rows)||rows<0||rows>1e12)throw Error('rows: 0…10¹²')
    return {rows,indexes:Array.isArray(s?.indexes)?s.indexes:[],distinct:s?.distinct}
  }
  function visit(n:Expression):Plan{
    const children=n.children.map(visit)
    const [a,b]=children
    let method=n.kind,cost=0,rows=0
    if(n.kind==='relation'){
      rows=stat(n).rows;cost=rows;method='SCAN '+n.name
    }else if(n.kind==='unit'){
      rows=1;cost=1;method='UNIT'
    }else if(!a)throw Error('Incomplete tree')
    else if(b){
      const size=a.rows*b.rows
      cost=a.cost+b.cost
      if(['union','diff','intersect'].includes(n.kind)){
        rows=n.kind==='union'?a.rows+b.rows:n.kind==='diff'?a.rows:Math.min(a.rows,b.rows)
        cost+=a.rows+b.rows
      }else if(n.kind==='product'){
        rows=size;cost+=size
      }else if(['join','ljoin','rjoin','fjoin','njoin'].includes(n.kind)){
        const eq=n.cond?.trim().match(/^(\w+)\.(\w+)\s*=\s*(\w+)\.(\w+)$/)
        const hash=!!eq||n.kind==='njoin'
        method=hash?'HASH '+n.kind:'NESTED LOOP '+n.kind
        rows=hash?Math.min(size,Math.max(a.rows,b.rows)):size*.25
        if(n.kind==='ljoin'||n.kind==='fjoin')rows=Math.max(rows,a.rows)
        if(n.kind==='rjoin'||n.kind==='fjoin')rows=Math.max(rows,b.rows)
        cost+=hash?a.rows+b.rows+rows:size
        const right=n.children[1]
        if(eq&&right.kind==='relation'&&n.kind==='join'){
          const key=eq[1]===right.name?eq[2]:eq[3]===right.name?eq[4]:''
          const probe=a.cost+a.rows*log(b.rows)+rows
          if(key&&stat(right).indexes.includes(key)&&probe<cost){
            cost=probe;method='INDEX LOOP '+right.name+'.'+key
            children[1]={...b,cost:0,method:'PROBE '+key}
          }
        }
      }else{rows=a.rows;cost+=size}
    }else{
      rows=a.rows;cost=a.cost+a.rows
      if(n.kind==='select'){
        rows*=.25
        const eq=n.pred.trim().match(equality),base=n.children[0]
        if(eq&&base.kind==='relation'){
          const s=stat(base),key=eq[1].split('.').pop()!
          const count=Number(s.distinct?.[key])
          rows=a.rows/(Number.isFinite(count)&&count>=1?Math.min(count,a.rows||1):10)
          if(s.indexes.includes(key)&&log(a.rows)+rows<cost){
            cost=log(a.rows)+rows;method='INDEX SEEK '+base.name+'.'+key
            children.length=0
          }
        }
      }else if(n.kind==='sort')cost+=rows*log(rows)
      else if(n.kind==='group')rows=n.groupBy?Math.sqrt(rows):1
      else if(n.kind==='distinct')rows*=.8
    }
    return {method,rows:cap(rows),cost:cap(cost),children}
  }
  return visit(root)
}
export function explain(plan:Plan,indent=''):string{
  return [indent+plan.method+' · ≈'+plan.rows+' rows · '+plan.cost,
    ...plan.children.map(p=>explain(p,indent+'  '))].join('\n')
}

// No inferred keys or sample-based proofs. Keep unprojected column order.
export function equivalentByRules(a:Expression,b:Expression,bag:boolean){
  // Inner joins/products preserve multiplicities and SQL UNKNOWN under
  // reordering when the outer projection fixes a qualified output order.
  function joinSignature(root:Expression){
    if(root.kind!=='project')return
    const outputs=root.cols.split(',').map(s=>s.trim())
    if(!outputs.every(s=>/^\w+\.\w+$/.test(s)))return
    const sources=new Map<string,string>(),terms=new Set<string>()
    function add(raw:string){
      for(const s of raw.split(/\s+AND\s+/i)){
        const m=s.trim().match(/^(\w+\.\w+)\s*=\s*(\w+\.\w+|-?\d+)$/)
        if(!m)return false
        terms.add([m[1],m[2]].sort().join('='))
      }
      return true
    }
    function walk(n:Expression):boolean{
      if(n.kind==='relation'&&!sources.has(n.name)){
        sources.set(n.name,n.cols||'')
        return true
      }
      if(n.kind==='select')return add(n.pred)&&walk(n.children[0])
      if(n.kind==='join'||n.kind==='product')return (n.kind==='product'||add(n.cond))&&walk(n.children[0])&&walk(n.children[1])
      return false
    }
    if(!walk(root.children[0]))return
    const attrs=[...outputs,...Array.from(terms).flatMap(s=>s.split('='))]
    if(attrs.some(s=>s.includes('.')&&!sources.has(s.split('.')[0])))return
    // Connected equality terms imply the same non-null values in an inner
    // join. Keep singleton classes: x=x is a non-null filter, not a tautology.
    const parents=new Map<string,string>()
    function rootOf(key:string){
      let r=key
      while(parents.has(r)&&parents.get(r)!==r)r=parents.get(r)!
      parents.set(key,r)
      return r
    }
    for(const term of terms){
      const [x,y]=term.split('=').map(rootOf)
      parents.set(x,y)
    }
    const classes=new Map<string,string[]>()
    for(const key of [...parents.keys()].sort()){
      const r=rootOf(key)
      if(!classes.has(r))classes.set(r,[])
      classes.get(r)!.push(key)
    }
    return ['qualified-inner',outputs,[...sources].sort(([x],[y])=>x<y?-1:x>y?1:0),[...classes.values()]]
  }
  function signature(n:Expression):unknown{
    const joined=joinSignature(n)
    if(joined)return joined
    if(n.kind==='distinct'&&(!bag||n.children[0]?.kind==='distinct'))return signature(n.children[0])
    if(n.kind==='select'){
      const filters:string[]=[]
      let current=n
      while(current.kind==='select'){
        const s=current.pred.trim()
        if(!s.split(/\s+AND\s+/i).every(f=>equality.test(f)&&!f.includes("'")))break
        filters.push(...s.split(/\s+AND\s+/i).map(f=>f.replace(/\s/g,'')))
        current=current.children[0]
      }
      if(filters.length)return ['filters',[...new Set(filters)].sort(),signature(current)]
    }
    return [n.kind,n.name,n.cols,n.pred,n.map,n.cond,n.groupBy,n.aggs,n.children.map(signature)]
  }
  return JSON.stringify(signature(a))===JSON.stringify(signature(b))
}
