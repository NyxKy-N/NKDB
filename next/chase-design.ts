// FD unification and MVD tuple generation on a distinguished tableau.
// A budget stop never yields a verdict.
export function chaseDesign(names:string[],dependencies:string,parts:string){
  const n=names.length
  if(!n||new Set(names).size!==n||n>128)throw Error('Expected 1–128 distinct attributes')
  const parse=(s:string)=>s.split(',').map(x=>{
    const j=names.indexOf(x.trim())
    if(j<0)throw Error('Unknown attribute: '+x)
    return j
  })
  const rules=dependencies.split(/[;\n]/).filter(s=>s.trim()).map(s=>{
    const m=s.match(/^(.+?)(->>|↠|->|→)(.+)$/)
    if(!m)throw Error('Use A -> B or A ->> B')
    return {x:parse(m[1]),y:parse(m[3]),multi:['->>','↠'].includes(m[2])}
  })
  const groups=parts.split(/[;\n]/).filter(s=>s.trim()).map(parse)
  if(!groups.length||groups.length>64||rules.length>128)throw Error('Expected 1–64 relations and ≤128 dependencies')
  const cols=names.map((_,j)=>j)
  const rows=groups.map((g,i)=>cols.map(j=>g.includes(j)?j:(i+1)*n+j))
  let budget=50000
  const spend=()=>{if(--budget<0)throw Error('Chase budget exceeded · unknown')}
  let changed=true
  while(changed&&!rows.some(row=>row.every((v,i)=>v===i))){
    changed=false
    const seen=new Set(rows.map(r=>r.join(',')))
    outer:for(const {x,y,multi} of rules)for(const a of rows)for(const b of rows){
      spend()
      if(a===b||!x.every(j=>a[j]===b[j]))continue
      if(multi){
        const c=cols.map(j=>y.includes(j)?a[j]:b[j])
        const key=c.join(',')
        if(!seen.has(key)){
          if(rows.length>=256)throw Error('Chase row limit · unknown')
          seen.add(key);rows.push(c);changed=true
        }
      }else for(const j of y)if(a[j]!==b[j]){
        const v=Math.max(a[j],b[j]),w=Math.min(a[j],b[j])
        for(const row of rows)if(row[j]===v)row[j]=w
        changed=true
        break outer
      }
    }
  }
  const violations:string[]=[]
  for(const {x,y,multi} of rules){
    const closure=new Set(x)
    for(let size=-1;size!==closure.size;){
      size=closure.size
      for(const rule of rules)if(!rule.multi&&rule.x.every(c=>closure.has(c)))rule.y.forEach(c=>closure.add(c))
    }
    const xy=new Set([...x,...y])
    if(closure.size<n&&y.some(j=>!x.includes(j))&&(!multi||xy.size<n)){
      const label=(idx:number[])=>idx.map(i=>names[i]).join(',')
      violations.push(label(x)+(multi?' ↠ ':' → ')+label(y)+' ⇒ '+label([...xy])+' ; '+label(cols.filter(j=>x.includes(j)||!y.includes(j))))
    }
  }
  // Recursively split only on nontrivial projected rules that are known
  // to hold. This is a witness, not a complete MVD implication procedure.
  const pending=[cols],decomposition:number[][]=[]
  while(pending.length){
    const rel=pending.pop()!
    let split=false
    for(const {x,y,multi} of rules){
      spend()
      if(!x.every(j=>rel.includes(j)))continue
      const rhs=y.filter(j=>rel.includes(j)&&!x.includes(j))
      if(!rhs.length||rel.every(j=>x.includes(j)||rhs.includes(j)))continue
      const closure=new Set(x)
      for(let prev=-1;prev!==closure.size;){
        prev=closure.size
        for(const rule of rules)if(!rule.multi&&rule.x.every(c=>closure.has(c)))rule.y.forEach(c=>closure.add(c))
      }
      if(rel.every(j=>closure.has(j)))continue
      if(multi&&!y.every(j=>rel.includes(j)))continue
      pending.push(rel.filter(j=>x.includes(j)||rhs.includes(j)),rel.filter(j=>!rhs.includes(j)))
      split=true
      break
    }
    if(!split)decomposition.push(rel)
    if(pending.length+decomposition.length>128)throw Error('Decomposition limit')
  }
  const suggestedRelations=decomposition.map(g=>g.map(j=>names[j]))
  return {suggestedRelations,lossless:rows.some(row=>row.every((v,i)=>v===i)),coverage:new Set(groups.flat()).size+'/'+n,
    localRules:rules.filter(r=>groups.some(g=>[...r.x,...r.y].every(i=>g.includes(i)))).length,
    rules:rules.length,tableauRows:rows.length,candidate4NFSplits:violations}
}
