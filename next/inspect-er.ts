import {rangeEditor} from './er-range'
import {fields} from './field-tree'
import {identifierFields} from './er-identifiers'
import {advice,inspectorSection as section} from './inspector-help'
import {effect} from './surface-effect'
import {springOpen} from './container-motion'
import type {Translate} from './projects'
declare const WS:{t:Translate}
const t:Translate=(en,it,zh)=>WS.t(en,it,zh)
const levels=new WeakMap<HTMLElement,{owner:string,field?:string,top:number}>()
import {rearrange} from './shared-frame'
import {parentField} from './field-tree'
import {hostFor,reactElement,nativeRef,isUIElement,type UIChild} from './react-ui'
import {actions,bind,button,check,danger,field,hint,input,options,show as renderControls,type Named,type Choice,type Data} from './controls'

declare const __EXAM__:boolean
import type {Field as Attribute,Entity,Relation,Model,Entry as Fk,Isa,IsaStrategy,IsaStrategyAnalysis,ConstraintKind,SemanticConstraint} from './er-types'
type Owner=(Entity|Relation)&{weak?:boolean}
type Helpers={
  fkEntries:(e:Entity)=>Fk[],fkLabel:(f:Fk)=>string,fkIsIdentifying:(e:Entity,f:Fk['fk'])=>boolean,
  fkCandidates:(e:Entity)=>{entity:Named,attr:Named,relId:string,relName:string}[],
  cardHint?:(r:Relation)=>string,
  analyzeIsaStrategy?:(m:Model,isa:Isa,strategy:IsaStrategy,t:Translate)=>IsaStrategyAnalysis,
  isaDraftStrategy?:(id:string)=>IsaStrategy|undefined
}
type Selection={ntype:string,id:string}
const kv=(name:string,...content:UIChild[])=>reactElement('div',{className:'kv'},[reactElement('span',{className:'k'},name),reactElement('span',{className:'v'},content)])
function hasMultiAncestor(items:Attribute[],targetId:string):boolean{
  let cur:Attribute|undefined=parentField(items,targetId)
  let guard=0
  while(cur&&guard++<64){
    if(cur.multi)return true
    cur=parentField(items,cur.id)
  }
  return false
}
function relKeyReason(a:Attribute):string{
  if(a.multi)return t('Multivalued attributes cannot be part of the relationship key.','Gli attributi multivalore non possono far parte della chiave della relazione.','多值属性不能作为关系主键的一部分。')
  if(a.derived&&!a.derived.stored)return t('Virtual derived attributes cannot be part of the relationship key (enable "Store physically" first).','Gli attributi derivati virtuali non possono far parte della chiave della relazione (abilita prima "Memorizza fisicamente").','虚拟派生属性不能作为关系主键的一部分（请先勾选「物理存储」）。')
  if(!a.nocard&&(a.min??0)===0)return t('Optional (0,1) attributes cannot be part of the relationship key; set cardinality to Required (1,1).','Gli attributi facoltativi (0,1) non possono far parte della chiave; imposta Obbligatorio (1,1).','可选属性 (0,1) 不能作为关系主键，请先设为普通必填 (1,1)。')
  return ''
}
function isEffectiveIdentifying(m:Model,rel:Relation):boolean{
  if(typeof rel.identifying==='boolean')return rel.identifying
  const weakIds=new Set(m.entities.filter(e=>e.weak).map(e=>e.id))
  const relWeakIds=rel.participants.map(p=>p.entityId).filter(eid=>weakIds.has(eid))
  if(!relWeakIds.length)return false
  for(const wid of relWeakIds){
    if(m.relationships.some(r=>r.identifying===true&&r.participants.some(p=>p.entityId===wid)))continue
    let best:string|null=null
    for(const r of m.relationships){
      if(r.identifying===false)continue
      const mine=r.participants.find(p=>p.entityId===wid)
      if(!mine||mine.max!=='1')continue
      if(r.participants.filter(p=>p.entityId!==wid).length!==1)continue
      if(mine.min>=1){best=r.id;break}
      if(!best)best=r.id
    }
    if(best===rel.id)return true
  }
  return false
}
function topKeyReason(a:Attribute):string{
  if(a.multi)return t('Multivalued attributes cannot be part of the primary key.','Gli attributi multivalore non possono far parte della chiave primaria.','多值属性不能作为主键的一部分。')
  if(a.derived&&!a.derived.stored)return t('Virtual derived attributes cannot be part of the primary key (enable "Store physically" first).','Gli attributi derivati virtuali non possono far parte della chiave primaria (abilita prima "Memorizza fisicamente").','虚拟派生属性不能作为主键的一部分（请先勾选「物理存储」）。')
  return ''
}
function childKeyReason(owner:Owner,parent:Attribute,c:Attribute):string{
  if(c.children?.length||c.composite)return t('Composite subattributes cannot be direct key members; mark their leaf subattributes instead.','I sottoattributi composti non possono essere chiave direttamente; seleziona le foglie.','复合子属性不能直接作为主键成员，请标记其叶子子属性。')
  if(c.multi||parent.multi||hasMultiAncestor(owner.attributes,parent.id))return t('Multivalued attributes cannot be part of the primary key.','Gli attributi multivalore non possono far parte della chiave primaria.','多值属性不能作为主键的一部分。')
  if(c.derived&&!c.derived.stored)return t('Virtual derived attributes cannot be part of the primary key (enable "Store physically" first).','Gli attributi derivati virtuali non possono far parte della chiave primaria (abilita prima "Memorizza fisicamente").','虚拟派生属性不能作为主键的一部分（请先勾选「物理存储」）。')
  return ''
}
function constraintKindLabel(kind:ConstraintKind):string{
  switch(kind){
    case 'inclusion':return t('Inclusion (⊆)','Inclusione (⊆)','包含约束 (⊆)')
    case 'exclusion':return t('Exclusion (∩ = ∅)','Esclusione (∩ = ∅)','排斥约束 (∩ = ∅)')
    case 'equality':return t('Equality (=)','Uguaglianza (=)','等价约束 (=)')
    case 'xor':return t('Exclusive-OR (XOR)','Esclusivo (XOR)','互斥选择 (XOR)')
    case 'total':return t('Total coverage','Copertura totale','完全覆盖')
    case 'identifying':return t('Identifying constraint','Vincolo identificativo','标识约束')
    default:return kind
  }
}
function constraintShortTag(kind:ConstraintKind):string{
  switch(kind){
    case 'inclusion':return '⊆'
    case 'exclusion':return '∩=∅'
    case 'equality':return '='
    case 'xor':return 'XOR'
    case 'total':return 'TOT'
    case 'identifying':return 'ID'
    default:return String(kind).toUpperCase()
  }
}
function constraintsPanel(m:Model,currentId:string){
  const list=m.constraints||[]
  const catalog:{id:string,label:string}[]=[
    ...m.entities.map(e=>({id:e.id,label:'E: '+e.name})),
    ...m.relationships.map(r=>({id:r.id,label:'R: '+r.name})),
    ...m.isas.map(i=>({id:i.id,label:'ISA: '+(i.name||'ISA')}))
  ]
  const byId=new Map(catalog.map(item=>[item.id,item.label]))
  const kinds:Choice[]=[
    ['inclusion',constraintKindLabel('inclusion')],
    ['exclusion',constraintKindLabel('exclusion')],
    ['equality',constraintKindLabel('equality')],
    ['xor',constraintKindLabel('xor')],
    ['total',constraintKindLabel('total')],
    ['identifying',constraintKindLabel('identifying')]
  ]
  function formFields(item?:SemanticConstraint){
    const cid=item?.id||''
    const selectedTargets=item?item.targets:(currentId?[currentId]:[])
    const orderedIds=[...new Set([...selectedTargets,...catalog.map(x=>x.id)])]
    const attrs={'data-constraint-id':cid}
    return reactElement('div',{className:'nk-constraint-form'},[
      field(t('Name','Nome','名称'),reactElement('input',{type:'text','data-constraint-name':'',placeholder:t('e.g. Disjoint roles','es. Ruoli disgiunti','例如：互斥角色'),ref:nativeRef({value:item?.name||''})})),
      field(t('Kind','Tipo','类型'),options(kinds,item?.kind||'exclusion',{'data-constraint-kind':''})),
      reactElement('div',{className:'nk-constraint-targets'},[
        reactElement('div',{className:'nk-derived-title'},t('Target elements','Elementi coinvolti','目标元素')),
        ...orderedIds.map(tid=>reactElement('label',{className:'check',key:tid},[
          reactElement('input',{type:'checkbox','data-constraint-target':tid,ref:nativeRef({checked:selectedTargets.includes(tid)})}),
          ' '+(byId.get(tid)||t('Missing element','Elemento mancante','已缺失元素'))
        ]))
      ]),
      field(t('Note (optional)','Nota (facoltativa)','备注（可选）'),reactElement('input',{type:'text','data-constraint-note':'',placeholder:t('Business rule or CHECK expression','Regola o espressione CHECK','业务规则或 CHECK 说明'),ref:nativeRef({value:item?.note||''})})),
      reactElement('label',{className:'check'},[
        reactElement('input',{type:'checkbox','data-constraint-logical':'',ref:nativeRef({checked:item?item.logical!==false:true})}),
        ' '+t('Carry into logical schema notes','Riporta nello schema logico','带入逻辑模式说明')
      ]),
      actions(
        button('save-constraint',item?t('Apply','Applica','应用'):t('Add constraint','Aggiungi vincolo','添加约束'),attrs),
        item?button('del-constraint',t('Remove','Rimuovi','移除'),attrs,danger):null
      )
    ])
  }
  function editor(item:SemanticConstraint){
    return reactElement('details',{key:item.id,className:'nk-constraint-item','data-constraint-editor':''},[
      reactElement('summary',null,[
        reactElement('span',{className:'nk-constraint-summary-name'},item.name||constraintKindLabel(item.kind)),
        reactElement('span',{className:'badge nk-constraint-badge'},constraintShortTag(item.kind))
      ]),
      formFields(item)
    ])
  }
  const ordered=[...list].sort((a,b)=>(b.targets.includes(currentId)?1:0)-(a.targets.includes(currentId)?1:0))
  return reactElement('div',{className:'insp-section'},[
    reactElement('details',{className:'nk-constraints-fold','data-constraints-panel':''},[
      reactElement('summary',null,[
        reactElement('span',null,t('Advanced constraints','Vincoli avanzati','高级语义约束')),
        list.length?reactElement('span',{className:'badge nk-constraint-count'},String(list.length)):null
      ]),
      reactElement('div',{className:'nk-constraints-body'},[
        ...ordered.map(editor),
        reactElement('div',{key:'new-constraint',className:'nk-constraint-new','data-constraint-editor':''},[
          ordered.length?reactElement('div',{className:'nk-constraint-new-title'},t('New constraint','Nuovo vincolo','新增语义约束')):null,
          formFields()
        ])
      ])
    ])
  ])
}
function identifiers(entity:Entity){
  const leaves=identifierFields(entity), keys=entity.candidateKeys||[]
  function edit(key?:typeof keys[number]){
    const attrs={'data-entity-id':entity.id,'data-key-id':key?.id||''}
    const order=[...new Set([...(key?.members||[]),...leaves.keys()])]
    return reactElement('details',{key:key?.id||'new','data-key-editor':''},[
      reactElement('summary',null,key?.name||t('+ Alternate key','+ Identificatore alternativo','＋ 备用标识符')),
      field(t('Name','Nome','名称'),reactElement('input',{type:'text','data-key-name':'',ref:nativeRef({value:key?.name||''})})),
      ...order.map(id=>{
        const item=leaves.get(id)
        return reactElement('label',{className:'check',key:id},[
          reactElement('input',{type:'checkbox','data-member':id,disabled:!item?.eligible,ref:nativeRef({checked:key?.members.includes(id)})}),
          ' '+(item?.name||t('Missing','Mancante','已缺失'))])
      }),
      reactElement('div',{className:'row'},[
        button('save-candidate',t('Apply','Applica','应用'),attrs),
        key?button('del-candidate',t('Remove','Rimuovi','移除'),attrs,danger):null])
    ])
  }
  return section(t('Alternate identifiers','Identificatori alternativi','备用标识符'),[...keys.map(edit),edit()],keys.length)
}
function foreignKeys(e:Entity,f:Helpers){
  const list=f.fkEntries(e),choices=f.fkCandidates(e)
  if(__EXAM__&&!list.length&&!choices.length)return null
  const owner={'data-entity-id':e.id}
  return section(t('Foreign keys','Chiavi esterne','外键'),[
    list.length?reactElement('div',{className:'fk-list'},list.map(ref=>{
      const pk=f.fkIsIdentifying(e,ref.fk),attrs={...owner,'data-fk-id':ref.fk.id}
      const label=f.fkLabel(ref)
      return reactElement('div',{className:'fk-row',key:ref.fk.id},[
        reactElement('span',{className:'fk-name',title:t('Foreign key · ','Chiave esterna · ','外键 ')+label},ref.ref.name+' → '+label),
        button('toggle-fk-pk','PK',{...attrs,'aria-pressed':String(pk),title:t('Toggle membership in the primary key','Includi o escludi dalla chiave primaria','切换是否参与实体主键 / 复合标识 (PK)')},'fk-pk-toggle'+(pk?' on':'')),
        button('del-fk','✕',{...attrs,title:t('Delete foreign key','Elimina chiave esterna','删除外键')},'icon-x')
      ])
    })):__EXAM__?null:advice(t('No foreign keys yet. Mark one as PK to show an external identifier.','Nessuna chiave esterna. Contrassegnala come PK per mostrare un identificatore esterno.','还没有外键。添加后可标记为外部标识（PK），在画布中显示外键标识符号。')),
    choices.length?reactElement('div',{className:'fk-add'},[
      reactElement('select',{'data-act':'fk-pick',...owner},choices.map(c=>{
        const value=c.entity.id+'|'+c.attr.id+'|'+c.relId
        return reactElement('option',{key:value,value},c.entity.name+'.'+c.attr.name+t(' (via ',' (tramite ','（经 ')+c.relName+t(')',')','）'))
      })),
      button('add-fk',t('+ Add foreign key','+ Aggiungi chiave esterna','＋ 添加外键'),owner)
    ]):__EXAM__?null:advice(t('Connect this entity first to reference the other entity’s primary key.','Collega prima questa entità per fare riferimento alla chiave primaria dell’altra.','先让该实体参与关系，另一端实体的主键才能作为外键。'))
  ],list.length)
}
function detail(owner:Owner,kind:string,a:Attribute,child:Attribute|undefined,types:string[]){
  const d=child||a
  const base={owner:kind==='entity'?'entity':'rel',ownerId:owner.id,attrId:a.id}
  const attrs={'data-owner':base.owner,'data-owner-id':base.ownerId,'data-attr-id':a.id}
  const fieldTarget={...attrs,'data-attr-id':d.id}
  const binding=(f:string,c=child)=>({t:c?'child':'attr',...base,childId:c?.id,f})
  const composite=!child&&!!a.children?.length
  const card=d.max!==undefined?'range':d.nocard?'none':d.multi?d.min===1?'multi1':'multi0':'opt'
  // Keep the exact spelling and parameters stored by older projects.
  const type=d.type||'AUTO'
  const typeChoices:Choice[]=types.map(v=>[v,v==='AUTO'?t('AUTO (infer type)','AUTO (tipo automatico)','AUTO（自动推断）'):v])
  if(!types.includes(type))typeChoices.push(type)
  const controls:UIChild[]=[
    reactElement('div',{className:'insp-actions',ref:nativeRef({cssText:'margin-bottom:10px'})},[button('attr-close',t('← Back to attributes','← Torna agli attributi','← 返回属性列表'))]),
    field(t('Name','Nome','名称'),input(binding('name'),d.name)),
    composite?null:field(t('Type','Tipo','类型'),options(typeChoices,type,bind(binding('type')))),
    hint(child?t('Attribute “','Attributo «','属于属性「')+a.name+t('” · ','» · ','」 · ')+owner.name:
      (kind==='entity'?t('Entity · ','Entità · ','实体 · '):t('Relationship · ','Relazione · ','关系 · '))+owner.name),
    field(t('Cardinality','Cardinalità','基数'),options([['none',t('Required (1,1)','Obbligatorio (1,1)','普通必填 (1,1)')],['opt',t('Optional (0,1)','Facoltativo (0,1)','可选单值 (0,1)')],['multi0',t('Optional, multiple (0,N)','Multiplo facoltativo (0,N)','多值可选 (0,N)')],['multi1',t('Required, multiple (1,N)','Multiplo obbligatorio (1,N)','多值必填 (1,N)')],...(d.max!==undefined?[['range','('+d.min+','+d.max+')'] as Choice]:[])],card,
      {...fieldTarget,'data-act':'attr-card'}))
  ]
  controls.push(rangeEditor(t,d.nocard?1:d.min||0,d.max||(d.multi?'N':'1'),fieldTarget))
  if(!d.children?.length){
    const derivedSources=fields(owner.attributes).filter(f=>f.id!==d.id&&!f.children?.length)
    controls.push(reactElement('details',{className:'nk-derived-box','data-derived':''},[
      reactElement('summary',null,t('Derived attribute','Attributo derivato','派生属性')+(d.derived?' ƒ':'')),
      reactElement('div',{className:'nk-derived-body',ref:nativeRef({cssText:'display:grid;gap:8px;margin-top:8px'})},[
        field(t('Expression (documentation only)','Espressione (solo descrizione)','表达式（仅说明）'),reactElement('input',{'data-formula':'',ref:nativeRef({value:d.derived?.expression||''})})),
        reactElement('div',{className:'nk-derived-flag'},[
          reactElement('label',{className:'check'},[reactElement('input',{type:'checkbox','data-stored':'',ref:nativeRef({checked:!!d.derived?.stored})}),' '+t('Store physically','Memorizza fisicamente','物理存储')])
        ]),
        reactElement('div',{className:'nk-derived-sources',ref:nativeRef({cssText:'display:grid;gap:6px'})},[
          reactElement('div',{className:'nk-derived-title',ref:nativeRef({cssText:'font-size:12px;font-weight:600;color:var(--muted)'})},t('Source fields','Campi di origine','来源字段')),
          derivedSources.length
            ? reactElement('div',{className:'nk-derived-list',ref:nativeRef({cssText:'display:grid;gap:6px'})},derivedSources.map(f=>reactElement('label',{className:'check',key:f.id},[
                reactElement('input',{type:'checkbox','data-source':f.id,ref:nativeRef({checked:!!d.derived?.sources.includes(f.id)})}),' '+f.name])))
            : hint(t('Add another leaf attribute to select as a source.','Aggiungi un altro attributo foglia come origine.','请先添加其它叶子属性作为来源字段。'))
        ]),
        actions(
          button('derive-field',t('Apply','Applica','应用'),{'data-owner-id':owner.id,'data-attr-id':d.id}),
          d.derived?button('clear-derivation',t('Clear','Rimuovi','移除'),{'data-attr-id':d.id}):null
        )
      ])
    ]))
  }
  if(child){
    if(kind==='entity'){
      const reason=childKeyReason(owner,a,child)
      controls.push(check(
        owner.weak?t('Part of partial key (weak entity)','Parte della chiave parziale (entità debole)','作为部分键的一部分（弱实体）'):t('Primary key / composite key member','Chiave primaria / parte della chiave composta','主键 / 复合主键成员'),
        binding('key'),child.key,!!reason&&!child.key
      ))
      if(!__EXAM__)controls.push(advice(reason||t('Subattributes of a composite attribute can form the primary key alone or combined with other key attributes.','I sottoattributi di un attributo composto possono formare la chiave primaria da soli o con altri attributi chiave.','复合属性的子属性可以单独或与其它主键属性一起构成实体主键。')))
    }
    const branch={...attrs,'data-attr-id':child.id,'data-nk':kind,'data-nid':owner.id}
    if(child.children?.length){
      controls.push(reactElement('div',{className:'attr-children'},child.children.map(c=>
        button('sel-child',c.name,{...branch,'data-child-id':c.id,title:t('Edit subattribute','Modifica sottoattributo','编辑子属性')}))))
      if(!child.multi)controls.push(actions(button('flatten-composite',t('Flatten composite…','Appiattisci composto…','展开复合属性…'),branch)))
    }
    controls.push(actions(button('add-child',t('+ Add subattribute','+ Aggiungi sottoattributo','＋ 添加子属性'),branch),button('del-child',t('Delete subattribute','Elimina sottoattributo','删除子属性'),{...attrs,'data-child-id':child.id},danger)))
    return section(t('Subattribute','Sottoattributo','子属性'),controls,child.key?t('Key member','Parte chiave','主键成员'):t('Standard','Normale','普通'))
  }
  if(kind==='entity'&&a.multi)controls.push(actions(button('extract-multiple',t('Extract weak entity…','Estrai entità debole…','提取为弱实体…'),attrs)))
  if(composite&&!a.multi)controls.push(actions(button('flatten-composite',t('Flatten composite…','Appiattisci composto…','展开复合属性…'),attrs)))
  if(kind==='entity'){
    if(!composite){
      const reason=topKeyReason(a)
      controls.push(check(owner.weak?t('Partial key (weak entity)','Chiave parziale (entità debole)','部分键（弱实体标识）'):t('Primary key / identifier','Chiave primaria / identificatore','主键 / 标识属性'),binding('key'),a.key,!!reason&&!a.key))
      if(reason&&!__EXAM__)controls.push(advice(reason))
    }
    else if(!__EXAM__)controls.push(advice(t('Mark leaf subattributes as PK components instead of the composite parent.','Contrassegna i sottoattributi foglia come PK al posto dell’attributo composto.','复合属性本身不直接作主键；请勾选下方子属性的 PK 组成主键或复合键。')))
    if(!__EXAM__)controls.push(advice(t('A single key has a filled dot. A composite key connects hollow dots.','Una chiave semplice ha un punto pieno. Una chiave composta collega punti vuoti.','单主键为黑球；多主键为白球并连成复合键。')))
  }else if(kind==='relationship'&&!composite){
    const reason=relKeyReason(a)
    controls.push(check(t('Include in relationship key (PK)','Includi nella chiave della relazione (PK)','加入关系主键 (PK)'),binding('key'),a.key,!!reason&&!a.key))
    if(reason&&!__EXAM__)controls.push(advice(reason))
    else if(!__EXAM__)controls.push(advice(t('Included in the primary key of M:N or N-ary junction tables (e.g. semester).','Incluso nella chiave primaria delle tabelle associative M:N o n-arie.','在 M:N 或多元关联表中纳入复合主键（例如学期 semester）。')))
  }
  if(composite)controls.push(reactElement('div',{className:'insp-title',ref:nativeRef({cssText:'margin-top:14px'})},t('Subattribute','Sottoattributo','子属性')),
    reactElement('div',{className:'attr-children'},a.children!.map(c=>{
      const reason=kind==='entity'?childKeyReason(owner,a,c):''
      return reactElement('div',{className:'attr-child-row',key:c.id},[
        input(binding('name',c),c.name,t('Subattribute','Sottoattributo','子属性')),
        kind==='entity'
          ? reactElement('label',{className:'check check--mini',title:reason||t('Include in primary key','Includi nella chiave primaria','加入主键 / 复合键')},[
              reactElement('input',{type:'checkbox',...bind(binding('key',c)),disabled:!!reason&&!c.key,ref:nativeRef({checked:!!c.key})}),' PK'
            ])
          : null,
        button('sel-child','›',{...attrs,'data-nk':kind,'data-nid':owner.id,'data-child-id':c.id,title:t('Edit subattribute','Modifica sottoattributo','编辑子属性')},'icon-x'),
        button('del-child','✕',{...attrs,'data-child-id':c.id,title:t('Delete subattribute','Elimina sottoattributo','删除子属性')},'icon-x')
      ])
    })))
  controls.push(actions(button('add-child',t('+ Add subattribute','+ Aggiungi sottoattributo','＋ 添加子属性'),attrs),button('del-attr',t('Delete attribute','Elimina attributo','删除属性'),attrs,danger)))
  return section(t('Attributes','Attributi','属性'),controls,a.name)
}
function attributes(owner:Owner,kind:string,guide?:string){
  const items=owner.attributes
  const content=items.length?reactElement('div',{className:'attr-editor'},items.map(a=>reactElement('div',{
    className:'attr-row',key:a.id,role:'button',tabIndex:0,'data-act':'sel-attr','data-nk':kind,'data-nid':owner.id,'data-owner':kind==='entity'?'entity':'rel',
    'data-owner-id':owner.id,'data-attr-id':a.id,ref:nativeRef({events:{
    onKeydown:(event:KeyboardEvent)=>{
      if(event.target!==event.currentTarget||!['Enter',' '].includes(event.key))return
      event.preventDefault();event.stopPropagation();(event.currentTarget as HTMLElement).click()
    }}})
  },[
    reactElement('span',{className:'an'},a.name),
    reactElement('span',{className:'tags'},[a.key?(owner.weak?t('Partial key','Chiave parziale','部分键'):'PK'):'',a.multi?t('Multivalued','Multivalore','多值'):'',a.children?.length?t('Composite','Composto','复合'):''].filter(Boolean).map(tag=>reactElement('span',{className:'tag'},tag)))
  ]))):advice(t('Use + Attribute to add the first attribute.','Usa + Attributo per aggiungere il primo attributo.','还没有属性，用上方「＋ 属性」添加。'))
  return section(kind==='entity'?t('Attributes','Attributi','属性'):t('Relationship attributes','Attributi della relazione','关系属性'),[content,items.length&&guide?advice(guide):null],items.length)
}
function participants(rel:Relation,choices:Choice[],linking:boolean){
  const attrs={'data-rel-id':rel.id}
  return section(t('Participating entities','Entità partecipanti','参与实体'),[
    reactElement('div',{className:'participant-list'},rel.participants.length?rel.participants.map(p=>{
      const by=(f:string)=>({t:'part',relId:rel.id,pid:p.id,f})
      return reactElement('div',{className:'participant',key:p.id},[
        reactElement('div',{className:'participant-top'},[
          options(choices,p.entityId,{...bind(by('entityId')),style:{width:'auto',flex:1}}),
          button('del-part','✕',{...attrs,'data-pid':p.id,title:t('Remove participant','Rimuovi partecipante','移除该端')},'icon-x')
        ]),
        reactElement('div',{className:'participant-card'},[
          reactElement('label',null,[t('Minimum cardinality','Cardinalità minima','最小基数'),options([...new Set(['0','1',String(p.min)])],p.min,bind(by('min')))]),
          reactElement('label',null,[t('Maximum cardinality','Cardinalità massima','最大基数'),options([...new Set(['1','N',p.max])],p.max,bind(by('max')))])
        ]),
        rangeEditor(t,p.min,p.max,{'data-rel-id':rel.id,'data-pid':p.id}),
        reactElement('label',{className:'participant-role'},[reactElement('span',null,t('Role name','Nome del ruolo','角色名')),input(by('role'),p.role,t('Optional, useful for recursive relationships','Facoltativo, utile per relazioni ricorsive','可选，自反关系建议填写'))])
      ])
    }):[hint(t('No participants yet.','Nessuna entità partecipante.','还没有参与实体。'))]),
    actions(button('link-part',linking?t('Select an entity…','Seleziona un’entità…','正在链接…点击实体'):t('Link an entity','Collega entità','链接实体（添加参与端）'),attrs,'btn btn--sm '+(linking?'btn--on':'btn--primary')),
      button('add-part',t('+ Add participant','+ Aggiungi partecipante','＋ 添加参与端'),attrs),
      rel.participants.length>=2?button('reify-relationship',t('Convert to associative entity…','Trasforma in entità associativa…','转换为关联实体…'),attrs):null),
    __EXAM__?null:advice(t('N means many. A minimum of 1 indicates total participation (double line).','N significa molti. Un minimo di 1 indica partecipazione totale (linea doppia).','参与端 (min,max)：N 表示多；min=1 为完全参与（双线）。'))
  ])
}
export function inspectER(host:HTMLElement,m:Model,sel:Selection,selectedAttr:string|undefined,link:string,types:string[],helpers:Helpers,inputs:HTMLInputElement[]){
  function show(panel:HTMLElement,key:string,children:UIChild[]){
    const prior=levels.get(panel)
    const same=prior?.owner===id&&!!panel.querySelector('.insp')
    const field=attr?.id
    const down=Boolean(field&&(!same||!prior?.field))
    const back=Boolean(same&&prior?.field&&!field)
    const top=down&&same?panel.scrollTop:same&&prior?prior.top:0
    // Only animate list reordering in the attribute list view; detail controls share data-attr-id.
    const finish=!field&&!prior?.field&&!down&&!back?rearrange(panel,'data-attr-id'):null
    renderControls(panel,key,children)
    levels.set(panel,{owner:id,field,top})
    finish?.()
    if(down||back){
      panel.scrollTop=down?0:top
      if(back&&prior?.field){
        panel.querySelector<HTMLElement>('.attr-row[data-attr-id="'+CSS.escape(prior.field)+'"]')?.focus({preventScroll:true})
      }
      const content=panel.querySelector<HTMLElement>('.insp')
      if(content)effect(content,'shared',[{translate:(down?12:-12)+'px 0',opacity:.25},{}],down?175:165,springOpen)
    }
    inputs.length=0
    // Collect only this patch's bound text controls, in visual order.
    function index(child:unknown){
      if(Array.isArray(child))child.forEach(index)
      else if(isUIElement(child)){
        const input=hostFor(child)
        if(child.type==='input'&&child.props?.['data-bind']&&input instanceof HTMLInputElement&&input.type==='text')inputs.push(input)
        else if(child.type!=='select')index(child.props.children)
      }
    }
    index(children)
  }
  const {id,ntype:kind}=sel
  const entity=kind==='entity'
  const owner:Owner|undefined=entity?m.entities.find(e=>e.id===id):m.relationships.find(e=>e.id===id)
  const attr=owner&&selectedAttr?(owner.attributes.find(a=>a.id===selectedAttr)??parentField(owner.attributes,selectedAttr)):null
  const key=kind+':'+id+':'+(selectedAttr||'')
  const children:UIChild[]=[]
  const names=()=>new Map(m.entities.map(e=>[e.id,e.name]))
  const choices=():Choice[]=>m.entities.map(e=>[e.id,e.name])
  const nodeData:Data={'data-ntype':kind,'data-id':id}
  if(owner){
    const rel=owner as Relation
    const base:UIChild[]=[field(t('Name','Nome','名称'),input({t:kind,id,f:'name'},owner.name))]
    if(entity){
      base.push(check(t('Weak entity (identified by its owner)','Entità debole (identificata dal proprietario)','弱实体（由所有者实体标识）'),{t:kind,id,f:'weak'},owner.weak))
      if(!__EXAM__)base.push(advice(owner.weak?t('Weak entity key = owner key + partial key.','Chiave dell’entità debole = chiave del proprietario + chiave parziale.','弱实体主键 = 所有者实体主键 + 部分键。'):t('A strong entity needs at least one key attribute.','Un’entità forte richiede almeno un attributo chiave.','强实体至少需要一个主键属性。')))
    }else{
      const hasWeak=rel.participants.some(p=>m.entities.find(e=>e.id===p.entityId)?.weak)
      if(hasWeak||rel.identifying){
        base.push(check(t('Identifying relationship','Relazione identificativa','标识关系（双菱形）'),{t:'relationship',id,f:'identifying'},isEffectiveIdentifying(m,rel)))
      }
    }
    children.push(section(entity?t('Entity','Entità','实体'):t('Relationship','Relazione','关系'),base,entity?(owner.weak?t('Weak entity','Entità debole','弱实体'):t('Strong entity','Entità forte','强实体')):rel.participants.length+t(' participants',' partecipanti',' 端')))
    if(attr){
      children.push(detail(owner,kind,attr,attr.children?.find(c=>c.id===selectedAttr),types))
      show(host,key,children)
      return
    }
    if(entity){
      const ids=names(),parent=m.isas.find(i=>i.childIds.includes(id)),groups=m.isas.filter(i=>i.parentId===id)
      const linking=link==='isa'
      const linkingNew=link==='isa-new'
      children.push(attributes(owner,kind,t('Select a dot to edit or use + Attribute to add one.','Seleziona un punto per modificarlo o usa + Attributo per aggiungerne uno.','点小球可编辑；用上方「＋ 属性」新增。')),identifiers(owner as Entity),foreignKeys(owner as Entity,helpers),
        section(t('ISA generalization','Generalizzazione ISA','ISA 泛化'),[
          button('link-isa',linking?t('Select another entity…','Seleziona un’altra entità…','正在链接…点击另一个实体'):t('Link entity (ISA)','Collega entità (ISA)','链接实体（连成 ISA）'),{'data-id':id},'btn btn--sm btn--block '+(linking?'btn--on':'btn--primary')),
          groups.length?button('new-isa-group',linkingNew?t('Select a child entity…','Seleziona un’entità figlia…','正在链接…点击新分组的子实体'):t('+ New ISA group','+ Nuovo gruppo ISA','＋ 新建正交 ISA 组'),{'data-parent-id':id},'btn btn--sm btn--block'+(linkingNew?' btn--on':'')):null,
          ...groups.map((grp,idx)=>kv(
            (groups.length>1?(grp.name||'ISA '+(idx+1))+' ('+(grp.totality||'t')+','+(grp.exclusivity||'e')+')':t('Child entities','Entità figlie','子实体')),
            grp.childIds.map(i=>ids.get(i)||t('(deleted)','(eliminato)','（已删除）')).join(t(', ',', ','、')),
            button('locate','›',{'data-ntype':'isa','data-id':grp.id,title:t('Inspect ISA group','Ispeziona gruppo ISA','查看此 ISA 组')},'icon-x')
          )),
          parent?.parentId?kv(t('Parent entity','Entità padre','父实体'),ids.get(parent.parentId),button('unlink-isa','✕',{'data-id':id,title:t('Remove inheritance','Rimuovi ereditarietà','解除继承')},'icon-x')):null,
          (linking||linkingNew?hint:advice)(linkingNew?t('Select a child entity for the new orthogonal ISA group under ','Seleziona un’entità figlia per il nuovo gruppo ISA sotto ','为新正交 ISA 组选择子实体 · ')+owner.name:linking?t('Select the parent of ','Seleziona il padre di ','选择父实体 · ')+owner.name:t('Choose Link entity, then select the parent on the canvas.','Scegli Collega entità, poi seleziona il padre sulla tela.','点按钮后再点另一个实体，当前实体将继承对方（对方为父实体）。'))
        ],groups.length>1?groups.length:undefined))
      const links=m.relationships.flatMap(r=>r.participants.filter(p=>p.entityId===id).map(p=>kv(r.name,'('+p.min+','+p.max+')')))
      children.push(section(t('Relationships','Relazioni','参与的关系'),links,links.length),constraintsPanel(m,id))
    }else{
      const ids=names()
      const is1to1=rel.participants.length===2&&rel.participants[0].max==='1'&&rel.participants[1].max==='1'&&rel.participants[0].entityId!==rel.participants[1].entityId
      const fkChoices:Choice[]=[
        ['',t('Auto (default)','Automatica (predefinita)','自动（默认）')],
        ['CASCADE','CASCADE'],
        ['SET NULL','SET NULL'],
        ['RESTRICT','RESTRICT'],
        ['NO ACTION','NO ACTION'],
        ['SET DEFAULT','SET DEFAULT']
      ]
      const mappingSection=!__EXAM__&&rel.participants.length?section(t('Logical mapping','Mappatura logica','逻辑映射选项'),[
        is1to1?field(t('1:1 strategy','Strategia 1:1','1:1 映射策略'),options([
          ['auto',t('Auto (total side holds FK)','Automatica (FK sul lato totale)','自动（完全参与侧持外键）')],
          ['fk-first',t('FK on ','FK su ','外键放在 ')+(ids.get(rel.participants[0].entityId)||'A')],
          ['fk-second',t('FK on ','FK su ','外键放在 ')+(ids.get(rel.participants[1].entityId)||'B')],
          ['merge',t('Merge into one table','Fondi in una sola tabella','合并为单表')]
        ],rel.mapping||'auto',bind({t:'relationship',id,f:'mapping'}))):null,
        reactElement('details',{className:'nk-rel-actions','data-rel-actions':''},[
          reactElement('summary',null,t('Referential actions (ON DELETE / ON UPDATE)','Azioni referenziali (ON DELETE / ON UPDATE)','参照动作（ON DELETE / ON UPDATE）')),
          reactElement('div',{ref:nativeRef({cssText:'display:grid;gap:8px;margin-top:8px'})},[
            field('ON DELETE',options(fkChoices,rel.onDelete||'',bind({t:'relationship',id,f:'onDelete'}))),
            field('ON UPDATE',options(fkChoices,rel.onUpdate||'',bind({t:'relationship',id,f:'onUpdate'})))
          ])
        ])
      ]):null
      children.push(participants(rel,choices(),link==='part'),mappingSection,attributes(rel,kind,__EXAM__?undefined:helpers.cardHint?.(rel)),constraintsPanel(m,id))
    }
  }else if(kind==='isa'){
    const isa=m.isas.find(i=>i.id===id)
    if(!isa)return show(host,key,[hint(t('(deleted)','(eliminato)','（已删除）'))])
    const ids=names()
    const activeStrategy:IsaStrategy=isa.strategy==='single-table'||isa.strategy==='concrete-subtypes'?isa.strategy:'parent-child'
    const draftStrategy:IsaStrategy=helpers.isaDraftStrategy?.(id)||activeStrategy
    const analysis=!__EXAM__&&helpers.analyzeIsaStrategy?helpers.analyzeIsaStrategy(m,isa,draftStrategy,t):null
    const strategyChoices:Choice[]=[
      ['parent-child',t('Parent + child tables (default)','Tabella padre + figlie (predefinita)','父表 + 子表（一表一类，默认）')],
      ['single-table',t('Single table (merge into parent)','Tabella unica (accorpa nel padre)','单表映射（合并入父表）')],
      ['concrete-subtypes',t('Concrete subtypes (drop parent)','Sottotipi concreti (rimuovi padre)','下沉到具体子表（移除父表）')]
    ]
    const strategyLabel=(s:IsaStrategy)=>s==='single-table'?t('Single table','Tabella unica','单表映射'):s==='concrete-subtypes'?t('Concrete subtypes','Sottotipi concreti','具体子表'):t('Parent + child','Padre + figlie','父表 + 子表')
    const statusText=analysis?(analysis.applicable?(analysis.severity==='warn'?t('Applicable with notes','Applicabile con avvisi','适用（有提示）'):t('Applicable','Applicabile','适用')):t('Not recommended','Non consigliata','不推荐')):''
    const levelAttr=analysis?(analysis.severity==='err'?'error':analysis.severity==='warn'?'warning':'ok'):'ok'
    const linkingChild=link==='isa-group:'+id
    const linkingNew=link==='isa-new'
    children.push(section(t('ISA generalization','Generalizzazione ISA','ISA 泛化'),[
      field(t('Name','Nome','名称'),input({t:'isa',id,f:'name'},isa.name)),
      field(t('Parent entity','Entità padre','父实体'),options([['',t('— Not set —','— Non impostata —','— 未设置 —')],...choices()],isa.parentId??'',bind({t:'isa',id,f:'parentId'}))),
      field(t('Generalization type','Tipo di generalizzazione','泛化类别'),options([['t,e',t('Total · Exclusive (t, e)','Totale · Esclusiva (t, e)','全参与 · 排他（t, e）')],['t,o',t('Total · Overlapping (t, o)','Totale · Sovrapposta (t, o)','全参与 · 重叠（t, o）')],['p,e',t('Partial · Exclusive (p, e)','Parziale · Esclusiva (p, e)','部分参与 · 排他（p, e）')],['p,o',t('Partial · Overlapping (p, o)','Parziale · Sovrapposta (p, o)','部分参与 · 重叠（p, o）')]],
        (isa.totality||'t')+','+(isa.exclusivity||'e'),bind({t:'isa',id,f:'preset'}))),
      isa.parentId?actions(
        button('link-isa-child',linkingChild?t('Select child entity…','Seleziona figlia…','正在链接…点击子实体'):t('+ Add child','+ Aggiungi figlia','＋ 链接子实体'),{'data-isa-id':id},'btn btn--sm '+(linkingChild?'btn--on':'btn--primary')),
        button('new-isa-group',linkingNew?t('Select child entity…','Seleziona figlia…','正在链接…点击子实体'):t('+ New ISA group','+ Nuovo gruppo ISA','＋ 新建正交 ISA 组'),{'data-parent-id':isa.parentId},'btn btn--sm'+(linkingNew?' btn--on':''))
      ):null,
      advice(t('Select the constraint on the line. Total requires at least one subtype. Exclusive permits at most one.','Seleziona il vincolo sulla linea. Totale richiede almeno un sottotipo. Esclusiva ne consente al massimo uno.','约束显示在连接线上，点击也可选中。全参与＝每个父实体实例必须有子实体；排他＝只能属于一个子实体。'))
    ]),
    !__EXAM__&&analysis?section(t('Translation strategy','Strategia di traduzione','映射策略'),[
      reactElement('div',{className:'nk-isa-strategy',ref:nativeRef({cssText:'display:grid;gap:8px'})},[
        field(t('Strategy','Strategia','映射方案'),options(strategyChoices,draftStrategy,{'data-act':'preview-isa-strategy','data-isa-id':id})),
        reactElement('div',{className:'nk-isa-status',ref:nativeRef({cssText:'display:flex;align-items:center;gap:6px;flex-wrap:wrap'})},[
          reactElement('span',{className:'badge nk-isa-badge','data-level':levelAttr},statusText),
          draftStrategy!==activeStrategy?reactElement('span',{className:'hint'},t('Pending apply','Da applicare','待应用')):null
        ]),
        analysis.warnings.length?reactElement('div',{className:'nk-isa-warnings',ref:nativeRef({cssText:'display:grid;gap:6px'})},analysis.warnings.map(w=>reactElement('div',{className:analysis.severity==='err'?'err-note':'warn-note'},w))):null,
        reactElement('details',{className:'nk-isa-preview','data-isa-preview':''},[
          reactElement('summary',null,t('Live strategy preview','Anteprima strategia','实时策略预览')+' ('+(analysis.tableDelta>=0?'+':'')+analysis.tableDelta+' '+t('tables','tabelle','表')+')'),
          reactElement('div',{className:'nk-isa-preview-body',ref:nativeRef({cssText:'display:grid;gap:8px;margin-top:8px'})},[
            reactElement('div',{className:'hint'},analysis.summary),
            kv(t('Table delta','Variazione tabelle','表数量变化'),(analysis.tableDelta>=0?'+':'')+analysis.tableDelta+(analysis.resultingTables.length?' · '+analysis.resultingTables.join(', '):'')),
            analysis.removedTables.length?kv(t('Removed tables','Tabelle rimosse','移除的表'),analysis.removedTables.join(', ')):null,
            kv(t('Added columns','Colonne aggiunte','新增/下沉列'),analysis.addedColumns.length?analysis.addedColumns.join(', '):t('None','Nessuna','无')),
            analysis.pkFkChanges.length?reactElement('div',{className:'nk-isa-list',ref:nativeRef({cssText:'display:grid;gap:4px'})},[
              reactElement('div',{className:'nk-derived-title',ref:nativeRef({cssText:'font-size:12px;font-weight:600;color:var(--muted)'})},t('PK / FK changes','Modifiche PK / FK','PK / FK 变化')),
              ...analysis.pkFkChanges.map(line=>reactElement('div',{className:'hint'},line))
            ]):null,
            kv(t('NULL risk','Rischio NULL','NULL 风险'),analysis.nullRisk),
            kv(t('Redundancy','Ridondanza','数据冗余'),analysis.redundancyRisk),
            analysis.unpreservedConstraints.length?reactElement('div',{className:'nk-isa-list',ref:nativeRef({cssText:'display:grid;gap:4px'})},[
              reactElement('div',{className:'nk-derived-title',ref:nativeRef({cssText:'font-size:12px;font-weight:600;color:var(--muted)'})},t('Unpreserved constraints','Vincoli non garantiti','未自动保留的约束')),
              ...analysis.unpreservedConstraints.map(line=>reactElement('div',{className:'hint'},line))
            ]):null
          ])
        ]),
        actions(button('apply-isa-strategy',t('Apply strategy','Applica strategia','应用映射策略'),{'data-isa-id':id},'btn btn--sm '+(draftStrategy!==activeStrategy?'btn--primary':'')))
      ])
    ],strategyLabel(activeStrategy)):null,
    section(t('Child entities','Entità figlie','子实体'),isa.childIds.length?isa.childIds.map(cid=>kv(ids.get(cid)||t('(deleted)','(eliminato)','（已删除）'),
      button('del-isa-child','✕',{'data-isa-id':id,'data-child-id':cid},'icon-x'))):[hint(t('No child entities yet.','Nessuna entità figlia.','还没有子实体。'))],isa.childIds.length),
    constraintsPanel(m,id))
  }else return show(host,key,[hint(t('(deleted)','(eliminato)','（已删除）'))])
  const title=owner?.name??m.isas.find(v=>v.id===id)?.name??'ISA'
  children.unshift(reactElement('div',{className:'nk-inspector-head'},[reactElement('strong',{'data-i18n-skip':'',title},title),actions(button('locate',t('Center','Centra','居中显示'),nodeData),
    button(kind==='isa'?'del-isa':'del-node',kind==='isa'?t('Delete ISA','Elimina ISA','删除 ISA'):entity?t('Delete entity','Elimina entità','删除实体'):t('Delete relationship','Elimina relazione','删除关系'),nodeData,danger))]))
  show(host,key,children)
}
