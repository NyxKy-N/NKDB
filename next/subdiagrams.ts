import type {Entity,Isa,Model as ErModel,Relation,SemanticConstraint} from './er-types'
import type {Collection,Field as NoerField,NoerModel} from './noer-schema'

export type Subdiagram={
  id:string
  name:string
  description?:string
  nodeIds:string[]
  color?:string
}

export type SubdiagramFilterMode='strict'|'connected'

export type SubdiagramOwner={subdiagrams?:Subdiagram[]}

export type ErModelWithSubdiagrams=ErModel&SubdiagramOwner
export type NoerModelWithSubdiagrams=NoerModel&SubdiagramOwner

export type FilteredErSlice=Omit<ErModelWithSubdiagrams,'entities'|'relationships'|'isas'|'constraints'>&{
  readonly entities:readonly Entity[]
  readonly relationships:readonly Relation[]
  readonly isas:readonly Isa[]
  readonly constraints:readonly SemanticConstraint[]
  readonly subdiagram:Subdiagram|null
  readonly mode:SubdiagramFilterMode
  readonly externalEntityIds:readonly string[]
}

export type NoerRefIndicator={
  fromCollectionId:string
  fromCollectionName:string
  fieldPath:string
  targetCollectionId:string
  targetCollectionName:string
  array:boolean
}

export type FilteredNoerSlice=Omit<NoerModelWithSubdiagrams,'collections'>&{
  readonly collections:readonly Collection[]
  readonly subdiagram:Subdiagram|null
  readonly mode:SubdiagramFilterMode
  readonly externalRefs:readonly NoerRefIndicator[]
  readonly incomingRefs:readonly NoerRefIndicator[]
  readonly externalCollectionIds:readonly string[]
}

export type SuggestedContext={
  name:string
  description:string
  nodeIds:string[]
  nodeNames:string[]
  kind:'er'|'noer'
  reason:'component'|'cluster'
  internalEdges:number
  externalEdges:number
}

function dedupeIds(nodeIds:readonly string[]):string[]{
  const out:string[]=[]
  const seen=new Set<string>()
  for(const raw of nodeIds||[]){
    const id=typeof raw==='string'?raw.trim():''
    if(!id||seen.has(id))continue
    seen.add(id)
    out.push(id)
  }
  return out
}

function uniqueSubdiagramName(base:string,existing:readonly Subdiagram[],ignoreId?:string):string{
  const clean=base.trim()||'Subdiagram'
  const taken=new Set(existing.filter(s=>s.id!==ignoreId).map(s=>s.name.trim().toLowerCase()))
  if(!taken.has(clean.toLowerCase()))return clean
  let i=2
  while(taken.has((clean+' '+i).toLowerCase()))i++
  return clean+' '+i
}

export function listSubdiagrams(model:SubdiagramOwner|null|undefined):Subdiagram[]{
  if(!model||!Array.isArray(model.subdiagrams))return []
  return model.subdiagrams.filter((s):s is Subdiagram=>!!s&&typeof s==='object'&&typeof s.id==='string'&&typeof s.name==='string'&&Array.isArray(s.nodeIds))
}

export function createSubdiagram(
  model:SubdiagramOwner,
  name:string,
  nodeIds:readonly string[],
  uid:(prefix:string)=>string,
  opts?:{description?:string,color?:string}
):Subdiagram{
  if(!Array.isArray(model.subdiagrams))model.subdiagrams=[]
  const sub:Subdiagram={
    id:uid('sub'),
    name:uniqueSubdiagramName(name,model.subdiagrams),
    nodeIds:dedupeIds(nodeIds),
    ...(opts?.description&&opts.description.trim()?{description:opts.description.trim()}:{}),
    ...(opts?.color&&opts.color.trim()?{color:opts.color.trim()}:{})
  }
  model.subdiagrams.push(sub)
  return sub
}

export function updateSubdiagram(
  model:SubdiagramOwner,
  id:string,
  patch:Partial<Pick<Subdiagram,'name'|'description'|'nodeIds'|'color'>>
):Subdiagram|null{
  const list=model?.subdiagrams
  if(!Array.isArray(list))return null
  const sub=list.find(s=>s.id===id)
  if(!sub)return null
  if(patch.name!==undefined){
    const nextName=patch.name.trim()
    if(nextName)sub.name=nextName
  }
  if(patch.description!==undefined){
    const desc=patch.description.trim()
    if(desc)sub.description=desc
    else delete sub.description
  }
  if(patch.color!==undefined){
    const col=patch.color.trim()
    if(col)sub.color=col
    else delete sub.color
  }
  if(patch.nodeIds!==undefined){
    sub.nodeIds=dedupeIds(patch.nodeIds)
  }
  return sub
}

export function deleteSubdiagram(model:SubdiagramOwner,id:string):boolean{
  const list=model?.subdiagrams
  if(!Array.isArray(list))return false
  const idx=list.findIndex(s=>s.id===id)
  if(idx<0)return false
  list.splice(idx,1)
  return true
}

export function addNodesToSubdiagram(model:SubdiagramOwner,id:string,nodeIds:readonly string[]):Subdiagram|null{
  const list=model?.subdiagrams
  if(!Array.isArray(list))return null
  const sub=list.find(s=>s.id===id)
  if(!sub)return null
  sub.nodeIds=dedupeIds([...sub.nodeIds,...nodeIds])
  return sub
}

export function removeNodesFromSubdiagram(model:SubdiagramOwner,id:string,nodeIds:readonly string[]):Subdiagram|null{
  const list=model?.subdiagrams
  if(!Array.isArray(list))return null
  const sub=list.find(s=>s.id===id)
  if(!sub)return null
  const removeSet=new Set(nodeIds)
  sub.nodeIds=sub.nodeIds.filter(nid=>!removeSet.has(nid))
  return sub
}

export function pruneSubdiagrams(model:ErModelWithSubdiagrams|NoerModelWithSubdiagrams):number{
  if(!Array.isArray(model?.subdiagrams))return 0
  const valid=new Set<string>()
  if('entities' in model&&Array.isArray(model.entities)){
    for(const e of model.entities)if(e?.id)valid.add(e.id)
    if(Array.isArray(model.relationships))for(const r of model.relationships)if(r?.id)valid.add(r.id)
    if(Array.isArray(model.isas))for(const i of model.isas)if(i?.id)valid.add(i.id)
  }else if('collections' in model&&Array.isArray(model.collections)){
    for(const c of model.collections)if(c?.id)valid.add(c.id)
  }
  let removed=0
  for(const sub of model.subdiagrams){
    if(!sub||!Array.isArray(sub.nodeIds))continue
    const before=sub.nodeIds.length
    sub.nodeIds=sub.nodeIds.filter(id=>valid.has(id))
    removed+=before-sub.nodeIds.length
  }
  return removed
}

export function filterErBySubdiagram(
  model:ErModelWithSubdiagrams,
  subdiagramId:string|null|undefined,
  options?:{mode?:SubdiagramFilterMode}
):FilteredErSlice{
  const mode:SubdiagramFilterMode=options?.mode==='strict'?'strict':'connected'
  const allEntities=Array.isArray(model.entities)?model.entities:[]
  const allRels=Array.isArray(model.relationships)?model.relationships:[]
  const allIsas=Array.isArray(model.isas)?model.isas:[]
  const allConstraints=Array.isArray(model.constraints)?model.constraints:[]
  const sub=subdiagramId?listSubdiagrams(model).find(s=>s.id===subdiagramId)||null:null

  if(!sub){
    return Object.freeze({
      ...model,
      entities:Object.freeze(allEntities.slice()),
      relationships:Object.freeze(allRels.slice()),
      isas:Object.freeze(allIsas.slice()),
      constraints:Object.freeze(allConstraints.slice()),
      subdiagram:null,
      mode,
      externalEntityIds:Object.freeze([])
    })
  }

  const selectedIds=new Set(sub.nodeIds)
  const entityIdSet=new Set(allEntities.map(e=>e.id))
  const entities=allEntities.filter(e=>selectedIds.has(e.id))
  const relationships=allRels.filter(r=>{
    const parts=Array.isArray(r.participants)?r.participants:[]
    if(mode==='strict'){
      if(parts.length)return parts.every(p=>selectedIds.has(p.entityId))
      return selectedIds.has(r.id)
    }
    return selectedIds.has(r.id)||parts.some(p=>selectedIds.has(p.entityId))
  })
  const isas=allIsas.filter(isa=>{
    const kids=Array.isArray(isa.childIds)?isa.childIds:[]
    if(mode==='strict'){
      return !!isa.parentId&&selectedIds.has(isa.parentId)&&kids.length>0&&kids.every(cid=>selectedIds.has(cid))
    }
    return selectedIds.has(isa.id)||(!!isa.parentId&&selectedIds.has(isa.parentId))||kids.some(cid=>selectedIds.has(cid))
  })
  const includedIds=new Set<string>([
    ...entities.map(e=>e.id),
    ...relationships.map(r=>r.id),
    ...isas.map(i=>i.id)
  ])
  const constraints=allConstraints.filter(c=>{
    const targets=Array.isArray(c.targets)?c.targets:[]
    if(!targets.length)return false
    return mode==='strict'
      ?targets.every(tid=>includedIds.has(tid))
      :targets.some(tid=>includedIds.has(tid))
  })

  const external=new Set<string>()
  for(const r of relationships){
    for(const p of r.participants||[]){
      if(entityIdSet.has(p.entityId)&&!selectedIds.has(p.entityId))external.add(p.entityId)
    }
  }
  for(const isa of isas){
    if(isa.parentId&&entityIdSet.has(isa.parentId)&&!selectedIds.has(isa.parentId))external.add(isa.parentId)
    for(const cid of isa.childIds||[]){
      if(entityIdSet.has(cid)&&!selectedIds.has(cid))external.add(cid)
    }
  }

  return Object.freeze({
    ...model,
    entities:Object.freeze(entities),
    relationships:Object.freeze(relationships),
    isas:Object.freeze(isas),
    constraints:Object.freeze(constraints),
    subdiagram:sub,
    mode,
    externalEntityIds:Object.freeze([...external])
  })
}

function collectNoerRefs(
  fields:readonly NoerField[]|undefined,
  from:Collection,
  byId:Map<string,Collection>,
  out:NoerRefIndicator[],
  prefix='',
  depth=0
){
  if(!Array.isArray(fields)||depth>32)return
  for(const f of fields){
    if(!f)continue
    const fieldPath=prefix?prefix+'.'+f.name:f.name
    const isArrayRef=f.type==='array'&&f.itemType==='ref'
    if((f.type==='ref'||isArrayRef)&&f.ref){
      const target=byId.get(f.ref)
      out.push({
        fromCollectionId:from.id,
        fromCollectionName:from.name,
        fieldPath:isArrayRef?fieldPath+'[]':fieldPath,
        targetCollectionId:f.ref,
        targetCollectionName:target?.name||f.ref,
        array:isArrayRef
      })
    }
    if(f.children?.length){
      collectNoerRefs(f.children,from,byId,out,f.type==='array'?fieldPath+'[]':fieldPath,depth+1)
    }
  }
}

export function filterNoerBySubdiagram(
  model:NoerModelWithSubdiagrams,
  subdiagramId:string|null|undefined,
  options?:{mode?:SubdiagramFilterMode}
):FilteredNoerSlice{
  const mode:SubdiagramFilterMode=options?.mode==='strict'?'strict':'connected'
  const allCols=Array.isArray(model.collections)?model.collections:[]
  const sub=subdiagramId?listSubdiagrams(model).find(s=>s.id===subdiagramId)||null:null

  if(!sub){
    return Object.freeze({
      ...model,
      collections:Object.freeze(allCols.slice()),
      subdiagram:null,
      mode,
      externalRefs:Object.freeze([]),
      incomingRefs:Object.freeze([]),
      externalCollectionIds:Object.freeze([])
    })
  }

  const selectedIds=new Set(sub.nodeIds)
  const byId=new Map(allCols.map(c=>[c.id,c]))
  const collections=allCols.filter(c=>selectedIds.has(c.id))
  const externalRefs:NoerRefIndicator[]=[]
  const incomingRefs:NoerRefIndicator[]=[]
  const externalCollectionIds=new Set<string>()

  for(const col of allCols){
    const refs:NoerRefIndicator[]=[]
    collectNoerRefs(col.fields,col,byId,refs)
    if(selectedIds.has(col.id)){
      for(const r of refs){
        if(!selectedIds.has(r.targetCollectionId)){
          externalRefs.push(r)
          if(byId.has(r.targetCollectionId))externalCollectionIds.add(r.targetCollectionId)
        }
      }
    }else if(mode==='connected'){
      for(const r of refs){
        if(selectedIds.has(r.targetCollectionId))incomingRefs.push(r)
      }
    }
  }

  return Object.freeze({
    ...model,
    collections:Object.freeze(collections),
    subdiagram:sub,
    mode,
    externalRefs:Object.freeze(externalRefs),
    incomingRefs:Object.freeze(incomingRefs),
    externalCollectionIds:Object.freeze([...externalCollectionIds])
  })
}

/* ---------------- Bounded Context Discovery (Union-Find + Cluster Split) ---------------- */
class UnionFind{
  parent=new Map<string,string>()
  constructor(ids:readonly string[]){
    for(const id of ids)this.parent.set(id,id)
  }
  find(x:string):string{
    let cur=x
    while(this.parent.get(cur)!==cur){
      cur=this.parent.get(cur)!
    }
    let p=x
    while(p!==cur){
      const nxt=this.parent.get(p)!
      this.parent.set(p,cur)
      p=nxt
    }
    return cur
  }
  union(a:string,b:string){
    const ra=this.find(a),rb=this.find(b)
    if(ra!==rb)this.parent.set(rb,ra)
  }
}

function addWeightedEdge(adj:Map<string,Map<string,number>>,a:string,b:string,w=1){
  if(!a||!b||a===b)return
  if(!adj.has(a))adj.set(a,new Map())
  if(!adj.has(b))adj.set(b,new Map())
  adj.get(a)!.set(b,(adj.get(a)!.get(b)||0)+w)
  adj.get(b)!.set(a,(adj.get(b)!.get(a)||0)+w)
}

function splitLargeComponent(
  nodes:string[],
  adj:Map<string,Map<string,number>>,
  maxClusterSize:number
):string[][]{
  if(nodes.length<=maxClusterSize)return [nodes]
  const nodeSet=new Set(nodes)
  const degree=(id:string)=>{
    let total=0
    for(const [nbr,w] of adj.get(id)||[])if(nodeSet.has(nbr))total+=w
    return total
  }
  const targetClusters=Math.max(2,Math.ceil(nodes.length/maxClusterSize))
  // Pick well-separated seeds via farthest-point BFS from highest-degree node.
  const sortedByDeg=nodes.slice().sort((a,b)=>degree(b)-degree(a)||a.localeCompare(b))
  const seeds:string[]=[sortedByDeg[0]]
  const bfsDist=(start:string)=>{
    const dist=new Map<string,number>([[start,0]])
    const q=[start]
    for(let qi=0;qi<q.length;qi++){
      const cur=q[qi],d=dist.get(cur)!
      for(const [nbr] of adj.get(cur)||[]){
        if(!nodeSet.has(nbr)||dist.has(nbr))continue
        dist.set(nbr,d+1)
        q.push(nbr)
      }
    }
    return dist
  }
  while(seeds.length<targetClusters){
    const minDists=new Map<string,number>()
    for(const s of seeds){
      const dMap=bfsDist(s)
      for(const id of nodes){
        const d=dMap.get(id)??Infinity
        const prev=minDists.get(id)??Infinity
        if(d<prev)minDists.set(id,d)
      }
    }
    let best='',bestScore=-1
    for(const id of nodes){
      if(seeds.includes(id))continue
      const dist=minDists.get(id)??0
      const score=dist*100+degree(id)
      if(score>bestScore){bestScore=score;best=id}
    }
    if(!best)break
    seeds.push(best)
  }

  // Assign each node to the nearest seed, then refine with deterministic label propagation.
  const seedDists=seeds.map(s=>bfsDist(s))
  const label=new Map<string,number>()
  for(const id of nodes){
    let bestIdx=0,bestD=Infinity
    for(let i=0;i<seeds.length;i++){
      const d=seedDists[i].get(id)??Infinity
      if(d<bestD){bestD=d;bestIdx=i}
    }
    label.set(id,bestIdx)
  }
  const seedSet=new Set(seeds)
  for(let iter=0;iter<4;iter++){
    let changed=false
    for(const id of nodes){
      if(seedSet.has(id))continue
      const scores=new Map<number,number>()
      for(const [nbr,w] of adj.get(id)||[]){
        if(!nodeSet.has(nbr))continue
        const lbl=label.get(nbr)!
        scores.set(lbl,(scores.get(lbl)||0)+w)
      }
      let bestLbl=label.get(id)!,bestW=-1
      for(const [lbl,w] of scores){
        if(w>bestW||(w===bestW&&lbl<bestLbl)){bestW=w;bestLbl=lbl}
      }
      if(bestLbl!==label.get(id)){label.set(id,bestLbl);changed=true}
    }
    if(!changed)break
  }

  const buckets=new Map<number,string[]>()
  for(const id of nodes){
    const lbl=label.get(id)!
    if(!buckets.has(lbl))buckets.set(lbl,[])
    buckets.get(lbl)!.push(id)
  }
  return [...buckets.values()].filter(g=>g.length>0)
}

export function suggestBoundedContexts(
  model:ErModelWithSubdiagrams|NoerModelWithSubdiagrams|null|undefined,
  options?:{maxClusterSize?:number}
):SuggestedContext[]{
  if(!model||typeof model!=='object')return []
  const maxClusterSize=Math.max(2,Math.floor(options?.maxClusterSize??8))
  const isEr='entities' in model&&Array.isArray(model.entities)
  const isNoer=!isEr&&'collections' in model&&Array.isArray(model.collections)
  if(!isEr&&!isNoer)return []

  const names=new Map<string,string>()
  const ids:string[]=[]
  const adj=new Map<string,Map<string,number>>()

  if(isEr){
    const er=model as ErModelWithSubdiagrams
    for(const e of er.entities){
      if(!e?.id)continue
      ids.push(e.id)
      names.set(e.id,e.name||e.id)
      adj.set(e.id,new Map())
    }
    const idSet=new Set(ids)
    for(const r of er.relationships||[]){
      const parts=(r.participants||[]).map(p=>p.entityId).filter(id=>idSet.has(id))
      const weight=r.identifying?3:2
      for(let i=0;i<parts.length;i++){
        for(let j=i+1;j<parts.length;j++){
          addWeightedEdge(adj,parts[i],parts[j],weight)
        }
      }
    }
    for(const isa of er.isas||[]){
      if(isa.parentId&&idSet.has(isa.parentId)){
        for(const cid of isa.childIds||[]){
          if(idSet.has(cid))addWeightedEdge(adj,isa.parentId,cid,3)
        }
      }
    }
    for(const e of er.entities){
      for(const fk of e.fks||[]){
        if(idSet.has(e.id)&&idSet.has(fk.refEntityId))addWeightedEdge(adj,e.id,fk.refEntityId,2)
      }
    }
  }else{
    const noer=model as NoerModelWithSubdiagrams
    const byId=new Map<string,Collection>()
    for(const c of noer.collections){
      if(!c?.id)continue
      ids.push(c.id)
      names.set(c.id,c.name||c.id)
      byId.set(c.id,c)
      adj.set(c.id,new Map())
    }
    const idSet=new Set(ids)
    for(const c of noer.collections){
      const refs:NoerRefIndicator[]=[]
      collectNoerRefs(c.fields,c,byId,refs)
      for(const r of refs){
        if(idSet.has(c.id)&&idSet.has(r.targetCollectionId)){
          addWeightedEdge(adj,c.id,r.targetCollectionId,2)
        }
      }
    }
  }

  if(!ids.length)return []
  const uf=new UnionFind(ids)
  for(const [a,nbrs] of adj){
    for(const [b] of nbrs)uf.union(a,b)
  }
  const components=new Map<string,string[]>()
  for(const id of ids){
    const root=uf.find(id)
    if(!components.has(root))components.set(root,[])
    components.get(root)!.push(id)
  }

  const suggestions:SuggestedContext[]=[]
  const usedNames=new Set<string>()
  const pickContextName=(group:string[])=>{
    const groupSet=new Set(group)
    const ranked=group.slice().sort((a,b)=>{
      let da=0,db=0
      for(const [nbr,w] of adj.get(a)||[])if(groupSet.has(nbr))da+=w
      for(const [nbr,w] of adj.get(b)||[])if(groupSet.has(nbr))db+=w
      return db-da||(names.get(a)||a).localeCompare(names.get(b)||b)
    })
    const primary=names.get(ranked[0])||ranked[0]
    const base=group.length>1?primary+' context':primary
    let candidate=base,n=2
    while(usedNames.has(candidate.toLowerCase())){candidate=base+' '+(n++)}
    usedNames.add(candidate.toLowerCase())
    return candidate
  }

  for(const comp of components.values()){
    const groups=comp.length>maxClusterSize
      ?splitLargeComponent(comp,adj,maxClusterSize)
      :[comp]
    const reason:'component'|'cluster'=groups.length>1?'cluster':'component'
    for(const group of groups){
      const gSet=new Set(group)
      let internal=0,external=0
      for(const id of group){
        for(const [nbr] of adj.get(id)||[]){
          if(gSet.has(nbr))internal++
          else external++
        }
      }
      internal=Math.floor(internal/2)
      const nodeNames=group.map(id=>names.get(id)||id)
      const name=pickContextName(group)
      const description=reason==='component'
        ?`Connected component (${group.length} nodes, ${internal} links)`
        :`Coupled cluster (${group.length} nodes, ${internal} internal / ${external} boundary links)`
      suggestions.push({
        name,
        description,
        nodeIds:group,
        nodeNames,
        kind:isEr?'er':'noer',
        reason,
        internalEdges:internal,
        externalEdges:external
      })
    }
  }

  suggestions.sort((a,b)=>b.nodeIds.length-a.nodeIds.length||a.name.localeCompare(b.name))
  return suggestions
}
