import {guardEdit} from './edit-approval'
import {extraction,flattenComposite,reifyRelationship} from './er-extraction'
import {derivationError} from './er-derivation'
import {bounds,setFieldRange,type FieldRangeChoice} from './er-range'
import {inspectKeys,keyMessage} from './er-identifiers'
import {removeItem,confirmRemoval} from './removal'
declare const WS:{t:import('./projects').Translate}
declare const __EXAM__:boolean
type Action=(...args:string[])=>void
type UI={
  toast:(text:string,kind?:string)=>void
  confirm:(opts:{title:string,message:string,okLabel:string,danger?:boolean})=>Promise<boolean>
  prompt:(opts:{title:string,label:string,value:string})=>Promise<string|null>
}
type IO={copy:(s:string)=>Promise<boolean>,download:(name:string,body:string,mime:string,feedback?:boolean)=>void}
type Base={ui:UI,history:{reset:()=>void},canvasEl:HTMLElement,undo:Action,redo:Action,fitView:(scale?:number)=>void,refresh:(options?:{keepInspector:boolean})=>void}
import type {Entity,Relation as Relationship,FK,Isa,IsaStrategy,IsaStrategyAnalysis,ConstraintKind,Owner,Model as ERModel,State as ERState,Schema,Field} from './er-types'
type Item={id:string,name:string}
type Services<K extends string>={[key in K]:Action}
type Er=Base&Services<'newModel'|'saveModel'|'openModal'|'exportJson'|'exportSvg'|'exportPng'|'importJson'|'sendToTranslater'|'addRelationship'|'cancelLink'|'renderInspector'|'select'|'commitChange'|'pruneEmptyIsas'|'pushNow'|'autoLayout'|'centerNode'|'addAttribute'|'addAttributeFromSelection'|'addChild'|'addParticipant'|'delParticipant'|'delIsaChild'|'removeIsa'>&{
  delNode:(type:string,id:string,button:HTMLElement)=>void
  delAttribute:(kind:string,id:string,attr:string,child:undefined,button:HTMLElement)=>void
  delChild:(kind:string,id:string,attr:string,child:string,button:HTMLElement)=>void
  state:ERState,drawEdges:()=>void
  live:{toggle:()=>void,active:boolean},applySample?:(model:ERModel)=>void,resetLayout:()=>void
  sampleModel?:()=>ERModel,DDB:{sqlUnlocked:()=>boolean},io:IO
  schemaTextOf?:(schema:Schema)=>string,schemaSqlOf?:(schema:Schema,dialect?:string)=>string,fileBaseName:()=>string
  getSqlDialect?:()=>string,setSqlDialect?:(dialect:string)=>void,sendToNoer?:Action
  addEntity:(options:{focusName:boolean})=>void,getEntity:(id:string)=>Entity|undefined
  getRel:(id:string)=>Relationship|undefined,getIsa:(id:string)=>Isa|undefined
  getNode:(kind:string,id:string)=>Item|undefined,startLink:(kind:string,item:Owner)=>void
  showCardMenu:(rel:string,pid:string,rect:DOMRect)=>void,hideEdgeMenu:(animate?:boolean)=>void
  hideNodeMenu:(animate?:boolean)=>void,findAttrModel:(id:string)=>Field|undefined
  zoomAt:(factor:number)=>void,root:HTMLElement,nodesEl:HTMLElement
  findAttrById:(target:Owner,id:string)=>Field|null,keyAttrList:(target:Entity)=>Item[]
  fkIsIdentifying:(target:Entity,fk:FK)=>boolean,uid:(prefix:string)=>string
  inlineRename:(span:HTMLElement,old:string,apply:(v:string)=>void)=>void
  analyzeIsaStrategy?:(m:ERModel,isa:Isa,strategy:IsaStrategy,t:import('./projects').Translate)=>IsaStrategyAnalysis
  previewIsaStrategy?:(id:string,strategy:IsaStrategy)=>void
  clearIsaDraft?:(id:string)=>void
  isaDraftStrategy?:(id:string)=>IsaStrategy|undefined
}
type Cards=Base&Services<'save'|'open'|'exportJSON'|'importJSON'>&{zoomAt:(x:number,y:number,factor:number)=>void}
type Location={cid:string,fid?:string|null,chid?:string|null}
type NoModel={collections:unknown[]}
type Doc=Cards&Services<'addCollection'|'addField'|'addChild'|'deleteCollection'|'deleteField'|'autoLayout'|'centerCol'|'updateToolbar'>&{
  state:{model:NoModel,sel:Location|null,refMode:boolean,tab:string},setRefMode:(yes:boolean)=>void
  emptyModel:()=>NoModel,sampleModel:()=>NoModel,normalize:(model:NoModel)=>NoModel
  issues:{target?:Location}[]
}
type Tree={root:unknown}
type Algebra=Cards&Services<'applyView'|'pushNow'|'scrollSelectedIntoView'|'addOp'|'deleteNode'|'setTab'|'renderExpr'|'exportExpr'>&{
  state:{model:Tree,sel:string|null,tab:string,view:{x:number,y:number,s:number}}
  emptyModel:()=>Tree,sampleModel:()=>Tree,copyExpr:(el:HTMLElement)=>void
  everyNode:(root:unknown,fn:(node:{ox:number,oy:number})=>void)=>void
  issues:{target?:string}[]
}

function editFieldRange(services:Er,d:Record<string,string>,choice:FieldRangeChoice){
  if(d.owner!=='entity'&&d.owner!=='rel')return
  const owner=d.owner==='entity'?services.getEntity(d.ownerId):services.getRel(d.ownerId)
  const field=owner&&services.findAttrById(owner,d.attrId)
  if(!field)return
  // The key checkbox can still have a pending history entry when a preset is picked.
  services.pushNow()
  if(setFieldRange(field,d.owner,choice))return field
}

function er(act:string,btn:HTMLElement,services:Er,approved=false):void{
  if(!approved&&['del-candidate','del-constraint','del-fk','unlink-isa','del-part','del-isa-child','del-isa'].includes(act)){
    const check=guardEdit('delete',()=>services.state.model,services.ui,services.root)
    void removeItem(btn,()=>{check(()=>er(act,btn,services,true))})
    return
  }
  const {ui, state, live, history, DDB, io, root, nodesEl, resetLayout, addAttribute, addAttributeFromSelection, addChild, addEntity, addParticipant, addRelationship, autoLayout, cancelLink, centerNode, commitChange, delAttribute, delChild, delIsaChild, delNode, delParticipant, drawEdges, exportJson, exportPng, exportSvg, findAttrById, findAttrModel, fitView, fkIsIdentifying, getEntity, getIsa, getNode, getRel, hideEdgeMenu, hideNodeMenu, importJson, inlineRename, keyAttrList, newModel, openModal, pruneEmptyIsas, pushNow, redo, refresh, removeIsa, renderInspector, saveModel, select, sendToTranslater, showCardMenu, startLink, uid, undo, zoomAt}=services
  const d=(btn?.dataset||{}) as Record<string,string>
  if(!__EXAM__){
    const {fileBaseName, sampleModel, schemaSqlOf, schemaTextOf}=services
    switch(act){
      case 'sample':
        if(!sampleModel)break;
        if(live.active)return services.applySample?.(sampleModel())
        resetLayout();
        state.model = sampleModel();
        state.selected = null; state.selectedAttr = null;
        autoLayout();
        history.reset();
        setTimeout(function () { fitView(0.42); }, 80);
        setTimeout(function () { fitView(0.42); }, 240);
        ui.toast('已载入示例：选课系统', 'ok');
        break;
      case 'copy-schema': {
        if(!DDB.sqlUnlocked())break;
        const txt = state.schema && schemaTextOf?.(state.schema);
        if (!txt) { ui.toast('没有可复制的模式', 'warn'); break; }
        io.copy(txt).then(function (ok) {
          if(ok)btn?.dispatchEvent(new Event('nk:copied',{bubbles:true}))
          ui.toast(ok ? '已复制逻辑模式' : '复制失败，请手动选择', ok ? 'ok' : 'err');
        });
        break;
      }
      case 'schema-dialect': {
        if (!DDB.sqlUnlocked()) break;
        const val = btn instanceof HTMLSelectElement || btn instanceof HTMLInputElement ? btn.value : '';
        if (val) services.setSqlDialect?.(val);
        break;
      }
      case 'export-sql': {
        if (!DDB.sqlUnlocked()) break;
        const dialect = services.getSqlDialect?.();
        const sql = state.schema && schemaSqlOf?.(state.schema, dialect);
        if (!sql) { ui.toast('没有可导出的 SQL', 'warn'); break; }
        io.download(fileBaseName() + '.sql', sql + '\n', 'application/sql',true);
        break;
      }
      case 'send-noer':
        services.sendToNoer?.();
        break;
    }
  }
  switch(act){
    case 'new': newModel(); break;
    case 'live': live.toggle(); break;
    case 'save': saveModel(); break;
    case 'open': openModal(); break;
    case 'export-json': exportJson(); break;
    case 'export-svg': exportSvg(); break;
    case 'export-png': exportPng(); break;
    case 'send-translater': sendToTranslater(); break;
    case 'import-json': importJson(); break;
    case 'undo': undo(); break;
    case 'redo': redo(); break;
    case 'add-entity': addEntity({ focusName: true }); break;
    case 'add-rel': addRelationship(); break;
    case 'link-isa': {
      const ent = getEntity(d.id);
      if (!ent) break;
      if (state.linking === 'isa' && state.linkFrom && state.linkFrom.id === ent.id) { cancelLink(); ui.toast('已取消链接'); break; }
      startLink('isa', ent);
      break;
    }
    case 'new-isa-group': {
      const ent = getEntity(d.parentId || d.id);
      if (!ent) break;
      if (state.linking === 'isa-new' && state.linkFrom && state.linkFrom.id === ent.id) { cancelLink(); ui.toast('已取消链接'); break; }
      startLink('isa-new', ent);
      break;
    }
    case 'link-isa-child': {
      const isa = getIsa(d.isaId);
      const parent = isa?.parentId ? getEntity(isa.parentId) : undefined;
      if (!isa || !parent) break;
      const mode = 'isa-group:' + isa.id;
      if (state.linking === mode && state.linkFrom && state.linkFrom.id === parent.id) { cancelLink(); ui.toast('已取消链接'); break; }
      startLink(mode, parent);
      break;
    }
    case 'toggle-identifying': {
      const rel = getRel(d.relId || d.id);
      if (!rel) break;
      rel.identifying = !rel.identifying;
      commitChange();
      refresh();
      break;
    }
    case 'link-part': {
      const rel = getRel(d.relId);
      if (!rel) break;
      if (state.linking === 'part' && state.linkFrom && state.linkFrom.id === rel.id) { cancelLink(); ui.toast('已取消链接'); break; }
      startLink('part', rel);
      break;
    }
    case 'attr-close':
      state.selectedAttr = null;
      renderInspector();
      drawEdges();
      break;
    case 'sel-child':
      select(d.nk || 'entity', d.nid, d.childId);
      break;
    case 'sel-attr':
      select(d.nk, d.nid, d.attrId);
      break;
    case 'edit-card':
      showCardMenu(d.relId, d.pid, btn.getBoundingClientRect());
      break;
    case 'extract-multiple': {
      const owner=getEntity(d.ownerId),model=state.model
      if(!owner)break
      const t=WS.t,plan=extraction(model,owner,d.attrId,t)
      if(!plan)break
      if(plan.error!==undefined){ui.toast(plan.error,'warn');break}
      const signature=plan.signature
      void ui.confirm({title:t('Extract weak entity','Estrai entità debole','提取为弱实体'),message:plan.message,okLabel:t('Apply','Applica','应用')}).then(ok=>{
        if(!ok||!root.isConnected)return
        const current=state.model===model&&getEntity(d.ownerId)===owner?extraction(model,owner,d.attrId,t):null
        if(!current?.apply||current.signature!==signature){
          ui.toast(t('Model changed. Review again.','Modello modificato. Ricontrolla.','模型已变更，请重新预览。'),'warn')
          return
        }
        pushNow()
        const entity=current.apply(uid)
        state.selected={id:entity.id,ntype:'entity'}
        state.selectedAttr=null
        commitChange()
        refresh()
      })
      break
    }
    case 'flatten-composite': {
      const owner=d.owner==='entity'?getEntity(d.ownerId):getRel(d.ownerId),model=state.model
      if(!owner)break
      const t=WS.t,plan=flattenComposite(model,owner,d.attrId,t)
      if(!plan)break
      if('error' in plan&&plan.error!==undefined){ui.toast(plan.error,'warn');break}
      const signature=plan.signature
      void ui.confirm({title:t('Flatten composite attribute','Appiattisci attributo composto','展开复合属性'),message:plan.message,okLabel:t('Apply','Applica','应用')}).then(ok=>{
        if(!ok||!root.isConnected)return
        const latest=d.owner==='entity'?getEntity(d.ownerId):getRel(d.ownerId)
        const current=state.model===model&&latest===owner?flattenComposite(model,owner,d.attrId,t):null
        if(!current||!('apply' in current)||current.signature!==signature){
          ui.toast(t('Model changed. Review again.','Modello modificato. Ricontrolla.','模型已变更，请重新预览。'),'warn')
          return
        }
        pushNow()
        current.apply()
        state.selectedAttr=null
        commitChange()
        refresh()
        ui.toast(t('Composite attribute flattened','Attributo composto appiattito','已展开复合属性'),'ok')
      })
      break
    }
    case 'reify-relationship': {
      const rel=getRel(d.relId),model=state.model
      if(!rel)break
      const t=WS.t,plan=reifyRelationship(model,rel.id,t)
      if(!plan)break
      if('error' in plan&&plan.error!==undefined){ui.toast(plan.error,'warn');break}
      const signature=plan.signature
      void ui.confirm({title:t('Convert to associative entity','Trasforma in entità associativa','转换为关联实体'),message:plan.message,okLabel:t('Apply','Applica','应用')}).then(ok=>{
        if(!ok||!root.isConnected)return
        const current=state.model===model&&getRel(d.relId)===rel?reifyRelationship(model,rel.id,t):null
        if(!current||!('apply' in current)||current.signature!==signature){
          ui.toast(t('Model changed. Review again.','Modello modificato. Ricontrolla.','模型已变更，请重新预览。'),'warn')
          return
        }
        pushNow()
        const result=current.apply(uid)
        state.selected={id:result.entity.id,ntype:'entity'}
        state.selectedAttr=null
        commitChange()
        refresh()
        ui.toast(t('Converted to associative entity “'+result.entity.name+'”','Trasformata in entità associativa «'+result.entity.name+'»','已转换为关联实体「'+result.entity.name+'」'),'ok')
      })
      break
    }
    case 'preview-isa-strategy': {
      if(__EXAM__)break
      const isa=getIsa(d.isaId)
      if(!isa)break
      const raw=btn instanceof HTMLSelectElement||btn instanceof HTMLInputElement?btn.value:''
      const strat:IsaStrategy=raw==='single-table'||raw==='concrete-subtypes'?raw:'parent-child'
      services.previewIsaStrategy?.(isa.id,strat)
      renderInspector()
      break
    }
    case 'apply-isa-strategy': {
      if(__EXAM__)break
      const isa=getIsa(d.isaId),model=state.model
      if(!isa)break
      const t=WS.t
      const box=btn.closest('.nk-isa-strategy')
      const raw=box?.querySelector<HTMLSelectElement>('[data-act="preview-isa-strategy"]')?.value||services.isaDraftStrategy?.(isa.id)||isa.strategy||'parent-child'
      const strat:IsaStrategy=raw==='single-table'||raw==='concrete-subtypes'?raw:'parent-child'
      const analysis=services.analyzeIsaStrategy?.(model,isa,strat,t)
      const commitStrategy=()=>{
        if(state.model!==model||getIsa(d.isaId)!==isa)return
        pushNow()
        if(strat==='parent-child')delete isa.strategy
        else isa.strategy=strat
        services.clearIsaDraft?.(isa.id)
        commitChange()
        refresh()
        ui.toast(t('ISA translation strategy updated','Strategia di traduzione ISA aggiornata','已更新 ISA 映射策略'),'ok')
      }
      if(analysis&&!analysis.applicable){
        void ui.confirm({
          title:t('Apply unsafe ISA strategy?','Applicare una strategia ISA non consigliata?','仍要应用存在风险的 ISA 策略？'),
          message:analysis.warnings.join('\n'),
          okLabel:t('Apply anyway','Applica comunque','仍要应用'),
          danger:analysis.severity==='err'
        }).then(ok=>{if(ok&&root.isConnected)commitStrategy()})
        break
      }
      commitStrategy()
      break
    }
    case 'save-constraint':
    case 'del-constraint': {
      const t=WS.t
      const list=[...(state.model.constraints||[])]
      const index=list.findIndex(c=>c.id===d.constraintId)
      if(act==='del-constraint'){
        if(index<0)break
        pushNow()
        list.splice(index,1)
        state.model.constraints=list
        commitChange();refresh()
        ui.toast(t('Constraint removed','Vincolo rimosso','已移除语义约束'),'ok')
        break
      }
      const editor=btn.closest('[data-constraint-editor]')
      if(!editor)break
      const name=editor.querySelector<HTMLInputElement>('[data-constraint-name]')?.value.trim()||''
      const kindRaw=editor.querySelector<HTMLSelectElement>('[data-constraint-kind]')?.value||'exclusion'
      const kind=(['inclusion','exclusion','equality','xor','total','identifying'].includes(kindRaw)?kindRaw:'exclusion') as ConstraintKind
      const targets=Array.from(editor.querySelectorAll<HTMLInputElement>('[data-constraint-target]:checked'),el=>el.dataset.constraintTarget!)
      const note=editor.querySelector<HTMLInputElement>('[data-constraint-note]')?.value.trim()||''
      const logical=!!editor.querySelector<HTMLInputElement>('[data-constraint-logical]')?.checked
      const minTargets=['inclusion','exclusion','equality','xor'].includes(kind)?2:1
      if(!name||targets.length<minTargets){
        ui.toast(t(
          'Enter a name and select at least '+minTargets+' target element(s).',
          'Inserisci un nome e seleziona almeno '+minTargets+' elementi.',
          '请输入名称并至少选择 '+minTargets+' 个目标元素。'
        ),'warn')
        break
      }
      const next={id:d.constraintId||uid('con'),name,kind,targets,...(note?{note}:{}),logical}
      pushNow()
      if(index>=0)list[index]=next
      else list.push(next)
      state.model.constraints=list
      commitChange();refresh()
      ui.toast(t('Constraint saved','Vincolo salvato','已保存语义约束'),'ok')
      break
    }
    case 'clear-derivation':
    case 'derive-field': {
      const field=findAttrModel(d.attrId),panel=btn.closest('[data-derived]')
      if(!field||!panel)break
      if(act==='clear-derivation')delete field.derived
      else{
        const owner=getEntity(d.ownerId)||getRel(d.ownerId)
        if(!owner)break
        const expression=panel.querySelector<HTMLInputElement>('[data-formula]')?.value.trim()
        const sources=Array.from(panel.querySelectorAll<HTMLInputElement>('[data-source]:checked'),x=>x.dataset.source!)
        if(!expression||!sources.length||derivationError(owner.attributes,field,sources)){
          ui.toast(WS.t('Enter an expression and select sources without cycles.','Indica espressione e origini senza cicli.','请填写表达式并选择无循环依赖的来源。'),'warn')
          break
        }
        field.derived={expression,sources,stored:!!panel.querySelector<HTMLInputElement>('[data-stored]')?.checked}
      }
      commitChange();refresh()
      break
    }
    case 'set-bounds': {
      const panel=btn.closest('[data-bounds]')
      if(!panel)break
      const range=bounds(panel.querySelector<HTMLInputElement>('[data-low]')!.value,panel.querySelector<HTMLInputElement>('[data-high]')!.value)
      if(!range){
        ui.toast(WS.t('Use integers with 0 ≤ min ≤ max, or N for max.','Usa interi con 0 ≤ min ≤ max, o N come massimo.','请输入满足 0 ≤ 最小值 ≤ 最大值 的整数，上限也可填 N。'),'warn')
        break
      }
      if(d.attrId){
        if(!editFieldRange(services,d,range))break
      }else{
        const part=getRel(d.relId)?.participants.find(p=>p.id===d.pid)
        if(!part)break
        Object.assign(part,range)
      }
      panel.dispatchEvent(new Event('reset'))
      commitChange();refresh()
      break
    }
    case 'set-min':
    case 'set-max': {
      const rel = getRel(d.relId);
      const part = rel?.participants.find(x=>x.id===d.pid);
      if (!part) { hideEdgeMenu(true); break; }
      const field = act === 'set-min' ? 'min' : 'max';
      if (String(part[field]) === d.v) break;
      if(!bounds(field==='min'?d.v:String(part.min),field==='max'?d.v:part.max)){
        ui.toast('0 ≤ min ≤ max','warn')
        break
      }
      if (field === 'min') part.min = d.v === '1' ? 1 : 0;
      else part.max = d.v === 'N' ? 'N' : '1';
      commitChange();
      refresh();
      break;
    }
    case 'set-isa': {
      const isa = getIsa(d.id);
      if (!isa) break;
      const bits = String(d.v).split(',');
      isa.totality = bits[0] === 'p' ? 'p' : 't';
      isa.exclusivity = bits[1] === 'o' ? 'o' : 'e';
      commitChange();
      refresh({ keepInspector: state.selected?.ntype !== 'isa' || state.selected.id !== isa.id });
      hideEdgeMenu(true);
      break;
    }
    case 'unlink-isa': {
      const ent = getEntity(d.id);
      if (!ent) break;
      state.model.isas.forEach(function (i) { i.childIds = i.childIds.filter(function (c) { return c !== ent.id; }); });
      pruneEmptyIsas();
      commitChange(); refresh(); ui.toast(WS.t('Unlinked from ISA hierarchy','Rimossa dalla gerarchia ISA','已解除继承关系'));
      break;
    }
    case 'attr-card': {
      const v = btn instanceof HTMLSelectElement||btn instanceof HTMLInputElement?btn.value:'';
      const a=editFieldRange(services,d,v)
      if(!a)break
      commitChange(); refresh();
      ui.toast(a.nocard ? WS.t('Set to required (1,1)','Impostato obbligatorio (1,1)','已设为普通必填 (1,1)') : (a.multi ? WS.t('Set to multivalued (' + a.min + ',N)','Impostato multivalore (' + a.min + ',N)','已设为多值属性 (' + a.min + ',N)') : WS.t('Set to optional (0,1)','Impostato facoltativo (0,1)','已设为可选单值 (0,1)')));
      break;
    }
    case 'layout':
      pushNow();
      autoLayout('preview');
      break;
    case 'zoom-in': zoomAt(1.15); break;
    case 'zoom-out': zoomAt(1 / 1.15); break;
    case 'zoom-fit': fitView(); break;
    case 'locate':
      select(d.ntype, d.id, d.attrId);
      centerNode(d.ntype, d.id, d.attrId, d.participantId, btn.classList.contains('cgo')?'check':'');
      break;
    case 'del-node': delNode(d.ntype, d.id,btn); break;
    case 'add-attr': addAttribute(d.kind === 'rel' ? 'rel' : 'entity', d.id); break;
    case 'add-attr-sel': addAttributeFromSelection(); break;
    case 'add-fk': {
      const ent = getEntity(d.entityId);
      if (!ent) break;
      const pick = root.querySelector<HTMLSelectElement>('[data-act="fk-pick"][data-entity-id="' + CSS.escape(ent.id) + '"]');
      if (!pick || !pick.value) { ui.toast(WS.t('No available foreign key source (target entity needs a primary key)','Nessuna chiave esterna disponibile (l\'altra entità richiede una chiave primaria)','没有可用的外键来源（另一端实体需要主键）'), 'warn'); break; }
      const parts = pick.value.split('|');
      const refEntityId = parts[0], refAttrId = parts[1], relId = parts[2];
      const target = getEntity(refEntityId);
      const ref = target && findAttrById(target, refAttrId);
      if (!target || !ref) break;
      if (!Array.isArray(ent.fks)) ent.fks = [];
      if (ent.fks.some(function (f) { return f.refEntityId === refEntityId && f.refAttrId === refAttrId && f.relId === relId; })) {
        ui.toast(WS.t('This foreign key already exists','Questa chiave esterna esiste già','这个外键已经存在'), 'warn'); break;
      }
      ent.fks.push({
        id: uid('fk'),
        refEntityId: refEntityId,
        refAttrId: refAttrId,
        relId: relId,
        inPk: keyAttrList(ent).length === 0
      });
      commitChange(); refresh();
      ui.toast(WS.t('Added foreign key ','Aggiunta chiave esterna ','已添加外键 ') + ref.name + ' → ' + target.name, 'ok');
      break;
    }
    case 'save-candidate':
    case 'del-candidate': {
      const ent=getEntity(d.entityId), editor=btn.closest('[data-key-editor]')
      if(!ent||!editor)break
      const keys=[...(ent.candidateKeys||[])]
      const index=keys.findIndex(k=>k.id===d.keyId)
      if(d.keyId&&index<0)break
      if(act==='del-candidate'){
        if(index<0)break
        keys.splice(index,1)
      }else{
        const name=editor.querySelector<HTMLInputElement>('[data-key-name]')?.value.trim()||''
        const members=Array.from(editor.querySelectorAll<HTMLInputElement>('[data-member]:checked:not(:disabled)'),el=>el.dataset.member!)
        const key={name,members,id:d.keyId||uid('ak')}
        const rest=keys.filter(k=>k.id!==key.id)
        const error=inspectKeys({...ent,candidateKeys:[...rest,key]}).at(-1)?.error
        if(error){ui.toast(keyMessage(error,WS.t),'warn');break}
        keys[index<0?keys.length:index]=key
      }
      ent.candidateKeys=keys
      commitChange();refresh()
      break
    }
    case 'toggle-fk-pk': {
      const ent = getEntity(d.entityId);
      if (!ent) break;
      const fk = (ent.fks || []).find(function (f) { return f.id === d.fkId; });
      if (!fk) break;
      fk.inPk = !fkIsIdentifying(ent, fk);
      commitChange(); refresh({ keepInspector: true });
      break;
    }
    case 'del-fk': {
      const ent = getEntity(d.entityId);
      if (!ent) break;
      ent.fks = (ent.fks || []).filter(function (f) { return f.id !== d.fkId; });
      commitChange(); refresh();
      ui.toast(WS.t('Deleted foreign key','Chiave esterna eliminata','已删除外键'), 'ok');
      break;
    }
    case 'menu-rename': {
      hideNodeMenu();
      const ntype = d.ntype, nid = d.id;
      if (ntype === 'isa') {
        const isa = getIsa(nid);
        if (!isa) break;
        ui.prompt({ title: '重命名泛化', label: '名称', value: isa.name }).then(function (v) {
          if (!v || getIsa(nid)!==isa) return;
          isa.name = v;
          commitChange(); refresh();
        });
        break;
      }
      const sel = ntype === 'entity' ? '.er-entity[data-node="' + CSS.escape(nid) + '"] .er-entity-name' : '.er-rel[data-node="' + CSS.escape(nid) + '"] .er-rel-title';
      const span = nodesEl.querySelector<HTMLElement>(sel);
      const node = getNode(ntype, nid);
      if (!span || !node) break;
      span.textContent = node.name;
      inlineRename(span, node.name, function (v) {
        node.name = v;
      });
      break;
    }
    case 'menu-del': delNode(d.ntype, d.id,btn); hideNodeMenu(); break;
    case 'menu-link-isa': {
      const ent = getEntity(d.id);
      if (!ent) break;
      startLink('isa', ent);
      break;
    }
    case 'menu-link-part': {
      const rel = getRel(d.relId);
      if (!rel) break;
      startLink('part', rel);
      break;
    }
    case 'del-attr': delAttribute(d.owner, d.ownerId, d.attrId,undefined,btn); break;
    case 'add-child': addChild(d.owner, d.ownerId, d.attrId); break;
    case 'del-child': delChild(d.owner, d.ownerId, d.attrId, d.childId,btn); break;
    case 'add-part': addParticipant(d.relId); break;
    case 'del-part': hideEdgeMenu(true); delParticipant(d.relId, d.pid); break;
    case 'del-isa-child': delIsaChild(d.isaId, d.childId); break;
    case 'del-isa': removeIsa(d.id || d.isaId); break;
  }
}

function noer(act:string,el:HTMLElement,services:Doc){
  const {ui, state, canvasEl, history, addChild, addCollection, addField, autoLayout, centerCol, deleteCollection, deleteField, emptyModel, exportJSON, fitView, importJSON, open, redo, refresh, save, setRefMode, undo, zoomAt}=services
  if(!__EXAM__){
    const {issues, normalize, sampleModel, updateToolbar}=services
    switch(act){
      case 'sample': {
        const load = function () {
          state.model = normalize(sampleModel());
          state.sel = null;
          history.reset();
          refresh();
          fitView();
          ui.toast('已载入示例模型', 'ok');
        };
        if (!state.model.collections.length) { load(); break; }
        const check=guardEdit('sample',()=>state.model,ui,canvasEl)
        ui.confirm({ title: '载入示例模型', message: '将载入「电商文档模型」示例，当前内容会被替换。', okLabel: '载入' }).then(function (ok) {
          if(ok)check(load)
        });
        break;
      }
      case 'locate-check': {
        const list = issues;
        const item = list[+(el.dataset.idx||'')];
        if (!item || !item.target) break;
        state.sel = { cid: item.target.cid, fid: item.target.fid || null, chid: item.target.chid || null };
        state.tab = 'insp';
        updateToolbar();
        refresh();
        centerCol(item.target.cid);
        break;
      }
    }
  }
  switch(act){
    case 'new':
      const verifyReset=guardEdit('reset',()=>state.model,ui,canvasEl)
      ui.confirm({ title: '新建文档模型', message: '当前模型未保存的修改会丢失，确定新建？', okLabel: '新建' }).then(function (ok) {
        if(!ok||!verifyReset())return
        state.model = emptyModel();
        state.sel = null;
        history.reset();
        refresh();
      });
      break;
    case 'save': save(); break;
    case 'open': open(); break;
    case 'export-json': exportJSON(); break;
    case 'import-json': importJSON(); break;
    case 'undo': undo(); break;
    case 'redo': redo(); break;
    case 'add-col': addCollection(); break;
    case 'add-field': addField((el.dataset.col||'')); break;
    case 'add-child': addChild((el.dataset.col||''), (el.dataset.fid||'')); break;
    case 'del-field':
    case 'del-child': {
      const check=guardEdit('delete',()=>state.model,ui,canvasEl)
      return removeItem(el,()=>{
        if(check())deleteField(el.dataset.col||'',el.dataset.fid||'',act==='del-child'?el.dataset.chid||'':'')
      })
    }
    case 'del-col': deleteCollection((el.dataset.id||'')); break;
    case 'ref-mode': setRefMode(!state.refMode); break;
    case 'layout': autoLayout(); break;
    case 'locate': centerCol((el.dataset.id||'')); break;
    case 'zoom-in': zoomAt(canvasEl.clientWidth / 2, canvasEl.clientHeight / 2, 1.2); break;
    case 'zoom-out': zoomAt(canvasEl.clientWidth / 2, canvasEl.clientHeight / 2, 1 / 1.2); break;
    case 'zoom-fit': fitView(); break;
  }
}

function ra(act:string,el:HTMLElement,services:Algebra){
  const {ui, state, canvasEl, history, addOp, applyView, deleteNode, emptyModel, everyNode, exportJSON, fitView, importJSON, open, pushNow, redo, refresh, save, scrollSelectedIntoView, undo, zoomAt}=services
  if(!__EXAM__){
    const {issues, copyExpr, exportExpr, renderExpr, sampleModel, setTab}=services
    switch(act){
      case 'sample': {
        if(!sampleModel)break;state.model = sampleModel(); state.sel = null; history.reset(); refresh(); fitView();
        ui.toast('已载入示例：选课系统查询', 'ok');
        return;
      }
      case 'locate-check': {
        const list = issues;
        const idx = parseInt((el.dataset.idx||''), 10);
        const c = list[idx];
        if (c && c.target) {
          state.sel = c.target; state.tab = 'insp'; refresh(); scrollSelectedIntoView();
        }
        return;
      }
      case 'gen': setTab('expr'); renderExpr(); ui.toast('已生成关系代数表达式', 'ok'); return;
      case 'copy-expr': return copyExpr(el);
      case 'export-expr': return exportExpr();
    }
  }
  switch(act){
    case 'new': {
      const verifyReset=guardEdit('reset',()=>state.model,ui,canvasEl)
      ui.confirm({ title: '新建表达式', message: '当前表达式将被清空（未保存的内容会丢失），继续？', okLabel: '新建', danger: true }).then(function (ok) {
        if(!ok||!verifyReset())return
        state.model = emptyModel(); state.sel = null; history.reset(); refresh();
        state.view = { x: 60, y: 30, s: 1 }; applyView();
      });
      return;
    }
    case 'save': return save();
    case 'open': return open();
    case 'undo': return undo();
    case 'redo': return redo();
    case 'layout':
      everyNode(state.model.root, function (n) { n.ox = 0; n.oy = 0; });
      pushNow();
      refresh();
      fitView();
      ui.toast('已重新排布', 'ok');
      return;
    case 'add-op': return addOp((el.dataset.kind||''));
    case 'delete-node': {
      const check=guardEdit('delete',()=>state.model.root,ui,canvasEl)
      return removeItem(el,()=>{if(check())deleteNode(el.dataset.id||'')})
    }
    case 'locate': {
      state.sel = (el.dataset.id||'');
      state.tab = 'insp';
      refresh();
      scrollSelectedIntoView();
      return;
    }
    case 'zoom-in': zoomAt(canvasEl.clientWidth / 2, canvasEl.clientHeight / 2, 1.18); return;
    case 'zoom-out': zoomAt(canvasEl.clientWidth / 2, canvasEl.clientHeight / 2, 1 / 1.18); return;
    case 'zoom-fit': return fitView();
    case 'export-json': return exportJSON();
    case 'import-json': return importJSON();
  }
}
type TableState={model?:{name:string},tables:unknown[],outMode:string,checked:boolean,issues:{lv:string}[]}
type Translator={
  state:TableState,ui:UI,io:IO,active:boolean,tablesEl:HTMLElement,
  t:(en:string,it:string,zh:string)=>string,safeFileBase:(v:string)=>string,clear:Action,
  renderTables:Action,renderOut:(animate?:boolean)=>void,openSaved:Action,importJson:Action,
  textOf:(tables:unknown[],name:string)=>string,markdownOf:(tables:unknown[],name:string)=>string,
  addTable:Action,isSqlUnlocked:()=>boolean,translateAll:Action,renderDone:Action,
  validate:()=>TableState['issues'],sampleModel:()=>unknown,loadModel:(model:unknown)=>void,
  ddlOf:(tables:unknown[],name:string)=>string
}
function translater(target:Element,c:Translator){
  const {state,ui,io,t}=c
  const act=target.closest<HTMLElement>('[data-tr]')?.dataset.tr
  const name=state.model?.name||''
  const empty=()=>ui.toast(t('Nothing to export yet','Nessun dato da esportare','暂无可导出的内容'),'warn')
  const download=(text:string,ext:string,mime:string)=>{
    if(!text)return empty()
    io.download(c.safeFileBase(name)+'schema.'+ext,text+'\n',mime,true)
  }
  if(!__EXAM__){
    const tab=target.closest<HTMLElement>('[data-tr-out]')
    if(tab){
      const mode=tab.dataset.trOut==='sql'?'sql':'schema'
      if(mode==='sql'&&!c.isSqlUnlocked())return
      if(mode!==state.outMode){
        state.outMode=mode;c.renderOut(true)
      }
      return
    }
    switch(act){
      case 'sample':
        c.loadModel(c.sampleModel())
        if(!c.active)ui.toast('Sample ER model loaded','ok')
        return
      case 'translate':if(c.isSqlUnlocked())c.translateAll();return
      case 'done':{
        state.issues=c.validate()
        state.checked=true
        c.renderTables();c.renderDone()
        const n=state.issues.filter(x=>x.lv==='err').length
        ui.toast(n?'There are '+n+' errors to fix':'Check passed',n?'warn':'ok')
        return
      }
      case 'download-sql':{
        if(!c.isSqlUnlocked())return
        const sql=c.ddlOf(state.tables,name)
        if(!sql)return empty()
        download(sql,'sql','application/sql')
        return
      }
    }
  }
  switch(act){
    case 'new':
      if(c.active){
        const check=guardEdit('reset',()=>state.tables,ui,c.tablesEl)
        ui.confirm({title:t('Clear shared tables?','Eliminare le tabelle condivise?','清空共享表结构？'),
          message:t('This clears tables for everyone in the room.','Questo svuota le tabelle per tutti nella stanza.','将清空房间内所有成员的表结构。'),
          okLabel:t('Clear','Svuota','清空'),danger:true}).then(ok=>{
          if(ok&&check()){state.tables=[];c.clear();c.renderTables();c.renderOut();ui.toast('New empty schema','ok')}
        })
        return
      }
      state.tables=[];c.clear();c.renderTables();c.renderOut();ui.toast('New empty schema','ok')
      return
    case 'add-table':
      c.addTable('');c.renderTables();c.renderOut()
      requestAnimationFrame(()=>{const a=c.tablesEl.querySelectorAll<HTMLElement>('[data-table-name]');a[a.length-1]?.focus()})
      return
    case 'open':return c.openSaved()
    case 'import':return c.importJson()
    case 'copy':{
      const sql=!__EXAM__&&state.outMode==='sql'&&c.isSqlUnlocked()
      const text=sql?c.ddlOf(state.tables,name):c.textOf(state.tables,name)
      if(!text)return empty()
      const button=target.closest('button')
      io.copy(text).then(ok=>{
        if(ok)button?.dispatchEvent(new Event('nk:copied',{bubbles:true}))
        ui.toast(ok?(sql?'SQL DDL copied':'Schema copied'):'Copy failed',ok?'ok':'err')
      })
      return
    }
    case 'download':return download(c.textOf(state.tables,name),'txt','text/plain')
    case 'download-md':{
      const text=c.markdownOf(state.tables,name)
      if(!text)return empty()
      download(text,'md','text/markdown')
    }
  }
}
const nkCommands={er,noer,ra,translater}
export {nkCommands,chipAction}
type Chip={id:string,name:string,pk:boolean,fk:boolean,_fkGroup:string,_fk?:{group?:string,tableId?:string,columnId?:string,table?:string,column?:string},_ord?:number}
type ChipTable={
  id:string,name?:string,attrs:Chip[],
  _indexes?:{name?:string,columns:string[],include?:string[],directions?:string[]}[],
  _uniqueGroups?:string[][],
  foreignKeys?:{columns?:string[],columnIds?:string[],refTable?:string,refTableId?:string,refColumns?:string[],refColumnIds?:string[]}[],
  dependencies?:{left:string[],right:string[]}[]
}
async function chipAction(act:string,entry:{a:Chip,t:ChipTable}|null,c:{
  tableById:(id:string)=>ChipTable|null,hideMenu:()=>void,ui:UI,orderAttrs:(t:ChipTable)=>void,
  state:{checked:boolean,tables?:ChipTable[]},renderTables:()=>void,renderOut:()=>void,clear:()=>void
}){
  if(!entry||!act)return
  const {a,t}=entry
  const current=()=>c.tableById(t.id)?.attrs.find(field=>field.id===a.id)
  if(act!=='del')c.hideMenu()
  let field=current()
  if(!field)return
  if(act==='pk'||act==='fk'){
    field[act]=!field[act]
    if(field[act])field._ord=Date.now()
    if(act==='fk'&&!field.fk){delete field._fk;field._fkGroup=''}
  }else if(act==='fk-group'){
    if(field._fkGroup)field._fkGroup=''
    else{
      const check=guardEdit('edit-group',()=>c.tableById(t.id),c.ui)
      const group=await c.ui.prompt({title:'Composite FK group',label:'Group name (same label groups FK attributes together)',value:'FK1'})
      field=current()
      if(!group?.trim()||!check()||!field?.fk)return
      field._fkGroup=group.trim()
    }
    if(field._fk)field._fk.group=field._fkGroup
  }else if(act==='del'){
    const check=guardEdit('delete',()=>c.state.tables??c.tableById(t.id),c.ui)
    const prompt=confirmRemoval(WS.t,WS.t('Delete attribute','Elimina attributo','删除属性')+' “'+field.name+'”?')
    c.hideMenu()
    if(!await prompt||!check()||current()!==field)return
    const owner=c.tableById(t.id)!
    const removedName=field.name
    owner.attrs=owner.attrs.filter(x=>x.id!==a.id)
    if(Array.isArray(owner._indexes)){
      owner._indexes=owner._indexes
        .filter(ix=>!Array.isArray(ix?.columns)||!ix.columns.includes(removedName))
        .map(ix=>Array.isArray(ix?.include)?{...ix,include:ix.include.filter(col=>col!==removedName)}:ix)
    }
    if(Array.isArray(owner._uniqueGroups)){
      owner._uniqueGroups=owner._uniqueGroups.filter(g=>!Array.isArray(g)||!g.includes(removedName))
    }
    if(Array.isArray(owner.foreignKeys)){
      owner.foreignKeys=owner.foreignKeys.filter(fk=>
        !fk?.columnIds?.includes(a.id)&&!fk?.columns?.includes(removedName)
      )
    }
    if(Array.isArray(owner.dependencies)){
      owner.dependencies=owner.dependencies.filter(fd=>
        !fd?.left?.includes(removedName)&&!fd?.right?.includes(removedName)
      )
    }
    for(const other of c.state.tables||[]){
      for(const col of other.attrs||[]){
        const ref=col._fk
        if(!ref)continue
        const hitTable=ref.tableId?ref.tableId===owner.id:(!!owner.name&&ref.table===owner.name)
        const hitCol=ref.columnId?ref.columnId===a.id:ref.column===removedName
        if(hitTable&&hitCol){col.fk=false;delete col._fk;col._fkGroup=''}
      }
      if(Array.isArray(other.foreignKeys)){
        other.foreignKeys=other.foreignKeys.filter(fk=>{
          const hitTable=fk.refTableId?fk.refTableId===owner.id:(!!owner.name&&fk.refTable===owner.name)
          if(!hitTable)return true
          return !fk.refColumnIds?.includes(a.id)&&!fk.refColumns?.includes(removedName)
        })
      }
    }
  }else return
  const owner=c.tableById(t.id)
  if(!owner)return
  c.orderAttrs(owner);c.state.checked=false;c.renderTables();c.renderOut();c.clear()
}
