/** Exact subset analysis, 3NF Bernstein synthesis, and BCNF decomposition with Chase lossless-join & dependency-preservation verification. Never publish partial keys or a partial normal form. */
declare const __EXAM__:boolean
export type Rule={left:number,right:number}
export type DecompStep={
 relation:string
 relationAttrs:string[]
 violation:string
 lhs:string
 rhs:string
 split:[string,string]
 splitAttrs:[string[],string[]]
}
export type DecompRelation={
 label:string
 attrs:string[]
 keys:string[]
 keyAttrs:string[][]
 fds:string[]
}
export type DecompReport={
 relations:DecompRelation[]
 lossless:boolean
 preserved:boolean
 lost:string[]
}
export type BcnfReport=DecompReport&{
 alreadyBcnf:boolean
 steps:DecompStep[]
}
export type AnalysisResult={
 normal:string
 keys:string[]
 prime:string
 nonprime:string
 closure:string
 superkey:boolean
 violation:string
 trivial:string[]
 cover:string[]
 split:string[]
 nf3:DecompReport
 bcnf:BcnfReport
}

function popcount(m:number){
 let c=0
 while(m){m&=m-1;c++}
 return c
}

function trailingBitIndex(bit:number){
 return 31-Math.clz32(bit)
}

const inWorker=typeof window==='undefined'&&typeof document==='undefined'&&typeof self!=='undefined'&&typeof postMessage==='function'

function emitProgress(percent:number,onProgress?:(p:number)=>void){
 if(onProgress){onProgress(percent);return}
 if(inWorker)postMessage({progress:percent})
}

export function analyze(names:string[],text:string,atomic:boolean,seed:string,maxBudget=8_000_000,onProgress?:(p:number)=>void):AnalysisResult{
 if(names.length>18||text.length>4096)throw Error('budget')
 if(!names.length||new Set(names).size!==names.length||names.some(n=>!n||/[,→]|->/.test(n)))throw Error('invalid')
 const set=(s:string)=>s.split(',').reduce((m,x)=>{
  const part=x.trim()
  const fields=names.includes(part)?[part]:Array.from(part)
  if(!fields.length)throw Error('invalid')
  for(const name of fields){
   const i=names.indexOf(name)
   if(i<0)throw Error('invalid')
   m|=1<<i
  }
  return m
 },0)
 const all=(1<<names.length)-1
 const attrList=(mask:number)=>names.filter((_,i)=>(mask&(1<<i))!==0)
 const label=(mask:number)=>attrList(mask).join(', ')||'∅'
 const rules:Rule[]=[]
 const trivial:string[]=[]
 const seen=new Set<string>()
 for(const line of text.split('\n').map(l=>l.trim()).filter(Boolean)){
  const parts=line.split(/→|->/)
  if(parts.length!==2)throw Error('invalid')
  const left=set(parts[0]),right=set(parts[1])
  for(let b=1;b<=all;b*=2)if(right&b){
   const key=left+':'+b
   if(seen.has(key))throw Error('duplicate')
   seen.add(key)
   if(left&b)trivial.push(label(left)+' → '+label(b))
   else rules.push({left,right:b})
  }
 }
 if(!rules.length)throw Error('unknown')
 let budget=Math.min(8_000_000,Math.max(1,Math.floor(maxBudget)))
 const spend=(cost=1)=>{if((budget-=cost)<0)throw Error('budget')}
 const closureUnder=(mask:number,ruleList:Rule[],skip?:Rule)=>{
  let old
  do{
   old=mask
   for(const rule of ruleList){
    spend()
    if(rule!==skip&&(mask&rule.left)===rule.left)mask|=rule.right
   }
  }while(mask!==old)
  return mask
 }
 const closure=(mask:number,skip?:Rule)=>closureUnder(mask,rules,skip)

 // Canonical minimal cover
 for(const r of rules)for(let b=1;b<=all;b*=2)if((r.left&b)&&(closure(r.left^b)&r.right))r.left^=b
 for(let i=rules.length-1;i>=0;i--)if(closure(rules[i].left,rules[i])&rules[i].right)rules.splice(i,1)

 const keys:number[]=[],closures=new Uint32Array(all+1)
 // Any proper subset has a smaller numeric mask.
 const hasKey=new Uint8Array(all+1)
 for(let m=0;m<=all;m++){
  if(!(m%2048))emitProgress(Math.floor(100*m/(all+1)),onProgress)
  closures[m]=closure(m)
  if(closures[m]!==all)continue
  hasKey[m]=1
  let minimal=true
  for(let b=1;b<=all;b*=2)if((b&m)&&hasKey[m^b]){minimal=false;break}
  if(minimal)keys.push(m)
 }

 const prime=keys.reduce((m,k)=>m|k,0)
 let normal='BCNF',violation=''
 for(let m=0;m<=all;m++){
  const extra=closures[m]&~m
  if(!extra||hasKey[m])continue
  if(normal==='BCNF'){normal='3NF';violation=label(m)+' → '+label(extra)}
  if(!(extra&~prime))continue
  if(normal!=='2NF'){normal='2NF';violation=label(m)+' → '+label(extra&~prime)}
  for(const k of keys){
   spend()
   if((m&k)===m){normal='1NF';violation=label(m)+' → '+label(extra&~prime);break}
  }
  if(normal==='1NF')break
 }

 const groupRules=(ruleList:Rule[])=>{
  const map=new Map<number,number>()
  for(const r of ruleList)map.set(r.left,(map.get(r.left)||0)|r.right)
  return map
 }
 const formatGroups=(map:Map<number,number>)=>[...map].map(([l,r])=>label(l)+' → '+label(r))

 // 3NF Bernstein synthesis
 const groups=groupRules(rules)
 const proposed=[...groups].map(([l,r])=>l|r)
 if(!proposed.some(m=>hasKey[m]))proposed.push(keys[0])
 const split=[...new Set(proposed)].filter(m=>!proposed.some(p=>m!==p&&(m&p)===m))

 // Exact candidate keys of any sub-relation rel <= all
 const keysOf=(rel:number)=>{
  if(rel===all)return keys.slice()
  const out:number[]=[]
  for(let s=(rel-1)&rel;s>0;s=(s-1)&rel){
   spend()
   if((closures[s]&rel)!==rel)continue
   let minimal=true
   for(let t=s;t;t&=t-1){
    const bit=t&-t
    if((closures[s^bit]&rel)===rel){minimal=false;break}
   }
   if(minimal)out.push(s)
  }
  if(!out.length)return [rel]
  out.sort((a,b)=>(popcount(a)-popcount(b))||(a-b))
  return out
 }

 // Exact minimal FD projection onto sub-relation rel <= all
 const projectFDs=(rel:number):Rule[]=>{
  if(rel===all)return rules.map(r=>({left:r.left,right:r.right}))
  const proj:Rule[]=[]
  for(let s=(rel-1)&rel;s>0;s=(s-1)&rel){
   spend()
   const rhs=(closures[s]&rel)&~s
   if(!rhs)continue
   let subUnion=0
   for(let t=s;t;t&=t-1){
    const bit=t&-t
    subUnion|=closures[s^bit]
   }
   const minimalRhs=rhs&~subUnion
   if(!minimalRhs)continue
   for(let t=minimalRhs;t;t&=t-1){
    proj.push({left:s,right:t&-t})
   }
  }
  proj.sort((a,b)=>(popcount(a.left)-popcount(b.left))||(a.left-b.left)||(a.right-b.right))
  for(let i=proj.length-1;i>=0;i--){
   if(closureUnder(proj[i].left,proj,proj[i])&proj[i].right)proj.splice(i,1)
  }
  return proj
 }

 // Standard Chase tableau algorithm for lossless-join verification
 const compiledRules=rules.map(r=>{
  const lhsCols:number[]=[]
  for(let t=r.left;t;t&=t-1)lhsCols.push(trailingBitIndex(t&-t))
  return {lhsCols,rhsCol:trailingBitIndex(r.right)}
 })
 const chaseLossless=(decomp:number[]):boolean=>{
  if(!decomp.length)return false
  if(decomp.reduce((m,r)=>m|r,0)!==all)return false
  if(decomp.some(r=>r===all))return true
  const n=names.length,k=decomp.length
  const rows:number[][]=Array.from({length:k},(_,i)=>
   Array.from({length:n},(_,j)=>(decomp[i]&(1<<j))?j:n+i*n+j)
  )
  const hasAllDistinguished=()=>rows.some(row=>{
   for(let j=0;j<n;j++)if(row[j]!==j)return false
   return true
  })
  if(hasAllDistinguished())return true
  let changed=true
  while(changed){
   changed=false
   for(const {lhsCols,rhsCol} of compiledRules){
    spend()
    const buckets=new Map<string,number[]>()
    for(let i=0;i<k;i++){
     let key=''
     for(let c=0;c<lhsCols.length;c++)key+=(c?',':'')+rows[i][lhsCols[c]]
     const list=buckets.get(key)
     if(list)list.push(i)
     else buckets.set(key,[i])
    }
    for(const group of buckets.values()){
     if(group.length<2)continue
     const syms=new Set<number>()
     let winner=Infinity,hasDist=false
     for(const idx of group){
      const sym=rows[idx][rhsCol]
      syms.add(sym)
      if(sym===rhsCol)hasDist=true
      if(sym<winner)winner=sym
     }
     if(syms.size<2)continue
     if(hasDist)winner=rhsCol
     for(let i=0;i<k;i++){
      spend()
      const sym=rows[i][rhsCol]
      if(syms.has(sym)&&sym!==winner){
       rows[i][rhsCol]=winner
       changed=true
      }
     }
    }
    if(changed&&hasAllDistinguished())return true
   }
  }
  return hasAllDistinguished()
 }

 // Dependency preservation verification: union of projected FDs implies every FD in minimal cover
 const checkPreservation=(projectedAll:Rule[])=>{
  const lost:string[]=[]
  for(const [l,rMask] of groups){
   const cl=closureUnder(l,projectedAll)
   const missing=rMask&~cl
   if(missing)lost.push(label(l)+' → '+label(missing))
  }
  return {preserved:lost.length===0,lost}
 }

 const buildDecompReport=(decomp:number[]):DecompReport=>{
  const allProjected:Rule[]=[]
  const relations:DecompRelation[]=decomp.map(rel=>{
   const proj=projectFDs(rel)
   for(const r of proj)allProjected.push(r)
   const relKeys=keysOf(rel)
   return {
    label:label(rel),
    attrs:attrList(rel),
    keys:relKeys.map(label),
    keyAttrs:relKeys.map(attrList),
    fds:formatGroups(groupRules(proj))
   }
  })
  const lossless=chaseLossless(decomp)
  const {preserved,lost}=checkPreservation(allProjected)
  return {relations,lossless,preserved,lost}
 }

 // Complete step-by-step BCNF decomposition
 const findBcnfViolation=(rel:number):{x:number,y:number}|null=>{
  let bestX=0,bestPop=Infinity,bestY=0
  for(let s=(rel-1)&rel;s>0;s=(s-1)&rel){
   spend()
   const cl=closures[s]&rel
   if(cl===rel)continue
   const y=cl&~s
   if(!y)continue
   const p=popcount(s)
   if(p<bestPop||(p===bestPop&&s<bestX)){
    bestPop=p;bestX=s;bestY=y
   }
  }
  return bestX?{x:bestX,y:bestY}:null
 }

 const bcnfSteps:DecompStep[]=[]
 const bcnfQueue:number[]=[all]
 const bcnfDone:number[]=[]
 while(bcnfQueue.length){
  const rel=bcnfQueue.shift()!
  const vio=findBcnfViolation(rel)
  if(!vio){
   bcnfDone.push(rel)
   continue
  }
  const r1=vio.x|vio.y
  const r2=(rel&~vio.y)|vio.x
  bcnfSteps.push({
   relation:label(rel),
   relationAttrs:attrList(rel),
   violation:label(vio.x)+' → '+label(vio.y),
   lhs:label(vio.x),
   rhs:label(vio.y),
   split:[label(r1),label(r2)],
   splitAttrs:[attrList(r1),attrList(r2)]
  })
  bcnfQueue.unshift(r1,r2)
 }
 const bcnfUnique=[...new Set(bcnfDone)]
 const bcnfFinal=bcnfUnique.filter(m=>!bcnfUnique.some(o=>o!==m&&(m&o)===m))
 const nf3=buildDecompReport(split)
 const bcnfBase=buildDecompReport(bcnfFinal)
 const bcnf:BcnfReport={alreadyBcnf:bcnfSteps.length===0,steps:bcnfSteps,...bcnfBase}

 const chosen=seed.trim()?set(seed):0
 return {
  normal:atomic?normal:'?',
  keys:keys.map(label),
  prime:label(prime),
  nonprime:label(all&~prime),
  closure:label(closures[chosen]),
  superkey:!!hasKey[chosen],
  violation,
  trivial,
  cover:formatGroups(groups),
  split:split.map(label),
  nf3,
  bcnf
 }
}

if((typeof __EXAM__==='undefined'||!__EXAM__)&&inWorker){
 self.onmessage=({data})=>{
  try{postMessage({result:analyze(data.names,data.text,data.atomic,data.seed)})}
  catch(e){postMessage({error:e instanceof Error?e.message:'invalid'})}
 }
}
