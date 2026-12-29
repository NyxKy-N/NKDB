import {wheelStep} from './motion-geometry'
import {saveNamedModel,removeNamedModel} from './model-library'
import {documentInput} from '../packages/core/model-input'
import {guardEdit} from './edit-approval'
import {reactElement,mount as mountRoot,nativeRef,type UIElement,Fragment,useSyncExternalStore,createStore,useState} from './react-ui'
import {validationDialog} from './noer-validation-dialog'
import {conversionPreview} from '../packages/core/conversion-preview'
import {planCollections} from '../packages/core/collection-command'
import {paradigmEditor} from './paradigm-editor'
import type {Access} from './access-design'
import {Workload} from './noer-workload'
import {fields,parentField} from './field-tree'
import {groupReferences,laneOffset} from './noer-references'
import {
  collectionSchemaWithNotes,collectDotPaths,convertRefToEmbed,convertRefToExtendedEmbed,
  diagnoseCollection,erToNoerDraft,estimateBsonSize,extractEmbedToCollection,
  inferDocuments,safePattern,
  type Collection as SchemaCollection,type ErInputModel,type ErToNoerOptions,
  type Field as SchemaField,type NoerIndex,type NoerIndexKind,type NoerIndexOrder,
  type NoerModel as SchemaNoerModel,type NoerShardKey,type NoerSource,type NoerVariant
} from './noer-schema'
import {exportMongoshScript,exportNoerSvg} from './noer-export'
import {CODEGEN_TARGETS,exportCode,type CodegenTarget} from './codegen-export'
import {confirmRemoval} from './removal'
import {linkInk} from './link-ink'
import {beforeDocuments,traceReference} from './tool-feedback'
import {savedModels} from './saved-models'
import {cardView,savedCamera} from './card-view'
import {editorLifetime} from './editor-lifetime'
import {bindPinch} from './card-pinch'
import {bindCards} from './card-pointer'
import {referenceLabels,validation} from './editor-feedback'
import {openAnnotationsDialog,openViewsDialog,normalizeAnnotations,normalizeSavedViews,type ToolAnnotation,type ToolViewBookmark} from './tool-annotations'
import {cardEdges,type CardPath} from './card-edges'
import {editorPending,editorHistory} from './editor-pending'
export {}
declare const __EXAM__:boolean
type XY={x:number,y:number}
type View=XY&{s:number}
type Field=Omit<SchemaField,'id'|'children'>&{id:string,children?:Field[]}
type Collection=XY&{
  id:string
  name:string
  fields:Field[]
  sources?:NoerSource[]
  indexes?:NoerIndex[]
  shardKey?:NoerShardKey
  additionalProperties?:boolean
  validationLevel?:'strict'|'moderate'
  validationAction?:'error'|'warn'
  discriminator?:string
  workload?:Access
  variants?:NoerVariant[]
}
type Model={version?:number,name:string,collections:Collection[],annotations?:ToolAnnotation[],savedViews?:ToolViewBookmark[]}
type Sel={cid:string,fid:string|null,chid:string|null}
type State={model:Model,view:View,sel:Sel|null,tab:string,refMode:boolean,refFrom:string|null}
type Draft=Pick<State,'model'|'view'>
type Ref={cid:string,fid:string,chid?:string,target?:string,name:string}
type Target={cid:string,fid?:string,chid?:string}
type Issue={level:'err'|'warn'|'info',msg:string,target?:Target}
type Refresh={languageOnly?:boolean,keepView?:boolean,keepInspector?:boolean}
type History={resume?(key:string,normalize?:(model:unknown)=>unknown):void,canUndo():boolean,canRedo():boolean,undo():boolean,redo():boolean,push():void,reset():void}
type UID=(kind:string)=>string
type Unique=(base:string,taken:string[])=>string
type Translate=(en:string,it:string,zh:string)=>string
type Layer={view:()=>void,destroy:()=>void}
declare const WS:{id:string,check:(input:unknown)=>void,t:Translate,beginModel:(kind:string,m:Model)=>void}
declare const DDB:{
  registerTool:(kind:string,ctrl:{title:string,mount:(root:HTMLElement)=>()=>void})=>void
  util:{uid:UID,uniqueName:Unique,clamp:(n:number,a:number,b:number)=>number,esc:(value:string)=>string,ident:(s:string)=>string,lowerFirst:(s:string)=>string,fmtAgo:(time:number)=>string,closest:(target:EventTarget|null,selector:string)=>HTMLElement|null,inField:(e:KeyboardEvent)=>boolean}
  createHistory:(options:{get:()=>Model,set:(m:Model)=>void,limit:number})=>History
  ui:{toast:(s:string,status?:string)=>void,confirm:(p:{title:string,message:string,okLabel:string,danger:boolean})=>Promise<boolean>,
    prompt:(p:{title:string,label:string,value:string,hint?:string})=>Promise<string|null>,
    switchPanel?:(panels:HTMLElement[],target:HTMLElement)=>void,
    modal:(p:{title:string,content?:import('react').ReactNode,body?:string,wide?:boolean,actions?:object[],onMount:(modal:HTMLElement,close:()=>void)=>void})=>void}
  draft:{load:(k:string)=>Draft|null,save:(k:string,d:Draft)=>void}
  store:{save:(k:string,n:string,m:Model)=>boolean,list:(k:string)=>{name:string,savedAt:number}[],load:(k:string,n:string)=>{model:Model,name:string}|null,remove:(k:string,n:string)=>void}
  io:{
    pickFile:(accept:string,maxBytes?:number)=>Promise<{name:string,text:string}|null>
    download:(filename:string,text:BlobPart,mime?:string,feedback?:boolean)=>Promise<boolean|undefined>
    copy:(text:string)=>Promise<boolean>
  }
  room:{lease(id:string):boolean,active:boolean,guest:boolean,history:(k:string)=>History|null,change:(k:string)=>void,initial?:(k:string)=>unknown,currentER?:()=>ErInputModel|null,attach:(k:string,o:{root:HTMLElement,cancelDrag:(id:string)=>void,view:()=>View,follow:(v:View)=>void,read:()=>Model,snapshot:()=>Draft,write:(m:Model)=>void,restore:(d:Draft)=>void,busy:()=>boolean})=>void}
}
type LayoutRefs={
  act_redo:HTMLButtonElement
  act_ref_mode:HTMLButtonElement
  act_undo:HTMLButtonElement
  noerCanvas:HTMLElement
  noerCheckCnt:HTMLElement
  noerCount:HTMLElement
  noerEdges:SVGElement
  noerHint:HTMLElement
  noerNodes:HTMLElement
  noerOutline:HTMLElement
  noerOverlay:HTMLElement
  noerTabChecks:HTMLElement
  noerTabInsp:HTMLElement
  noerTabs:HTMLElement
  noerWorld:HTMLElement
  noerZoom:HTMLElement
  tab_checks:HTMLButtonElement
  tab_insp:HTMLButtonElement
}
type ScreenServices={
  nkModels:{noer:(input:unknown,empty:()=>Model,uid:UID)=>Model}
  nkFields:{
   collection:(name:string,x:number,y:number,uid:UID)=>Collection
   field:(name:string,type:string,child:boolean,uid:UID)=>Field
   addField:(arr:Field[],make:(name:string,type:string)=>Field,unique:Unique,child:boolean,field?:Field)=>Field
   removeCollection:(m:Model,id:string)=>void
   deleteField:(s:State,cid:string,fid:string,chid:string|null)=>boolean|undefined
  }
  nkSize:{card:(el:HTMLElement)=>{w:number,h:number}}
  nkEdges:typeof import('./edges').mountEdges
  nkMap:(canvas:HTMLElement,world:HTMLElement,state:State,apply:()=>void,fit:()=>void,k:string)=>ReturnType<typeof import('./minimap').minimap>
  nkNodes:{collections:(host:HTMLElement,items:Collection[],sel:Sel|null,nested:(f:Field)=>boolean,ref:(cid:string,fid:string,chid?:string)=>Collection|null|undefined,t:Translate)=>Map<string,HTMLElement>}
  nkExport:{json:(io:typeof DDB.io,name:string,m:unknown)=>void}
  nkTools:{collections:(host:HTMLElement,items:Collection[],id:string|undefined,t:Translate)=>void}
  nkCardCanvas:(canvas:HTMLElement,nodes:HTMLElement,view:()=>View)=>Layer|undefined
  bindEditorKeys:typeof import('./keymap').bindEditorKeys
  language:(update:()=>void,signal:AbortSignal)=>void
  transfer:import('./editor-layout').ToolTransfer
  nkInspector:{noer:(el:HTMLElement,items:Collection[],sel:Sel|null,mode:boolean,types:{id:string,label:string}[],choices:string[],nested:(f:Field)=>boolean,refs:Ref[],t:Translate,extra?:{badge:UIElement,actions:Map<string,UIElement>,panels:UIElement[]})=>void}
  nkCommands:{noer:(act:string,el:HTMLElement,context:object)=>void}
}
import {editorLayout,editorServices,setEditorTab} from './editor-layout'


(function () {
  'use strict';
  const util = DDB.util;

  const extraTypes=['integer','long','double','decimal128','timestamp','uuid','binary','null']
  function fieldTypes(){
    return [
      ...extraTypes.map(id=>({id,label:id})),
      { id: 'string', label: 'string' },
      { id: 'number', label: 'number' },
      { id: 'boolean', label: 'boolean' },
      { id: 'date', label: 'date' },
      { id: 'objectId', label: 'objectId' },
      { id: 'object', label: WS.t('object (nested)','object (annidato)','object（嵌套文档）') },
      { id: 'array', label: WS.t('array (list)','array (lista)','array（数组）') },
      { id: 'ref', label: WS.t('ref (reference)','ref (riferimento)','ref（引用集合）') },
      { id: 'mixed', label: WS.t('mixed (any)','mixed (qualsiasi)','mixed（任意）') }
    ];
  }
  const ITEM_TYPES = ['string','ref',...extraTypes, 'number', 'boolean', 'date', 'objectId', 'object', 'mixed'];

  /* ---------------- 模型 ---------------- */
  function emptyModel():Model {
    return { version: 1, name: 'Untitled document model', collections: [] };
  }
  function hasChildren(f:Field) { return f.type==='object'||f.type==='array'&&f.itemType==='object'; }

  /* ---------------- 挂载 ---------------- */
  function mount(root:HTMLElement) {
    const {nkModels,nkFields,nkSize,nkEdges,nkMap,
      transfer,nkInspector,nkCommands,language:watchLanguage,
      nkNodes,nkExport,nkTools,nkCardCanvas,bindEditorKeys}=editorServices<ScreenServices>(root,'noer')
    function newCollection(name:string,x:number,y:number) {return nkFields.collection(name,x,y,util.uid)}
    function newField(name:string,type:string) {return nkFields.field(name,type,false,util.uid)}
    function newChild(name:string,type:string) {return nkFields.field(name,type,true,util.uid)}

    const sampleModel=__EXAM__?undefined:function sampleModel() {
      const users = newCollection('users', 60, 60);
      users.fields = [
        { id: util.uid('fld'), name: '_id', type: 'objectId', required: true, unique: true, key: true },
        { id: util.uid('fld'), name: 'email', type: 'string', required: true, unique: true, key: false },
        { id: util.uid('fld'), name: 'displayName', type: 'string', required: true, unique: false, key: false },
        { id: util.uid('fld'), name: 'createdAt', type: 'date', required: true, unique: false, key: false },
        { id: util.uid('fld'), name: 'profile', type: 'object', required: false, unique: false, key: false, children: [
          { id: util.uid('chd'), name: 'avatarUrl', type: 'string', required: false },
          { id: util.uid('chd'), name: 'bio', type: 'string', required: false }
        ] },
        { id: util.uid('fld'), name: 'tags', type: 'array', required: false, unique: false, key: false, itemType: 'string' }
      ];
      const products = newCollection('products', 640, 60);
      products.fields = [
        { id: util.uid('fld'), name: '_id', type: 'objectId', required: true, unique: true, key: true },
        { id: util.uid('fld'), name: 'sku', type: 'string', required: true, unique: true, key: false },
        { id: util.uid('fld'), name: 'title', type: 'string', required: true, unique: false, key: false },
        { id: util.uid('fld'), name: 'price', type: 'number', required: true, unique: false, key: false },
        { id: util.uid('fld'), name: 'stock', type: 'number', required: false, unique: false, key: false },
        { id: util.uid('fld'), name: 'categories', type: 'array', required: false, unique: false, key: false, itemType: 'string' }
      ];
      const orders = newCollection('orders', 60, 420);
      orders.fields = [
        { id: util.uid('fld'), name: '_id', type: 'objectId', required: true, unique: true, key: true },
        { id: util.uid('fld'), name: 'user', type: 'ref', required: true, unique: false, key: false, ref: users.id },
        { id: util.uid('fld'), name: 'items', type: 'array', required: true, unique: false, key: false, itemType: 'object', children: [
          { id: util.uid('chd'), name: 'product', type: 'ref', required: true, ref: products.id },
          { id: util.uid('chd'), name: 'qty', type: 'number', required: true }
        ] },
        { id: util.uid('fld'), name: 'total', type: 'number', required: true, unique: false, key: false },
        { id: util.uid('fld'), name: 'status', type: 'string', required: true, unique: false, key: false },
        { id: util.uid('fld'), name: 'placedAt', type: 'date', required: true, unique: false, key: false }
      ];
      const reviews = newCollection('reviews', 640, 420);
      reviews.fields = [
        { id: util.uid('fld'), name: '_id', type: 'objectId', required: true, unique: true, key: true },
        { id: util.uid('fld'), name: 'order', type: 'ref', required: true, unique: false, key: false, ref: orders.id },
        { id: util.uid('fld'), name: 'rating', type: 'number', required: true, unique: false, key: false },
        { id: util.uid('fld'), name: 'comment', type: 'string', required: false, unique: false, key: false },
        { id: util.uid('fld'), name: 'createdAt', type: 'date', required: true, unique: false, key: false }
      ];
      return { version: 1, name: '电商文档模型（示例）', collections: [users, products, orders, reviews] };
    }

    function normalize(model:unknown) {return nkModels.noer(model,emptyModel,util.uid)}

    const events=new AbortController()
    function listen<K extends keyof HTMLElementEventMap>(name:K,handler:(event:HTMLElementEventMap[K])=>void){
      root.addEventListener(name,handler,{signal:events.signal})
    }
    const state:State = {
      model: emptyModel(),
      view: { x: 40, y: 30, s: 1 },
      sel: null,          // {cid, fid|null, chid|null}
      refMode: false,
      refFrom: null,
      tab: 'insp',
    };
    let initialFit:number|undefined
    let dirty = false;
    let geo:Record<string,XY&{w:number,h:number}>=Object.create(null);

    const layoutEvents:import('./editor-layout').LayoutActions={}
    const viewRefs=editorLayout<LayoutRefs>(root,'noer',!__EXAM__,layoutEvents);
    watchLanguage(()=>{
      const uniqHint=root.querySelector<HTMLElement>('[data-noer-uniq-hint]')
      if(uniqHint)uniqHint.textContent=WS.t('unique marks fields needing a unique index','unique indica i campi che richiedono un indice univoco','unique 标记需要单独建唯一索引的字段')
      refresh({languageOnly:true,keepView:true})
    },events.signal)

    const tabs=[viewRefs.tab_insp,viewRefs.tab_checks].filter(Boolean)
    const canvasEl = viewRefs.noerCanvas;
    const worldEl = viewRefs.noerWorld;
    const nodesEl = viewRefs.noerNodes;
    const edgesEl = viewRefs.noerEdges;
    const overlayEl = viewRefs.noerOverlay;
    const hintEl = viewRefs.noerHint;

    /* ---------------- 历史 ---------------- */
    const history = DDB.createHistory({
      get: function () { return state.model; },
      set: function (m) { state.model = normalize(m); },
      limit: 80
    });
    history.reset();

    /* 草稿：刷新后保留当前编辑内容 */
    const drafts=editorPending(()=>DDB.room.guest,()=>{
      return DDB.draft.save('noer',{model:state.model,view:state.view})
    },()=>state.view)
    function saveDraft(){
      DDB.room.change('noer')
      if(DDB.room.active)updateToolbar()
      drafts.schedule()
    }
    let restoredCamera=false
    function loadDraft() {
      const d = DDB.draft.load('noer');
      if (!d || !d.model || !Array.isArray(d.model.collections)) return false;
      state.model = normalize(d.model);
      const saved=savedCamera(d.view,2.4)
      if(saved){state.view=saved;restoredCamera=true}

      return state.model.collections.length > 0;
    }

    const steps=editorHistory(()=>{
      dirty=false
      history.push()
      updateToolbar()
    })
    function pushNow(){
      if(!dirty)return
      steps.commit()
      saveDraft()
    }
    function schedulePush(){dirty=true;steps.schedule()}
    function undo() { const shared=DDB.room.history('noer');if(shared){shared.undo();updateToolbar();return;}
      pushNow();
      if (history.undo()) { normalizeSel(); refresh(); }
      else ui.toast(WS.t('Nothing to undo','Nulla da annullare','没有可撤销的操作'));
    }
    function redo() { const shared=DDB.room.history('noer');if(shared){shared.redo();updateToolbar();return;}
      steps.finish();
      if (history.redo()) { normalizeSel(); refresh(); }
      else ui.toast(WS.t('Nothing to redo','Nulla da ripetere','没有可重做的操作'));
    }
    const ui = DDB.ui;

    /* ---------------- 查找 ---------------- */
    function getCol(id:string|undefined) { return state.model.collections.find(function (c) { return c.id === id; }); }
    function findField(cid:string,fid:string) {
      const c = getCol(cid);
      if (!c) return null;
      return c.fields.find(function (f) { return f.id === fid; }) || null;
    }
    function getRefTarget(cid:string,fid:string,chid?:string) {
      const f = findField(cid, fid);
      if (!f) return null;
      if (chid) {
        const ch = fields(f.children || []).find(function (x) { return x.id === chid; });
        return ch && ch.ref ? getCol(ch.ref) : null;
      }
      return f.ref ? getCol(f.ref) : null;
    }
    function normalizeSel() {
      if (!state.sel) return;
      const c = getCol(state.sel.cid);
      if (!c) { state.sel = null; return; }
      if (state.sel.fid) {
        const f = findField(state.sel.cid, state.sel.fid);
        if (!f) { state.sel.fid = null; state.sel.chid = null; return; }
        if (state.sel.chid && !fields(f.children || []).some(function (x) { return x.id === state.sel?.chid; })) state.sel.chid = null;
      }
    }
    function allRefs() {
      const out:Ref[] = [];
      for(const c of state.model.collections)for(const f of c.fields){
        const visit=(field:Field,name:string,depth:number)=>{
          const path=name+(field.type==='array'?'[]':'')
          if(field.type==='ref'||field.type==='array'&&field.itemType==='ref'){
            out.push({cid:c.id,fid:f.id,chid:depth?field.id:undefined,name:path,target:field.ref})
          }
          if(depth<32&&hasChildren(field))for(const child of field.children||[])visit(child,path+'.'+child.name,depth+1)
        }
        visit(f,f.name,0)
      }
      return out;
    }

    /* ---------------- 视图 ---------------- */
    let camera:ReturnType<typeof cardView>|undefined
    function zoomAt(x:number,y:number,factor:number){camera!.zoomAt(x,y,factor)}
    const cards = nkCardCanvas?.(canvasEl,nodesEl,()=>camera?.visible()??state.view);
    const raster = nkEdges?.(canvasEl,edgesEl,()=>camera?.visible()??state.view);
    const updateMap = nkMap(canvasEl,worldEl,state,applyView,fitView,'noer');
    const paintConnections=cardEdges(edgesEl,raster,updateMap)
    camera=cardView(worldEl,viewRefs.noerZoom,()=>state.view,2.4,()=>{
      raster?.view()
      cards?.view()
      updateMap()
    },events.signal,()=>nodesEl.childElementCount>100)
    function applyView(){camera!.applyView()}
    function fitView(recoverLegacy=false) {
      const cw = canvasEl.clientWidth, ch = canvasEl.clientHeight;
      if (!cw || !ch) return;
      const cs = state.model.collections;
      if (!cs.length) { state.view = { x: 40, y: 30, s: 1 }; camera!.applyView(255); return; }
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      cs.forEach(function (c) {
        const g = geo[c.id];
        const w = g ? g.w : 250, h = g ? g.h : 120;
        minX = Math.min(minX, c.x); minY = Math.min(minY, c.y);
        maxX = Math.max(maxX, c.x + w); maxY = Math.max(maxY, c.y + h);
      });
      const pad = 50;
      // 4.5 could fit a hidden 0 × 0 canvas, leaving the model centred on
      // the clipping corner at minimum scale. Preserve all other user views.
      if(recoverLegacy===true){
        const {x,y,s}=state.view
        if(s!==.3 || Math.abs(x+(minX+maxX)*s/2)>1 || Math.abs(y+(minY+maxY)*s/2)>1)return
      }
      const s = util.clamp(Math.min(cw / (maxX - minX + pad * 2), ch / (maxY - minY + pad * 2)), 0.3, 1.3);
      state.view.s = s;
      state.view.x = (cw - (maxX - minX) * s) / 2 - minX * s;
      state.view.y = (ch - (maxY - minY) * s) / 2 - minY * s;
      camera!.applyView(255);
    }
    function centerCol(id:string) {
      const c = getCol(id);
      if (!c) return;
      const g = geo[id];
      const w = g ? g.w : 250, h = g ? g.h : 120;
      state.view.s = Math.max(state.view.s, 0.75);
      state.view.x = canvasEl.clientWidth / 2 - (c.x + w / 2) * state.view.s;
      state.view.y = canvasEl.clientHeight / 2 - (c.y + h / 2) * state.view.s;
      camera!.applyView(255);
    }

    /* ---------------- 渲染：节点 ---------------- */
    let newRef:string|undefined
    function renderNodes() {
      const feedback=beforeDocuments(nodesEl)
      const mounted=nkNodes.collections(nodesEl,state.model.collections,state.sel,hasChildren,getRefTarget,WS.t);
      geo=Object.create(null);
      for(const c of state.model.collections){
        const el=mounted.get(c.id)
        if(el)geo[c.id]={x:c.x,y:c.y,...nkSize.card(el)}
      }
      feedback?.()
      markTargets()
      hintEl.style.display = state.model.collections.length ? 'none' : '';
    }

    /* ---------------- 渲染：连线 ---------------- */
    function rectPoint(cx:number,cy:number,w:number,h:number,dx:number,dy:number) {
      const hw = w / 2, hh = h / 2;
      let t = Infinity;
      if (dx) t = Math.min(t, Math.abs(hw / dx));
      if (dy) t = Math.min(t, Math.abs(hh / dy));
      if (!isFinite(t)) t = 0;
      return { x: cx + dx * t, y: cy + dy * t };
    }
    function renderEdges() {
      const byId=new Map(state.model.collections.map(c=>[c.id,c]))
      const groups=groupReferences(allRefs(),byId)
      const paths:CardPath[]=[];
      const labels:(XY&{text:string})[]=[];
      for(const list of groups){
        list.forEach(function (r, i) {
          const sc=byId.get(r.cid),tc=byId.get(r.target)
          if (!sc || !tc) return;
          const off=laneOffset(list,i)
          const gs = geo[sc.id] || { x: sc.x, y: sc.y, w: 250, h: 120 };
          const gt = geo[tc.id] || { x: tc.x, y: tc.y, w: 250, h: 120 };
          const csx = gs.x + gs.w / 2, csy = gs.y + gs.h / 2;
          const ctx2 = gt.x + gt.w / 2, cty = gt.y + gt.h / 2;
          const active = !!(state.sel && state.sel.cid === sc.id && state.sel.fid === r.fid && (r.chid ? state.sel.chid === r.chid : !state.sel.chid));
          if (sc.id === tc.id) {
            const x = gs.x + gs.w, y = gs.y + 40 + i * 28;
            const d = 'M' + x + ',' + y + ' C' + (x + 90) + ',' + (y - 40) + ' ' + (x + 90) + ',' + (y + 70) + ' ' + x + ',' + (y + 50);
            paths.push({d,role:active?'active':'reference'})
            if(newRef===(r.chid||r.fid))traceReference(worldEl,d)
            labels.push({ x: x + 70, y: y + 10, text: r.name });
            return;
          }
          let dx = ctx2 - csx, dy = cty - csy;
          const len = Math.sqrt(dx * dx + dy * dy) || 1;
          dx /= len; dy /= len;
          // 垂直方向偏移避免多条引用线重叠
          const px = -dy * off, py = dx * off;
          const sp = rectPoint(csx + px, csy + py, gs.w, gs.h, dx, dy);
          const tp = rectPoint(ctx2 + px, cty + py, gt.w, gt.h, -dx, -dy);
          paths.push({role:active?'active':'reference',d:'M'+sp.x+','+sp.y+' L'+tp.x+','+tp.y})
          if(newRef===(r.chid||r.fid))traceReference(worldEl,paths[paths.length-1].d)
          labels.push({ x: (sp.x + tp.x) / 2, y: (sp.y + tp.y) / 2, text: r.name });
        });
      }
      newRef=undefined
      paintConnections(paths)
      referenceLabels(overlayEl,labels)
    }

    /* ---------------- 渲染：左栏 / 顶栏 ---------------- */
    function renderOutline() {
      const box = viewRefs.noerOutline;
      const cs = state.model.collections;
      const cnt = viewRefs.noerCount;
      if (cnt) cnt.textContent = cs.length + (cs.length === 1 ? WS.t(' collection',' raccolta',' 个集合') : WS.t(' collections',' raccolte',' 个集合'));
      return nkTools.collections(box,cs,state.sel?.cid,WS.t);
    }
    function setTab(name:string) {
      if (state.tab === name) return;
      state.tab = name;
      tabs.forEach(t=>setEditorTab(t,t.dataset.tab===state.tab))
      if(__EXAM__){viewRefs.noerTabInsp.classList.remove('hidden');return}
      const pInsp = viewRefs.noerTabInsp, pChecks = viewRefs.noerTabChecks;
      const target = name === 'checks' ? pChecks : pInsp;
      if (ui.switchPanel) ui.switchPanel([pInsp, pChecks], target);
      else {
        if (pInsp) pInsp.classList.toggle('hidden', name !== 'insp');
        if (pChecks) pChecks.classList.toggle('hidden', name !== 'checks');
      }
    }
    function updateToolbar() {
      const stack=DDB.room.history('noer')||history
      for(const button of [viewRefs.act_undo,viewRefs.act_redo]){
        if(!button)continue
        button.disabled=button===viewRefs.act_undo?!stack.canUndo():!stack.canRedo()
        button.style.opacity=button.disabled?'.45':''
      }
      viewRefs.act_ref_mode?.classList.toggle('btn--primary',state.refMode)
      tabs.forEach(t=>setEditorTab(t,t.dataset.tab===state.tab))
      ;['insp', 'checks'].forEach(function (t) {
        const panel = t==='insp'?viewRefs.noerTabInsp:viewRefs.noerTabChecks;
        if (panel) panel.classList.toggle('hidden', t !== state.tab);
      });
      const sel = viewRefs.noerTabInsp;
      sel.classList.toggle('ref',state.refMode);
      canvasEl.classList.toggle('linking', state.refMode);
    }

    /* ---------------- 渲染：属性面板 ---------------- */
    let openConstraintId:string|null=null
    let openSchemaExport=false
    let openIndexes=false
    let openShardKey=false
    let openSchemaOpts=false
    let schemaPreviewMongo=false
    const numericTypes=new Set(['integer','long','double','decimal128','number','timestamp'])
    const stringTypes=new Set(['string','objectId','uuid','date','binary'])
    const INDEX_KINDS:NoerIndexKind[]=['single','compound','multikey','ttl','text','partial','hashed','2dsphere','wildcard']
    const INDEX_ORDERS:{value:NoerIndexOrder,label:string}[]=[
      {value:1,label:'1 (ASC)'},
      {value:-1,label:'-1 (DESC)'},
      {value:'text',label:'text'},
      {value:'hashed',label:'hashed'},
      {value:'2dsphere',label:'2dsphere'}
    ]
    const fmtBytes=(n:number)=>n<1024?n+' B':n<1024*1024?(n/1024).toFixed(1)+' KB':(n/(1024*1024)).toFixed(2)+' MB'
    const collectionKeyMap=()=>new Map(state.model.collections.map(c=>[c.id,(c.fields.find(f=>f.name==='_id')??c.fields.find(f=>f.key))?.type||'objectId']))
    const parseScalarValue=(raw:string,kind:string):unknown=>{
      const s=raw.trim()
      if(!s)return undefined
      if(stringTypes.has(kind)||kind==='ref')return s
      if(kind==='null')return s==='null'?null:s
      if(kind==='boolean')return s==='true'?true:s==='false'?false:s==='null'?null:s
      if(numericTypes.has(kind)){
        if(s==='null')return null
        const n=Number(s)
        if(Number.isFinite(n))return n
        return s
      }
      if(kind==='mixed'){
        if(s==='null')return null
        if(s==='true')return true
        if(s==='false')return false
        const n=Number(s)
        if(Number.isFinite(n))return n
      }
      return s
    }
    const parseOptionalNum=(raw:string,integer=false):number|undefined=>{
      const s=raw.trim()
      if(!s)return undefined
      const n=Number(s)
      if(!Number.isFinite(n))return undefined
      return integer?Math.trunc(n):n
    }

    const openConvertToEmbed=__EXAM__?undefined:function openConvertToEmbed(cid:string,fid:string,chid?:string){
      const checkEdit=guardEdit('replace',()=>state.model,ui,root)
      const res=convertRefToEmbed(state.model.collections as SchemaCollection[],cid,fid,util.uid,chid)
      if(!res.ok){
        ui.toast(res.error,'warn')
        return
      }
      const riskLabel=res.duplicationRisk==='high'
        ?WS.t('High duplication risk','Alto rischio di duplicazione','高数据冗余风险')
        :res.duplicationRisk==='medium'
          ?WS.t('Medium duplication risk','Medio rischio di duplicazione','中等数据冗余风险')
          :WS.t('Low duplication risk','Basso rischio di duplicazione','低数据冗余风险')
      const lines=[
        res.summary,
        '',
        riskLabel,
        ...res.pathChanges.map(p=>'• '+p),
        ...(res.warnings.length?['',...res.warnings.map(w=>'⚠ '+w)]:[])
      ]
      void ui.confirm({
        title:WS.t('Convert reference to embedded document?','Convertire il riferimento in documento incorporato?','将引用转为内嵌文档？'),
        message:lines.join('\n'),
        okLabel:WS.t('Convert','Converti','转换'),
        danger:false
      }).then(ok=>{
        if(!ok||events.signal.aborted||!checkEdit())return
        state.model.collections=res.collections as Collection[]
        normalizeSel()
        dirty=true;pushNow();refresh()
        ui.toast(WS.t('Converted to embedded document (Undo available)','Convertito in documento incorporato (annullabile)','已转为内嵌文档（支持撤销）'),'ok')
      })
    }

    const openExtractToCollection=__EXAM__?undefined:function openExtractToCollection(cid:string,fid:string,chid?:string){
      const col=getCol(cid),f=findField(cid,fid)
      const target=chid?fields(f?.children||[]).find(x=>x.id===chid):f
      if(!col||!target)return
      const checkEdit=guardEdit('replace',()=>state.model,ui,root)
      const initialName=util.uniqueName(util.ident(target.name)||'collection',state.model.collections.map(c=>c.name))
      let cancel:()=>void,submit:()=>void,refreshPreview:()=>void
      ui.modal({
        title:WS.t('Extract embedded field to collection','Estrai campo incorporato in collezione','将内嵌文档提取为独立集合'),
        wide:false,
        content:reactElement("div",{onInput:()=>refreshPreview(),"style":{"display":"grid","gap":"10px"}},
          reactElement("label",{"style":{"display":"grid","gap":"4px"}},
            reactElement("span",{},
              WS.t('New collection name','Nome nuova collezione','新集合名称')),
            reactElement("input",{"type":"text","data-ext-name":"","maxLength":"120"})),
          reactElement("pre",{"className":"code","style":{"whiteSpace":"pre-wrap","overflowWrap":"anywhere","maxHeight":"220px","overflow":"auto"},"data-ext-preview":""}),
          reactElement("div",{"style":{"display":"flex","gap":"8px","justifyContent":"flex-end"}},
            reactElement("button",{"type":"button","className":"btn","data-ext-cancel":"",onClick:()=>cancel()},
              WS.t('Cancel','Annulla','取消')),
            reactElement("button",{"type":"button","className":"btn btn--primary","data-ext-apply":"",onClick:()=>submit()},
              WS.t('Extract','Estrai','提取')))),
        onMount(panel,close){
          const input=panel.querySelector<HTMLInputElement>('[data-ext-name]')!
          const preview=panel.querySelector<HTMLElement>('[data-ext-preview]')!
          const applyBtn=panel.querySelector<HTMLButtonElement>('[data-ext-apply]')!
          input.value=initialName
          let latest:ReturnType<typeof extractEmbedToCollection>|undefined
          const update=()=>{
            latest=extractEmbedToCollection(state.model.collections as SchemaCollection[],cid,fid,util.uid,{collectionName:input.value.trim()||initialName,chid})
            if(!latest.ok){
              preview.textContent=latest.error
              applyBtn.disabled=true
              return
            }
            applyBtn.disabled=false
            preview.textContent=[
              latest.summary,
              '',
              ...latest.pathChanges.map(p=>'• '+p),
              ...(latest.warnings.length?['',...latest.warnings.map(w=>'⚠ '+w)]:[])
            ].join('\n')
          }
          refreshPreview=update
          cancel=close
          submit=()=>{
            if(!latest||!latest.ok||events.signal.aborted)return
            if(!checkEdit()){close();return}
            const nextRes=extractEmbedToCollection(state.model.collections as SchemaCollection[],cid,fid,util.uid,{collectionName:input.value.trim()||initialName,chid})
            if(!nextRes.ok){ui.toast(nextRes.error,'err');return}
            state.model.collections=nextRes.collections as Collection[]
            state.sel={cid:nextRes.newCollection.id,fid:null,chid:null}
            dirty=true;pushNow();refresh();centerCol(nextRes.newCollection.id)
            close()
            ui.toast(WS.t('Extracted collection “'+nextRes.newCollection.name+'”','Estratta collezione “'+nextRes.newCollection.name+'”','已提取集合“'+nextRes.newCollection.name+'”'),'ok')
          }
          update()
          input.focus();input.select()
        }
      })
    }

    const readErModel=__EXAM__?undefined:function readErModel():ErInputModel|null{
      const raw=DDB.room.active
        ?(DDB.room.currentER?.()||(DDB.room.initial?.('er') as {model?:ErInputModel}|null)?.model)
        :(DDB.draft.load('er') as unknown as {model?:ErInputModel}|null)?.model
      return raw&&Array.isArray(raw.entities)&&raw.entities.length?raw:null
    }

    const openExtendedEmbedModal=__EXAM__?undefined:function openExtendedEmbedModal(cid:string,fieldPath:string){
      if(__EXAM__)return
      const col=getCol(cid)
      if(!col)return
      let refField:Field|null=null
      const walkFind=(items:Field[],prefix:string,depth:number)=>{
        if(depth>32||refField)return
        for(const f of items){
          const p=prefix?prefix+'.'+f.name:f.name
          if(p===fieldPath||f.id===fieldPath){refField=f;return}
          if(f.children?.length)walkFind(f.children,p,depth+1)
        }
      }
      walkFind(col.fields,'',0)
      const target=refField&&(refField as Field).ref?getCol((refField as Field).ref!):null
      if(!refField||!target){
        ui.toast(WS.t('Reference target collection not found','Collezione di destinazione non trovata','未找到引用目标集合'),'warn')
        return
      }
      const checkEdit=guardEdit('replace',()=>state.model,ui,root)
      const defaultPick=new Set<string>()
      const nonIdFields=target.fields.filter(f=>f.name!=='_id')
      for(const f of (nonIdFields.length?nonIdFields:target.fields).slice(0,3))defaultPick.add(f.id)

      const fieldOptions=target.fields.map(tf=>reactElement('label',{key:tf.id,style:{display:'flex',alignItems:'center',gap:6,fontSize:12.5,cursor:'pointer'}},
        reactElement('input',{type:'checkbox',value:tf.id,defaultChecked:defaultPick.has(tf.id)}),
        reactElement('span',null,tf.name+' ('+(tf.type==='array'?'array<'+(tf.itemType||'mixed')+'>':tf.type)+')')))
      let cancel:()=>void,submit:()=>void,refreshPreview:()=>void
      ui.modal({
        title:WS.t('Extended reference snapshot','Snapshot riferimento esteso','扩展引用快照（Extended Reference）'),
        wide:true,
        content:reactElement("div",{onChange:()=>refreshPreview(),"style":{"display":"grid","gap":"10px"}},
          reactElement("p",{"className":"hint","style":{"margin":"0"}},
            WS.t(
            'Keep the original reference field and embed a read-heavy subset of fields from "'+target.name+'" as a sibling snapshot.',
            'Mantieni il campo di riferimento originale e incorpora un sottoinsieme di campi di "'+target.name+'" come snapshot adiacente.',
            '保留原引用字段，并在同级添加来自「'+target.name+'」的高频只读字段快照，减少查询时的 $lookup。'
          )),
          reactElement("div",{"data-extref-fields":"","style":{"display":"grid","gridTemplateColumns":"repeat(auto-fill,minmax(160px,1fr))","gap":"6px","padding":"8px","border":"1px solid var(--border)","borderRadius":"var(--radius-sm)","maxHeight":"150px","overflow":"auto"}},
            fieldOptions),
          reactElement("pre",{"className":"code","style":{"margin":"0","whiteSpace":"pre-wrap","overflowWrap":"anywhere","maxHeight":"200px","overflow":"auto"},"data-extref-preview":""}),
          reactElement("div",{"style":{"display":"flex","gap":"8px","justifyContent":"flex-end"}},
            reactElement("button",{"type":"button","className":"btn","data-extref-cancel":"",onClick:()=>cancel()},
              WS.t('Cancel','Annulla','取消')),
            reactElement("button",{"type":"button","className":"btn btn--primary","data-extref-apply":"",onClick:()=>submit()},
              WS.t('Add snapshot','Aggiungi snapshot','添加快照')))),
        onMount(panel,close){
          const box=panel.querySelector<HTMLElement>('[data-extref-fields]')!
          const preview=panel.querySelector<HTMLElement>('[data-extref-preview]')!
          const applyBtn=panel.querySelector<HTMLButtonElement>('[data-extref-apply]')!
          const checkboxes=Array.from(box.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
          const picked=()=>checkboxes.filter(cb=>cb.checked).map(cb=>cb.value)
          const update=()=>{
            let seq=0
            const res=convertRefToExtendedEmbed(state.model as SchemaNoerModel,cid,fieldPath,picked(),k=>k+'_p'+(++seq))
            if(!res.ok){
              preview.textContent=res.error
              applyBtn.disabled=true
              return
            }
            applyBtn.disabled=false
            preview.textContent=[
              res.summary,
              '',
              WS.t('Copied fields','Campi copiati','已选快照字段')+': '+res.copiedFields.join(', '),
              ...(res.warnings.length?['',...res.warnings.map(w=>'⚠ '+w)]:[])
            ].join('\n')
          }
          refreshPreview=update
          cancel=close
          submit=()=>{
            if(events.signal.aborted)return
            if(!checkEdit()){close();return}
            const res=convertRefToExtendedEmbed(state.model as SchemaNoerModel,cid,fieldPath,picked(),util.uid)
            if(!res.ok){ui.toast(res.error,'err');return}
            state.model.collections=res.collections as Collection[]
            normalizeSel()
            dirty=true;pushNow();refresh()
            close()
            ui.toast(WS.t('Added snapshot field "'+res.snapshotFieldName+'"','Aggiunto campo snapshot "'+res.snapshotFieldName+'"','已添加扩展引用快照字段「'+res.snapshotFieldName+'」'),'ok')
          }
          update()
        }
      })
    }

    const openValidateJsonModal=__EXAM__?undefined:function openValidateJsonModal(col:Collection){
      if(__EXAM__)return
      validationDialog(col as SchemaCollection,collectionKeyMap,ui,WS.t,text=>DDB.io.copy(text))
    }

    const openCodegenModal=__EXAM__?undefined:function openCodegenModal(){
      if(__EXAM__)return
      if(!state.model.collections.length){
        ui.toast(WS.t('Model is empty. Add a collection first.','Il modello è vuoto. Aggiungi prima una collezione.','模型还是空的，请先添加集合。'),'warn')
        return
      }
      const targets=CODEGEN_TARGETS.filter(x=>x.supportsCollections)
      let copy:()=>void,download:()=>void,dismiss:()=>void,regenerate:()=>void
      ui.modal({
        title:WS.t('Export Code (noER)','Esporta codice (noER)','导出代码 (noER)'),
        wide:true,
        content:reactElement("div",{"style":{"display":"grid","gap":"10px"}},
          reactElement("div",{"style":{"display":"flex","gap":"8px","alignItems":"center","flexWrap":"wrap"}},
            reactElement("label",{"style":{"display":"flex","gap":"6px","alignItems":"center","fontSize":"13px"}},
              reactElement("span",{},
                WS.t('Target','Formato','目标格式')),
              reactElement("select",{"data-cg-target":"",onChange:()=>regenerate()},
                targets.map(item=>reactElement('option',{key:item.id,value:item.id},item.label))))),
          reactElement("pre",{"className":"code","style":{"margin":"0","whiteSpace":"pre","overflow":"auto","maxHeight":"380px","fontSize":"11.5px","lineHeight":"1.45"},"data-cg-code":""}),
          reactElement("div",{"style":{"display":"flex","gap":"8px","justifyContent":"flex-end","flexWrap":"wrap"}},
            reactElement("button",{"type":"button","className":"btn","data-cg-copy":"",onClick:()=>copy()},
              WS.t('Copy','Copia','复制')),
            reactElement("button",{"type":"button","className":"btn btn--primary","data-cg-dl":"",onClick:()=>download()},
              WS.t('Download','Scarica','下载')),
            reactElement("button",{"type":"button","className":"btn","data-cg-close":"",onClick:()=>dismiss()},
              WS.t('Close','Chiudi','关闭')))),
        onMount(panel,close){
          const sel=panel.querySelector<HTMLSelectElement>('[data-cg-target]')!
          const pre=panel.querySelector<HTMLElement>('[data-cg-code]')!
          let currentCode=''
          const sync=()=>{
            const id=sel.value as CodegenTarget
            try{
              currentCode=exportCode({collections:state.model.collections as SchemaCollection[],name:state.model.name},id)
              pre.textContent=currentCode
            }catch(e){
              currentCode=''
              pre.textContent=e instanceof Error?e.message:String(e)
            }
          }
          regenerate=sync
          sync()
          copy=()=>{
            if(!currentCode)return
            void DDB.io.copy(currentCode).then(ok=>ui.toast(ok?WS.t('Copied code','Codice copiato','已复制代码'):WS.t('Copy failed','Copia non riuscita','复制失败'),ok?'ok':'err'))
          }
          download=()=>{
            if(!currentCode)return
            const meta=targets.find(x=>x.id===sel.value)
            const ext=meta?.ext||'.txt'
            const mime=meta?.mime||'text/plain'
            void DDB.io.download(util.ident(state.model.name||'schema')+ext,currentCode,mime,true)
          }
          dismiss=close
        }
      })
    }

    const openMongoshModal=__EXAM__?undefined:function openMongoshModal(){
      if(__EXAM__)return
      if(!state.model.collections.length){
        ui.toast(WS.t('Model is empty. Add a collection first.','Il modello è vuoto. Aggiungi prima una collezione.','模型还是空的，请先添加集合。'),'warn')
        return
      }
      const script=exportMongoshScript(state.model as SchemaNoerModel)
      const project=WS.id,room=DDB.room.active,guest=DDB.room.guest
      const workload=reactElement(Workload,{
        collections:state.model.collections.slice(),t:WS.t,
        current:()=>events.signal.aborted||project!==WS.id||room!==DDB.room.active||guest!==DDB.room.guest
          ?undefined:state.model.collections,
        save:()=>{schedulePush();pushNow()},
        download:(design:unknown)=>nkExport.json(DDB.io,'access-design',design)
      })
      let copy:()=>void,download:()=>void,dismiss:()=>void
      ui.modal({
        title:WS.t('Export mongosh initialization script','Esporta script mongosh','导出 mongosh 初始化脚本'),
        wide:true,
        content:reactElement("div",{"style":{"display":"grid","gap":"10px"}},
          reactElement("p",{"className":"hint","style":{"margin":"0"}},
            WS.t(
            'Includes $jsonSchema validators, collection indexes, unique field indexes, and sh.shardCollection() statements for all collections.',
            'Include validatori $jsonSchema, indici delle collezioni, indici univoci e istruzioni sh.shardCollection() per tutte le collezioni.',
            '包含所有集合的 $jsonSchema 校验器、显式索引、唯一字段索引及 sh.shardCollection() 分片配置语句。'
          )),
          workload,
          reactElement("pre",{"className":"code","style":{"margin":"0","whiteSpace":"pre","overflow":"auto","maxHeight":"360px","fontSize":"11.5px","lineHeight":"1.45"},"data-msh-code":""},
            script),
          reactElement("div",{"style":{"display":"flex","gap":"8px","justifyContent":"flex-end","flexWrap":"wrap"}},
            reactElement("button",{"type":"button","className":"btn","data-msh-copy":"",onClick:()=>copy()},
              WS.t('Copy script','Copia script','复制脚本')),
            reactElement("button",{"type":"button","className":"btn btn--primary","data-msh-dl":"",onClick:()=>download()},
              WS.t('Download .js','Scarica .js','下载 .js')),
            reactElement("button",{"type":"button","className":"btn","data-msh-close":"",onClick:()=>dismiss()},
              WS.t('Close','Chiudi','关闭')))),
        onMount(_panel,close){
          copy=()=>{
            void DDB.io.copy(script).then(ok=>ui.toast(ok?WS.t('Copied mongosh script','Script mongosh copiato','已复制 mongosh 脚本'):WS.t('Copy failed','Copia non riuscita','复制失败'),ok?'ok':'err'))
          }
          download=()=>{
            void DDB.io.download(util.ident(state.model.name||'schema')+'.mongosh.js',script,'text/javascript',true)
          }
          dismiss=close
        }
      })
    }

    const openFromErWizard=__EXAM__?undefined:function openFromErWizard(incoming?:import('./editor-transfer').Delivery){
      const erModel=(incoming?.model as ErInputModel|undefined)??readErModel!()
      if(!erModel){
        ui.toast(WS.t('No ER model found in this project. Add entities in designER first.','Nessun modello ER trovato nel progetto. Aggiungi prima entità in designER.','当前项目中没有 ER 模型，请先在 designER 中添加实体。'),'warn')
        return
      }
      const revision=conversionPreview(()=>({
        project:WS.id,room:!!DDB.room.active,guest:!!DDB.room.guest,
        source:readErModel!(),target:state.model
      }))
      const hasExisting=state.model.collections.length>0
      const opt=(id:string,label:string,choices:[string,string][])=>
        reactElement('label',{style:{display:'grid',gap:4}},reactElement('span',null,label),
          reactElement('select',{'data-er-opt':id},choices.map(([value,text])=>reactElement('option',{key:value,value},text))))
      let cancel:()=>void,submit:()=>void,refreshPreview:()=>void
      ui.modal({
        title:WS.t('Generate noER model from designER','Genera modello noER da designER','从 designER 生成 noER 文档模型'),
        wide:true,
        content:reactElement("div",{onChange:()=>refreshPreview(),"style":{"display":"grid","gap":"12px"}},
          reactElement("div",{"style":{"display":"grid","gridTemplateColumns":"repeat(auto-fit,minmax(200px,1fr))","gap":"10px"}},
            opt('weakStrategy',WS.t('Weak entities','Entità deboli','弱实体'),[
            ['embed',WS.t('Embed in owner','Incorpora nel proprietario','内嵌到所有者文档')],
            ['ref',WS.t('Separate collection (ref)','Collezione separata (ref)','独立集合 + 引用')]
          ]),
            opt('oneToOneStrategy',WS.t('1:1 relationships','Associazioni 1:1','1:1 关系'),[
            ['embed',WS.t('Embed document','Incorpora documento','内嵌子文档')],
            ['ref',WS.t('Unique reference','Riferimento univoco','唯一引用')]
          ]),
            opt('oneToManyStrategy',WS.t('1:N relationships','Associazioni 1:N','1:N 关系'),[
            ['ref',WS.t('Reference on many side','Riferimento lato molti','多端保存引用')],
            ['embed',WS.t('Embed array in one side','Incorpora array nel lato uno','一端内嵌数组')],
            ['ref-array',WS.t('Reference array in one side','Array di riferimenti nel lato uno','一端保存引用数组')]
          ]),
            opt('manyToManyStrategy',WS.t('M:N relationships','Associazioni M:N','M:N 关系'),[
            ['ref-array',WS.t('Reference array','Array di riferimenti','引用数组')],
            ['collection',WS.t('Junction collection','Collezione di collegamento','关联集合')]
          ]),
            opt('isaStrategy',WS.t('ISA hierarchies','Gerarchie ISA','ISA 继承层次'),[
            ['discriminator',WS.t('Single collection + _type','Collezione unica + _type','单集合 + 类型判别字段')],
            ['separate',WS.t('Separate collections (ref)','Collezioni separate (ref)','独立子集合 + 父引用')]
          ]),
            opt('applyMode',WS.t('Target action','Modalità di applicazione','应用方式'),[
            ...(hasExisting?[['append',WS.t('Append to current model','Aggiungi al modello corrente','追加到当前模型')] as [string,string]]:[]),
            ['replace',WS.t('Replace current model','Sostituisci modello corrente','替换当前模型')]
          ])),
          reactElement("pre",{"className":"code","style":{"whiteSpace":"pre-wrap","overflowWrap":"anywhere","maxHeight":"260px","overflow":"auto"},"data-er-preview":""}),
          reactElement("div",{"style":{"display":"flex","gap":"8px","justifyContent":"flex-end"}},
            reactElement("button",{"type":"button","className":"btn","data-er-cancel":"",onClick:()=>cancel()},
              WS.t('Cancel','Annulla','取消')),
            reactElement("button",{"type":"button","className":"btn btn--primary","data-er-apply":"",onClick:()=>submit()},
              WS.t('Apply','Applica','应用')))),
        onMount(panel,close){
          const preview=panel.querySelector<HTMLElement>('[data-er-preview]')!
          const applyBtn=panel.querySelector<HTMLButtonElement>('[data-er-apply]')!
          const readOpts=():ErToNoerOptions=>({
            weakStrategy:(panel.querySelector<HTMLSelectElement>('[data-er-opt="weakStrategy"]')?.value||'embed') as ErToNoerOptions['weakStrategy'],
            oneToOneStrategy:(panel.querySelector<HTMLSelectElement>('[data-er-opt="oneToOneStrategy"]')?.value||'embed') as ErToNoerOptions['oneToOneStrategy'],
            oneToManyStrategy:(panel.querySelector<HTMLSelectElement>('[data-er-opt="oneToManyStrategy"]')?.value||'ref') as ErToNoerOptions['oneToManyStrategy'],
            manyToManyStrategy:(panel.querySelector<HTMLSelectElement>('[data-er-opt="manyToManyStrategy"]')?.value||'ref-array') as ErToNoerOptions['manyToManyStrategy'],
            isaStrategy:(panel.querySelector<HTMLSelectElement>('[data-er-opt="isaStrategy"]')?.value||'discriminator') as ErToNoerOptions['isaStrategy']
          })
          const mode=()=>panel.querySelector<HTMLSelectElement>('[data-er-opt="applyMode"]')?.value||'append'
          let previewOptions=''
          const update=()=>{
            let seq=0
            previewOptions=JSON.stringify([mode(),readOpts()])
            const draft=erToNoerDraft(erModel,readOpts(),k=>k+'_'+(++seq))
            const colById=new Map(draft.model.collections.map(c=>[c.id,c.name]))
            const describe=(items:SchemaField[],indent='  '):string[]=>items.flatMap(f=>{
              const kind=f.type==='array'
                ?(f.itemType==='ref'?'array<ref → '+(colById.get(f.ref||'')||'?')+'>':'array<'+(f.itemType||'mixed')+'>')
                :f.type==='ref'?'ref → '+(colById.get(f.ref||'')||'?'):f.type
              const flags=[f.key?'PK':'',f.required?'req':'',f.unique?'uniq':'',f.nullable?'null':''].filter(Boolean).join(',')
              return [indent+f.name+': '+kind+(flags?' ['+flags+']':''),...(f.children?.length?describe(f.children,indent+'  '):[])]
            })
            const summary=[
              WS.t('Collections','Collezioni','集合')+': '+draft.model.collections.length,
              '',
              ...draft.model.collections.flatMap(c=>['▤ '+c.name,...describe(c.fields)]),
              ...(draft.notes.length?['','— '+WS.t('Notes','Note','说明'),...draft.notes.map(n=>'• '+n)]:[]),
              ...(draft.warnings.length?['','— '+WS.t('Warnings','Avvisi','警告'),...draft.warnings.map(w=>'⚠ '+w)]:[])
            ]
            preview.textContent=summary.join('\n')
          }
          refreshPreview=update
          cancel=close
          submit=async()=>{
            if(events.signal.aborted||applyBtn.disabled)return
            const stale=()=>{
              applyBtn.disabled=true
              preview.setAttribute('role','alert')
              preview.textContent=WS.t('The models changed. Reopen this preview before applying.',
                'I modelli sono cambiati. Riapri l’anteprima prima di applicare.',
                '模型已变化，请重新打开预览后再应用。')
            }
            const options=readOpts(),shown=JSON.stringify([mode(),options])
            if(shown!==previewOptions||!revision.current()||incoming&&!incoming.current())return stale()
            const replace=mode()==='replace'
            if(replace&&state.model.collections.length){
              applyBtn.disabled=true
              const ok=await ui.confirm({
                title:WS.t('Replace current document model?','Sostituire il modello documentale corrente?','替换当前文档模型？'),
                message:WS.t('Existing collections will be replaced. You can undo this change in one step.','Le collezioni esistenti verranno sostituite. Puoi annullare in un solo passaggio.','当前集合将被替换，操作支持单步撤销。'),
                okLabel:WS.t('Replace','Sostituisci','替换'),
                danger:true
              })
              applyBtn.disabled=false
              if(!ok||events.signal.aborted||!panel.isConnected)return
            }
            if(shown!==previewOptions||shown!==JSON.stringify([mode(),readOpts()])||incoming&&!incoming.current()||!revision.consume())return stale()
            const generated=erToNoerDraft(erModel,options,util.uid)
            let plan:ReturnType<typeof planCollections<Collection>>
            try{
              plan=planCollections(state.model,{type:replace?'replace':'append',
                generated:{name:generated.model.name,collections:generated.model.collections as Collection[]}},util.uniqueName)
            }catch{
              applyBtn.disabled=true
              preview.setAttribute('role','alert')
              preview.textContent=WS.t('Invalid collections. No changes were applied.',
                'Collezioni non valide. Nessuna modifica applicata.','集合无效，未应用任何更改。')
              return
            }
            Object.assign(state.model,plan.patch)
            state.sel={cid:plan.first,fid:null,chid:null}
            dirty=true;pushNow();refresh();fitView()
            close()
            ui.toast(WS.t('Generated '+plan.count+' collections from ER model','Generate '+plan.count+' collezioni dal modello ER','已从 ER 模型生成 '+plan.count+' 个集合'),'ok')
          }
          update()
        }
      })
    }

    const renderStandardInspector=__EXAM__?undefined:function renderStandardInspector(collection:Collection,sel:Sel){
      // 0. Live BSON size estimator badge + Validate JSON modal button
      const revision=createStore<number>(()=>0)
      const updateBsonBadge=()=>revision.setState(v=>v+1)
      const panels:UIElement[]=[],actions=new Map<string,UIElement>()
      const stack={display:'grid',gap:8,marginTop:8}
      const row={display:'flex',gap:6,alignItems:'center'}
      const fill={minWidth:0,flex:1}
      const card={display:'grid',gap:6,padding:8,border:'1px solid var(--border)',borderRadius:'var(--radius-sm)',background:'var(--surface)'}
      function group(data:string,title:string,open:boolean,toggle:(v:boolean)=>void,children:UIElement[],key=data){
        panels.push(reactElement('details',{key,[data]:'',open,onToggle:(event:{currentTarget:HTMLDetailsElement})=>{
          if(event.currentTarget.isConnected)toggle(event.currentTarget.open)
        }},reactElement('summary',null,title),reactElement('div',{style:stack},children)))
      }
      function label(text:string,control:UIElement){
        return reactElement('label',{style:{display:'grid',gap:4}},reactElement('span',null,text),control)
      }
      function select(value:string,options:(string|string[])[],commit:(value:string)=>void,style:Record<string,string|number>=fill){
        return reactElement('select',{style,ref:nativeRef({value,events:{onChange:(e:Event)=>commit((e.currentTarget as HTMLSelectElement).value)}})},
          options.map(entry=>{
            const [id,text]=typeof entry==='string'?[entry,entry]:entry
            return reactElement('option',{key:id,value:id},text)
          }))
      }
      function flag(text:string,checked:boolean,set:(value:boolean)=>void,hint?:string){
        return reactElement('label',{style:{...row,flexWrap:'wrap'}},
          reactElement('input',{type:'checkbox',ref:nativeRef({checked,events:{onChange:(e:Event)=>set((e.currentTarget as HTMLInputElement).checked)}})}),
          reactElement('span',null,text),hint&&reactElement('small',{className:'hint'},hint))
      }
      function action(text:string,click:()=>void,title?:string,danger=false){
        return reactElement('button',{type:'button',title,className:'btn btn--sm'+(danger?' btn--danger':''),onClick:click},text)
      }
      function input(value:string,placeholder:string,edit:(v:string)=>void,commit?:()=>void,props:Record<string,unknown>={}){
        return reactElement('input',{type:'text',placeholder,style:fill,...props,ref:nativeRef({value,events:{
          onInput:(e:Event)=>edit((e.currentTarget as HTMLInputElement).value),onChange:commit
        }})})
      }
      function checkedText(value:string,placeholder:string,edit:(v:string)=>void,commit:()=>void,error:(v:string)=>string){
        function CheckedText(){
          const [message,setMessage]=useState(()=>error(value))
          return reactElement(Fragment,null,
            reactElement('input',{type:'text',placeholder,defaultValue:value,'aria-invalid':!!message,
              onInput:(e:{currentTarget:HTMLInputElement})=>{const v=e.currentTarget.value;edit(v);setMessage(error(v))},
              ref:nativeRef({events:{onChange:commit}})}),
            reactElement('small',{role:'status',style:{color:'var(--danger)'}},message))
        }
        return reactElement(CheckedText,null)
      }
      function BsonBadge(){
        useSyncExternalStore(revision.subscribe,revision.getState)
        const est=estimateBsonSize(collection as SchemaCollection)
        const riskText=est.risk==='high'
          ?WS.t('BSON High','BSON Alto','BSON 高风险')
          :est.risk==='medium'
            ?WS.t('BSON Med','BSON Medio','BSON 中风险')
            :WS.t('BSON Low','BSON Basso','BSON 低风险')

        const color=est.risk==='high'?'danger':est.risk==='medium'?'amber':'ok'
        const sizes=WS.t('Typ ','Tip ','约 ')+fmtBytes(est.typicalBytes)+' · '+WS.t('Max ','Max ','上限 ')+fmtBytes(est.maxBytes)
        const note=est.unboundedPaths.length
          ?WS.t('Unbounded array: ','Array illimitato: ','无上限数组：')+est.unboundedPaths.slice(0,3).join(', ')+(est.unboundedPaths.length>3?'…':'')
          :WS.t('16 MB BSON limit headroom OK','Margine rispetto al limite BSON 16 MB','16 MB BSON 文档上限余量正常')
        return reactElement('div',{style:{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap'}},
          reactElement('div',{style:{display:'grid',gap:2,minWidth:0}},
            reactElement('div',{style:{display:'flex',alignItems:'center',gap:6,flexWrap:'wrap',fontSize:12,color:'var(--ink-2)'}},
              reactElement('span',{style:{fontSize:10.5,fontWeight:700,padding:'2px 7px',borderRadius:999,
                background:'var(--'+color+'-soft)',color:'var(--'+color+')'}},riskText),
              reactElement('span',{style:{fontFamily:'var(--mono)',fontSize:11.5}},sizes)),
            reactElement('small',{className:'hint'},note)),
          reactElement('button',{type:'button',className:'btn btn--sm','data-act':'validate-json',
            ref:nativeRef({events:{onClick:(event:Event)=>{event.stopPropagation();openValidateJsonModal?.(collection)}}})},
            WS.t('Validate JSON','Valida JSON','校验 JSON')))
      }
      const badge=reactElement('div',{className:'insp-section','data-noer-bson':'',
        style:{display:'grid',gap:8,padding:'10px 0',borderBottom:'1px solid var(--border)'}},reactElement(BsonBadge,null))

      // Locate selected field (top-level or nested) for constraints; attach embed/ref buttons onto matching field rows.
      const selField=sel.fid?findField(collection.id,sel.fid):null
      const selectedField=selField?(sel.chid?fields(selField.children||[]).find(x=>x.id===sel.chid)||null:selField):null
      const flatFields:{field:Field,fid:string,chid?:string,label:string,dotPath:string}[]=[]
      for(const top of collection.fields){
        flatFields.push({field:top,fid:top.id,label:top.name,dotPath:top.name})
        const walk=(node:Field,prefix:string,dotPrefix:string,depth:number)=>{
          if(depth>32)return
          for(const ch of node.children||[]){
            const path=prefix+'.'+ch.name
            const dotPath=dotPrefix+'.'+ch.name
            flatFields.push({field:ch,fid:top.id,chid:ch.id,label:path,dotPath})
            if(hasChildren(ch))walk(ch,path+(ch.type==='array'?'[]':''),dotPath,depth+1)
          }
        }
        if(hasChildren(top))walk(top,top.name+(top.type==='array'?'[]':''),top.name,1)
      }
      for(const entry of flatFields){
        const f=entry.field
        const isRef=f.type==='ref'||(f.type==='array'&&f.itemType==='ref')
        const isEmbed=f.type==='object'||(f.type==='array'&&f.itemType==='object')
        if(!isRef&&!isEmbed)continue
        const convert=(act:string,name:string,run:()=>void)=>reactElement('button',{type:'button',className:'btn btn--sm','data-act':act,
          ref:nativeRef({events:{onClick:(e:Event)=>{e.stopPropagation();run()}}})},name)
        actions.set(f.id,reactElement('div',{className:'insp-actions','data-embed-ref-actions':'',style:{display:'flex',gap:8,flexWrap:'wrap',marginTop:6}},
          isRef&&convert('convert-embed',WS.t('Convert to embedded…','Converti in incorporato…','转为内嵌文档…'),()=>openConvertToEmbed?.(collection.id,entry.fid,entry.chid)),
          isRef&&convert('extended-embed',WS.t('Extended reference…','Riferimento esteso…','扩展引用快照…'),()=>openExtendedEmbedModal?.(collection.id,entry.dotPath)),
          isEmbed&&convert('extract-collection',WS.t('Extract to collection…','Estrai in collezione…','提取为独立集合…'),()=>openExtractToCollection?.(collection.id,entry.fid,entry.chid))))
      }

      const activeField=selectedField
        ||(openConstraintId?flatFields.find(e=>e.field.id===openConstraintId)?.field:null)
        ||(flatFields.find(e=>e.field.name!=='_id')||flatFields[0])?.field||null

      if(activeField){
        const effectiveType=activeField.type==='array'?(activeField.itemType||'string'):activeField.type
        // 2. Collapsed Field Constraints block
        const cBody:UIElement[]=[]
        if(!selectedField&&flatFields.length>1)cBody.push(label(WS.t('Target field','Campo di destinazione','目标字段'),
          select(activeField.id,flatFields.map(e=>[e.field.id,e.label]),id=>{openConstraintId=id;renderInspector()})))
        const commitConstraint=(instant=false)=>{
          updateBsonBadge()
          if(instant){dirty=true;pushNow();refresh({keepInspector:true,keepView:true})}
          else{schedulePush();refresh({keepInspector:true,keepView:true})}
        }
        const saveConstraint=()=>{dirty=true;pushNow();renderChecks?.()}
        const addCheck=(text:string,checked:boolean,onChange:(v:boolean)=>void,hintText?:string)=>
          cBody.push(flag(text,checked,v=>{onChange(v);commitConstraint(true)},hintText))
        const addInput=(text:string,value:string,placeholder:string,onChange:(v:string)=>void,type='text',min?:number)=>
          cBody.push(label(text,input(value,placeholder,onChange,saveConstraint,{type,min})))

        addCheck(WS.t('Nullable (allow null)','Nullabile (consenti null)','允许为 null'),!!activeField.nullable,v=>{activeField.nullable=v||undefined})

        if(activeField.type==='array'){
          if(activeField.itemType==='mixed'&&activeField.itemTypes?.length){
            cBody.push(reactElement('small',null,WS.t('Item types','Tipi degli elementi','数组元素类型')+' · '+activeField.itemTypes.join(' | ')))
          }
          addCheck(WS.t('Allow null items','Consenti elementi null','允许数组元素为 null'),!!activeField.itemNullable,v=>{activeField.itemNullable=v||undefined})
        }
        if(numericTypes.has(effectiveType)){
          addInput(WS.t('Minimum','Minimo','最小值'),activeField.minimum!=null?String(activeField.minimum):'','0',v=>{activeField.minimum=parseOptionalNum(v);commitConstraint()},'number')
          addInput(WS.t('Maximum','Massimo','最大值'),activeField.maximum!=null?String(activeField.maximum):'','100',v=>{activeField.maximum=parseOptionalNum(v);commitConstraint()},'number')
          addInput(WS.t('Multiple of','Multiplo di','倍数'),activeField.multipleOf!=null?String(activeField.multipleOf):'','',v=>{activeField.multipleOf=parseOptionalNum(v);commitConstraint()},'number')
          addInput(WS.t('Exclusive minimum','Minimo esclusivo','严格下界 (>)'),activeField.exclusiveMinimum!=null?String(activeField.exclusiveMinimum):'','',v=>{activeField.exclusiveMinimum=parseOptionalNum(v);commitConstraint()},'number')
          addInput(WS.t('Exclusive maximum','Massimo esclusivo','严格上界 (<)'),activeField.exclusiveMaximum!=null?String(activeField.exclusiveMaximum):'','',v=>{activeField.exclusiveMaximum=parseOptionalNum(v);commitConstraint()},'number')
        }
        if(stringTypes.has(effectiveType)){
          addInput(WS.t('Min length','Lunghezza minima','最小长度'),activeField.minLength!=null?String(activeField.minLength):'','0',v=>{activeField.minLength=parseOptionalNum(v,true);commitConstraint()},'number',0)
          addInput(WS.t('Max length','Lunghezza massima','最大长度'),activeField.maxLength!=null?String(activeField.maxLength):'','255',v=>{activeField.maxLength=parseOptionalNum(v,true);commitConstraint()},'number',0)
          cBody.push(label(WS.t('Regex pattern','Espressione regolare','正则模式 (pattern)'),
            checkedText(activeField.pattern||'','^[a-z0-9_-]+$',v=>{activeField.pattern=v||undefined;commitConstraint()},saveConstraint,
              v=>{if(!v)return '';const result=safePattern(v);return result.ok?'':result.reason})))
          cBody.push(label(WS.t('Format','Formato','语义格式 (format)'),select(activeField.format||'',
            [['',WS.t('(none)','(nessuno)','（无）')],'email','uri','uuid','date','date-time','ipv4','ipv6','hostname'],
            v=>{activeField.format=v||undefined;commitConstraint(true)})))
        }
        if(activeField.type==='array'){
          addInput(WS.t('Min items','Elementi minimi','最少元素数'),activeField.minItems!=null?String(activeField.minItems):'','0',v=>{activeField.minItems=parseOptionalNum(v,true);commitConstraint()},'number',0)
          addInput(WS.t('Max items','Elementi massimi','最多元素数'),activeField.maxItems!=null?String(activeField.maxItems):'','50',v=>{activeField.maxItems=parseOptionalNum(v,true);commitConstraint()},'number',0)
          addCheck(WS.t('Unique items (within array)','Elementi univoci (nell’array)','数组内元素去重 (uniqueItems)'),!!activeField.uniqueItems,v=>{activeField.uniqueItems=v||undefined})
        }
        if(effectiveType==='object'){
          cBody.push(label(WS.t('Additional properties','Proprietà aggiuntive','额外未声明字段'),
            select(activeField.additionalProperties==null?'':String(activeField.additionalProperties),
              [['',WS.t('Default (schema default)','Predefinito','默认')],['true',WS.t('Allow','Consenti','允许')],['false',WS.t('Disallow (strict)','Vieta (rigido)','禁止（严格模式）')]],
              v=>{activeField.additionalProperties=v===''?undefined:v==='true';commitConstraint(true)})))
        }
        if(effectiveType!=='object'){
          const enumStr=Array.isArray(activeField.enumValues)?activeField.enumValues.map(v=>String(v)).join(', '):''
          addInput(WS.t('Allowed values (enum, comma-separated)','Valori ammessi (enum, separati da virgola)','枚举值（逗号分隔）'),enumStr,'draft, published, archived',v=>{
            const items=v.split(',').map(x=>x.trim()).filter(Boolean).map(x=>parseScalarValue(x,effectiveType))
            activeField.enumValues=items.length?items:undefined
            commitConstraint()
          })
        }
        addInput(WS.t('Default value','Valore predefinito','默认值'),activeField.defaultValue!==undefined?String(activeField.defaultValue):'','',v=>{
          activeField.defaultValue=parseScalarValue(v,effectiveType)
          commitConstraint()
        })
        addInput(WS.t('Example','Esempio','示例值'),activeField.example!==undefined?String(activeField.example):'','',v=>{
          activeField.example=parseScalarValue(v,effectiveType)
          commitConstraint()
        })
        addInput(WS.t('Description','Descrizione','字段说明'),activeField.description||'','',v=>{
          activeField.description=v.trim()||undefined
          commitConstraint()
        })

        group('data-field-constraints',WS.t('Field constraints','Vincoli del campo','字段约束')+' · '+activeField.name,
          openConstraintId===activeField.id,v=>{openConstraintId=v?activeField.id:null},cBody,'field-'+activeField.id)

      }

      const dotPathEntries=collectDotPaths(collection as SchemaCollection)
      const dotPathChoices=dotPathEntries.map(e=>e.path)
      const commitMeta=(rerender=true)=>{
        updateBsonBadge()
        dirty=true;pushNow()
        refresh({keepInspector:!rerender,keepView:true})
      }
      const scheduleMeta=()=>{
        updateBsonBadge()
        schedulePush()
        refresh({keepInspector:true,keepView:true})
      }

      // 3. Collection Indexes section
      {
        const idxList=collection.indexes||[]
        const controls:UIElement[]=[reactElement('small',{className:'hint'},WS.t(
          'ESR rule: order compound keys Equality → Sort → Range. Leading keys serve prefix queries.',
          'Regola ESR: ordina le chiavi composte Uguaglianza → Ordinamento → Intervallo.',
          'ESR 规则：复合索引键建议按 等值(E) → 排序(S) → 范围(R) 排列，最左前缀支持前置查询。'
        ))]
        const pathSelect=(current:string,wildcardMode:boolean,onSelect:(v:string)=>void)=>{
          const opts=new Set<string>()
          if(wildcardMode){
            opts.add('$**')
            for(const e of dotPathEntries)if(e.effectiveType==='object')opts.add(e.path+'.$**')
          }
          for(const p of dotPathChoices)opts.add(p)
          if(current)opts.add(current)
          return select(current,[...opts],onSelect)
        }
        idxList.forEach((idx,idxPos)=>{
          const setKind=(v:string)=>{
            const nextKind=v as NoerIndexKind
            idx.kind=nextKind
            if(nextKind==='text')idx.keys.forEach(k=>{k.order='text'})
            else if(nextKind==='hashed')idx.keys.forEach(k=>{k.order='hashed'})
            else if(nextKind==='2dsphere')idx.keys.forEach(k=>{k.order='2dsphere'})
            else if(nextKind==='wildcard'){
              if(!idx.keys.length)idx.keys=[{field:'$**',order:1}]
              else if(!idx.keys[0].field.includes('$**'))idx.keys[0].field='$**'
              idx.keys[0].order=1
            }else{
              idx.keys.forEach(k=>{if(k.order!==1&&k.order!==-1)k.order=1})
            }
            if(nextKind==='ttl'){
              if(idx.keys.length>1)idx.keys=idx.keys.slice(0,1)
              if(idx.expireAfterSeconds===undefined)idx.expireAfterSeconds=86400
            }
            commitMeta(true)
          }
          const remove=()=>{
            collection.indexes=(collection.indexes||[]).filter((_,i)=>i!==idxPos)
            if(!collection.indexes.length)delete collection.indexes
            commitMeta(true)
          }
          const addKey=()=>{
              const used=new Set(idx.keys.map(k=>k.field))
              const nextField=dotPathChoices.find(p=>!used.has(p))||dotPathChoices[0]||'_id'
              const nextOrder:NoerIndexOrder=idx.kind==='text'?'text':idx.kind==='hashed'?'hashed':idx.kind==='2dsphere'?'2dsphere':1
              idx.keys.push({field:nextField,order:nextOrder})
              if(idx.kind==='single'&&idx.keys.length>1)idx.kind='compound'
              commitMeta(true)
          }
          const keyRows=idx.keys.map((k,kPos)=>reactElement('div',{style:row,key:kPos},
            pathSelect(k.field,idx.kind==='wildcard',v=>{k.field=v;commitMeta()}),
            select(String(k.order),INDEX_ORDERS.map(ord=>[String(ord.value),ord.label]),v=>{
              k.order=v==='1'?1:v==='-1'?-1:v as NoerIndexOrder;commitMeta()
            },{width:96,flex:'0 0 auto'}),
            idx.keys.length>1&&action('−',()=>{idx.keys.splice(kPos,1);commitMeta()},WS.t('Remove key','Rimuovi chiave','移除键'))))
          const checkFilter=(raw:string)=>{
            if(!raw.trim())return ''
            try{
              const p=JSON.parse(raw)
              return p&&typeof p==='object'&&!Array.isArray(p)?'':WS.t('Must be a JSON object','Deve essere un oggetto JSON','必须为 JSON 对象')
            }catch{return WS.t('Invalid JSON','JSON non valido','JSON 格式无效')}
          }
          controls.push(reactElement('div',{style:card,key:idx.id||idxPos},
            reactElement('div',{style:row},
              select(idx.kind,INDEX_KINDS,setKind,{minWidth:94}),
              input(idx.name||'',WS.t('Index name (opt)','Nome indice (opz)','索引名（可选）'),v=>{idx.name=v.trim()||undefined;scheduleMeta()}),
              action('✕',remove,WS.t('Delete index','Elimina indice','删除索引'),true)),
            keyRows,
            reactElement('div',{style:{...row,gap:10,flexWrap:'wrap',fontSize:12}},
              flag('unique',!!idx.unique,v=>{idx.unique=v||undefined;commitMeta()}),
              flag('sparse',!!idx.sparse,v=>{idx.sparse=v||undefined;commitMeta()}),
              idx.kind!=='ttl'&&idx.kind!=='wildcard'&&action(WS.t('+ Key','+ Chiave','+ 索引键'),addKey)),
            idx.kind==='ttl'&&label(WS.t('expireAfterSeconds (TTL)','expireAfterSeconds (TTL)','过期秒数 (expireAfterSeconds)'),
              input(String(idx.expireAfterSeconds??''),'86400',v=>{idx.expireAfterSeconds=parseOptionalNum(v,true);scheduleMeta()},()=>commitMeta(false),{type:'number',min:0})),
            idx.kind==='partial'&&label(WS.t('Partial filter expression (JSON)','Espressione filtro parziale (JSON)','部分索引过滤条件 (JSON)'),
              checkedText(idx.partialFilter||'','{"status":"active"}',v=>{idx.partialFilter=v.trim()||undefined;scheduleMeta()},()=>commitMeta(false),checkFilter))))
        })
        controls.push(action(WS.t('＋ Add index','＋ Aggiungi indice','＋ 添加索引'),()=>{
          const pickField=dotPathChoices.find(p=>p!=='_id')||dotPathChoices[0]||'_id'
          collection.indexes=collection.indexes||[]
          collection.indexes.push({
            id:util.uid('idx'),
            kind:'single',
            keys:[{field:pickField,order:1}]
          })
          openIndexes=true
          commitMeta(true)
        }))
        group('data-noer-indexes',WS.t('Indexes','Indici','集合索引')+' · '+idxList.length,openIndexes,v=>{openIndexes=v},controls)
      }

      {
        const sk=collection.shardKey
        const title=WS.t('Shard key','Chiave di sharding','分片键 (Shard Key)')
          +(sk?.fields?.length?' · '+sk.fields.map(f=>f.field+(f.strategy==='hashed'?':hashed':'')).join(', '):'')
        const controls:UIElement[]=[reactElement('small',{className:'hint'},WS.t(
          'Pick high-cardinality fields for balanced chunks. Avoid ranged monotonic _id or timestamp keys.',
          'Scegli campi ad alta cardinalità per distribuire i chunk. Evita chiavi a intervallo monotone (_id/timestamp).',
          '选择高基数字段以均匀分片，避免对单调递增的 _id 或 timestamp 使用范围分片（ranged）。'
        ))]
        const skFields=sk?.fields||[]
        skFields.forEach((sf,sPos)=>{
          const opts=new Set(dotPathChoices)
          if(sf.field)opts.add(sf.field)
          controls.push(reactElement('div',{style:row,key:sPos},
            select(sf.field,[...opts],v=>{sf.field=v;commitMeta()}),
            select(sf.strategy,['ranged','hashed'],v=>{sf.strategy=v as 'ranged'|'hashed';commitMeta()},{width:96}),
            action('✕',()=>{
            if(!collection.shardKey)return
            collection.shardKey.fields.splice(sPos,1)
            if(!collection.shardKey.fields.length)delete collection.shardKey
            commitMeta(true)
            },WS.t('Remove key','Rimuovi chiave','移除键'),true)))
        })
        if(skFields.length)controls.push(flag(WS.t('Unique shard key','Chiave di sharding univoca','唯一分片键 (unique)'),!!sk?.unique,v=>{
          if(sk)sk.unique=v||undefined
          commitMeta()
        }))
        controls.push(reactElement('div',{style:{...row,gap:8,flexWrap:'wrap'}},
          action(WS.t('＋ Add shard field','＋ Aggiungi campo sharding','＋ 添加分片字段'),()=>{
          const used=new Set((collection.shardKey?.fields||[]).map(f=>f.field))
          const pick=dotPathChoices.find(p=>!used.has(p)&&p!=='_id')||dotPathChoices.find(p=>!used.has(p))||'_id'
          collection.shardKey=collection.shardKey||{fields:[]}
          collection.shardKey.fields.push({field:pick,strategy:pick==='_id'?'hashed':'ranged'})
          openShardKey=true
          commitMeta(true)
          }),
          skFields.length>0&&action(WS.t('Clear','Cancella','清除'),()=>{delete collection.shardKey;commitMeta()})))
        group('data-noer-shard',title,openShardKey,v=>{openShardKey=v},controls)
      }

      {
        const varList=collection.variants||[]
        const controls:UIElement[]=[]
        const addOptSelect=(text:string,value:string,choices:[string,string][],onChange:(v:string)=>void)=>{
          controls.push(label(text,select(value,choices,onChange)))
        }
        const apCur=collection.additionalProperties===true?'true':collection.additionalProperties===false?'false':''
        addOptSelect(
          WS.t('Root additionalProperties','additionalProperties radice','顶层额外未声明字段 (additionalProperties)'),
          apCur,
          [
            ['',WS.t('Default','Predefinito','默认')],
            ['true',WS.t('Allow (true)','Consenti (true)','允许 (true)')],
            ['false',WS.t('Disallow (false, strict)','Vieta (false, rigido)','禁止 (false，严格模式)')]
          ],
          v=>{collection.additionalProperties=v==='true'?true:v==='false'?false:undefined;commitMeta(true)}
        )
        addOptSelect(
          WS.t('MongoDB validationLevel','validationLevel MongoDB','MongoDB 校验级别 (validationLevel)'),
          collection.validationLevel||'',
          [
            ['',WS.t('Default (strict)','Predefinito (strict)','默认 (strict)')],
            ['strict','strict'],
            ['moderate','moderate']
          ],
          v=>{collection.validationLevel=(v==='strict'||v==='moderate')?v:undefined;commitMeta(true)}
        )
        addOptSelect(
          WS.t('MongoDB validationAction','validationAction MongoDB','MongoDB 校验动作 (validationAction)'),
          collection.validationAction||'',
          [
            ['',WS.t('Default (error)','Predefinito (error)','默认 (error)')],
            ['error','error'],
            ['warn','warn']
          ],
          v=>{collection.validationAction=(v==='error'||v==='warn')?v:undefined;commitMeta(true)}
        )

        const dlId='nk-disc-'+collection.id
        const update=()=>commitMeta(true)
        controls.push(label(WS.t('Polymorphic discriminator field','Campo discriminatore polimorfico','多态判别字段 (discriminator)'),
          reactElement(Fragment,null,
            input(collection.discriminator||'','_type',v=>{collection.discriminator=v.trim()||undefined;scheduleMeta()},update,{list:dlId}),
            reactElement('datalist',{id:dlId},collection.fields.map(f=>reactElement('option',{key:f.id,value:f.name}))))),
          reactElement('div',{style:{fontSize:12,fontWeight:600,color:'var(--ink-2)',marginTop:4}},
            WS.t('Polymorphic variants (oneOf)','Varianti polimorfiche (oneOf)','多态变体分支 (oneOf)')))
        const allTypeChoices=fieldTypes().map(t=>[t.id,t.label])
        varList.forEach((v,vIdx)=>{
          const remove=()=>{
            collection.variants=(collection.variants||[]).filter((_,i)=>i!==vIdx)
            if(!collection.variants.length)delete collection.variants
            commitMeta(true)
          }
          const addField=()=>{
            v.fields=v.fields||[]
            v.fields.push({
              id:util.uid('fld'),
              name:util.uniqueName('attr',v.fields.map(x=>x.name)),
              type:'string',
              required:true
            })
            commitMeta(true)
          }
          controls.push(reactElement('div',{key:v.id||vIdx,style:card},
            reactElement('div',{style:row},
              input(v.value||'',WS.t('Discriminator value','Valore discriminatore','判别值（如 Vip）'),text=>{v.value=text;scheduleMeta()},update),
              input(v.label||'',WS.t('Label (opt)','Etichetta (opz)','标签（可选）'),text=>{v.label=text.trim()||undefined;scheduleMeta()}),
              action('✕',remove,WS.t('Delete variant','Elimina variante','删除变体'),true)),
            (v.fields||[]).map((vf,i)=>reactElement('div',{key:vf.id||i,style:{...row,flexWrap:'wrap'}},
              input(vf.name||'',WS.t('Field name','Nome campo','字段名'),text=>{vf.name=text;scheduleMeta()},update,{style:{minWidth:80,flex:1}}),
              select(vf.type,allTypeChoices,type=>{
                vf.type=type
                if(type==='array'&&!vf.itemType)vf.itemType='string'
                update()
              },{width:96,flex:'0 0 auto'}),
              flag(WS.t('Req','Obb','必填'),!!vf.required,checked=>{vf.required=checked;update()}),
              action('−',()=>{v.fields.splice(i,1);update()}))),
            action(WS.t('＋ Variant field','＋ Campo variante','＋ 变体字段'),addField)))
        })
        controls.push(action(WS.t('＋ Add variant','＋ Aggiungi variante','＋ 添加多态变体'),()=>{
          if(!collection.discriminator)collection.discriminator='_type'
          collection.variants=collection.variants||[]
          const nextVal=util.uniqueName('Variant',collection.variants.map(v=>v.value))
          collection.variants.push({
            id:util.uid('var'),
            value:nextVal,
            label:nextVal,
            fields:[]
          })
          openSchemaOpts=true
          commitMeta(true)
        }))
        group('data-noer-schema-opts',WS.t('Schema options & variants (oneOf)','Opzioni schema e varianti (oneOf)','模式选项与多态变体 (oneOf)')
          +(varList.length?' · '+varList.length:''),openSchemaOpts,v=>{openSchemaOpts=v},controls)
      }

      function ExportSchema(){
        const [target,setTarget]=useState(schemaPreviewMongo)
        const choose=(mongo:boolean)=>{schemaPreviewMongo=mongo;setTarget(mongo)}
        const download=(mongo:boolean)=>{
          choose(mongo)
          const keys=collectionKeyMap()
          try{
            const {schema,notes}=collectionSchemaWithNotes(collection as SchemaCollection,mongo,keys)
            nkExport.json(DDB.io,util.ident(collection.name)+(mongo?'.mongo':'.schema'),schema)
            if(notes.length){
              ui.toast(WS.t('Exported with '+notes.length+' schema notes','Esportato con '+notes.length+' note','已导出（含 '+notes.length+' 条约束说明）'),'info')
            }
          }catch(error){
            ui.toast(WS.t('Check field or reference','Controlla campo o riferimento','请检查字段或引用')+' · '+String(error),'err')
          }
        }
        let preview:UIElement
        try{
          const {schema,notes}=collectionSchemaWithNotes(collection as SchemaCollection,target,collectionKeyMap())
          preview=reactElement(Fragment,null,
            reactElement('div',{className:'hint',style:{display:'grid',gap:4,maxHeight:140,overflow:'auto'}},notes.length?
              notes.map((note,i)=>reactElement('div',{key:i},'• '+note)):
              WS.t('No compatibility notes for this target.','Nessuna nota di compatibilità per questo formato.','当前导出格式无额外兼容说明。')),
            reactElement('pre',{className:'code',style:{margin:0,whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:180,overflow:'auto',fontSize:11}},
              JSON.stringify(schema,null,2)))
        }catch(error){
          preview=reactElement('small',{role:'alert',style:{color:'var(--danger)'}},WS.t('Error: ','Errore: ','错误：')+(error instanceof Error?error.message:String(error)))
        }
        return reactElement(Fragment,null,
          reactElement('div',{className:'insp-actions nk-schema-export-actions',style:stack},[false,true].map(mongo=>
            reactElement('button',{key:String(mongo),type:'button',className:'btn',onClick:()=>download(mongo)},mongo?'MongoDB $jsonSchema':'JSON Schema 2020-12'))),
          reactElement('div',{role:'group','aria-label':WS.t('Schema preview format','Formato anteprima schema','预览模式格式'),
            style:{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:6,marginTop:10}},[false,true].map(mongo=>
              reactElement('button',{key:String(mongo),type:'button','data-schema-preview':mongo?'mongo':'json','aria-pressed':mongo===target,
                className:'btn btn--sm'+(target===mongo?' btn--primary':''),style:{minWidth:0,justifyContent:'center',textAlign:'center'},
                title:mongo?'MongoDB $jsonSchema':'JSON Schema 2020-12',onClick:()=>choose(mongo)},mongo?'MongoDB':'JSON 2020-12'))),
          reactElement('div',{'data-schema-preview-body':'',style:{...stack,gap:6,minWidth:0}},preview))
      }
      panels.push(reactElement('details',{key:'export','data-schema-export':'',open:openSchemaExport,
        onToggle:(e:{currentTarget:HTMLDetailsElement})=>{openSchemaExport=e.currentTarget.open}},
        reactElement('summary',null,WS.t('Export schema','Esporta schema','导出验证模式')+' · '+collection.name),
        reactElement(ExportSchema,null)))
      return {badge,actions,panels}
    }

    function renderInspector() {
      const selection=state.sel
      const collection=!__EXAM__&&selection?getCol(selection.cid):undefined
      const extra=collection&&selection?renderStandardInspector?.(collection,selection):undefined
      nkInspector.noer(viewRefs.noerTabInsp,state.model.collections,selection,state.refMode,fieldTypes(),ITEM_TYPES,hasChildren,selection?allRefs():[],WS.t,extra)
    }

    /* ---------------- 检查 ---------------- */
    const checks=__EXAM__?undefined:function checks() {
      const byId=new Map(state.model.collections.map(c=>[c.id,c]))
      const out:Issue[] = [];
      const err = function (m:string,t?:Target) { out.push({ level: 'err', msg: m, target: t }); };
      const warn = function (m:string,t?:Target) { out.push({ level: 'warn', msg: m, target: t }); };
      const info = function (m:string,t?:Target) { out.push({ level: 'info', msg: m, target: t }); };
      const fin=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)
      const nonNegInt=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
      const checkConstraints=(fld:Field,path:string,target:Target)=>{
        const lo=fin(fld.minimum)?fld.minimum:undefined
        const hi=fin(fld.maximum)?fld.maximum:undefined
        const exLo=fin(fld.exclusiveMinimum)?fld.exclusiveMinimum:undefined
        const exHi=fin(fld.exclusiveMaximum)?fld.exclusiveMaximum:undefined
        if(lo!==undefined&&hi!==undefined&&lo>hi)err(path+' · minimum > maximum',target)
        if(exLo!==undefined&&exHi!==undefined&&exLo>=exHi)err(path+' · exclusiveMinimum >= exclusiveMaximum',target)
        if(lo!==undefined&&exHi!==undefined&&lo>=exHi)err(path+' · minimum >= exclusiveMaximum',target)
        if(exLo!==undefined&&hi!==undefined&&exLo>=hi)err(path+' · exclusiveMinimum >= maximum',target)
        if(fld.minLength!=null&&!nonNegInt(fld.minLength))err(path+' · '+WS.t('minLength must be a non-negative integer','minLength deve essere un intero non negativo','minLength 必须为非负整数'),target)
        if(fld.maxLength!=null&&!nonNegInt(fld.maxLength))err(path+' · '+WS.t('maxLength must be a non-negative integer','maxLength deve essere un intero non negativo','maxLength 必须为非负整数'),target)
        if(nonNegInt(fld.minLength)&&nonNegInt(fld.maxLength)&&fld.minLength>fld.maxLength)err(path+' · minLength > maxLength',target)
        if(fld.minItems!=null&&!nonNegInt(fld.minItems))err(path+' · '+WS.t('minItems must be a non-negative integer','minItems deve essere un intero non negativo','minItems 必须为非负整数'),target)
        if(fld.maxItems!=null&&!nonNegInt(fld.maxItems))err(path+' · '+WS.t('maxItems must be a non-negative integer','maxItems deve essere un intero non negativo','maxItems 必须为非负整数'),target)
        if(nonNegInt(fld.minItems)&&nonNegInt(fld.maxItems)&&fld.minItems>fld.maxItems)err(path+' · minItems > maxItems',target)
        if(fld.pattern){
          const pat=safePattern(fld.pattern)
          if(!pat.ok)err(path+' · pattern: '+pat.reason,target)
        }
      }
      const cs = state.model.collections;
      if (!cs.length) { info(WS.t('Document model is empty. Add a collection to begin.','Il modello documentale è vuoto. Aggiungi una collezione per iniziare.','文档模型还是空的，先添加一个集合。')); return out; }
      const names:Record<string,boolean>=Object.create(null);
      cs.forEach(function (c) {
        const t = { cid: c.id };
        const label = c.name || WS.t('(Unnamed collection)','(Collezione senza nome)','（未命名集合）');
        if (!c.name || !c.name.trim()) err(WS.t('A collection has no name.','Esiste una collezione senza nome.','存在未命名的集合。'), t);
        const lower = (c.name || '').trim().toLowerCase();
        if (lower) {
          if (names[lower]) err(WS.t('Duplicate collection name: "'+c.name+'".','Nome collezione duplicato: "'+c.name+'".','集合名重复：「' + c.name + '」。'), t);
          names[lower] = true;
          if (!/^[a-z][a-z0-9_]*$/i.test(c.name)) warn(WS.t('Collection "'+c.name+'" does not follow recommended naming (letters, digits, underscores).','La collezione "'+c.name+'" non segue lo stile consigliato (lettere, cifre, underscore).','集合名「' + c.name + '」不是推荐的命名风格（小写字母/数字/下划线）。'), t);
        }
        if (!c.fields.length) warn(WS.t('Collection "'+label+'" has no fields yet.','La collezione "'+label+'" non ha ancora campi.','集合「' + label + '」没有任何字段。'), t);
        const hasId = c.fields.some(function (f) { return f.name === '_id' || f.key; });
        if (!hasId) info(label+WS.t(' has no _id',' senza _id',' 缺少 _id'),t);
        const fnames:Record<string,boolean>=Object.create(null);
        let requiredCount = 0;
        const uniqPaths:string[]=[];
        c.fields.forEach(function (f) {
          const ft = { cid: c.id, fid: f.id };
          const fl = f.name || WS.t('(Unnamed field)','(Campo senza nome)','（未命名字段）');
          if (!f.name || !f.name.trim()) err(WS.t('Collection "'+label+'" has an unnamed field.','La collezione "'+label+'" contiene un campo senza nome.','集合「' + label + '」存在未命名字段。'), ft);
          else if (fnames[f.name.toLowerCase()]) err(WS.t('Duplicate field "'+f.name+'" in collection "'+label+'".','Campo duplicato "'+f.name+'" nella collezione "'+label+'".','集合「' + label + '」字段名重复：「' + f.name + '」。'), ft);
          else fnames[f.name.toLowerCase()] = true;
          if (f.required) requiredCount += 1;
          if (f.unique) uniqPaths.push(fl);
          if (f.type === 'ref'||f.type==='array'&&f.itemType==='ref') {
            if (!f.ref) err(WS.t('Reference field "'+label+'.'+fl+'" has no target collection.','Il campo di riferimento "'+label+'.'+fl+'" non ha una collezione di destinazione.','引用字段「' + label + '.' + fl + '」没有选择目标集合。'), ft);
            else {
              const tgt=byId.get(f.ref)
              if (!tgt) err(WS.t('Target collection of reference "'+label+'.'+fl+'" was deleted.','La collezione di destinazione di "'+label+'.'+fl+'" è stata eliminata.','引用字段「' + label + '.' + fl + '」的目标集合已被删除。'), ft);
              else {
                const tk = tgt.fields.some(function (x) { return x.name === '_id' || x.key; });
                if (!tk) warn(WS.t('Target collection "'+tgt.name+'" referenced by "'+label+'.'+fl+'" has no _id field.','La collezione "'+tgt.name+'" referenziata da "'+label+'.'+fl+'" non ha un campo _id.','引用字段「' + label + '.' + fl + '」的目标集合「' + tgt.name + '」没有 _id 字段。'), ft);
              }
            }
          }
          if (f.type === 'object' && !(f.children || []).length) warn(WS.t('Nested object "'+label+'.'+fl+'" has no subfields yet.','L\'oggetto annidato "'+label+'.'+fl+'" non ha ancora sottocampi.','嵌套文档字段「' + label + '.' + fl + '」还没有子字段。'), ft);
          if (f.type === 'array') {
            if (!f.itemType) err(WS.t('Array field "'+label+'.'+fl+'" has no item type specified.','Il campo array "'+label+'.'+fl+'" non specifica il tipo degli elementi.','数组字段「' + label + '.' + fl + '」没有指定元素类型。'), ft);
            if (f.itemType === 'object' && !(f.children || []).length) warn(WS.t('Array of objects "'+label+'.'+fl+'" has no element structure yet.','L\'array di oggetti "'+label+'.'+fl+'" non definisce ancora la struttura degli elementi.','文档数组字段「' + label + '.' + fl + '」还没有描述元素结构。'), ft);
          }
          checkConstraints(f,label+'.'+fl,ft)
          if(hasChildren(f)){
            const visit=(node:Field,path:string,relPrefix:string,depth:number)=>{
              const seen=new Set<string>()
              for(const child of node.children||[]){
                const ct={cid:c.id,fid:f.id,chid:child.id}
                const trimmed=(child.name||'').trim()
                const cl=child.name||'?'
                const childPath=path+'.'+cl
                const relPath=relPrefix+'.'+cl
                if(!trimmed){
                  err(WS.t('Nested field under "'+path+'" has no name.','Un campo annidato in "'+path+'" non ha nome.','嵌套字段「'+path+'」存在未命名字段。'),ct)
                }else{
                  const lowerChild=trimmed.toLowerCase()
                  if(seen.has(lowerChild))err(WS.t('Duplicate field','Campo duplicato','字段重复')+' · '+childPath,ct)
                  seen.add(lowerChild)
                }
                if(child.unique)uniqPaths.push(relPath)
                if(child.type==='ref'||(child.type==='array'&&child.itemType==='ref')){
                  if(!child.ref)err(WS.t('Nested reference "'+childPath+'" has no target collection.','Il riferimento annidato "'+childPath+'" non ha destinazione.','嵌套引用字段「'+childPath+'」没有选择目标集合。'),ct)
                  else{
                    const tgt=byId.get(child.ref)
                    if(!tgt)err(WS.t('Target collection of nested reference "'+childPath+'" does not exist.','La collezione di destinazione di "'+childPath+'" non esiste.','嵌套引用字段「'+childPath+'」的目标集合不存在。'),ct)
                    else if(!tgt.fields.some(x=>x.name==='_id'||x.key))warn(WS.t('Target collection "'+tgt.name+'" referenced by "'+childPath+'" has no _id field.','La collezione "'+tgt.name+'" referenziata da "'+childPath+'" non ha un campo _id.','嵌套引用字段「'+childPath+'」的目标集合「'+tgt.name+'」没有 _id 字段。'),ct)
                  }
                }
                if(child.type==='array'&&!child.itemType)err(WS.t('Array field "'+childPath+'" has no item type specified.','Il campo array "'+childPath+'" non specifica il tipo degli elementi.','数组字段「'+childPath+'」没有指定元素类型。'),ct)
                checkConstraints(child,childPath,ct)
                if(hasChildren(child)){
                  if(depth>=32)err(childPath+' · '+WS.t('Exceeds maximum nesting depth (32)','Supera la profondità massima di annidamento (32)','超过最大嵌套深度 (32)'),ct)
                  else visit(child,childPath+(child.type==='array'?'[]':''),relPath+(child.type==='array'?'[]':''),depth+1)
                }
              }
            }
            const suffix=f.type==='array'?'[]':''
            visit(f,label+'.'+fl+suffix,fl+suffix,1)
          }
        });
        if (c.fields.length && !requiredCount) info(WS.t('Collection "'+label+'" has no required fields yet.','La collezione "'+label+'" non ha campi obbligatori.','集合「' + label + '」没有任何必填字段，考虑把关键字段标记为必填。'), t);
        if (uniqPaths.length) info(label+' · '+WS.t('Unique indexes require separate setup','Configura separatamente gli indici univoci','唯一索引需要单独配置')+' · '+uniqPaths.join(', '),t);

        // Physical modeling diagnostics: indexes, shard keys, 16MB BSON limit, unbounded arrays, nesting depth, field count, invalid MongoDB field names
        for(const d of diagnoseCollection(c as SchemaCollection)){
          const dt:Target={cid:c.id,...(d.fieldId?{fid:d.fieldId}:{}),...(d.childId?{chid:d.childId}:{})}
          const emit=d.level==='err'?err:d.level==='warn'?warn:info
          const p=d.path?label+'.'+d.path:label
          switch(d.code){
            case 'invalid-field-name':
              emit(WS.t('Invalid MongoDB field name "'+p+'": field names cannot start with "$" or contain ".".','Nome campo MongoDB non valido "'+p+'": non può iniziare con "$" o contenere ".".','无效的 MongoDB 字段名「'+p+'」：字段名不能以 "$" 开头或包含 "."。'),dt);break
            case 'bson-16mb-exceeded':
              emit(WS.t('Collection "'+label+'" estimated max BSON document size ('+(d.detail||'')+') exceeds the 16 MB MongoDB limit.','La dimensione BSON massima stimata di "'+label+'" ('+(d.detail||'')+') supera il limite MongoDB di 16 MB.','集合「'+label+'」预估最大 BSON 文档大小（'+(d.detail||'')+'）超出 MongoDB 16 MB 上限。'),dt);break
            case 'bson-8mb-warning':
              emit(WS.t('Collection "'+label+'" estimated max BSON document size ('+(d.detail||'')+') exceeds 8 MB (half the 16 MB limit).','La dimensione BSON massima stimata di "'+label+'" ('+(d.detail||'')+') supera 8 MB.','集合「'+label+'」预估最大 BSON 文档大小（'+(d.detail||'')+'）超过 8 MB 警戒线。'),dt);break
            case 'unbounded-array':
              emit(WS.t('Unbounded '+d.detail+' "'+p+'" has no maxItems bound; unchecked array growth risks hitting MongoDB’s 16 MB BSON limit.','Array illimitato '+d.detail+' "'+p+'" senza maxItems: la crescita illimitata rischia il limite BSON di 16 MB.','无上限数组 '+d.detail+'「'+p+'」未设置 maxItems，持续增长可能导致文档触及 16 MB BSON 上限。'),dt);break
            case 'nesting-depth':
              emit(WS.t('Collection "'+label+'" reaches nesting depth '+(d.detail||'')+' (> 4); deep nesting complicates queries and updates.','La collezione "'+label+'" raggiunge profondità di annidamento '+(d.detail||'')+' (> 4).','集合「'+label+'」嵌套层级达到 '+(d.detail||'')+' 层（> 4），过深嵌套会影响查询与更新性能。'),dt);break
            case 'field-count':
              emit(WS.t('Collection "'+label+'" defines '+(d.detail||'')+' fields (> 100); consider splitting or grouping related attributes.','La collezione "'+label+'" definisce '+(d.detail||'')+' campi (> 100).','集合「'+label+'」字段总数达到 '+(d.detail||'')+'（> 100），建议评估拆分或归组。'),dt);break
            case 'index-empty':
              emit(WS.t('Index "'+(d.detail||'')+'" on "'+label+'" has no key fields.','L\'indice "'+(d.detail||'')+'" su "'+label+'" non ha chiavi.','集合「'+label+'」上的索引「'+(d.detail||'')+'」缺少键字段。'),dt);break
            case 'index-parallel-arrays':
              emit(WS.t('Index "'+(d.detail||'')+'" on "'+label+'" covers parallel arrays ('+(d.path||'')+'); MongoDB forbids compound multikey indexes on 2+ arrays.','L\'indice "'+(d.detail||'')+'" su "'+label+'" copre array paralleli ('+(d.path||'')+'): vietato in MongoDB.','集合「'+label+'」上的复合索引「'+(d.detail||'')+'」覆盖了多个并行数组（'+(d.path||'')+'），MongoDB 不允许对两个及以上数组建复合多键索引。'),dt);break
            case 'index-ttl-invalid':
              emit(WS.t('Invalid TTL index "'+(d.detail||'')+'" on "'+label+'": TTL requires a single date/timestamp field and non-negative expireAfterSeconds.','Indice TTL non valido "'+(d.detail||'')+'" su "'+label+'": richiede un singolo campo date/timestamp e expireAfterSeconds ≥ 0.','集合「'+label+'」上的 TTL 索引「'+(d.detail||'')+'」配置无效：TTL 仅支持单个 date/timestamp 字段且 expireAfterSeconds 须为非负整数。'),dt);break
            case 'index-ttl-expire-missing':
              emit(WS.t('TTL index "'+(d.detail||'')+'" on "'+label+'" is missing expireAfterSeconds.','L\'indice TTL "'+(d.detail||'')+'" su "'+label+'" non imposta expireAfterSeconds.','集合「'+label+'」上的 TTL 索引「'+(d.detail||'')+'」尚未设置 expireAfterSeconds。'),dt);break
            case 'index-partial-json':
              emit(WS.t('Partial index "'+(d.detail||'')+'" on "'+label+'" has invalid JSON in partialFilterExpression.','L\'indice parziale "'+(d.detail||'')+'" su "'+label+'" ha un JSON non valido in partialFilterExpression.','集合「'+label+'」上的部分索引「'+(d.detail||'')+'」过滤条件 JSON 格式无效。'),dt);break
            case 'index-hashed-array':
              emit(WS.t('Hashed index "'+(d.detail||'')+'" on "'+p+'" targets an array field; MongoDB does not support hashed multikey indexes.','L\'indice hashed "'+(d.detail||'')+'" su "'+p+'" punta a un array (non supportato da MongoDB).','集合「'+label+'」上的哈希索引「'+(d.detail||'')+'」指向数组字段「'+p+'」，MongoDB 不支持数组哈希索引。'),dt);break
            case 'index-missing-field':
              emit(WS.t('Index "'+(d.detail||'')+'" references unknown field "'+p+'".','L\'indice "'+(d.detail||'')+'" fa riferimento a un campo inesistente "'+p+'".','索引「'+(d.detail||'')+'」引用了集合中不存在的字段「'+p+'」。'),dt);break
            case 'shard-missing-field':
              emit(WS.t('Shard key field "'+p+'" does not exist in collection "'+label+'".','Il campo chiave di sharding "'+p+'" non esiste in "'+label+'".','分片键字段「'+p+'」在集合「'+label+'」中不存在。'),dt);break
            case 'shard-array-field':
              emit(WS.t('Shard key field "'+p+'" is an array; MongoDB does not allow multikey shard keys.','Il campo di sharding "'+p+'" è un array (non ammesso da MongoDB).','分片键字段「'+p+'」为数组类型，MongoDB 禁止使用数组字段作为分片键。'),dt);break
            case 'shard-monotonic':
              emit(WS.t('Ranged shard key on monotonic field "'+p+'" can cause single-shard write hotspots; consider hashed sharding or a compound prefix.','La chiave di sharding a intervallo sul campo monotono "'+p+'" può creare hotspot di scrittura: valuta hashed o un prefisso composto.','对单调递增字段「'+p+'」使用范围分片（ranged）容易导致单分片写入热点，建议改用 hashed 或复合前缀键。'),dt);break
            case 'shard-low-cardinality':
              emit(WS.t('Shard key ('+(d.path||'')+') on "'+label+'" has low cardinality (boolean or ≤ 3 enum values), risking indivisible jumbo chunks.','La chiave di sharding ('+(d.path||'')+') su "'+label+'" ha bassa cardinalità (booleano o ≤ 3 valori enum), con rischio di jumbo chunk.','集合「'+label+'」的分片键（'+(d.path||'')+'）基数过低（布尔或 ≤ 3 枚举值），易导致不可拆分的大块（jumbo chunk）。'),dt);break
            case 'unindexed-ref':
              emit(WS.t('Reference field "'+p+'" has no leading index; consider indexing it for $lookup and foreign-key queries.','Il campo di riferimento "'+p+'" non è indicizzato; aggiungi un indice per velocizzare $lookup e join.','引用字段「'+p+'」尚未建立前导索引，建议添加索引以加速 $lookup 和关联查询。'),dt);break
          }
        }
      });
      const refs=allRefs();
      refs.forEach(function (r) {
        if (r.target && r.cid === r.target) info(WS.t('Collection "'+(byId.get(r.cid) || {}).name+'" self-references via "'+r.name+'" (e.g. hierarchy).','La collezione "'+(byId.get(r.cid) || {}).name+'" si autoreferenzia tramite "'+r.name+'".','集合「' + (byId.get(r.cid) || {}).name + '」存在自引用字段「' + r.name + '」（例如树形结构）。'), { cid: r.cid, fid: r.fid, ...(r.chid?{chid:r.chid}:{}) });
      });
      // 双向引用提示（包含嵌套引用）
      for(const list of groupReferences(refs,byId)){
        if(list.some(r=>r.cid!==list[0].cid)) warn(WS.t('Bidirectional reference between collections ('+list.map(r=>(byId.get(r.cid)?.name||'?')+'.'+r.name).join(', ')+'); document models usually keep one direction.','Riferimento bidirezionale tra collezioni ('+list.map(r=>(byId.get(r.cid)?.name||'?')+'.'+r.name).join(', ')+'); nei modelli documentali di solito basta una direzione.','两个集合之间存在双向引用（' + list.map(function (r) { const c = byId.get(r.cid); return (c ? c.name : '?') + '.' + r.name; }).join('、') + '），文档模型里通常只需要单向引用。'), { cid: list[0].cid, fid: list[0].fid, ...(list[0].chid?{chid:list[0].chid}:{}) });
      }
      return out;
    }
    let issues:Issue[]=[]
    const renderChecks=__EXAM__?undefined:function renderChecks() {
      const list = checks!();
      const bad = list.filter(function (x) { return x.level !== 'info'; }).length;
      const cnt = viewRefs.noerCheckCnt;
      if (cnt) { cnt.textContent = String(bad); cnt.style.display = bad ? '' : 'none'; }
      const box = viewRefs.noerTabChecks;
      const order = { err: 0, warn: 1, info: 2 };
      const sorted = list.slice().sort(function (a, b) { return order[a.level] - order[b.level]; });
      issues=sorted
      validation(box,sorted,WS.t)
    }

    /* ---------------- 刷新 ---------------- */
    function refresh(opts?:Refresh) {
      const sample=window.nkRenderSample,start=sample?performance.now():0
      opts = opts || {};
      renderNodes();
      renderEdges();
      renderOutline();
      if (!opts.keepInspector) renderInspector();
      renderChecks?.();
      updateToolbar();
      if(!opts.languageOnly)saveDraft();
      if (!opts.keepView) applyView();
      sample?.(start)
    }

    /* ---------------- 数据操作 ---------------- */
    function viewCenterWorld() {
      return {
        x: (-state.view.x + canvasEl.clientWidth / 2) / state.view.s - 125,
        y: (-state.view.y + canvasEl.clientHeight / 2) / state.view.s - 60
      };
    }
    function addCollection(name?:string) {
      const p = viewCenterWorld();
      const taken = state.model.collections.map(function (c) { return c.name; });
      const col = newCollection(util.uniqueName(name || 'collection', taken), p.x, p.y);
      if(!__EXAM__)col.fields.push({ id: util.uid('fld'), name: '_id', type: 'objectId', required: true, unique: true, key: true });
      state.model.collections.push(col);
      state.sel = { cid: col.id, fid: null, chid: null };
      dirty = true;
      pushNow();
      refresh();
      centerCol(col.id);
      ui.toast(WS.t('Added collection ','Aggiunta collezione ','已添加集合 ') + col.name, 'ok');
    }
    function addField(cid:string,f?:Field) {const c=getCol(cid);if(!c)return
        const nf=nkFields.addField(c.fields,newField,util.uniqueName,false,f)
        state.sel={cid,fid:nf.id,chid:null};dirty=true;pushNow();refresh();ui.toast(WS.t('Added field ','Aggiunto campo ','已添加字段 ')+nf.name,'ok')}
    function addChild(cid:string,fid:string) {
        const owner=getCol(cid)?.fields.find(item=>item.id===fid||fields(item.children||[]).some(ch=>ch.id===fid))
        if(!owner)return
        const f=owner.id===fid?owner:fields(owner.children||[]).find(ch=>ch.id===fid)
        if(!f)return
        const ch=nkFields.addField(f.children??=[],newChild,util.uniqueName,true)
        state.sel={cid,fid:owner.id,chid:ch.id};dirty=true;pushNow();refresh()}
    function deleteCollection(cid:string) {const c=getCol(cid);if(!c)return
        const count=allRefs().filter(r=>r.target===cid).length
        const size=c.fields.length
        const message=WS.t(
          'Delete “'+c.name+'” and its '+size+' fields?'+(count?' References that will break: '+count+'.':''),
          'Eliminare “'+c.name+'” e i suoi '+size+' campi?'+(count?' Riferimenti non più validi: '+count+'.':''),
          '删除集合“'+c.name+'”及其 '+size+' 个字段？'+(count?'另有 '+count+' 个引用字段将失效。':''))
        const check=guardEdit('delete',()=>state.model,ui,root)
        confirmRemoval(WS.t,message).then(ok=>{
          if(events.signal.aborted||!ok||!check()||getCol(cid)!==c)return
          nkFields.removeCollection(state.model,cid);if(state.sel?.cid===cid)state.sel=null
          dirty=true;pushNow();refresh();ui.toast(WS.t('Deleted collection ','Eliminata collezione ','已删除集合 ')+c.name,'ok')})}
    function deleteField(cid:string,fid:string,chid:string|null) {const parent=chid?parentField([...(getCol(cid)?.fields||[])],chid):null
        const result=nkFields.deleteField(state,cid,parent?.id||fid,chid)
        if(result)normalizeSel()
        if(result===false)ui.toast(WS.t('A collection needs at least one field; delete the collection to remove it.','Una collezione richiede almeno un campo; elimina la collezione per rimuoverla.','集合至少保留一个字段，可通过删除集合来移除它'),'warn')
        if(result){dirty=true;pushNow();refresh()}}
    function autoLayout() {
      const cs = state.model.collections;
      if (!cs.length) return;
      renderNodes();
      const byId:Record<string,{w:number,h:number}>=Object.create(null);
      const adj:Record<string,Set<string>>=Object.create(null);
      cs.forEach(function (c) {
        const g = geo[c.id] || { w: 250, h: 140 };
        byId[c.id] = { w: g.w, h: g.h };
        adj[c.id] = new Set();
      });
      allRefs().forEach(function (r) {
        if (!r.target || !byId[r.cid] || !byId[r.target] || r.cid === r.target) return;
        adj[r.cid].add(r.target)
        adj[r.target].add(r.cid)
      });
      const level:Record<string,number>=Object.create(null);
      cs.forEach(function (c) {
        if (level[c.id] != null) return;
        level[c.id] = 0;
        const q = [c.id];
        for (let i = 0; i < q.length; i += 1) {
          const id = q[i];
          (adj[id] || []).forEach(function (n) {
            if (level[n] == null) { level[n] = level[id] + 1; q.push(n); }
          });
        }
      });
      const cols:Collection[][]=[];
      cs.forEach(function (c) {
        const d = level[c.id] || 0;
        (cols[d] = cols[d] || []).push(c);
      });
      // Re-chunk if single disconnected row gets too wide
      if (cols.length === 1 && cs.length > 3) {
        const perCol = Math.max(2, Math.ceil(Math.sqrt(cs.length)));
        cols.length = 0;
        cs.forEach(function (c, i) {
          const ci = Math.floor(i / perCol);
          (cols[ci] = cols[ci] || []).push(c);
        });
      }
      let cursorX = 60;
      const COL_GAP = 104, ROW_GAP = 68;
      cols.forEach(function (list) {
        if (!list || !list.length) return;
        const colW = list.reduce(function (m, c) { return Math.max(m, byId[c.id].w); }, 240);
        let cursorY = 60;
        list.forEach(function (c) {
          c.x = Math.round(cursorX);
          c.y = Math.round(cursorY);
          cursorY += byId[c.id].h + ROW_GAP;
        });
        cursorX += colW + COL_GAP;
      });
      dirty=true;pushNow();
      refresh();
      fitView();
      ui.toast(WS.t('Auto layout applied','Layout automatico applicato','已自动布局'), 'ok');
    }

    /* ---------------- 绑定编辑 ---------------- */
    function applyBind(d:{cid:string,fid:string,chid?:string,t:string,k:string}, value:string|boolean, isCheck=false) {
      if(typeof value==='boolean'){
        const field=findField(d.cid,d.fid)
        const target=d.t==='child'?fields(field?.children||[]).find(ch=>ch.id===d.chid):field
        if(target&&(d.k==='required'||d.k==='unique'||d.k==='key'))target[d.k]=value
        return
      }
      if (d.t === 'collection') {
        const c = getCol(d.cid);
        if (!c) return;
        if (d.k === 'name') c.name = value;
        return;
      }
      const c = getCol(d.cid);
      if (!c) return;
      const f = findField(c.id, d.fid);
      if (!f) return;
      const obj = d.t === 'child' ? fields(f.children || []).find(function (x) { return x.id === d.chid; }) : f;
      if (!obj) return;
      if (d.k === 'name') {
        obj.name = value;
      } else if (d.k === 'type') {
        if(value!=='array'){delete obj.itemTypes;delete obj.itemNullable}
        obj.type = value;
        if (value === 'object' || (value === 'array' && obj.itemType === 'object')) {
          if (!Array.isArray(obj.children)) obj.children = [];
        } else if (value === 'array') {
          if (!obj.itemType) obj.itemType = 'string';
        } else if (value === 'ref') {
          if (!obj.ref) {
            const other = state.model.collections.find(function (x) { return x.id !== c.id; });
            if (other) obj.ref = other.id;
          }
        } else {
          delete obj.children;
        }
      } else if (d.k === 'itemType') {
        delete obj.itemTypes
        obj.itemType = value;
        if (value === 'object' && !Array.isArray(obj.children)) obj.children = [];
        else if (value === 'ref' && !obj.ref) {
          const other = state.model.collections.find(function (x) { return x.id !== c.id; });
          if (other) obj.ref = other.id;
        }
      } else if (d.k === 'ref') {
        obj.ref = value;
      } else if (d.k === 'required' || d.k === 'unique' || d.k === 'key') {
        obj[d.k] = isCheck && !!value;
      }
    }

    /* ---------------- 导出 / 存档 ---------------- */
    function exportJSON() {nkExport.json(DDB.io,util.ident(state.model.name)+'.noer',state.model)}
    function exportSvg() {
      if(!state.model.collections.length){
        ui.toast(WS.t('Model is empty','Il modello è vuoto','模型还是空的'),'warn')
        return
      }
      const svg=exportNoerSvg(state.model as SchemaNoerModel)
      void DDB.io.download(util.ident(state.model.name||'noer-diagram')+'.svg',svg,'image/svg+xml',true)
    }
    const importSample=__EXAM__?undefined:async function importSample(){
      const approve=guardEdit('sample',()=>state.model,ui,root)
      const file=await DDB.io.pickFile('.json,application/json',1_000_000)
      if(!file||events.signal.aborted)return
      try{
        if(file.text.length>1_000_000)throw Error('≤ 1 MB')
        const {fields,lines}=inferDocuments(JSON.parse(file.text),util.uid)
        const ok=await ui.confirm({
          title:WS.t('Add a collection from JSON?','Aggiungere una collezione da JSON?','从 JSON 添加集合？'),
          message:WS.t('Samples validated. All fields are optional. Review mixed types.','Campioni validati. Tutti i campi sono facoltativi. Verifica i tipi misti.','原始样例已通过验证。所有字段默认为可选，请检查混合类型。')+'\n'+lines.join('\n'),
          okLabel:WS.t('Add','Aggiungi','添加'),danger:false
        })
        if(!ok||events.signal.aborted||!approve())return
        const point=viewCenterWorld()
        const col=newCollection(util.uniqueName(util.ident(file.name.replace(/\.json$/i,''))||'collection',state.model.collections.map(c=>c.name)),point.x,point.y)
        col.fields=fields
        state.model.collections.push(col)
        state.sel={cid:col.id,fid:null,chid:null}
        dirty=true;pushNow();refresh();centerCol(col.id)
      }catch{ui.toast(WS.t('Check JSON samples','Controlla i documenti JSON','请检查 JSON 样本')+' · ≤ 1 MB / 1000 × 250','err')}
    }
    function importJSON() {
      const approve=guardEdit('replace',()=>state.model,ui,root)
      DDB.io.pickFile('.json,.noer,application/json').then(function (res) {
        if(events.signal.aborted)return
        if (!res) return;
        try {
          const m:unknown=JSON.parse(res.text)
          WS.check(m)
          const next=normalize(documentInput(m))
          if(!approve())return
          pushNow()
          state.model=next
          state.sel=null
          if(!DDB.room.active)steps.commit()
          refresh();
          fitView();
          ui.toast(WS.t('Imported '+state.model.collections.length+' collections','Importate '+state.model.collections.length+' collezioni','已导入 ' + state.model.collections.length + ' 个集合'), 'ok');
        } catch (e) {
          ui.toast(WS.t('Invalid document model','Modello di documenti non valido','文档模型无效'), 'err');
        }
      });
    }
    function save() {
      void saveNamedModel('noer',WS.t('Save document model','Salva modello documentale','保存文档模型'),root,()=>state.model,()=>{dirty=true;pushNow();refresh()})
    }
    function open() {
      const list = DDB.store.list('noer');
      if (!list.length) { ui.toast(WS.t('No saved document models yet','Nessun modello documentale salvato','还没有保存的文档模型'), 'info'); return; }
      DDB.ui.modal({
        title:WS.t('Open saved document model','Apri modello documentale','打开已保存的文档模型'),wide:false,
        ...savedModels(list,util.fmtAgo,{
          document:true,
          open(name,close){
            const rec=DDB.store.load('noer',name)
            if(!rec?.model){ui.toast(WS.t('Failed to load model','Caricamento non riuscito','读取失败'),'err');return}
            close()
            state.model=normalize(rec.model)
            state.sel=null
            history.reset()
            refresh()
            fitView()
            ui.toast(WS.t('Opened: ','Aperto: ','已打开：')+rec.name,'ok')
          },
          remove(name,close,savedAt){
            const removed=removeNamedModel('noer',name,savedAt)
            if(removed)close();return removed
          }
        })
      })
    }
    const ink=linkInk(canvasEl,events.signal)
    canvasEl.addEventListener('pointermove',e=>{
      const id=state.refFrom
      if(!state.refMode||!id||!geo[id])return
      const b=canvasEl.getBoundingClientRect(),v=camera?.visible()??state.view
      const p={x:(e.clientX-b.left-v.x)/v.s,y:(e.clientY-b.top-v.y)/v.s}
      const hit=(e.target as Element).closest<HTMLElement>('.noer-node')?.dataset.col
      let target=hit&&hit!==id?geo[hit]:undefined
      if(!target&&state.model.collections.length<=160){
        let near=6/v.s
        for(const col of state.model.collections){
          const r=geo[col.id]
          if(col.id===id||!r)continue
          const d=Math.hypot(Math.max(0,r.x-p.x,p.x-r.x-r.w),Math.max(0,r.y-p.y,p.y-r.y-r.h))
          if(d<=near){near=d;target=r}
        }
      }
      ink.draw(v,geo[id],p,target)
    },{signal:events.signal})
    canvasEl.addEventListener('contextmenu',e=>{
      if(state.refMode){e.preventDefault();e.stopImmediatePropagation();setRefMode(false)}
    },{capture:true,signal:events.signal})
    function markTargets(){
      if(!state.refFrom)ink.clear()
      if(!state.refFrom&&!nodesEl.hasAttribute("data-ref-active"))return
      nodesEl.toggleAttribute("data-ref-active",!!state.refFrom)
      for(const node of nodesEl.children){
        const source=node.getAttribute('data-col')===state.refFrom
        node.classList.toggle('nk-ref-source',!!state.refFrom&&source)
        node.classList.toggle('nk-ref-target',!!state.refFrom&&!source)
        const card=node.querySelector<HTMLElement>('.noer-card')
        if(card)card.style.cursor=state.refFrom&&source?'crosshair':''
      }
    }
    function setRefMode(on:boolean) {
      state.refMode = !!on;
      state.refFrom = null;markTargets();
      updateToolbar();
      renderInspector();
      if (state.refMode) ui.toast(WS.t('Reference mode: click source collection, then target collection (or same collection for self-ref)','Modalità riferimento: clicca prima la collezione sorgente, poi quella di destinazione (o la stessa per autoreferenza)','引用模式：先点源集合，再点目标集合（再点自身可建自引用）'), 'info');
    }

    /* ---------------- 命令 ---------------- */
    function command(act:string,el:HTMLElement) {return nkCommands.noer(act,el,{ui,state,canvasEl,history,addChild,addCollection,addField,autoLayout,centerCol,deleteCollection,deleteField,emptyModel,exportJSON,fitView,importJSON,open,redo,refresh,save,setRefMode,undo,zoomAt,...(__EXAM__?{}:{issues,normalize,sampleModel,updateToolbar})})}

    /* ---------------- 事件 ---------------- */
    layoutEvents.click=e=>{
      const tab = util.closest(e.target, '[data-tab]');
      if (tab && root.contains(tab)) {
        setTab(tab.getAttribute('data-tab')!);
        return;
      }
      const bindEl = util.closest(e.target, '[data-bind]');
      if (bindEl instanceof HTMLInputElement && (bindEl.tagName === 'INPUT' || bindEl.tagName === 'SELECT') && bindEl.type === 'checkbox') {
        applyBind(JSON.parse(bindEl.getAttribute('data-bind')!), bindEl.checked, true);
        dirty=true;pushNow();
        refresh({ keepInspector: false });
        return;
      }
      const actEl = util.closest(e.target, '[data-act]');
      if (actEl && root.contains(actEl)) {
        if(actEl.dataset.act==='comments'){openComments();return}
        if(actEl.dataset.act==='saved-views'){openViews();return}
        if(actEl.dataset.act==='export-svg'){exportSvg();return}
        if(!__EXAM__&&actEl.dataset.act==='paradigm'){
          const mode=actEl.dataset.mode||'KV'
          const p=viewCenterWorld(),all=state.model.collections
          const fresh=newCollection(util.uniqueName(mode.toLowerCase().replace('-','_'),all.map(c=>c.name)),p.x,p.y)
          const key=newField(mode==='Wide-column'?'partition':'id','string')
          key.required=true
          key.unique=mode!=='Wide-column'
          fresh.fields=[key]
          if(mode!=='Graph')fresh.fields.push(newField(mode==='KV'?'value':'cluster','string'))
          fresh.workload={mode,key:key.id,secondary:fresh.fields[1]?.id,reads:0,writes:0}
          const approve=guardEdit('edit-group',()=>state.model,ui,root)
          let dismiss:()=>void
          ui.modal({title:mode,wide:true,content:paradigmEditor(mode,all,fresh,util.uid,WS.t,(next,original)=>{
            if(events.signal.aborted||state.model.collections!==all||!approve())return
            if(original)Object.assign(original,next)
            else all.push(next as Collection)
            state.sel={cid:next.id,fid:null,chid:null}
            dirty=true;pushNow();dismiss();refresh();centerCol(next.id)
          }),onMount(_panel,close){dismiss=close}})
          return
        }
        if(!__EXAM__&&actEl.dataset.act==='export-code'){openCodegenModal?.();return}
        if(!__EXAM__&&actEl.dataset.act==='export-mongosh'){openMongoshModal?.();return}
        if(!__EXAM__&&actEl.dataset.act==='infer-json'){void importSample?.();return}
        if(!__EXAM__&&actEl.dataset.act==='from-er'){openFromErWizard?.();return}
        if(!__EXAM__&&(actEl.dataset.act==='convert-embed'||actEl.dataset.act==='extract-collection'||actEl.dataset.act==='extended-embed'||actEl.dataset.act==='validate-json'))return
        command(actEl.getAttribute('data-act')!, actEl);
        return;
      }
      // 左右侧栏内的点击不改变画布选中
      if (util.closest(e.target, '.tool-left,.tool-right,.side-toggle')) return;
      // 点击画布上的字段 / 集合
      const fldEl = util.closest(e.target, '.noer-field');
      if (fldEl) {
        const cid = fldEl.getAttribute('data-col')!;
        const fid = fldEl.getAttribute('data-field')!;
        const chid = fldEl.getAttribute('data-child')! || null;
        if (state.refMode) { handleRefClick(cid); return; }
        state.sel = { cid: cid, fid: fid, chid: chid || null };
        state.tab = 'insp';
        updateToolbar();
        refresh();
        return;
      }
      const cardEl = util.closest(e.target, '.noer-card');
      if (cardEl) {
        const node = util.closest(cardEl, '.noer-node');
        const cid = node ? node.getAttribute('data-col')! : cardEl.getAttribute('data-col')!;
        if (state.refMode) { handleRefClick(cid); return; }
        state.sel = { cid: cid, fid: null, chid: null };
        state.tab = 'insp';
        updateToolbar();
        refresh();
        return;
      }
      // 空白：取消选择
      state.sel = null;
      if (state.refMode) {state.refFrom = null;markTargets()}
      refresh();
    }

    layoutEvents.input=e=>{
      const el = e.target;
      if(!(el instanceof HTMLInputElement||el instanceof HTMLSelectElement))return;
      if (!el || !el.getAttribute || !el.hasAttribute('data-bind')) return;
      const d = JSON.parse(el.getAttribute('data-bind')!);
      if (d.k === 'name' || d.k === 'ref') {
        applyBind(d, el.value);
        schedulePush();
        refresh({ keepInspector: true, keepView: true });
        renderEdges();
      }
    }

    listen('change', function (e) {
      const el = e.target;
      if(!(el instanceof HTMLInputElement||el instanceof HTMLSelectElement))return;
      if (!el || !el.getAttribute) return;
      if (!el.hasAttribute('data-bind')) return;
      const d = JSON.parse(el.getAttribute('data-bind')!);
      if (d.k === 'name' || d.k === 'ref') return; // 已由 input 处理
      applyBind(d, el instanceof HTMLInputElement&&el.type==='checkbox'?el.checked:el.value);
      dirty=true;pushNow();
      refresh();
    });

    function handleRefClick(targetCid:string) {
      if (!state.refFrom) {
        state.refFrom = targetCid;markTargets();
        ui.toast(WS.t('Source selected; click a target collection (or click again for self-reference, Esc to cancel)','Sorgente selezionata; clicca la collezione di destinazione (o riclicca per autoreferenza, Esc per annullare)','已选择源集合，请点击目标集合（再点自身可建自引用，Esc 取消）'), 'info');
        return;
      }
      const from = state.refFrom;
      const isSelf = from === targetCid;
      const src = getCol(from), tgt = getCol(targetCid);
      state.refFrom = null;markTargets();
      if (!src || !tgt) return;
      const defaultName = isSelf
        ? util.uniqueName('parent_id', src.fields.map(function (x) { return x.name; }))
        : util.uniqueName(util.lowerFirst(tgt.name) + 'Ref', src.fields.map(function (x) { return x.name; }));
      DDB.ui.prompt({
        title: isSelf
          ? WS.t('Create self-reference field','Crea campo di autoreferenza','创建自引用字段')
          : WS.t('Create reference field','Crea campo di riferimento','创建引用字段'),
        label: isSelf
          ? WS.t('Self-reference field name in "'+src.name+'"','Nome campo di autoreferenza in "'+src.name+'"','在「' + src.name + '」中新增自引用字段名')
          : WS.t('Field name in "'+src.name+'" referencing "'+tgt.name+'"','Nome campo in "'+src.name+'" che punta a "'+tgt.name+'"','在「' + src.name + '」中新增引用「' + tgt.name + '」的字段名'),
        value: defaultName,
        hint:__EXAM__?undefined: WS.t('A ref field stores the target collection _id.','Un campo ref memorizza l\'_id della collezione di destinazione.','ref 字段存放目标集合的 _id。')
      }).then(function (name) {
        if(events.signal.aborted)return
        if (!name) return;
        if(getCol(src.id)!==src||getCol(tgt.id)!==tgt)return
        const f = newField(name, 'ref');
        f.ref = tgt.id;
        src.fields.push(f);
        newRef=f.id;
        state.sel = { cid: src.id, fid: f.id, chid: null };
        state.refMode = false;
        dirty=true;pushNow();
        refresh();
        ui.toast(WS.t('Created reference field ','Creato campo di riferimento ','已创建引用字段 ') + src.name + '.' + name, 'ok');
      });
    }

    /* 画布：平移 / 缩放 / 拖拽 */
    canvasEl.addEventListener('wheel', function (e) {
      e.preventDefault();
      if(!e.deltaY)return
      const {stepped,factor}=wheelStep(e)
      const r = canvasEl.getBoundingClientRect();
      camera!.zoomAt(e.clientX-r.left,e.clientY-r.top,factor,stepped)
    }, { passive: false,signal:events.signal });

    const gesture=bindCards({root,canvasEl,state,applyView,room:DDB.room,renderEdges,pushNow:()=>{dirty=true;pushNow()},
      busy:()=>ui.toast(WS.t('In use','In uso','其他成员正在拖动')),
      getCol,renderNodes,
      boxes:()=>new Map(Object.entries(geo).map(([id,g])=>[id,{...g,x:g.x+g.w/2,y:g.y+g.h/2}])),
      moveCard(id:string,col:XY,el:HTMLElement){
        const bounds=geo[id]
        if(!bounds||!el.isConnected){renderNodes();return}
        bounds.x=col.x;bounds.y=col.y
        el.style.left=col.x+'px'
        el.style.top=col.y+'px'
      }},events.signal)


    /* 双击集合名内联重命名 */
    layoutEvents.doubleClick=e=>{
      const el = util.closest(e.target, '[data-edit-name]');
      if (!el||el.isContentEditable) return;
      const cid = el.getAttribute('data-edit-name')!;
      const c = getCol(cid);
      if (!c) return;
      el.contentEditable = 'true';
      el.focus();
      getSelection()?.selectAllChildren(el);
      const edit=new AbortController()
      const done = function () {
        edit.abort()
        el.contentEditable = 'false';
        const v = (el.textContent || '').trim();
        if (v && v !== c.name) { c.name = v; dirty=true;pushNow(); }
        refresh();
      };
      el.addEventListener('blur', done, { once: true });
      el.addEventListener('keydown', function (ev) {
        if(ev.isComposing)return
        if (ev.key === 'Enter') { ev.preventDefault(); el.blur(); }
        if (ev.key === 'Escape') { el.textContent = c.name; el.blur(); }
      },{signal:edit.signal});
    }

    /* 键盘与批注 */
    function openComments(){
      const targets:{id:string,label:string}[]=[]
      for(const col of state.model.collections){
        targets.push({id:col.id,label:col.name||col.id})
        for(const fld of col.fields){
          targets.push({id:`${col.id}:${fld.id}`,label:`${col.name}.${fld.name}`})
        }
      }
      openAnnotationsDialog({
        title:WS.t('noER comments','Commenti noER','noER 评论'),
        t:WS.t,
        signal:events.signal,
        targets,
        selectedTargetId:state.sel?(state.sel.fid?`${state.sel.cid}:${state.sel.fid}`:state.sel.cid):undefined,
        getAnnotations:()=>normalizeAnnotations(state.model.annotations),
        setAnnotations:next=>{
          if(next.length)state.model.annotations=next
          else delete state.model.annotations
          dirty=true;pushNow();saveDraft()
        },
        onLocate:targetId=>{
          const [cid,fid]=targetId.split(':')
          if(!getCol(cid))return
          state.sel={cid,fid:fid||null,chid:null}
          refresh();centerCol(cid)
        }
      })
    }
    function openViews(){
      openViewsDialog({
        title:WS.t('noER saved views','Viste salvate noER','noER 保存视角'),
        t:WS.t,
        signal:events.signal,
        getView:()=>({...state.view}),
        applyView:(v,targetId)=>{
          Object.assign(state.view,v)
          if(targetId&&getCol(targetId))state.sel={cid:targetId,fid:null,chid:null}
          camera!.applyView(255)
          refresh({keepView:true})
        },
        selectedTargetId:state.sel?.cid,
        getViews:()=>normalizeSavedViews(state.model.savedViews),
        setViews:next=>{
          if(next.length)state.model.savedViews=next
          else delete state.model.savedViews
          dirty=true;pushNow();saveDraft()
        }
      })
    }
    function removeSelection(){
      if (state.sel?.fid) deleteField(state.sel.cid, state.sel.fid, state.sel.chid)
      else if (state.sel?.cid) deleteCollection(state.sel.cid)
    }
    bindEditorKeys(root,'noer',{
      undo,
      redo,
      delete:()=>{if(state.sel?.cid)removeSelection()},
      'zoom-fit':fitView,
      'zoom-selection':()=>{if(state.sel?.cid)centerCol(state.sel.cid)},
      'ref-mode':()=>{setRefMode(!state.refMode)},
      cancel:()=>{
        if(state.refMode)setRefMode(false)
        else if(state.sel){state.sel=null;refresh()}
      },
      search:()=>{
        const input=root.querySelector<HTMLInputElement>('input[type="search"]')
        input?.focus();input?.select?.()
      },
      comments:openComments
    },events.signal)

    /* ---------------- 初始化 ---------------- */
    function boot() {
      const restored = loadDraft();
      state.model = normalize(state.model);
      if (restored) history.reset();
      if(!DDB.room.active&&!DDB.room.guest)history.resume?.(WS.id+':noer',normalize)
      WS.beginModel('noer', state.model);
      refresh();
      applyView();
      if (!state.model.collections.length) {
        // 首次进入给一个可操作的空画布提示
        state.sel = null;
      } else if (restored && (!restoredCamera || state.view.s===.3)) {
        initialFit=window.setTimeout(()=>fitView(restoredCamera),60);
      }
    }

    // 对外暴露给 app.js 的保存/载入辅助（打开工具时若有草稿则恢复）
    boot();

    function applyShared(value:unknown) {
      clearTimeout(initialFit)
      drafts.cancel(); steps.cancel();
      dirty=false;state.refMode=false;state.refFrom=null;
      state.model = normalize(value || emptyModel());
      normalizeSel(); history.reset(); refresh();
    }
    DDB.room.attach('noer',{
      root,
      cancelDrag:gesture.cancel,
      view:()=>({...state.view}),
      follow:v=>{Object.assign(state.view,v);applyView()},
      read:()=>structuredClone(state.model),
      snapshot:()=>structuredClone({model:state.model,view:state.view}),
      write:applyShared,
      restore(saved){state.view=saved.view;applyShared(saved.model);applyView()},
      busy:gesture.busy
    });

    if(!__EXAM__)transfer.receive(value=>openFromErWizard?.(value),events.signal)

    /* 触屏双指缩放（手机 / 平板） */
    bindPinch(canvasEl,state,2.4,gesture.interrupt,()=>{applyView();renderEdges()},events.signal)
    return function unmount() {
      clearTimeout(initialFit);events.abort();drafts.dispose();
      steps.cancel();
      updateMap.destroy();
      cards?.destroy();
      raster?.destroy();
      mountRoot(null,root);
    };
  }
  DDB.registerTool('noer', { title: 'noER · 文档数据库设计', mount: editorLifetime(mount) });
})();
