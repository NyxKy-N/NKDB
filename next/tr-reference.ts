import {createPanelStore,reactElement,nativeRef,mount as mountRoot} from './react-ui'
import {showDialog,closeDialog} from './dialog-motion'
import {type Translate,type RefAttr,type RefTable,actions,SAFE_TYPE_RE,safeSqlExpr,targetOf,compareSqlTypes} from './reference-model'
export * from './reference-model'

const commonTypes=['INT','INT UNSIGNED','BIGINT','BIGINT UNSIGNED','SMALLINT','VARCHAR(255)','VARCHAR(64)','NVARCHAR(MAX)','TEXT','TEXT[]','DECIMAL(10,2)','BOOLEAN','DATE','TIMESTAMP','TIMESTAMPTZ','UUID','JSON','JSONB','BLOB']

export function designField(tables:RefTable[],owner:RefTable,field:RefAttr,tr:Translate,uid:(s:string)=>string,signal:AbortSignal,commit:()=>void,bind:boolean){
 const d=document.createElement('dialog')
 d.className='ws-dialog tr-model-dialog tr-column-dialog'
 d.setAttribute('aria-labelledby','tr-column-title')
 const original=JSON.stringify(tables)
 const old=field._fk,initial=targetOf(tables,old)
 const panelStore=createPanelStore()
 const table=panelStore.field(initial.t?.id||''),column=panelStore.field(initial.a?.id||''),error=panelStore.field(''),warn=panelStore.field('')
 const fkOn=panelStore.field(bind||!!field.fk)
 const pkOn=panelStore.field(!!field.pk),nnOn=panelStore.field(!!field._nn),uniqOn=panelStore.field(!!field._uniq),autoOn=panelStore.field(!!field._auto)
 const existingIdx=(owner._indexes||[]).find(ix=>ix.columns.length===1&&ix.columns[0]===field.name)
 const indexedOn=panelStore.field(!!existingIdx)
 const typeVal=panelStore.field(field._type||''),defVal=panelStore.field(field._default||''),chkVal=panelStore.field(field._check||''),commentVal=panelStore.field(field._comment||'')
 const delAction=panelStore.field(old?.onDelete||actions[0]),updAction=panelStore.field(old?.onUpdate||actions[0])

 const validateLive=()=>{
  warn.value=''
  if(fkOn.value){
   if((pkOn.value||nnOn.value)&&(delAction.value==='SET NULL'||updAction.value==='SET NULL')){
    warn.value=tr('Conflict: NOT NULL / PK cannot use SET NULL','Conflitto: NOT NULL / PK incompatibile con SET NULL','冲突：NOT NULL / 主键列不能使用 SET NULL')
    return
   }
   const tgt=tables.find(t=>t.id===table.value),a=tgt?.attrs.find(x=>x.id===column.value)
   if(tgt&&a){
    const cmp=compareSqlTypes(typeVal.value,a._type)
    if(cmp==='incompatible')warn.value=tr('Warning: incompatible FK type','Avviso: tipi FK incompatibili','警告：外键类型与目标列不兼容')+' ('+typeVal.value+' ≠ '+a._type+')'
    else if(cmp==='compatible')warn.value=tr('Note: FK type differs in width/family','Nota: lunghezza/variante tipo FK diversa','提示：外键类型宽度或子类型与目标列略有差异')+' ('+typeVal.value+' ↔ '+a._type+')'
   }
  }
 }
 validateLive()

 const listId='nk-sql-types-'+Math.random().toString(36).slice(2,7)
 const input=(key:string,label:string,value='',options?:string[][],extra?:Record<string,unknown>)=>
  reactElement('label',{className:'tr-control'},[label,
   options?reactElement('select',{name:key,ref:nativeRef({value,events:{onChange:(e:Event)=>{
    const v=(e.target as HTMLSelectElement).value
    if(key==='table'){table.value=v;column.value=''}
    if(key==='column')column.value=v
    if(key==='delete')delAction.value=v
    if(key==='update')updAction.value=v
    validateLive()
   }}})},options.map(([id,n])=>reactElement('option',{value:id},n))):
   reactElement('input',{name:key,maxLength:240,...extra,ref:nativeRef({value})})])

 const rule=actions.map(a=>[a,a])
 const submit=(e:Event)=>{
  e.preventDefault()
  const data=new FormData(e.target as HTMLFormElement),get=(k:string)=>String(data.get(k)||'').trim()
  if(original!==JSON.stringify(tables)){error.value=tr('Model changed. Reopen.','Modello modificato. Riapri.','模型已变更，请重新打开');return}
  const type=get('type').replace(/\s+/g,' ').toUpperCase()
  if(type&&!SAFE_TYPE_RE.test(type)){
   error.value=tr('Invalid type','Tipo non valido','类型无效');return
  }
  const defVal=get('default')
  if(defVal&&!safeSqlExpr(defVal)){
   error.value=tr('Invalid default expression','Valore predefinito non valido','默认值表达式无效');return
  }
  const chkVal=get('check')
  if(chkVal&&!safeSqlExpr(chkVal)){
   error.value=tr('Invalid CHECK expression','Espressione CHECK non valida','CHECK 约束表达式无效');return
  }
  const next:RefAttr={
   ...field,
   pk:pkOn.value,
   _type:type,
   _nn:nnOn.value||pkOn.value,
   _uniq:uniqOn.value,
   _auto:autoOn.value,
   _default:defVal||undefined,
   _check:chkVal||undefined,
   _comment:get('comment')||undefined
  }
  if(!next._auto)delete next._auto
  if(!next._default)delete next._default
  if(!next._check)delete next._check
  if(!next._comment)delete next._comment

  if(fkOn.value){
   const target=tables.find(t=>t.id===table.value),a=target?.attrs.find(x=>x.id===column.value)
   if(!target||!a){error.value=tr('Select a target table and column','Seleziona tabella e colonna di destinazione','请选择目标表和目标列');return}
   if((next.pk||next._nn)&&(delAction.value==='SET NULL'||updAction.value==='SET NULL')){
    error.value=tr('NOT NULL / PK conflicts with SET NULL','NOT NULL / PK in conflitto con SET NULL','NOT NULL / 主键与 SET NULL 冲突');return
   }
   next.fk=true
   next._fkGroup=get('group')
   next._fk={
    ...old,
    id:old?.id||uid('fk'),
    tableId:target.id,
    columnId:a.id,
    table:target.name,
    column:a.name,
    name:get('name'),
    description:get('note'),
    group:next._fkGroup,
    onDelete:delAction.value,
    onUpdate:updAction.value
   }
   if(!type&&a._type)next._type=a._type
  }else{
   next.fk=false
   delete next._fk
   next._fkGroup=''
  }

  Object.assign(field,next)
  if(!next._auto)delete field._auto
  if(!next._default)delete field._default
  if(!next._check)delete field._check
  if(!next._comment)delete field._comment
  if(!next.fk){delete field._fk;field._fkGroup=''}

  // Sync single-column index toggle on owner
  const indexes=owner._indexes??=[]
  const idxPos=indexes.findIndex(ix=>ix.columns.length===1&&ix.columns[0]===field.name)
  if(indexedOn.value&&idxPos<0){
   indexes.push({name:'idx_'+owner.name.toLowerCase()+'_'+field.name.toLowerCase(),columns:[field.name],unique:!!field._uniq})
  }else if(!indexedOn.value&&idxPos>=0){
   indexes.splice(idxPos,1)
  }

  commit()
  closeDialog(d)
 }

 const check=(name:string,label:string,state:{value:boolean})=>
  reactElement('label',{className:'tr-flag'},[
   reactElement('input',{type:'checkbox',name,ref:nativeRef({checked:state.value,events:{onChange:()=>{state.value=!state.value;validateLive()}}})}),
   label
  ])

 const app=panelStore.view(()=>reactElement('form',{className:'tr-dialog-body',ref:nativeRef({events:{onSubmit:submit}})},[
  reactElement('h2',{id:'tr-column-title'},[tr('Column settings','Opzioni colonna','字段设置'),[owner.name.trim(),field.name.trim()].filter(Boolean).join('.')].filter(Boolean).join(' · ')),
  reactElement('datalist',{id:listId},commonTypes.map(t=>reactElement('option',{value:t}))),
  input('type',tr('Type','Tipo','类型'),typeVal.value,undefined,{placeholder:'AUTO',list:listId,onInput:(e:Event)=>{typeVal.value=(e.target as HTMLInputElement).value;validateLive()}}),
  reactElement('div',{className:'tr-flags'},[
   check('pk','PK',pkOn),
   check('nn','NOT NULL',nnOn),
   check('unique','UNIQUE',uniqOn),
   check('auto',tr('Auto-increment / Identity','Auto-incremento / Identity','自增 / Identity'),autoOn),
   check('indexed',tr('Index','Indice','索引'),indexedOn),
   check('fkOn',tr('Foreign key','Chiave esterna','外键引用'),fkOn)
  ]),
  reactElement('div',{className:'tr-control-pair'},[
   input('default',tr('DEFAULT value','Valore DEFAULT','默认值 DEFAULT'),defVal.value,undefined,{placeholder:"0 / 'active'",onInput:(e:Event)=>{defVal.value=(e.target as HTMLInputElement).value}}),
   input('check',tr('CHECK constraint','Vincolo CHECK','检查约束 CHECK'),chkVal.value,undefined,{placeholder:'price >= 0',onInput:(e:Event)=>{chkVal.value=(e.target as HTMLInputElement).value}})
  ]),
  input('comment',tr('Comment','Commento','字段注释'),commentVal.value,undefined,{placeholder:tr('Optional column comment','Commento opzionale','可选字段说明'),onInput:(e:Event)=>{commentVal.value=(e.target as HTMLInputElement).value}}),
  ...(fkOn.value?[
   reactElement('fieldset',{ref:nativeRef({cssText:'border:1px solid color-mix(in srgb,currentColor 18%,transparent);border-radius:10px;padding:10px;margin:4px 0'})},[
    reactElement('legend',{ref:nativeRef({cssText:'padding:0 6px;font-weight:600;font-size:13px'})},tr('Foreign key & Referential actions','Chiave esterna e azioni referenziali','外键与参照动作')),
    reactElement('div',{className:'tr-control-pair'},[
     input('table',tr('Target table','Tabella di destinazione','目标表'),table.value,[['','—'],...tables.filter(t=>t.name&&t.id).map(t=>[t.id!,t.name])]),
     input('column',tr('Referenced column','Colonna referenziata','目标字段'),column.value,[['','—'],...(tables.find(t=>t.id===table.value)?.attrs||[]).map(a=>[a.id!,a.name])])
    ]),
    reactElement('div',{className:'tr-control-pair'},[
     input('delete','ON DELETE',delAction.value,rule),
     input('update','ON UPDATE',updAction.value,rule)
    ]),
    reactElement('div',{className:'tr-control-pair'},[
     input('group',tr('Composite group','Gruppo composto','复合外键分组'),field._fkGroup||old?.group||''),
     input('name',tr('Constraint name','Nome vincolo','约束名'),old?.name||'')
    ]),
    input('note',tr('FK description','Descrizione FK','外键说明'),old?.description||'')
   ])
  ]:[]),
  warn.value?reactElement('p',{role:'status',ref:nativeRef({cssText:'color:var(--accent);font-size:13px;margin:2px 0'})},warn.value):null,
  error.value?reactElement('p',{role:'alert',ref:nativeRef({cssText:'color:var(--danger);font-size:13px;margin:2px 0'})},error.value):null,
  reactElement('div',{className:'ws-row tr-dialog-actions'},[
   reactElement('button',{type:'button',className:'btn',onClick:()=>closeDialog(d)},tr('Cancel','Annulla','取消')),
   reactElement('button',{type:'submit',className:'btn btn--primary'},tr('Apply','Applica','应用'))
  ])
 ]))
 const destroy=()=>{signal.removeEventListener('abort',destroy);mountRoot(null,d);d.remove()}
 d.onclose=destroy
 signal.addEventListener('abort',destroy,{once:true})
 document.body.append(d);mountRoot(reactElement(app,null),d);showDialog(d)
}
