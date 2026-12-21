import {parentField} from './field-tree'
import {h,isVNode,type VNodeChild} from 'vue'
import {actions,bind,button,check,danger,field,hint,input,options,section,show as renderControls,type Named,type Choice,type Data} from './controls'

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
  return section('外键 Foreign key',[
    list.length?h('div',{class:'fk-list'},list.map(ref=>{
      const pk=f.fkIsIdentifying(e,ref.fk),attrs={...owner,'data-fk-id':ref.fk.id}
      const label=f.fkLabel(ref)
      return h('div',{class:'fk-row',key:ref.fk.id},[
        h('span',{class:'fk-name',title:'外键 '+label},ref.ref.name+' → '+label),
        button('toggle-fk-pk','PK',{...attrs,'aria-pressed':String(pk),title:'切换是否参与实体主键 / 复合标识 (PK)'},'fk-pk-toggle'+(pk?' on':'')),
        button('del-fk','✕',{...attrs,title:'删除外键'},'icon-x')
      ])
    })):__EXAM__?null:hint('还没有外键。添加后可标记为外部标识（PK），在画布中显示外键标识符号。'),
    choices.length?h('div',{class:'fk-add'},[
      h('select',{'data-act':'fk-pick',...owner},choices.map(c=>{
        const value=c.entity.id+'|'+c.attr.id+'|'+c.relId
        return h('option',{key:value,value},c.entity.name+'.'+c.attr.name+'（经 '+c.relName+'）')
      })),
      button('add-fk','＋ 添加外键',owner)
    ]):__EXAM__?null:hint('先让该实体参与关系，另一端实体的主键才能作为外键。')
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
    h('div',{class:'insp-actions',style:'margin-bottom:10px'},[button('attr-close','← 返回属性列表')]),
    field('名称',input(binding('name'),d.name)),
    composite?null:field('类型',options(types.map(v=>[v,v==='AUTO'?'AUTO（自动推断）':v]),d.type||'AUTO',bind(binding('type')))),
    hint(child?'属于属性「'+a.name+'」 · '+owner.name:'属于 '+(kind==='entity'?'实体 ':'关系 ')+owner.name),
    field('基数 Cardinality',options([['none','普通必填 (1,1)'],['opt','可选单值 (0,1)'],['multi0','多值可选 (0,N)'],['multi1','多值必填 (1,N)']],card,
      {...attrs,'data-attr-id':d.id,'data-act':'attr-card'}))
  ]
  if(child){
    controls.push(check('作为复合主键的一部分',binding('key'),child.key,disabled))
    if(!__EXAM__)controls.push(hint(disabled?'先在实体里设置一个主键属性，子属性才能加入复合键。':'和其它主键属性一起组成复合键。'))
    const branch={...attrs,'data-attr-id':child.id,'data-nk':kind,'data-nid':owner.id}
    if(child.children?.length)controls.push(h('div',{class:'attr-children'},child.children.map(c=>
      button('sel-child',c.name,{...branch,'data-child-id':c.id,title:'编辑子属性'}))))
    controls.push(actions(button('add-child','＋ 添加子属性',branch),button('del-child','删除子属性',{...attrs,'data-child-id':child.id},danger)))
    return section('子属性',controls,child.key?'复合主键成员':'普通')
  }
  if(!composite)controls.push(check(owner.weak?'部分键（弱实体标识）':'主键 / 标识属性',binding('key'),a.key))
  else if(!__EXAM__)controls.push(hint('有子属性的属性不能作主键；主键可由子属性组成。'))
  if(!__EXAM__)controls.push(hint('单主键为黑球；多主键为白球并连成复合键。'))
  if(composite)controls.push(h('div',{class:'insp-title',style:'margin-top:14px'},'子属性'),
    h('div',{class:'attr-children'},a.children!.map(c=>h('div',{class:'attr-child-row',key:c.id},[
      input(binding('name',c),c.name,'子属性'),
      h('label',{class:'check check--mini',title:'PK'},[h('input',{type:'checkbox',...bind(binding('key',c)),checked:!!c.key,disabled}),' PK']),
      button('sel-child','›',{...attrs,'data-nk':kind,'data-nid':owner.id,'data-child-id':c.id,title:'编辑子属性'},'icon-x'),
      button('del-child','✕',{...attrs,'data-child-id':c.id,title:'删除子属性'},'icon-x')
    ]))))
  controls.push(actions(button('add-child','＋ 添加子属性',attrs),button('del-attr','删除属性',attrs,danger)))
  return section('属性',controls,a.name)
}
function attributes(owner:Owner,kind:string,advice?:string){
  const items=owner.attributes
  const content=items.length?h('div',{class:'attr-editor'},items.map(a=>h('div',{
    class:'attr-row',key:a.id,'data-act':'sel-attr','data-nk':kind,'data-nid':owner.id,'data-owner':kind==='entity'?'entity':'rel',
    'data-owner-id':owner.id,'data-attr-id':a.id
  },[
    h('span',{class:'an'},a.name),
    h('span',{class:'tags'},[a.key?(owner.weak?'部分键':'PK'):'',a.multi?'多值':'',a.children?.length?'复合':''].filter(Boolean).map(tag=>h('span',{class:'tag'},tag)))
  ]))):hint('还没有属性，用上方「＋ 属性」添加。')
  return section(kind==='entity'?'属性':'关系属性',[content,advice?hint(advice):null],items.length)
}
function participants(rel:Relation,choices:Choice[],linking:boolean){
  const attrs={'data-rel-id':rel.id}
  return section('参与实体',[
    h('div',{class:'participant-list'},rel.participants.length?rel.participants.map(p=>{
      const by=(f:string)=>({t:'part',relId:rel.id,pid:p.id,f})
      return h('div',{class:'participant',key:p.id},[
        h('div',{class:'participant-top'},[
          options(choices,p.entityId,{...bind(by('entityId')),style:'width:auto;flex:1'}),
          button('del-part','✕',{...attrs,'data-pid':p.id,title:'移除该端'},'icon-x')
        ]),
        h('div',{class:'participant-card'},[
          h('label',['最小基数',options(['0','1'],p.min,bind(by('min')))]),
          h('label',['最大基数',options(['1','N'],p.max,bind(by('max')))])
        ]),
        h('label',{class:'participant-role'},[h('span','角色名'),input(by('role'),p.role,'可选，自反关系建议填写')])
      ])
    }):[hint('还没有参与实体。')]),
    actions(button('link-part',linking?'正在链接…点击实体':'链接实体（添加参与端）',attrs,'btn btn--sm '+(linking?'btn--on':'btn--primary')),
      button('add-part','＋ 添加参与端',attrs)),
    __EXAM__?null:hint('参与端 (min,max)：N 表示多；min=1 为完全参与（双线）。')
  ])
}
export function inspectER(host:HTMLElement,m:Model,sel:Selection,selectedAttr:string|undefined,link:string,types:string[],helpers:Helpers,inputs:HTMLInputElement[]){
  function show(panel:HTMLElement,key:string,children:VNodeChild[]){
    renderControls(panel,key,children)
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
    const base:VNodeChild[]=[field('名称',input({t:kind,id,f:'name'},owner.name))]
    if(entity){
      base.push(check('弱实体（由所有者实体标识）',{t:kind,id,f:'weak'},owner.weak))
      if(!__EXAM__)base.push(hint(owner.weak?'弱实体主键 = 所有者实体主键 + 部分键。':'强实体至少需要一个主键属性。'))
    }
    children.push(section(entity?'实体':'关系',base,entity?(owner.weak?'弱实体':'强实体'):rel.participants.length+' 端'))
    if(attr){
      children.push(detail(owner,kind,attr,attr.children?.find(c=>c.id===selectedAttr),types))
      show(host,key,children)
      host.scrollTop=0
      return
    }
    if(entity){
      const ids=names(),parent=m.isas.find(i=>i.childIds.includes(id)),group=m.isas.find(i=>i.parentId===id)
      const linking=link==='isa'
      children.push(attributes(owner,kind,'点小球可编辑；用上方「＋ 属性」新增。'),foreignKeys(owner as Entity,helpers),
        section('ISA 泛化',[
          button('link-isa',linking?'正在链接…点击另一个实体':'链接实体（连成 ISA）',{'data-id':id},'btn btn--sm btn--block '+(linking?'btn--on':'btn--primary')),
          group?kv('子实体',group.childIds.map(i=>ids.get(i)||'（已删除）').join('、')):null,
          parent?.parentId?kv('父实体',ids.get(parent.parentId),button('unlink-isa','✕',{'data-id':id,title:'解除继承'},'icon-x')):null,
          hint(linking?'再点击另一个实体，它将成为「'+owner.name+'」的父实体。':'点按钮后再点另一个实体，当前实体将继承对方（对方为父实体）。')
        ]))
      const links=m.relationships.flatMap(r=>r.participants.filter(p=>p.entityId===id).map(p=>kv(r.name,'('+p.min+','+p.max+')')))
      children.push(section('参与的关系',links.length?links:[hint('尚未参与任何关系。')]))
    }else{
      children.push(participants(rel,choices(),link==='part'),attributes(rel,kind,__EXAM__?undefined:helpers.cardHint?.(rel)))
    }
  }else if(kind==='isa'){
    const isa=m.isas.find(i=>i.id===id)
    if(!isa)return show(host,key,[hint('（已删除）')])
    const ids=names()
    children.push(section('ISA 泛化',[
      field('父实体',options([['','— 未设置 —'],...choices()],isa.parentId??'',bind({t:'isa',id,f:'parentId'}))),
      field('泛化类别',options([['t,e','全参与 · 排他（t, e）'],['t,o','全参与 · 重叠（t, o）'],['p,e','部分参与 · 排他（p, e）'],['p,o','部分参与 · 重叠（p, o）']],
        (isa.totality||'t')+','+(isa.exclusivity||'e'),bind({t:'isa',id,f:'preset'}))),
      hint('约束显示在连接线上，点击也可选中。全参与＝每个父实体实例必须有子实体；排他＝只能属于一个子实体。')
    ]),section('子实体',isa.childIds.length?isa.childIds.map(cid=>kv(ids.get(cid)||'（已删除）',
      button('del-isa-child','✕',{'data-isa-id':id,'data-child-id':cid},'icon-x'))):[hint('还没有子实体。')],isa.childIds.length))
  }else return show(host,key,[hint('（已删除）')])
  children.push(h('div',{class:'insp-section'},[actions(button('locate','居中显示',nodeData),
    button(kind==='isa'?'del-isa':'del-node',kind==='isa'?'删除 ISA':entity?'删除实体':'删除关系',nodeData,danger))]))
  show(host,key,children)
}
