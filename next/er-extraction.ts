import type {Entity,Model,Owner,Relation,Translate,Field,FK} from './er-types'
import {fields,parentField} from './field-tree'

function unique(name:string,items:{name:string}[]){
  const used=new Set(items.map(x=>x.name.trim().toLowerCase()))
  let result=name,i=2
  while(used.has(result.toLowerCase()))result=name+'_'+i++
  return result
}

function ownKeyLeaves(ent:Entity){
  const out:Field[]=[]
  const isKey=(f:Field)=>!!(f.key||(ent.weak&&f.partial))
  for(const a of ent.attributes||[]){
    if(a.multi)continue
    if(a.composite||a.children?.length){
      const kids=fields(a.children||[]).filter(c=>!c.children?.length&&!c.composite&&!c.multi)
      const keyed=kids.filter(c=>isKey(c)&&!(c.derived&&!c.derived.stored))
      if(keyed.length)out.push(...keyed)
      else if(isKey(a))out.push(...kids.filter(c=>!(c.derived&&!c.derived.stored)))
    }else if(isKey(a)&&!(a.derived&&!a.derived.stored)){
      out.push(a)
    }
  }
  return out
}

function findWeakOwner(model:Model,ent:Entity):Entity|null{
  const entities=new Map((model.entities||[]).map(e=>[e.id,e]))
  function dependsOn(ownerId:string,targetId:string,seen:Set<string>):boolean{
    if(!ownerId||seen.has(ownerId))return false
    if(ownerId===targetId)return true
    seen.add(ownerId)
    const owner=entities.get(ownerId)
    if(!owner?.weak)return false
    for(const rel of model.relationships||[]){
      if(rel.identifying===false)continue
      const mine=rel.participants.find(p=>p.entityId===owner.id)
      if(!mine||mine.max!=='1')continue
      const others=rel.participants.filter(p=>p.entityId!==owner.id)
      if(others.length!==1)continue
      if(dependsOn(others[0].entityId,targetId,seen))return true
    }
    return false
  }
  let fallback:Entity|null=null
  let totalFallback:Entity|null=null
  for(const rel of model.relationships||[]){
    if(rel.identifying===false)continue
    const mine=rel.participants.find(p=>p.entityId===ent.id)
    if(!mine||mine.max!=='1')continue
    const others=rel.participants.filter(p=>p.entityId!==ent.id)
    if(others.length!==1)continue
    const owner=entities.get(others[0].entityId)
    if(!owner||owner.id===ent.id)continue
    if(dependsOn(owner.id,ent.id,new Set()))continue
    if(rel.identifying===true)return owner
    if(mine.min>=1&&!totalFallback)totalFallback=owner
    if(!fallback)fallback=owner
  }
  return totalFallback||fallback
}

function effectiveKeyLeaves(model:Model,ent:Entity,seen=new Set<string>()):Field[]{
  if(!ent||seen.has(ent.id))return []
  seen.add(ent.id)
  const entities=new Map((model.entities||[]).map(e=>[e.id,e]))
  const dedupe=(items:Field[])=>{
    const out:Field[]=[],ids=new Set<string>()
    for(const f of items){if(!ids.has(f.id)){ids.add(f.id);out.push(f)}}
    return out
  }
  const own=ownKeyLeaves(ent)
  if(ent.weak){
    const owner=findWeakOwner(model,ent)
    return dedupe([...(owner?effectiveKeyLeaves(model,owner,seen):[]),...own])
  }
  const parentIsa=(model.isas||[]).find(i=>i.parentId&&(i.childIds||[]).includes(ent.id))
  if(parentIsa?.parentId){
    const parent=entities.get(parentIsa.parentId)
    if(parent){
      const inherited=effectiveKeyLeaves(model,parent,seen)
      if(inherited.length)return dedupe(inherited)
    }
  }
  const idFks=(ent.fks||[]).filter(f=>typeof f.inPk==='boolean'?f.inPk:!own.length)
  if(idFks.length){
    const out:Field[]=[...own]
    for(const f of idFks){
      const target=entities.get(f.refEntityId)
      if(!target)continue
      const direct=fields(target.attributes||[]).find(a=>a.id===f.refAttrId&&a.key&&!a.multi)
      if(direct)out.push(direct)
      else out.push(...effectiveKeyLeaves(model,target,seen))
    }
    return dedupe(out)
  }
  return dedupe(own)
}

function isAttrRequired(a:Field){
  return !!(a.nocard||(a.min??1)>=1)
}

function resetCoords(a:Field){
  a.x=a.y=null
  delete a.ox
  delete a.oy
  for(const child of a.children||[])resetCoords(child)
}

// One occurrence of a multi-valued attribute is identified by its owner
// and its value tuple. Refuse cases that would require guessing another key.
export function extraction(model:Model,owner:Entity,fieldId:string,t:Translate){
  const field=owner.attributes.find(a=>a.id===fieldId)
  if(!field?.multi)return null
  const branch=fields([field]),ids=new Set(branch.map(a=>a.id))
  const leaves=branch.filter(a=>!a.children?.length)
  const blocked=owner.candidateKeys?.some(k=>k.members.some(id=>ids.has(id)))||
    fields(owner.attributes).some(a=>a.derived?.sources.some(id=>ids.has(id)))||
    model.entities.some(e=>e.fks?.some(f=>f.refEntityId===owner.id&&ids.has(f.refAttrId)))||
    model.locked?.some(item=>ids.has(item.id)||item.id===owner.id)||
    (model as Model&{annotations?:{fieldId?:string}[]}).annotations?.some(a=>a.fieldId&&ids.has(a.fieldId))
  const ownerKeys=effectiveKeyLeaves(model,owner).filter(a=>!ids.has(a.id))
  if(blocked||branch.some(a=>a.key||a.derived||a!==field&&a.multi)||
     !leaves.length||leaves.some(a=>a.composite)||!ownerKeys.length)
    return {error:t('Requires an owner key and independent value fields without nested multivalued or derived items. Check references, annotations and locks.','Servono una chiave del proprietario e campi valore indipendenti senza campi multivalore o derivati annidati. Controlla riferimenti, annotazioni e blocchi.','需要所有者主键（含继承或弱实体主键）以及独立的值字段（不含嵌套多值或派生属性）。请检查引用、批注及锁定状态。')}
  const requiredLeafIds=new Set<string>()
  function collectRequired(node:Field,ancestorReq:boolean){
    if(!node.children?.length){
      if(ancestorReq)requiredLeafIds.add(node.id)
      return
    }
    for(const ch of node.children)collectRequired(ch,ancestorReq&&isAttrRequired(ch))
  }
  collectRequired(field,true)
  const keyLeafIds=requiredLeafIds.size?requiredLeafIds:new Set([leaves[0].id])
  const keyLeaves=leaves.filter(f=>keyLeafIds.has(f.id))
  const name=unique(owner.name+'_'+field.name,model.entities)
  const link=unique('Has_'+field.name,model.relationships)
  const min=field.min??0,max=field.max||'N'
  const message=owner.name+'.'+field.name+' ('+min+','+max+') → '+owner.name+' ('+min+','+max+') — '+link+' — (1,1) '+name+'. '+
    t('Weak entity. Key','Entità debole. Chiave','弱实体。标识符')+' = '+owner.name+' PK + '+keyLeaves.map(f=>f.name).join(' + ')+'. '+
    t('The field moves with its ID.','Il campo mantiene il suo ID.','移动字段并保留原 ID。')
  return {message,signature:JSON.stringify([owner,name,link]),apply(uid:(kind:string)=>string){
    const value=structuredClone(field)
    function relocate(a:Field){
      a.x=a.y=null
      delete a.ox
      delete a.oy
      const isKey=!a.children?.length&&keyLeafIds.has(a.id)
      a.key=a.partial=isKey
      if(isKey&&!requiredLeafIds.size){
        a.min=1
        a.nocard=true
        delete a.max
      }
      for(const child of a.children||[])relocate(child)
    }
    relocate(value)
    value.min=1
    value.multi=false
    value.nocard=true
    delete value.max
    const others=[...model.entities,...model.relationships]
    const x=owner.x+620
    let y=owner.y
    const occupied=new Set<number>()
    for(const node of others){
      if(node.x<owner.x+50||node.x>x+260)continue
      const lane=Math.round((node.y-owner.y)/300)
      for(let j=lane-1;j<=lane+1;j++)occupied.add(j)
    }
    for(let i=0;occupied.has(i);i++)y+=300
    const entity:Entity={type:'entity',id:uid('ent'),name,x,y,attributes:[value],weak:true,fks:[]}
    const relation:Relation={type:'relationship',id:uid('rel'),name:link,x:owner.x+320,y,attributes:[],participants:[
      {entityId:owner.id,id:uid('p'),min,max,role:'',bendX:0,bendY:0},
      {entityId:entity.id,id:uid('p'),min:1,max:'1',role:'',bendX:0,bendY:0}
    ]}
    owner.attributes=owner.attributes.filter(a=>a!==field)
    model.entities.push(entity)
    model.relationships.push(relation)
    return entity
  }}
}

// Expand a composite attribute into flat leaf attributes on its owner while
// preserving leaf IDs, primary key membership and candidate keys.
export function flattenComposite(model:Model,owner:Owner,fieldId:string,t:Translate){
  const parent=parentField(owner.attributes,fieldId)
  const siblings=parent?.children||owner.attributes
  const index=siblings.findIndex(a=>a.id===fieldId)
  if(index<0)return null
  const field=siblings[index]
  if(!field.children?.length)return null
  const branch=fields([field]),ids=new Set(branch.map(a=>a.id))
  if(field.multi){
    return {error:t('Cannot flatten a multivalued composite attribute directly. Extract it as a weak entity first.','Impossibile appiattire direttamente un attributo composto multivalore. Estrailo prima come entità debole.','无法直接展开多值复合属性，请先将其提取为弱实体。')}
  }
  const locked=model.locked?.some(item=>ids.has(item.id)||item.id===owner.id)
  if(locked){
    return {error:t('Unlock the owner and attribute before flattening.','Sblocca proprietario e attributo prima di appiattire.','请先解锁所属元素和属性再展开。')}
  }
  // Flattening a repeated group loses both its bounds and the pairing of its children.
  const repeated=branch.find(a=>a.multi&&a.children?.length)
  if(repeated)return {error:repeated.name+' · '+t(
    'Keep this repeated group or model it as a weak entity before flattening.',
    'Mantieni il gruppo ripetuto o modellalo come entità debole prima di appiattire.',
    '展开会丢失多值分组和基数。请保留该组，或先将其建模为弱实体。')}
  const compositeIds=new Set(branch.filter(a=>a.children?.length||a.composite).map(a=>a.id))
  const badDerived=fields(owner.attributes).some(a=>!ids.has(a.id)&&a.derived?.sources.some(id=>compositeIds.has(id)))
  const badFk=model.entities.some(e=>e.fks?.some(f=>f.refEntityId===owner.id&&compositeIds.has(f.refAttrId)))
  if(badDerived||badFk){
    return {error:t('A foreign key or derived field references the composite parent directly. Update it to reference a leaf first.','Una chiave esterna o un campo derivato fa riferimento al padre composto. Aggiornalo prima a una foglia.','存在直接引用复合父属性的外键或派生来源，请先改为引用叶子子属性。')}
  }
  const collected:{leaf:Field,path:string,optional:boolean}[]=[]
  const parentOptional=!field.nocard&&field.min===0
  function walk(node:Field,prefix:string,inheritedOpt:boolean){
    for(const child of node.children||[]){
      const nextName=prefix+'_'+child.name
      const nextOpt=inheritedOpt||(!child.nocard&&child.min===0)
      if(child.children?.length)walk(child,nextName,nextOpt)
      else if(!child.composite)collected.push({leaf:child,path:nextName,optional:nextOpt})
    }
  }
  walk(field,field.name,parentOptional)
  if(!collected.length){
    return {error:t('Composite attribute has no leaf subattributes to flatten.','L’attributo composto non ha sottoattributi foglia da appiattire.','该复合属性没有可展开的叶子子属性。')}
  }
  const legacyParentKey=!!field.key&&!collected.some(item=>item.leaf.key)
  const existingNames=siblings.filter(a=>a!==field).map(a=>({name:a.name}))
  const planned=collected.map(item=>{
    const flatName=unique(item.path,existingNames)
    existingNames.push({name:flatName})
    const key=item.leaf.key||(legacyParentKey&&!item.leaf.multi&&!(item.leaf.derived&&!item.leaf.derived.stored))
    return {item,flatName,key}
  })
  const summary=planned.map(p=>owner.name+'.'+p.flatName+(p.key?' (PK)':'')).join(', ')
  const message=owner.name+'.'+field.name+' → '+summary+'. '+
    t('Preserves primary key membership, leaf IDs and alternate identifiers.','Mantiene chiave primaria, ID delle foglie e identificatori alternativi.','保留主键归属、叶子 ID 与备用标识符。')
  return {
    message,
    leavesCount:planned.length,
    newNames:planned.map(p=>p.flatName),
    signature:JSON.stringify([owner,fieldId,planned.map(p=>p.flatName)]),
    apply(){
      const created:Field[]=planned.map(({item,flatName,key})=>{
        const next=structuredClone(item.leaf)
        resetCoords(next)
        next.name=flatName
        next.composite=false
        delete next.children
        if(key){
          next.key=true
          if(field.partial&&legacyParentKey)next.partial=true
        }
        if(item.optional&&!next.multi){
          next.nocard=false
          next.min=0
        }
        return next
      })
      siblings.splice(index,1,...created)
      if('candidateKeys' in owner&&Array.isArray((owner as Entity).candidateKeys)){
        const ent=owner as Entity
        const replacementIds=created.map(c=>c.id)
        ent.candidateKeys=ent.candidateKeys!.map(k=>{
          if(!k.members.some(id=>compositeIds.has(id)))return k
          const nextMembers:string[]=[]
          for(const id of k.members){
            if(compositeIds.has(id)){
              for(const rid of replacementIds)if(!nextMembers.includes(rid))nextMembers.push(rid)
            }else if(!nextMembers.includes(id))nextMembers.push(id)
          }
          return {...k,members:nextMembers}
        })
      }
      return created
    }
  }
}

// Reify a relationship (e.g. M:N, n-ary, or attributed relationship) into an
// associative entity connected to each former participant via binary relationships.
export function reifyRelationship(model:Model,relId:string,t:Translate){
  const rel=model.relationships.find(r=>r.id===relId)
  if(!rel)return null
  const entities=new Map(model.entities.map(e=>[e.id,e]))
  if(rel.participants.length<2||rel.participants.some(p=>!entities.has(p.entityId))){
    return {error:t('Requires at least 2 valid participating entities.','Richiede almeno 2 entità partecipanti valide.','至少需要 2 个有效的参与实体才能转换为关联实体。')}
  }
  if(model.locked?.some(item=>item.id===rel.id)){
    return {error:t('Unlock the relationship before restructuring.','Sblocca prima la relazione per ristrutturarla.','请先解锁该关系再执行重构。')}
  }
  const entName=unique(rel.name||'Associative',model.entities)
  const usedRels=model.relationships.filter(r=>r.id!==rel.id).map(r=>({name:r.name}))
  const legs=rel.participants.map(p=>{
    const ent=entities.get(p.entityId)!
    const suffix=(p.role||'').trim()||ent.name
    const linkName=unique((rel.name||'Rel')+'_'+suffix,usedRels)
    usedRels.push({name:linkName})
    return {p,ent,linkName}
  })
  const before=rel.name+' ('+legs.map(l=>l.ent.name+' ('+l.p.min+','+l.p.max+')').join(', ')+')'
  const after=legs.map(l=>l.linkName+' [1,1 — '+l.p.min+','+l.p.max+' '+l.ent.name+']').join(', ')
  const attrNote=rel.attributes.length
    ? ' '+t('Moves attributes: ','Sposta attributi: ','迁移属性：')+rel.attributes.map(a=>a.name).join(', ')+'.'
    : ''
  const message=before+' → '+t('Associative entity','Entità associativa','关联实体')+' “'+entName+'” · '+after+'.'+attrNote
  return {
    message,
    entityName:entName,
    relationNames:legs.map(l=>l.linkName),
    signature:JSON.stringify([rel,entName,legs.map(l=>[l.ent.id,l.linkName])]),
    apply(uid:(kind:string)=>string){
      const movedAttrs=rel.attributes.map(a=>{
        const copy=structuredClone(a)
        resetCoords(copy)
        return copy
      })
      const assocId=uid('ent')
      const fks:FK[]=[]
      const newRels:Relation[]=[]
      const seenPerEnt=new Map<string,number>()
      const totalPerEnt=new Map<string,number>()
      for(const leg of legs)totalPerEnt.set(leg.ent.id,(totalPerEnt.get(leg.ent.id)||0)+1)
      for(const leg of legs){
        const rId=uid('rel')
        const idx=seenPerEnt.get(leg.ent.id)||0
        seenPerEnt.set(leg.ent.id,idx+1)
        const count=totalPerEnt.get(leg.ent.id)||1
        const mx=(rel.x+leg.ent.x)/2
        const my=(rel.y+leg.ent.y)/2
        const dx=leg.ent.x-rel.x,dy=leg.ent.y-rel.y
        const len=Math.hypot(dx,dy)||1
        const offset=count>1?(idx-(count-1)/2)*96:0
        const rx=Math.round(mx+(-dy/len)*offset)
        const ry=Math.round(my+(dx/len)*offset)
        // Put the associative entity first with (1,1) so 1:1 / 1:N translation always anchors FKs on the associative entity.
        newRels.push({
          type:'relationship',id:rId,name:leg.linkName,x:rx,y:ry,attributes:[],
          participants:[
            {id:uid('p'),entityId:assocId,min:1,max:'1',role:'',bendX:0,bendY:0},
            {id:uid('p'),entityId:leg.ent.id,min:leg.p.min,max:leg.p.max,role:leg.p.role||'',bendX:0,bendY:0}
          ]
        })
        for(const pkAttr of effectiveKeyLeaves(model,leg.ent)){
          fks.push({id:uid('fk'),refEntityId:leg.ent.id,refAttrId:pkAttr.id,relId:rId,inPk:true})
        }
      }
      const assoc:Entity={
        type:'entity',id:assocId,name:entName,x:rel.x,y:rel.y,
        attributes:movedAttrs,weak:false,fks
      }
      model.relationships=model.relationships.filter(r=>r.id!==rel.id)
      model.entities.push(assoc)
      model.relationships.push(...newRels)
      for(const e of model.entities){
        if(e.fks?.length)e.fks=e.fks.filter(f=>f.relId!==rel.id)
      }
      if(model.constraints?.length){
        for(const c of model.constraints){
          if(c.targets.includes(rel.id)){
            c.targets=c.targets.map(id=>id===rel.id?assocId:id)
          }
        }
      }
      return {entity:assoc,relationships:newRels}
    }
  }
}
