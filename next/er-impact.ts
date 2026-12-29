import {confirmRemoval} from './removal'
import {reactElement,mount as mountRoot} from './react-ui'
import {fields} from './field-tree'
import type {Bind,Entity,Field,Model,Runtime,Translate} from './er-types'
import style from './er-impact.css?inline'

export type ChangeTarget={kind:string,id:string,field?:string}
type ReadTool=(kind:string)=>unknown
type ToolRow={name?:string,attrs?:ToolRow[],fields?:ToolRow[],children?:ToolRow[],_fk?:{table?:string,column?:string}}
type Tools={tables?:ToolRow[],collections?:ToolRow[],root?:ToolRow&{kind?:string}}
type Group={label:string,names:string[]}
const equal=(a:unknown,b:string)=>typeof a==='string'&&!!b.trim()&&a.trim().toLowerCase()===b.trim().toLowerCase()
const list=(rows?:ToolRow[])=>Array.isArray(rows)?rows.filter(row=>row&&typeof row==='object'):[]

// The three other editors have independent names, not ER identifiers. A match
// warrants review, never a cascade edit or a claim that the link is certain.
function matches(read:ReadTool,owner:string,field:string|undefined){
  const found:string[]=[]
  const match=(row:ToolRow,cols?:ToolRow[])=>equal(row.name,owner)&&
    (field===undefined||list(cols).some(col=>equal(col.name,field)))
  for(const [key,title] of [['translater','translatER'],['noer','noER'],['ra','designQT']]){
    try{
      const data=read(key) as Tools|null
      if(!data)continue
      if(key==='translater'){
        if(list(data.tables).some(table=>match(table,table.attrs)||list(table.attrs).some(c=>
          equal(c._fk?.table,owner)&&(field===undefined||equal(c._fk?.column,field)))))found.push(title)
      }else if(key==='noer'){
        if(list(data.collections).some(c=>match(c,fields(list(c.fields)))))found.push(title)
      }else{
        const stack:(ToolRow&{kind?:string,cols?:string})[]=data.root?[data.root]:[]
        while(stack.length){
          const n=stack.pop()!
          if(n.kind==='relation'&&equal(n.name,owner)&&(field===undefined||
            !n.cols||String(n.cols).split(',').some(col=>equal(col,field)))){
            found.push(title)
            break
          }
          stack.push(...list(n.children))
        }
      }
    }catch{
      // A damaged or inaccessible draft must not prevent editing the ER model.
      continue
    }
  }
  return found
}

function lookup(model:Model,target:ChangeTarget){
  if(target.kind==='isa'){
    const isa=model.isas.find(n=>n.id===target.id)
    return isa?{owner:undefined,field:undefined,item:isa}:undefined
  }
  const owner=target.kind==='entity'?model.entities.find(n=>n.id===target.id):
    target.kind==='relationship'||target.kind==='rel'?model.relationships.find(n=>n.id===target.id):undefined
  if(!owner)return
  const field=target.field?fields(owner.attributes).find(a=>a.id===target.field):undefined
  if(target.field&&!field)return
  return {owner,field,item:field??owner}
}

export function inspectImpact(model:Model,target:ChangeTarget,read:ReadTool,t:Translate,deleting:boolean){
  const selected=lookup(model,target)
  if(!selected)return
  const {item,field,owner}=selected
  const entity=target.kind==='entity'
  const fieldIds=field?new Set(fields([field]).map(a=>a.id)):null
  const fks:string[]=[],relations:string[]=[],isas:string[]=[],candidateKeys:string[]=[],derivedRefs:string[]=[],constraints:string[]=[]
  const targets=new Map(model.entities.map(row=>[row.id,row]))
  const names=new Map<string,Map<string,string>>()
  const removed=new Set<string>(!fieldIds?[item.id]:[])
  if(entity&&owner&&!fieldIds){
    for(const rel of model.relationships){
      const n=rel.participants.filter(p=>p.entityId===owner.id).length
      if(!n)continue
      const whole=rel.participants.length===n
      if(whole)removed.add(rel.id)
      relations.push((rel.name||rel.id)+(deleting&&whole?' · '+t('removed','rimossa','移除'):''))
    }
    for(const isa of model.isas)if(isa.parentId===owner.id||isa.childIds.includes(owner.id)){
      const whole=isa.parentId===owner.id||!isa.childIds.some(id=>id!==owner.id)
      if(whole)removed.add(isa.id)
      isas.push((isa.name||isa.id)+(deleting&&whole?' · '+t('removed','rimossa','移除'):''))
    }
  }
  if(owner){
    for(const row of model.entities)for(const fk of row.fks||[]){
      const hit=fieldIds?entity&&fk.refEntityId===owner.id&&fieldIds.has(fk.refAttrId):
        entity?row.id===owner.id||fk.refEntityId===owner.id||removed.has(fk.relId):fk.relId===owner.id
      if(hit){
        const target=targets.get(fk.refEntityId)
        if(target&&!names.has(target.id))names.set(target.id,new Map(fields(target.attributes).map(a=>[a.id,a.name])))
        const attribute=names.get(fk.refEntityId)?.get(fk.refAttrId)||fk.refAttrId
        fks.push((row.name||row.id)+' · '+(target?.name||fk.refEntityId)+(attribute?'.'+attribute:''))
      }
    }
    if(fieldIds){
      if(entity){
        const ent=owner as Entity
        for(const k of ent.candidateKeys||[]){
          if(!k.members.some(id=>fieldIds.has(id)))continue
          candidateKeys.push((k.name||k.id)+(deleting?' · '+t('removed','rimosso','移除'):''))
        }
      }
      for(const attr of fields(owner.attributes)){
        if(fieldIds.has(attr.id)||!attr.derived?.sources?.some(id=>fieldIds.has(id)))continue
        derivedRefs.push((owner.name||owner.id)+'.'+(attr.name||attr.id))
      }
    }
  }
  if(!fieldIds&&model.constraints?.length){
    for(const c of model.constraints){
      if(!c.targets.some(tid=>removed.has(tid)))continue
      const remaining=c.targets.filter(tid=>!removed.has(tid)).length
      const whole=deleting&&remaining===0
      constraints.push((c.name||c.kind)+(whole?' · '+t('removed','rimosso','移除'):''))
    }
  }
  const tools=owner?matches(read,owner.name,fieldIds?item.name:undefined):[]
  const groups:Group[]=[
    {label:t('Relationships','Associazioni','关系'),names:relations},
    {label:'ISA',names:isas},
    {label:deleting?t('Foreign keys removed','Chiavi esterne rimosse','将移除的外键'):t('Foreign keys','Chiavi esterne','外键'),names:fks},
    {label:deleting?t('Alternate identifiers updated','Identificatori alternativi aggiornati','将更新的备用标识符'):t('Alternate identifiers','Identificatori alternativi','备用标识符'),names:candidateKeys},
    {label:t('Derived attributes','Attributi derivati','派生属性'),names:derivedRefs},
    {label:deleting?t('Semantic constraints updated','Vincoli semantici aggiornati','将更新的语义约束'):t('Semantic constraints','Vincoli semantici','语义约束'),names:constraints},
    {label:t('Check matching names','Verifica gli omonimi','核对同名项'),names:tools}
  ].filter(g=>g.names.length)
  return {item,groups,tools}
}

// Removing a field, including a composite parent, must not leave dangling FKs,
// candidate key members or derived sources. Call inside the same history transaction.
export function removeFieldKeys(model:Model,owner:string,field:Field,ownerKind='entity'){
  const ids=new Set(fields([field]).map(a=>a.id))
  if(ownerKind==='entity'){
    for(const row of model.entities)if(row.fks?.length)
      row.fks=row.fks.filter(f=>f.refEntityId!==owner||!ids.has(f.refAttrId))
    const ent=model.entities.find(e=>e.id===owner)
    if(ent?.candidateKeys?.length){
      ent.candidateKeys=ent.candidateKeys.filter(k=>!k.members.some(id=>ids.has(id)))
    }
    if(ent){
      for(const a of fields(ent.attributes))if(a.derived?.sources?.length)
        a.derived.sources=a.derived.sources.filter(id=>!ids.has(id))
    }
  }else{
    const rel=model.relationships.find(r=>r.id===owner)
    if(rel){
      for(const a of fields(rel.attributes))if(a.derived?.sources?.length)
        a.derived.sources=a.derived.sources.filter(id=>!ids.has(id))
    }
  }
}

function editing(el:HTMLElement):ChangeTarget|undefined{
  if(el instanceof HTMLInputElement&&el.dataset.bind){
    let spec:Bind
    try{spec=JSON.parse(el.dataset.bind)}catch{return}
    if(spec?.f!=='name')return
    if(spec.t==='entity'||spec.t==='relationship')return {kind:spec.t,id:spec.id}
    if(spec.t==='attr'||spec.t==='child')return {kind:spec.owner,id:spec.ownerId,field:spec.childId||spec.attrId}
  }
  if(!el.isContentEditable)return
  const field=el.closest<HTMLElement>('[data-attr-node]')?.dataset
  if(field?.nid&&field.nk)return {id:field.nid,kind:field.nk,field:field.attrId}
  const node=el.closest<HTMLElement>('[data-node]')?.dataset
  if(node?.ntype&&node.node)return {kind:node.ntype,id:node.node}
}

export function impactPreview(root:HTMLElement,signal:AbortSignal,model:()=>Model,read:ReadTool,t:Translate,ui:Runtime['ui']){
  const banner=document.createElement('aside')
  banner.dataset.i18nSkip=''
  banner.className='nk-er-impact'
  banner.setAttribute('role','status')
  const sheet=document.createElement('style')
  sheet.textContent=style
  root.append(sheet)
  function hide(){mountRoot(null,banner);banner.remove()}
  function show(el:HTMLElement){
    hide()
    const target=editing(el)
    if(!target)return
    const impact=inspectImpact(model(),target,read,t,false)
    if(!impact?.groups.length)return
    const canvas=root.querySelector('#erCanvas')
    if(!canvas)return
    const box=canvas.getBoundingClientRect(),at=el.getBoundingClientRect()
    banner.classList.toggle('nk-impact-top',at.bottom>box.bottom-160)
    mountRoot(reactElement('div',null,[
      reactElement('strong',null,t('Rename','Rinomina','重命名')+' · '+impact.item.name),
      ...impact.groups.map(g=>reactElement('p',null,g.names===impact.tools?g.names.join(' · '):
        g.label+' · '+(g.names.length>2?g.names.length:g.names.join(', ')))),
      impact.tools.length?reactElement('small',null,t('Check matching names. Other tools stay unchanged.','Controlla gli omonimi. Gli altri strumenti restano invariati.','请核对同名项，其他工具的内容保持不变。')):null
    ]),banner)
    canvas.append(banner)
    window.nkMotion?.enter(banner,'row')
  }
  root.addEventListener('focusin',event=>{if(event.target instanceof HTMLElement)show(event.target)},{signal})
  root.addEventListener('focusout',hide,{signal})
  signal.addEventListener('abort',()=>{hide();sheet.remove()},{once:true})

  function deleting(target:ChangeTarget,run:()=>void,source?:HTMLElement){
    const data=model()
    const impact=inspectImpact(data,target,read,t,true)
    // Missing selection means a stale command. Empty impact still needs
    // confirmation when the action originated from a keyboard shortcut.
    if(!impact)return
    const signature=JSON.stringify([impact.item,impact.groups])
    const panel=document.createElement('div')
    panel.className='nk-impact-list'
    if(impact.groups.length)mountRoot(reactElement('div',null,[
      ...impact.groups.map(g=>reactElement('section',null,[
        reactElement('b',null,g.label+' · '+g.names.length),
        reactElement('p',null,g.names.slice(0,12).join(', ')+(g.names.length>12?' … +'+(g.names.length-12):''))
      ])),
      impact.tools.length?reactElement('small',null,t('No changes will be made in other tools.','Gli altri strumenti non verranno modificati.','不会修改其他工具的内容。')):null
    ]),panel)
    void confirmRemoval(t,t('Delete','Eliminare','删除')+' “'+impact.item.name+'”?',{source,detail:impact.groups.length?panel:undefined}).then(ok=>{
      if(!ok||signal.aborted||!root.isConnected)return
      const now=inspectImpact(model(),target,read,t,true)
      if(model()!==data||now?.item!==impact.item||signature!==JSON.stringify([now.item,now.groups])){
        ui.toast(t('The model changed. Review again.','Il modello è cambiato. Controlla di nuovo.','模型已变化，请重新核对。'),'warn')
        return
      }
      run()
    })
  }
  return {deleting,hide}
}
