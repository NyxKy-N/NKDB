import {advice,inspectorSection as section} from './inspector-help'
import {effect} from './surface-effect'
import {springOpen} from './container-motion'
import type {Translate} from './projects'
declare const WS:{t:Translate}
const t:Translate=(en,it,zh)=>WS.t(en,it,zh)
const levels=new WeakMap<HTMLElement,{owner:string,field?:string,top:number}>()
import {rearrange} from './shared-frame'
import {parentField} from './field-tree'
import {h,isVNode,type VNodeChild} from 'vue'
import {actions,bind,button,check,danger,field,hint,input,options,show as renderControls,type Named,type Choice,type Data} from './controls'

declare const __EXAM__:boolean
import type {Field as Attribute,Entity,Relation,Model,Entry as Fk} from './er-types'
type Owner=(Entity|Relation)&{weak?:boolean}
type Helpers={
  fkEntries:(e:Entity)=>Fk[],fkLabel:(f:Fk)=>string,fkIsIdentifying:(e:Entity,f:Fk['fk'])=>boolean,
  fkCandidates:(e:Entity)=>{entity:Named,attr:Named,relId:string,relName:string}[],
  cardHint?:(r:Relation)=>string
}
type Selection={ntype:string,id:string}
const kv=(name:string,...content:VNodeChild[])=>h('div',{class:'kv'},[h('span',{class:'k'},name),h('span',{class:'v'},content)])
function foreignKeys(e:Entity,f:Helpers){
  const list=f.fkEntries(e),choices=f.fkCandidates(e)
  if(__EXAM__&&!list.length&&!choices.length)return null
  const owner={'data-entity-id':e.id}
  return section(t('Foreign keys','Chiavi esterne','外键'),[
    list.length?h('div',{class:'fk-list'},list.map(ref=>{
      const pk=f.fkIsIdentifying(e,ref.fk),attrs={...owner,'data-fk-id':ref.fk.id}
      const label=f.fkLabel(ref)
      return h('div',{class:'fk-row',key:ref.fk.id},[
        h('span',{class:'fk-name',title:t('Foreign key · ','Chiave esterna · ','外键 ')+label},ref.ref.name+' → '+label),
        button('toggle-fk-pk','PK',{...attrs,'aria-pressed':String(pk),title:t('Toggle membership in the primary key','Includi o escludi dalla chiave primaria','切换是否参与实体主键 / 复合标识 (PK)')},'fk-pk-toggle'+(pk?' on':'')),
        button('del-fk','✕',{...attrs,title:t('Delete foreign key','Elimina chiave esterna','删除外键')},'icon-x')
      ])
    })):__EXAM__?null:advice(t('No foreign keys yet. Mark one as PK to show an external identifier.','Nessuna chiave esterna. Contrassegnala come PK per mostrare un identificatore esterno.','还没有外键。添加后可标记为外部标识（PK），在画布中显示外键标识符号。')),
    choices.length?h('div',{class:'fk-add'},[
      h('select',{'data-act':'fk-pick',...owner},choices.map(c=>{
        const value=c.entity.id+'|'+c.attr.id+'|'+c.relId
        return h('option',{key:value,value},c.entity.name+'.'+c.attr.name+t(' (via ',' (tramite ','（经 ')+c.relName+t(')',')','）'))
      })),
      button('add-fk',t('+ Add foreign key','+ Aggiungi chiave esterna','＋ 添加外键'),owner)
    ]):__EXAM__?null:advice(t('Connect this entity first to reference the other entity’s primary key.','Collega prima questa entità per fare riferimento alla chiave primaria dell’altra.','先让该实体参与关系，另一端实体的主键才能作为外键。'))
  ],list.length)
}
function detail(owner:Owner,kind:string,a:Attribute,child:Attribute|undefined,types:string[]){
  const d=child||a
  const base={owner:kind==='entity'?'entity':'rel',ownerId:owner.id,attrId:a.id}
  const attrs={'data-owner':base.owner,'data-owner-id':base.ownerId,'data-attr-id':a.id}
  const binding=(f:string,c=child)=>({t:c?'child':'attr',...base,childId:c?.id,f})
  const composite=!child&&!!a.children?.length
  const disabled=!__EXAM__&&!owner.attributes.some(other=>other.id!==a.id&&other.key)
  const card=d.nocard?'none':d.multi?d.min===1?'multi1':'multi0':'opt'
  const controls:VNodeChild[]=[
    h('div',{class:'insp-actions',style:'margin-bottom:10px'},[button('attr-close',t('← Back to attributes','← Torna agli attributi','← 返回属性列表'))]),
    field(t('Name','Nome','名称'),input(binding('name'),d.name)),
    composite?null:field(t('Type','Tipo','类型'),options(types.map(v=>[v,v==='AUTO'?t('AUTO (infer type)','AUTO (tipo automatico)','AUTO（自动推断）'):v]),d.type||'AUTO',bind(binding('type')))),
    hint(child?t('Attribute “','Attributo «','属于属性「')+a.name+t('” · ','» · ','」 · ')+owner.name:
      (kind==='entity'?t('Entity · ','Entità · ','实体 · '):t('Relationship · ','Relazione · ','关系 · '))+owner.name),
    field(t('Cardinality','Cardinalità','基数'),options([['none',t('Required (1,1)','Obbligatorio (1,1)','普通必填 (1,1)')],['opt',t('Optional (0,1)','Facoltativo (0,1)','可选单值 (0,1)')],['multi0',t('Optional, multiple (0,N)','Multiplo facoltativo (0,N)','多值可选 (0,N)')],['multi1',t('Required, multiple (1,N)','Multiplo obbligatorio (1,N)','多值必填 (1,N)')]],card,
      {...attrs,'data-attr-id':d.id,'data-act':'attr-card'}))
  ]
  if(child){
    controls.push(check(t('Part of a composite primary key','Parte di una chiave primaria composta','作为复合主键的一部分'),binding('key'),child.key,disabled))
    if(!__EXAM__)controls.push(advice(disabled?t('Set a key attribute first to include a subattribute in the composite key.','Imposta prima un attributo chiave per includere un sottoattributo nella chiave composta.','先在实体里设置一个主键属性，子属性才能加入复合键。'):t('Combines with other key attributes to form a composite key.','Forma una chiave composta con gli altri attributi chiave.','和其它主键属性一起组成复合键。')))
    const branch={...attrs,'data-attr-id':child.id,'data-nk':kind,'data-nid':owner.id}
    if(child.children?.length)controls.push(h('div',{class:'attr-children'},child.children.map(c=>
      button('sel-child',c.name,{...branch,'data-child-id':c.id,title:t('Edit subattribute','Modifica sottoattributo','编辑子属性')}))))
    controls.push(actions(button('add-child',t('+ Add subattribute','+ Aggiungi sottoattributo','＋ 添加子属性'),branch),button('del-child',t('Delete subattribute','Elimina sottoattributo','删除子属性'),{...attrs,'data-child-id':child.id},danger)))
    return section(t('Subattribute','Sottoattributo','子属性'),controls,child.key?t('Composite key member','Parte della chiave composta','复合主键成员'):t('Standard','Normale','普通'))
  }
  if(!composite)controls.push(check(owner.weak?t('Partial key (weak entity)','Chiave parziale (entità debole)','部分键（弱实体标识）'):t('Primary key / identifier','Chiave primaria / identificatore','主键 / 标识属性'),binding('key'),a.key))
  else if(!__EXAM__)controls.push(advice(t('Use subattributes as key components instead of their parent.','Usa i sottoattributi come componenti della chiave al posto del loro attributo composto.','有子属性的属性不能作主键；主键可由子属性组成。')))
  if(!__EXAM__)controls.push(advice(t('A single key has a filled dot. A composite key connects hollow dots.','Una chiave semplice ha un punto pieno. Una chiave composta collega punti vuoti.','单主键为黑球；多主键为白球并连成复合键。')))
  if(composite)controls.push(h('div',{class:'insp-title',style:'margin-top:14px'},t('Subattribute','Sottoattributo','子属性')),
    h('div',{class:'attr-children'},a.children!.map(c=>h('div',{class:'attr-child-row',key:c.id},[
      input(binding('name',c),c.name,t('Subattribute','Sottoattributo','子属性')),
      h('label',{class:'check check--mini',title:'PK'},[h('input',{type:'checkbox',...bind(binding('key',c)),checked:!!c.key,disabled}),' PK']),
      button('sel-child','›',{...attrs,'data-nk':kind,'data-nid':owner.id,'data-child-id':c.id,title:t('Edit subattribute','Modifica sottoattributo','编辑子属性')},'icon-x'),
      button('del-child','✕',{...attrs,'data-child-id':c.id,title:t('Delete subattribute','Elimina sottoattributo','删除子属性')},'icon-x')
    ]))))
  controls.push(actions(button('add-child',t('+ Add subattribute','+ Aggiungi sottoattributo','＋ 添加子属性'),attrs),button('del-attr',t('Delete attribute','Elimina attributo','删除属性'),attrs,danger)))
  return section(t('Attributes','Attributi','属性'),controls,a.name)
}
function attributes(owner:Owner,kind:string,guide?:string){
  const items=owner.attributes
  const content=items.length?h('div',{class:'attr-editor'},items.map(a=>h('div',{
    class:'attr-row',key:a.id,role:'button',tabindex:0,
    onKeydown:(event:KeyboardEvent)=>{
      if(event.target!==event.currentTarget||!['Enter',' '].includes(event.key))return
      event.preventDefault();event.stopPropagation();(event.currentTarget as HTMLElement).click()
    },'data-act':'sel-attr','data-nk':kind,'data-nid':owner.id,'data-owner':kind==='entity'?'entity':'rel',
    'data-owner-id':owner.id,'data-attr-id':a.id
  },[
    h('span',{class:'an'},a.name),
    h('span',{class:'tags'},[a.key?(owner.weak?t('Partial key','Chiave parziale','部分键'):'PK'):'',a.multi?t('Multivalued','Multivalore','多值'):'',a.children?.length?t('Composite','Composto','复合'):''].filter(Boolean).map(tag=>h('span',{class:'tag'},tag)))
  ]))):advice(t('Use + Attribute to add the first attribute.','Usa + Attributo per aggiungere il primo attributo.','还没有属性，用上方「＋ 属性」添加。'))
  return section(kind==='entity'?t('Attributes','Attributi','属性'):t('Relationship attributes','Attributi della relazione','关系属性'),[content,items.length&&guide?advice(guide):null],items.length)
}
function participants(rel:Relation,choices:Choice[],linking:boolean){
  const attrs={'data-rel-id':rel.id}
  return section(t('Participating entities','Entità partecipanti','参与实体'),[
    h('div',{class:'participant-list'},rel.participants.length?rel.participants.map(p=>{
      const by=(f:string)=>({t:'part',relId:rel.id,pid:p.id,f})
      return h('div',{class:'participant',key:p.id},[
        h('div',{class:'participant-top'},[
          options(choices,p.entityId,{...bind(by('entityId')),style:'width:auto;flex:1'}),
          button('del-part','✕',{...attrs,'data-pid':p.id,title:t('Remove participant','Rimuovi partecipante','移除该端')},'icon-x')
        ]),
        h('div',{class:'participant-card'},[
          h('label',[t('Minimum cardinality','Cardinalità minima','最小基数'),options(['0','1'],p.min,bind(by('min')))]),
          h('label',[t('Maximum cardinality','Cardinalità massima','最大基数'),options(['1','N'],p.max,bind(by('max')))])
        ]),
        h('label',{class:'participant-role'},[h('span',t('Role name','Nome del ruolo','角色名')),input(by('role'),p.role,t('Optional, useful for recursive relationships','Facoltativo, utile per relazioni ricorsive','可选，自反关系建议填写'))])
      ])
    }):[hint(t('No participants yet.','Nessuna entità partecipante.','还没有参与实体。'))]),
    actions(button('link-part',linking?t('Select an entity…','Seleziona un’entità…','正在链接…点击实体'):t('Link an entity','Collega entità','链接实体（添加参与端）'),attrs,'btn btn--sm '+(linking?'btn--on':'btn--primary')),
      button('add-part',t('+ Add participant','+ Aggiungi partecipante','＋ 添加参与端'),attrs)),
    __EXAM__?null:advice(t('N means many. A minimum of 1 indicates total participation (double line).','N significa molti. Un minimo di 1 indica partecipazione totale (linea doppia).','参与端 (min,max)：N 表示多；min=1 为完全参与（双线）。'))
  ])
}
export function inspectER(host:HTMLElement,m:Model,sel:Selection,selectedAttr:string|undefined,link:string,types:string[],helpers:Helpers,inputs:HTMLInputElement[]){
  function show(panel:HTMLElement,key:string,children:VNodeChild[]){
    const prior=levels.get(panel)
    const same=prior?.owner===id&&!!panel.querySelector('.insp')
    const field=attr?.id
    const down=field&&(!same||!prior?.field)
    const back=same&&prior?.field&&!field
    const top=down&&same?panel.scrollTop:same&&prior?prior.top:0
    const finish=down||back?null:rearrange(panel,'data-attr-id')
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
      else if(isVNode(child)){
        if(child.type==='input'&&child.props?.['data-bind']&&child.el instanceof HTMLInputElement&&child.el.type==='text')inputs.push(child.el)
        else if(child.type!=='select')index(child.children)
      }
    }
    index(children)
  }
  const {id,ntype:kind}=sel
  const entity=kind==='entity'
  const owner:Owner|undefined=entity?m.entities.find(e=>e.id===id):m.relationships.find(e=>e.id===id)
  const attr=owner&&selectedAttr?(owner.attributes.find(a=>a.id===selectedAttr)??parentField(owner.attributes,selectedAttr)):null
  const key=kind+':'+id+':'+(selectedAttr||'')
  const children:VNodeChild[]=[]
  const names=()=>new Map(m.entities.map(e=>[e.id,e.name]))
  const choices=():Choice[]=>m.entities.map(e=>[e.id,e.name])
  const nodeData:Data={'data-ntype':kind,'data-id':id}
  if(owner){
    const rel=owner as Relation
    const base:VNodeChild[]=[field(t('Name','Nome','名称'),input({t:kind,id,f:'name'},owner.name))]
    if(entity){
      base.push(check(t('Weak entity (identified by its owner)','Entità debole (identificata dal proprietario)','弱实体（由所有者实体标识）'),{t:kind,id,f:'weak'},owner.weak))
      if(!__EXAM__)base.push(advice(owner.weak?t('Weak entity key = owner key + partial key.','Chiave dell’entità debole = chiave del proprietario + chiave parziale.','弱实体主键 = 所有者实体主键 + 部分键。'):t('A strong entity needs at least one key attribute.','Un’entità forte richiede almeno un attributo chiave.','强实体至少需要一个主键属性。')))
    }
    children.push(section(entity?t('Entity','Entità','实体'):t('Relationship','Relazione','关系'),base,entity?(owner.weak?t('Weak entity','Entità debole','弱实体'):t('Strong entity','Entità forte','强实体')):rel.participants.length+t(' participants',' partecipanti',' 端')))
    if(attr){
      children.push(detail(owner,kind,attr,attr.children?.find(c=>c.id===selectedAttr),types))
      show(host,key,children)
      return
    }
    if(entity){
      const ids=names(),parent=m.isas.find(i=>i.childIds.includes(id)),group=m.isas.find(i=>i.parentId===id)
      const linking=link==='isa'
      children.push(attributes(owner,kind,t('Select a dot to edit or use + Attribute to add one.','Seleziona un punto per modificarlo o usa + Attributo per aggiungerne uno.','点小球可编辑；用上方「＋ 属性」新增。')),foreignKeys(owner as Entity,helpers),
        section(t('ISA generalization','Generalizzazione ISA','ISA 泛化'),[
          button('link-isa',linking?t('Select another entity…','Seleziona un’altra entità…','正在链接…点击另一个实体'):t('Link entity (ISA)','Collega entità (ISA)','链接实体（连成 ISA）'),{'data-id':id},'btn btn--sm btn--block '+(linking?'btn--on':'btn--primary')),
          group?kv(t('Child entities','Entità figlie','子实体'),group.childIds.map(i=>ids.get(i)||t('(deleted)','(eliminato)','（已删除）')).join(t(', ',', ','、'))):null,
          parent?.parentId?kv(t('Parent entity','Entità padre','父实体'),ids.get(parent.parentId),button('unlink-isa','✕',{'data-id':id,title:t('Remove inheritance','Rimuovi ereditarietà','解除继承')},'icon-x')):null,
          (linking?hint:advice)(linking?t('Select the parent of ','Seleziona il padre di ','选择父实体 · ')+owner.name:t('Choose Link entity, then select the parent on the canvas.','Scegli Collega entità, poi seleziona il padre sulla tela.','点按钮后再点另一个实体，当前实体将继承对方（对方为父实体）。'))
        ]))
      const links=m.relationships.flatMap(r=>r.participants.filter(p=>p.entityId===id).map(p=>kv(r.name,'('+p.min+','+p.max+')')))
      children.push(section(t('Relationships','Relazioni','参与的关系'),links,links.length))
    }else{
      children.push(participants(rel,choices(),link==='part'),attributes(rel,kind,__EXAM__?undefined:helpers.cardHint?.(rel)))
    }
  }else if(kind==='isa'){
    const isa=m.isas.find(i=>i.id===id)
    if(!isa)return show(host,key,[hint(t('(deleted)','(eliminato)','（已删除）'))])
    const ids=names()
    children.push(section(t('ISA generalization','Generalizzazione ISA','ISA 泛化'),[
      field(t('Parent entity','Entità padre','父实体'),options([['',t('— Not set —','— Non impostata —','— 未设置 —')],...choices()],isa.parentId??'',bind({t:'isa',id,f:'parentId'}))),
      field(t('Generalization type','Tipo di generalizzazione','泛化类别'),options([['t,e',t('Total · Exclusive (t, e)','Totale · Esclusiva (t, e)','全参与 · 排他（t, e）')],['t,o',t('Total · Overlapping (t, o)','Totale · Sovrapposta (t, o)','全参与 · 重叠（t, o）')],['p,e',t('Partial · Exclusive (p, e)','Parziale · Esclusiva (p, e)','部分参与 · 排他（p, e）')],['p,o',t('Partial · Overlapping (p, o)','Parziale · Sovrapposta (p, o)','部分参与 · 重叠（p, o）')]],
        (isa.totality||'t')+','+(isa.exclusivity||'e'),bind({t:'isa',id,f:'preset'}))),
      advice(t('Select the constraint on the line. Total requires at least one subtype. Exclusive permits at most one.','Seleziona il vincolo sulla linea. Totale richiede almeno un sottotipo. Esclusiva ne consente al massimo uno.','约束显示在连接线上，点击也可选中。全参与＝每个父实体实例必须有子实体；排他＝只能属于一个子实体。'))
    ]),section(t('Child entities','Entità figlie','子实体'),isa.childIds.length?isa.childIds.map(cid=>kv(ids.get(cid)||t('(deleted)','(eliminato)','（已删除）'),
      button('del-isa-child','✕',{'data-isa-id':id,'data-child-id':cid},'icon-x'))):[hint(t('No child entities yet.','Nessuna entità figlia.','还没有子实体。'))],isa.childIds.length))
  }else return show(host,key,[hint(t('(deleted)','(eliminato)','（已删除）'))])
  const title=owner?.name??m.isas.find(v=>v.id===id)?.name??'ISA'
  children.unshift(h('div',{class:'nk-inspector-head'},[h('strong',{'data-i18n-skip':'',title},title),actions(button('locate',t('Center','Centra','居中显示'),nodeData),
    button(kind==='isa'?'del-isa':'del-node',kind==='isa'?t('Delete ISA','Elimina ISA','删除 ISA'):entity?t('Delete entity','Elimina entità','删除实体'):t('Delete relationship','Elimina relazione','删除关系'),nodeData,danger))]))
  show(host,key,children)
}
