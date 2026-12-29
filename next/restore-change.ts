import type {Change} from './history-diff'
import type {Translate} from './projects'
import type {Model} from './er-types'
import {checkSyncGraph} from './sync-graph'
import {checkReferences} from './reference-model'
import {inspectKeys} from './er-identifiers'
import {fields} from './field-tree'
import {derivationError} from './er-derivation'
import {designIndex} from './design-index'

export type RestoreFailureReason='stale'|'invalid-target'|'integrity'|'conflict'
export type RestoreResult<T>=
  |{ok:true,restored:T,recoverySnapshot:T,summary:string}
  |{ok:false,reason:RestoreFailureReason,error:string}

export type RecoveryEntry={at:number,tool:string,path:string,snapshot:unknown}
const recoveryRing:RecoveryEntry[]=[]
const MAX_RECOVERY=10

function recordRecovery(tool:string,path:string,snapshot:unknown){
  recoveryRing.unshift({at:Date.now(),tool,path,snapshot})
  if(recoveryRing.length>MAX_RECOVERY)recoveryRing.length=MAX_RECOVERY
}

export function getRecoverySnapshots():readonly RecoveryEntry[]{
  return recoveryRing.slice()
}

export function latestRecoverySnapshot():RecoveryEntry|undefined{
  return recoveryRing[0]
}

type NoerField={id?:string,name?:string,ref?:string,children?:NoerField[]}
type NoerCollection={id?:string,name?:string,fields?:NoerField[]}
type RaNode={kind?:string,children?:RaNode[]}
const RA_ARITY:Record<string,number>={
  relation:0,slot:0,unit:0,
  select:1,project:1,rename:1,group:1,sort:1,distinct:1,fixpoint:1,
  join:2,njoin:2,ljoin:2,rjoin:2,fjoin:2,lsemi:2,rsemi:2,anti:2,product:2,union:2,intersect:2,diff:2,division:2
}

export function validateErReferences(model:Model):boolean{
  if(!Array.isArray(model.entities)||!Array.isArray(model.relationships))return false
  if(model.isas!==undefined&&!Array.isArray(model.isas))return false
  if(model.constraints!==undefined&&!Array.isArray(model.constraints))return false
  const entityIds=new Set(model.entities.map(e=>e.id))
  const relMap=new Map(model.relationships.map(r=>[r.id,r]))
  const isaIds=new Set((model.isas||[]).map(i=>i.id))
  for(const entity of model.entities){
    if(entity.candidateKeys?.length&&inspectKeys(entity).some(k=>k.error))return false
    const attrIds=new Set(fields(entity.attributes||[]).map(a=>a.id))
    for(const field of fields(entity.attributes||[])){
      if(field.derived){
        if(!Array.isArray(field.derived.sources))return false
        try{if(derivationError(entity.attributes,field,field.derived.sources))return false}catch{return false}
      }
    }
    for(const fk of entity.fks||[]){
      if(!entityIds.has(fk.refEntityId))return false
      const target=model.entities.find(e=>e.id===fk.refEntityId)
      if(!target||!fields(target.attributes||[]).some(a=>a.id===fk.refAttrId))return false
      const rel=relMap.get(fk.relId)
      if(!rel||!rel.participants.some(p=>p.entityId===entity.id)||!rel.participants.some(p=>p.entityId===target.id))return false
    }
    void attrIds
  }
  for(const rel of model.relationships){
    for(const field of fields(rel.attributes||[])){
      if(field.derived){
        if(!Array.isArray(field.derived.sources))return false
        try{if(derivationError(rel.attributes,field,field.derived.sources))return false}catch{return false}
      }
    }
    for(const p of rel.participants||[]){
      if(!entityIds.has(p.entityId))return false
    }
  }
  const isaParent=new Map<string,string>()
  for(const isa of model.isas||[]){
    if(isa.parentId&&!entityIds.has(isa.parentId))return false
    for(const cid of isa.childIds||[]){
      if(!entityIds.has(cid)||cid===isa.parentId)return false
      if(isa.parentId){
        if(isaParent.has(cid))return false
        isaParent.set(cid,isa.parentId)
      }
    }
  }
  for(const start of isaParent.keys()){
    const seen=new Set<string>()
    let curr:string|undefined=start
    while(curr){
      if(seen.has(curr))return false
      seen.add(curr)
      curr=isaParent.get(curr)
    }
  }
  for(const c of model.constraints||[]){
    if(!c||!Array.isArray(c.targets))return false
    for(const tid of c.targets){
      if(!entityIds.has(tid)&&!relMap.has(tid)&&!isaIds.has(tid))return false
    }
  }
  return true
}

export function validateNoerModel(raw:unknown):boolean{
  const cols=(raw as {model?:{collections?:NoerCollection[]}}|undefined)?.model?.collections
  if(!Array.isArray(cols))return true
  const colIds=new Set<string>()
  const colNames=new Set<string>()
  for(const c of cols){
    if(!c?.id||colIds.has(c.id))return false
    colIds.add(c.id)
    const nm=(c.name||'').trim().toLowerCase()
    if(nm){
      if(colNames.has(nm))return false
      colNames.add(nm)
    }
  }
  const checkTree=(items:NoerField[],depth:number):boolean=>{
    if(depth>32)return false
    const seen=new Set<string>()
    for(const f of items){
      const nm=(f.name||'').trim().toLowerCase()
      if(nm){
        if(seen.has(nm))return false
        seen.add(nm)
      }
      if(f.ref&&!colIds.has(f.ref))return false
      if(f.children?.length&&!checkTree(f.children,depth+1))return false
    }
    return true
  }
  for(const c of cols){
    if(!checkTree(c.fields||[],0))return false
  }
  return true
}

export function validateRaTree(raw:unknown):boolean{
  const root=(raw as {model?:{root?:RaNode}}|undefined)?.model?.root
  if(!root)return true
  const check=(n:RaNode,depth:number):boolean=>{
    if(!n||typeof n!=='object'||depth>40)return false
    if(n.children!==undefined&&!Array.isArray(n.children))return false
    const kids=n.children||[]
    if(typeof n.kind==='string'&&Object.hasOwn(RA_ARITY,n.kind)&&kids.length!==RA_ARITY[n.kind])return false
    for(const ch of kids)if(!check(ch,depth+1))return false
    return true
  }
  return check(root,0)
}

export function prepareRestoreChange<T extends Record<string,unknown>>(current:T,row:Change,t:Translate,expectedBaseline?:T,others:Change[]=[]):RestoreResult<T>{
  const fail=(reason:RestoreFailureReason,error:string):RestoreResult<T>=>({ok:false,reason,error})
  const generic=t('Check dependencies or restore a copy.','Controlla le dipendenze o ripristina una copia.','请检查依赖关系，或恢复为副本。')
  const staleMsg=t('State changed since comparison. Re-compare before restoring.','Lo stato è cambiato dopo il confronto. Ricontrolla prima di ripristinare.','对比后数据已变化，请重新对比后再恢复。')
  const conflictMsg=t('Conflict detected: target ID already exists or differs from expected state.','Conflitto rilevato: ID di destinazione già presente o diverso dallo stato atteso.','检测到冲突：目标 ID 已存在或与预期状态不一致。')

  // 1. Always snapshot a clean recovery point before attempting any mutation.
  const recoverySnapshot=structuredClone(current)

  const changes=[row,...others]
  const output=structuredClone(current)
  for(const row of changes){
    if(!row.trail?.length||!Object.hasOwn(current,row.tool)){
      return fail('invalid-target',generic)
    }
    if(expectedBaseline&&JSON.stringify(expectedBaseline[row.tool])!==JSON.stringify(current[row.tool])){
      return fail('stale',staleMsg)
    }
    if(row.before===undefined&&row.kind!=='add'){
      return fail('invalid-target',generic)
    }

    let restoredValue:unknown
    if(row.before!==undefined){
      try{restoredValue=JSON.parse(row.before)}catch{return fail('invalid-target',generic)}
    }

    let value:unknown=output[row.tool]
    for(const [i,key] of row.trail.entries()){
      if(!value||typeof value!=='object')return fail('invalid-target',generic)
      const last=i===row.trail.length-1
      if(typeof key==='string'){
        if(!Object.hasOwn(value,key)||['__proto__','constructor','prototype'].includes(key))
          return fail('invalid-target',generic)
        const obj=value as Record<string,unknown>
        if(last){
          if(JSON.stringify(obj[key])!==row.after)return fail('stale',staleMsg)
          obj[key]=restoredValue
        }else value=obj[key]
      }else{
        if(!Array.isArray(value))return fail('invalid-target',generic)
        const matches=value.filter(v=>v?.id===key.id)
        if(last){
          if(row.before===undefined){
            if(matches.length!==1||JSON.stringify(matches[0])!==row.after)return fail('stale',staleMsg)
            const idx=value.indexOf(matches[0])
            if(idx<0)return fail('stale',staleMsg)
            value.splice(idx,1)
          }else{
            if(matches.length)return fail('conflict',conflictMsg)
            if((restoredValue as {id?:string}|null)?.id!==key.id)return fail('invalid-target',generic)
            const index=row.position
            if(index!==undefined&&Number.isSafeInteger(index)&&index>=0)value.splice(index,0,restoredValue)
            else value.push(restoredValue)
          }
        }else{
          if(matches.length!==1)return fail('stale',staleMsg)
          value=matches[0]
        }
      }
    }
  }

  // 2. Validate structural, graph, and cross-model reference integrity on the candidate output.
  try{
    checkSyncGraph(output.er)
  }catch{
    return fail('integrity',generic)
  }
  const model=(output.er as {model?:Model}|undefined)?.model
  if(model&&!validateErReferences(model))return fail('integrity',generic)

  const tables=(output.translater as {tables?:Parameters<typeof checkReferences>[0]}|undefined)?.tables
  if(tables!==undefined){
    if(!Array.isArray(tables))return fail('integrity',generic)
    for(const tbl of tables){
      if(!tbl||typeof tbl!=='object'||!Array.isArray(tbl.attrs))return fail('integrity',generic)
      const colNames=new Set(tbl.attrs.map(a=>a?.name).filter((n):n is string=>typeof n==='string'&&!!n))
      for(const grp of tbl._uniqueGroups||[]){
        if(!Array.isArray(grp)||grp.some(col=>!colNames.has(col)))return fail('integrity',generic)
      }
      for(const ix of tbl._indexes||[]){
        if(!ix||!Array.isArray(ix.columns)||ix.columns.some(col=>!colNames.has(col)))return fail('integrity',generic)
        if(ix.include&&(!Array.isArray(ix.include)||ix.include.some(col=>!colNames.has(col))))return fail('integrity',generic)
      }
    }
    try{
      if(checkReferences(tables,t).length)return fail('integrity',generic)
    }catch{
      return fail('integrity',generic)
    }
  }

  if(!validateNoerModel(output.noer))return fail('integrity',generic)
  if(!validateRaTree(output.ra))return fail('integrity',generic)

  const names=new Map<object,Set<string>>()
  for(const item of designIndex(output,t)){
    if(item.issues.length)return fail('integrity',generic)
    if(item.tool==='ra'||!item.item.name)continue
    const scope=names.get(item.scope)||new Set<string>()
    const name=item.item.name.trim().toLowerCase()
    if(scope.has(name))return fail('conflict',conflictMsg)
    scope.add(name);names.set(item.scope,scope)
  }

  // 3. Persist recovery snapshot only once candidate passes all checks.
  recordRecovery(row.tool,changes.map(c=>c.path).join("\n"),recoverySnapshot)
  return {
    ok:true,
    restored:output,
    recoverySnapshot,
    summary:row.tool+' · '+row.path
  }
}

export function restoreChange<T extends Record<string,unknown>>(current:T,row:Change,t:Translate,expectedBaseline?:T,others:Change[]=[]):T{
  const result=prepareRestoreChange(current,row,t,expectedBaseline,others)
  if(!result.ok)throw new Error(result.error)
  return result.restored
}
