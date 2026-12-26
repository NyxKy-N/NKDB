import {validationDialog} from './noer-validation-dialog'
import {paradigmEditor} from './paradigm-editor'
import {accessDesign,type Access} from './access-design'
import {fields,parentField} from './field-tree'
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
import {cardView} from './card-view'
import {editorLifetime} from './editor-lifetime'
import {bindPinch} from './card-pinch'
import {bindCards} from './card-pointer'
import {referenceLabels,validation} from './editor-feedback'
import {bindEditorKeys} from './keymap'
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
type Refresh={keepView?:boolean,keepInspector?:boolean}
type History={resume?(key:string,normalize?:(model:unknown)=>unknown):void,canUndo():boolean,canRedo():boolean,undo():boolean,redo():boolean,push():void,reset():void}
type UID=(kind:string)=>string
type Unique=(base:string,taken:string[])=>string
type Translate=(en:string,it:string,zh:string)=>string
type Layer={view:()=>void,destroy:()=>void}
declare const WS:{id:string,t:Translate,beginModel:(kind:string,m:Model)=>void}
declare const DDB:{
  registerTool:(kind:string,ctrl:{title:string,mount:(root:HTMLElement)=>()=>void})=>void
  util:{uid:UID,uniqueName:Unique,clamp:(n:number,a:number,b:number)=>number,esc:(value:string)=>string,ident:(s:string)=>string,lowerFirst:(s:string)=>string,fmtAgo:(time:number)=>string,closest:(target:EventTarget|null,selector:string)=>HTMLElement|null,inField:(e:KeyboardEvent)=>boolean}
  createHistory:(options:{get:()=>Model,set:(m:Model)=>void,limit:number})=>History
  ui:{toast:(s:string,status?:string)=>void,confirm:(p:{title:string,message:string,okLabel:string,danger:boolean})=>Promise<boolean>,
    prompt:(p:{title:string,label:string,value:string,hint?:string})=>Promise<string|null>,
    switchPanel?:(panels:HTMLElement[],target:HTMLElement)=>void,
    modal:(p:{title:string,body:string,wide?:boolean,actions?:object[],onMount:(modal:HTMLElement,close:()=>void)=>void})=>void}
  draft:{load:(k:string)=>Draft|null,save:(k:string,d:Draft)=>void}
  store:{save:(k:string,n:string,m:Model)=>boolean,list:(k:string)=>{name:string,savedAt:number}[],load:(k:string,n:string)=>{model:Model,name:string}|null,remove:(k:string,n:string)=>void}
  io:{
    pickFile:(accept:string)=>Promise<{name:string,text:string}|null>
    download:(filename:string,text:BlobPart,mime?:string,feedback?:boolean)=>Promise<boolean|undefined>
    copy:(text:string)=>Promise<boolean>
  }
  room:{lease(id:string):boolean,active:boolean,guest:boolean,history:(k:string)=>History|null,change:(k:string)=>void,initial?:(k:string)=>unknown,currentER?:()=>ErInputModel|null,attach:(k:string,o:{root:HTMLElement,cancelDrag:(id:string)=>void,view:()=>View,follow:(v:View)=>void,read:()=>Model,snapshot:()=>Draft,write:(m:Model)=>void,restore:(d:Draft)=>void,busy:()=>boolean})=>void}
}
declare const nkModels:{noer:(input:unknown,empty:()=>Model,uid:UID)=>Model}
declare const nkFields:{
 collection:(name:string,x:number,y:number,uid:UID)=>Collection
 field:(name:string,type:string,child:boolean,uid:UID)=>Field
 addField:(arr:Field[],make:(name:string,type:string)=>Field,unique:Unique,child:boolean,field?:Field)=>Field
 removeCollection:(m:Model,id:string)=>void
 deleteField:(s:State,cid:string,fid:string,chid:string|null)=>boolean|undefined
}
declare const nkSize:{card:(el:HTMLElement)=>{w:number,h:number}}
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
declare const nkLayout:(root:HTMLElement,kind:string,standard:boolean)=>LayoutRefs
declare const nkNodes:{collections:(host:HTMLElement,items:Collection[],sel:Sel|null,nested:(f:Field)=>boolean,ref:(cid:string,fid:string,chid?:string)=>Collection|null|undefined,t:Translate)=>Map<string,HTMLElement>}
declare const nkTools:{collections:(host:HTMLElement,items:Collection[],id:string|undefined,t:Translate)=>void}
declare const nkInspector:{noer:(el:HTMLElement,items:Collection[],sel:Sel|null,mode:boolean,types:{id:string,label:string}[],choices:string[],nested:(f:Field)=>boolean,refs:Ref[],t:Translate)=>void}
declare const nkCommands:{noer:(act:string,el:HTMLElement,context:object)=>void}
declare const nkExport:{json:(io:typeof DDB.io,name:string,m:unknown)=>void}

declare const nkCardCanvas:(canvas:HTMLElement,nodes:HTMLElement,view:()=>View)=>Layer|undefined
declare const nkEdges:typeof import('./edges').mountEdges
declare const nkMap:(canvas:HTMLElement,world:HTMLElement,state:State,apply:()=>void,fit:()=>void,k:string)=>ReturnType<typeof import('./minimap').minimap>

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

  function hasChildren(f:Field) { return f.type==='object'||f.type==='array'&&f.itemType==='object'; }

  /* ---------------- 挂载 ---------------- */
  function mount(root:HTMLElement) {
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

    const viewRefs=nkLayout(root,'noer',!__EXAM__);
    let samplesBtn:HTMLButtonElement|undefined,fromErBtn:HTMLButtonElement|undefined,exportSvgBtn:HTMLButtonElement|undefined,exportCodeBtn:HTMLButtonElement|undefined,commentsBtn:HTMLButtonElement|undefined,viewsBtn:HTMLButtonElement|undefined
    {
      const filePop=root.querySelector('.dd-file-pop')
      if(filePop&&!filePop.querySelector('[data-act="comments"]')){
        commentsBtn=document.createElement('button')
        commentsBtn.type='button'
        commentsBtn.className='btn btn--sm'
        commentsBtn.dataset.act='comments'
        commentsBtn.dataset.i18nSkip=''
        commentsBtn.textContent=WS.t('Comments','Commenti','评论')
        viewsBtn=document.createElement('button')
        viewsBtn.type='button'
        viewsBtn.className='btn btn--sm'
        viewsBtn.dataset.act='saved-views'
        viewsBtn.dataset.i18nSkip=''
        viewsBtn.textContent=WS.t('Saved views','Viste salvate','保存视角')
        filePop.append(commentsBtn,viewsBtn)
      }
      if(filePop&&!filePop.querySelector('[data-act="export-svg"]')){
        exportSvgBtn=document.createElement('button')
        exportSvgBtn.type='button'
        exportSvgBtn.className='btn btn--sm'
        exportSvgBtn.dataset.act='export-svg'
        exportSvgBtn.textContent=WS.t('Export SVG','Esporta SVG','导出 SVG')
        const jsonBtn=filePop.querySelector('[data-act="export-json"]')
        if(jsonBtn)jsonBtn.after(exportSvgBtn)
        else filePop.append(exportSvgBtn)
      }
      if(!__EXAM__){
        if(filePop&&!filePop.querySelector('[data-act="export-code"]')){
          exportCodeBtn=document.createElement('button')
          exportCodeBtn.type='button'
          exportCodeBtn.className='btn btn--sm'
          exportCodeBtn.dataset.act='export-code'
          exportCodeBtn.dataset.i18nSkip=''
          exportCodeBtn.textContent=WS.t('Export Code…','Esporta codice…','导出代码…')
          const anchor=exportSvgBtn||filePop.querySelector('[data-act="export-json"]')
          if(anchor)anchor.after(exportCodeBtn)
          else filePop.append(exportCodeBtn)
        }
        samplesBtn=document.createElement('button')
        samplesBtn.type='button'
        samplesBtn.className='btn btn--sm'
        samplesBtn.dataset.act='infer-json'
        samplesBtn.textContent=WS.t('Infer from JSON samples','Da documenti JSON','从 JSON 样本推断')
        fromErBtn=document.createElement('button')
        fromErBtn.type='button'
        fromErBtn.className='btn btn--sm'
        fromErBtn.dataset.act='from-er'
        fromErBtn.textContent=WS.t('From ER model…','Da modello ER…','从 ER 模型生成…')
        filePop?.append(samplesBtn,fromErBtn)
      }
    }
    window.addEventListener('ddb:lang',()=>{
      if(commentsBtn)commentsBtn.textContent=WS.t('Comments','Commenti','评论')
      if(viewsBtn)viewsBtn.textContent=WS.t('Saved views','Viste salvate','保存视角')
      if(exportSvgBtn)exportSvgBtn.textContent=WS.t('Export SVG','Esporta SVG','导出 SVG')
      if(!__EXAM__&&exportCodeBtn)exportCodeBtn.textContent=WS.t('Export Code…','Esporta codice…','导出代码…')
      if(!__EXAM__&&samplesBtn)samplesBtn.textContent=WS.t('Infer from JSON samples','Da documenti JSON','从 JSON 样本推断')
      if(!__EXAM__&&fromErBtn)fromErBtn.textContent=WS.t('From ER model…','Da modello ER…','从 ER 模型生成…')
      const uniqHint=root.querySelector<HTMLElement>('[data-noer-uniq-hint]')
      if(uniqHint)uniqHint.textContent=WS.t('unique marks fields needing a unique index','unique indica i campi che richiedono un indice univoco','unique 标记需要单独建唯一索引的字段')
      refresh()
    },{signal:events.signal})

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
    function loadDraft() {
      const d = DDB.draft.load('noer');
      if (!d || !d.model || !Array.isArray(d.model.collections)) return false;
      state.model = normalize(d.model);
      if (d.view && typeof d.view.x === 'number') {
        state.view = {
          x: d.view.x,
          y: d.view.y,
          s: util.clamp(d.view.s || 1, 0.25, 2.4)
        };
      }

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
    function zoomAt(x:number,y:number,factor:number){camera!.zoomAt(x,y,factor)}
    function fitView() {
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
      const cw = canvasEl.clientWidth, ch = canvasEl.clientHeight;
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
      const refs = allRefs();
      const groups:Record<string,Ref[]>=Object.create(null);
      refs.forEach(function (r) {
        if (!r.target) return;
        const key = [r.cid, r.target].sort().join('|');
        groups[key] = groups[key] || [];
        groups[key].push(r);
      });
      const paths:CardPath[]=[];
      const labels:(XY&{text:string})[]=[];
      Object.keys(groups).forEach(function (key) {
        const list = groups[key];
        list.forEach(function (r, i) {
          const sc = getCol(r.cid), tc = getCol(r.target);
          if (!sc || !tc) return;
          const off = (i - (list.length - 1) / 2) * 26;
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
      });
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
      tabs.forEach(function (t) { t.classList.toggle('active', t.getAttribute('data-tab')! === state.tab); });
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
      tabs.forEach(function (t) { t.classList.toggle('active', t.getAttribute('data-tab')! === state.tab); });
      ['insp', 'checks'].forEach(function (t) {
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
      const before=JSON.stringify(state.model.collections)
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
        if(!ok||events.signal.aborted||JSON.stringify(state.model.collections)!==before)return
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
      const before=JSON.stringify(state.model.collections)
      const initialName=util.uniqueName(util.ident(target.name)||'collection',state.model.collections.map(c=>c.name))
      ui.modal({
        title:WS.t('Extract embedded field to collection','Estrai campo incorporato in collezione','将内嵌文档提取为独立集合'),
        wide:false,
        body:'<div style="display:grid;gap:10px">'
          +'<label style="display:grid;gap:4px"><span>'+util.esc(WS.t('New collection name','Nome nuova collezione','新集合名称'))+'</span>'
          +'<input type="text" data-ext-name maxlength="120"></label>'
          +'<pre class="code" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:220px;overflow:auto" data-ext-preview></pre>'
          +'<div style="display:flex;gap:8px;justify-content:flex-end">'
          +'<button type="button" class="btn" data-ext-cancel>'+util.esc(WS.t('Cancel','Annulla','取消'))+'</button>'
          +'<button type="button" class="btn btn--primary" data-ext-apply>'+util.esc(WS.t('Extract','Estrai','提取'))+'</button>'
          +'</div></div>',
        onMount(panel,close){
          const input=panel.querySelector<HTMLInputElement>('[data-ext-name]')!
          const preview=panel.querySelector<HTMLElement>('[data-ext-preview]')!
          const applyBtn=panel.querySelector<HTMLButtonElement>('[data-ext-apply]')!
          const cancelBtn=panel.querySelector<HTMLButtonElement>('[data-ext-cancel]')!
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
          input.oninput=update
          cancelBtn.onclick=close
          applyBtn.onclick=()=>{
            if(!latest||!latest.ok||events.signal.aborted)return
            if(JSON.stringify(state.model.collections)!==before){
              ui.toast(WS.t('Model changed. Review again.','Modello modificato. Ricontrolla.','模型已变更，请重新预览。'),'warn')
              close();return
            }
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
      const before=JSON.stringify(state.model.collections)
      const defaultPick=new Set<string>()
      const nonIdFields=target.fields.filter(f=>f.name!=='_id')
      for(const f of (nonIdFields.length?nonIdFields:target.fields).slice(0,3))defaultPick.add(f.id)

      ui.modal({
        title:WS.t('Extended reference snapshot','Snapshot riferimento esteso','扩展引用快照（Extended Reference）'),
        wide:true,
        body:'<div style="display:grid;gap:10px">'
          +'<p class="hint" style="margin:0">'+util.esc(WS.t(
            'Keep the original reference field and embed a read-heavy subset of fields from "'+target.name+'" as a sibling snapshot.',
            'Mantieni il campo di riferimento originale e incorpora un sottoinsieme di campi di "'+target.name+'" come snapshot adiacente.',
            '保留原引用字段，并在同级添加来自「'+target.name+'」的高频只读字段快照，减少查询时的 $lookup。'
          ))+'</p>'
          +'<div data-extref-fields style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:6px;padding:8px;border:1px solid var(--border);border-radius:var(--radius-sm);max-height:150px;overflow:auto"></div>'
          +'<pre class="code" style="margin:0;white-space:pre-wrap;overflow-wrap:anywhere;max-height:200px;overflow:auto" data-extref-preview></pre>'
          +'<div style="display:flex;gap:8px;justify-content:flex-end">'
          +'<button type="button" class="btn" data-extref-cancel>'+util.esc(WS.t('Cancel','Annulla','取消'))+'</button>'
          +'<button type="button" class="btn btn--primary" data-extref-apply>'+util.esc(WS.t('Add snapshot','Aggiungi snapshot','添加快照'))+'</button>'
          +'</div></div>',
        onMount(panel,close){
          const box=panel.querySelector<HTMLElement>('[data-extref-fields]')!
          const preview=panel.querySelector<HTMLElement>('[data-extref-preview]')!
          const applyBtn=panel.querySelector<HTMLButtonElement>('[data-extref-apply]')!
          const cancelBtn=panel.querySelector<HTMLButtonElement>('[data-extref-cancel]')!
          const checkboxes:HTMLInputElement[]=[]
          for(const tf of target.fields){
            const lbl=document.createElement('label')
            lbl.style.cssText='display:flex;align-items:center;gap:6px;font-size:12.5px;cursor:pointer'
            const cb=document.createElement('input')
            cb.type='checkbox'
            cb.value=tf.id
            cb.checked=defaultPick.has(tf.id)
            const txt=document.createElement('span')
            txt.textContent=tf.name+' ('+(tf.type==='array'?'array<'+(tf.itemType||'mixed')+'>':tf.type)+')'
            lbl.append(cb,txt)
            box.append(lbl)
            checkboxes.push(cb)
          }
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
          for(const cb of checkboxes)cb.onchange=update
          cancelBtn.onclick=close
          applyBtn.onclick=()=>{
            if(events.signal.aborted)return
            if(JSON.stringify(state.model.collections)!==before){
              ui.toast(WS.t('Model changed. Review again.','Modello modificato. Ricontrolla.','模型已变更，请重新预览。'),'warn')
              close();return
            }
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
      validationDialog(col as SchemaCollection,collectionKeyMap,ui,WS.t,util.esc,text=>DDB.io.copy(text))
    }

    const openCodegenModal=__EXAM__?undefined:function openCodegenModal(){
      if(__EXAM__)return
      if(!state.model.collections.length){
        ui.toast(WS.t('Model is empty. Add a collection first.','Il modello è vuoto. Aggiungi prima una collezione.','模型还是空的，请先添加集合。'),'warn')
        return
      }
      const targets=CODEGEN_TARGETS.filter(x=>x.supportsCollections)
      ui.modal({
        title:WS.t('Export Code (noER)','Esporta codice (noER)','导出代码 (noER)'),
        wide:true,
        body:'<div style="display:grid;gap:10px">'
          +'<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">'
          +'<label style="display:flex;gap:6px;align-items:center;font-size:13px"><span>'+util.esc(WS.t('Target','Formato','目标格式'))+'</span><select data-cg-target></select></label>'
          +'</div>'
          +'<pre class="code" style="margin:0;white-space:pre;overflow:auto;max-height:380px;font-size:11.5px;line-height:1.45" data-cg-code></pre>'
          +'<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">'
          +'<button type="button" class="btn" data-cg-copy>'+util.esc(WS.t('Copy','Copia','复制'))+'</button>'
          +'<button type="button" class="btn btn--primary" data-cg-dl>'+util.esc(WS.t('Download','Scarica','下载'))+'</button>'
          +'<button type="button" class="btn" data-cg-close>'+util.esc(WS.t('Close','Chiudi','关闭'))+'</button>'
          +'</div></div>',
        onMount(panel,close){
          const sel=panel.querySelector<HTMLSelectElement>('[data-cg-target]')!
          const pre=panel.querySelector<HTMLElement>('[data-cg-code]')!
          for(const item of targets)sel.add(new Option(item.label,item.id))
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
          sel.addEventListener('change',sync)
          sync()
          panel.querySelector('[data-cg-copy]')?.addEventListener('click',()=>{
            if(!currentCode)return
            void DDB.io.copy(currentCode).then(ok=>ui.toast(ok?WS.t('Copied code','Codice copiato','已复制代码'):WS.t('Copy failed','Copia non riuscita','复制失败'),ok?'ok':'err'))
          })
          panel.querySelector('[data-cg-dl]')?.addEventListener('click',()=>{
            if(!currentCode)return
            const meta=targets.find(x=>x.id===sel.value)
            const ext=meta?.ext||'.txt'
            const mime=meta?.mime||'text/plain'
            void DDB.io.download(util.ident(state.model.name||'schema')+ext,currentCode,mime,true)
          })
          panel.querySelector('[data-cg-close]')?.addEventListener('click',close)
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
      ui.modal({
        title:WS.t('Export mongosh initialization script','Esporta script mongosh','导出 mongosh 初始化脚本'),
        wide:true,
        body:'<div style="display:grid;gap:10px">'
          +'<p class="hint" style="margin:0">'+util.esc(WS.t(
            'Includes $jsonSchema validators, collection indexes, unique field indexes, and sh.shardCollection() statements for all collections.',
            'Include validatori $jsonSchema, indici delle collezioni, indici univoci e istruzioni sh.shardCollection() per tutte le collezioni.',
            '包含所有集合的 $jsonSchema 校验器、显式索引、唯一字段索引及 sh.shardCollection() 分片配置语句。'
          ))+'</p>'
          +'<pre class="code" style="margin:0;white-space:pre;overflow:auto;max-height:360px;font-size:11.5px;line-height:1.45" data-msh-code></pre>'
          +'<div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">'
          +'<button type="button" class="btn" data-msh-copy>'+util.esc(WS.t('Copy script','Copia script','复制脚本'))+'</button>'
          +'<button type="button" class="btn btn--primary" data-msh-dl>'+util.esc(WS.t('Download .js','Scarica .js','下载 .js'))+'</button>'
          +'<button type="button" class="btn" data-msh-close>'+util.esc(WS.t('Close','Chiudi','关闭'))+'</button>'
          +'</div></div>',
        onMount(panel,close){
          const pre=panel.querySelector<HTMLElement>('[data-msh-code]')!
          pre.textContent=script
          const workload=document.createElement('details')
          const heading=document.createElement('summary')
          heading.textContent=WS.t('Access pattern · workload','Accesso · carico','访问模式与负载')
          const list=document.createElement('select')
          list.setAttribute('aria-label',WS.t('Collection','Collezione','集合'))
          const collections=state.model.collections.slice()
          collections.forEach(c=>list.add(new Option(c.name,c.id)))
          const mode=document.createElement('select')
          mode.setAttribute('aria-label',WS.t('Model','Modello','模型'))
          for(const s of ['Document','Wide-column','KV','Graph'])mode.add(new Option(s,s))
          const key=document.createElement('select')
          key.setAttribute('aria-label',WS.t('Access key','Chiave di accesso','访问键'))
          const quantity=(label:string)=>{
            const input=document.createElement('input')
            input.type='number';input.min='0';input.max='1000000000';input.required=true
            input.setAttribute('aria-label',label)
            const wrap=document.createElement('label')
            wrap.append(label,input)
            workload.append(wrap)
            return input
          }
          const secondary=document.createElement('select')
          const design=document.createElement('pre')
          design.className='code'
          design.style.cssText='max-height:14rem;overflow:auto'
          const read=():Access=>({mode:mode.value,key:key.value,reads:Number(reads.value),writes:Number(writes.value),
            ...(!secondary.hidden&&secondary.value?{secondary:secondary.value}:{})})
          workload.append(heading,list,mode,key,secondary)
          const reads=quantity(WS.t('Reads/s','Letture/s','读/秒'))
          const writes=quantity(WS.t('Writes/s','Scritture/s','写/秒'))
          const info=document.createElement('p'),save=document.createElement('button')
          save.type='button';save.textContent=WS.t('Save workload','Salva carico','保存负载')
          const render=()=>{
            const c=collections[list.selectedIndex]
            const field=c.fields.find(f=>f.id===key.value)
            save.disabled=!field||!reads.validity.valid||!writes.validity.valid
            secondary.hidden=mode.value!=='KV'&&mode.value!=='Wide-column'
            secondary.setAttribute('aria-label',mode.value==='KV'?'Value':'Clustering key')
            try{design.textContent=JSON.stringify(accessDesign(collections,c,read()),null,2)}
            catch(e){design.textContent=String(e);save.disabled=true}
            const indexed=field&&(field.key||field.unique||field.name==='_id'||c.indexes?.some(ix=>ix.keys[0]?.field===field.name))
            const label=mode.value==='Graph'?'Vertex':mode.value==='Wide-column'?'Partition':mode.value==='KV'?'Key':'Filter'
            info.textContent=label+' · '+(indexed?'Index':'Scan')+' · ~'+Math.round(estimateBsonSize(c as SchemaCollection).typicalBytes*(Number(reads.value)+Number(writes.value))/1024)+' KiB/s'
          }
          const load=()=>{
            const c=collections[list.selectedIndex],w=c.workload
            key.replaceChildren()
            for(const f of c.fields)key.add(new Option(f.name,f.id))
            secondary.replaceChildren(new Option('—',''))
            for(const f of c.fields)secondary.add(new Option(f.name,f.id))
            secondary.value=w?.secondary||''
            key.value=w?.key||c.fields[0]?.id||''
            mode.value=w?.mode||'Document'
            reads.value=String(w?.reads??0);writes.value=String(w?.writes??0)
            render()
          }
          save.onclick=()=>{
            const c=collections[list.selectedIndex]
            if(!state.model.collections.includes(c)||!c.fields.some(f=>f.id===key.value)||save.disabled)return
            c.workload=read()
            schedulePush();pushNow()
            info.textContent=WS.t('Saved','Salvato','已保存')
          }
          list.onchange=load
          for(const input of [key,secondary,mode,reads,writes])input.oninput=render
          const exportDesign=document.createElement('button')
          exportDesign.type='button'
          exportDesign.textContent=WS.t('Export model JSON','Esporta modello JSON','导出建模 JSON')
          exportDesign.onclick=()=>{
            render()
            if(!save.disabled)nkExport.json(DDB.io,'access-design',JSON.parse(design.textContent!))
          }
          workload.append(info,design,save,exportDesign)
          pre.before(workload)
          load()
          panel.querySelector<HTMLButtonElement>('[data-msh-copy]')!.onclick=()=>{
            void DDB.io.copy(script).then(ok=>ui.toast(ok?WS.t('Copied mongosh script','Script mongosh copiato','已复制 mongosh 脚本'):WS.t('Copy failed','Copia non riuscita','复制失败'),ok?'ok':'err'))
          }
          panel.querySelector<HTMLButtonElement>('[data-msh-dl]')!.onclick=()=>{
            void DDB.io.download(util.ident(state.model.name||'schema')+'.mongosh.js',script,'text/javascript',true)
          }
          panel.querySelector<HTMLButtonElement>('[data-msh-close]')!.onclick=close
        }
      })
    }

    const openFromErWizard=__EXAM__?undefined:function openFromErWizard(){
      const erModel=readErModel!()
      if(!erModel){
        ui.toast(WS.t('No ER model found in this project. Add entities in designER first.','Nessun modello ER trovato nel progetto. Aggiungi prima entità in designER.','当前项目中没有 ER 模型，请先在 designER 中添加实体。'),'warn')
        return
      }
      const hasExisting=state.model.collections.length>0
      const opt=(id:string,label:string,choices:[string,string][])=>
        '<label style="display:grid;gap:4px"><span>'+util.esc(label)+'</span><select data-er-opt="'+id+'">'
        +choices.map(([v,text])=>'<option value="'+v+'">'+util.esc(text)+'</option>').join('')+'</select></label>'
      ui.modal({
        title:WS.t('Generate noER model from designER','Genera modello noER da designER','从 designER 生成 noER 文档模型'),
        wide:true,
        body:'<div style="display:grid;gap:12px">'
          +'<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px">'
          +opt('weakStrategy',WS.t('Weak entities','Entità deboli','弱实体'),[
            ['embed',WS.t('Embed in owner','Incorpora nel proprietario','内嵌到所有者文档')],
            ['ref',WS.t('Separate collection (ref)','Collezione separata (ref)','独立集合 + 引用')]
          ])
          +opt('oneToOneStrategy',WS.t('1:1 relationships','Associazioni 1:1','1:1 关系'),[
            ['embed',WS.t('Embed document','Incorpora documento','内嵌子文档')],
            ['ref',WS.t('Unique reference','Riferimento univoco','唯一引用')]
          ])
          +opt('oneToManyStrategy',WS.t('1:N relationships','Associazioni 1:N','1:N 关系'),[
            ['ref',WS.t('Reference on many side','Riferimento lato molti','多端保存引用')],
            ['embed',WS.t('Embed array in one side','Incorpora array nel lato uno','一端内嵌数组')],
            ['ref-array',WS.t('Reference array in one side','Array di riferimenti nel lato uno','一端保存引用数组')]
          ])
          +opt('manyToManyStrategy',WS.t('M:N relationships','Associazioni M:N','M:N 关系'),[
            ['ref-array',WS.t('Reference array','Array di riferimenti','引用数组')],
            ['collection',WS.t('Junction collection','Collezione di collegamento','关联集合')]
          ])
          +opt('isaStrategy',WS.t('ISA hierarchies','Gerarchie ISA','ISA 继承层次'),[
            ['discriminator',WS.t('Single collection + _type','Collezione unica + _type','单集合 + 类型判别字段')],
            ['separate',WS.t('Separate collections (ref)','Collezioni separate (ref)','独立子集合 + 父引用')]
          ])
          +opt('applyMode',WS.t('Target action','Modalità di applicazione','应用方式'),[
            ...(hasExisting?[['append',WS.t('Append to current model','Aggiungi al modello corrente','追加到当前模型')] as [string,string]]:[]),
            ['replace',WS.t('Replace current model','Sostituisci modello corrente','替换当前模型')]
          ])
          +'</div>'
          +'<pre class="code" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:260px;overflow:auto" data-er-preview></pre>'
          +'<div style="display:flex;gap:8px;justify-content:flex-end">'
          +'<button type="button" class="btn" data-er-cancel>'+util.esc(WS.t('Cancel','Annulla','取消'))+'</button>'
          +'<button type="button" class="btn btn--primary" data-er-apply>'+util.esc(WS.t('Apply','Applica','应用'))+'</button>'
          +'</div></div>',
        onMount(panel,close){
          const preview=panel.querySelector<HTMLElement>('[data-er-preview]')!
          const applyBtn=panel.querySelector<HTMLButtonElement>('[data-er-apply]')!
          const cancelBtn=panel.querySelector<HTMLButtonElement>('[data-er-cancel]')!
          const readOpts=():ErToNoerOptions=>({
            weakStrategy:(panel.querySelector<HTMLSelectElement>('[data-er-opt="weakStrategy"]')?.value||'embed') as ErToNoerOptions['weakStrategy'],
            oneToOneStrategy:(panel.querySelector<HTMLSelectElement>('[data-er-opt="oneToOneStrategy"]')?.value||'embed') as ErToNoerOptions['oneToOneStrategy'],
            oneToManyStrategy:(panel.querySelector<HTMLSelectElement>('[data-er-opt="oneToManyStrategy"]')?.value||'ref') as ErToNoerOptions['oneToManyStrategy'],
            manyToManyStrategy:(panel.querySelector<HTMLSelectElement>('[data-er-opt="manyToManyStrategy"]')?.value||'ref-array') as ErToNoerOptions['manyToManyStrategy'],
            isaStrategy:(panel.querySelector<HTMLSelectElement>('[data-er-opt="isaStrategy"]')?.value||'discriminator') as ErToNoerOptions['isaStrategy']
          })
          const mode=()=>panel.querySelector<HTMLSelectElement>('[data-er-opt="applyMode"]')?.value||'append'
          const update=()=>{
            let seq=0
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
          for(const sel of panel.querySelectorAll('select'))sel.onchange=update
          cancelBtn.onclick=close
          applyBtn.onclick=async()=>{
            const currentEr=readErModel!()
            if(!currentEr||events.signal.aborted)return
            const replace=mode()==='replace'
            if(replace&&state.model.collections.length){
              const ok=await ui.confirm({
                title:WS.t('Replace current document model?','Sostituire il modello documentale corrente?','替换当前文档模型？'),
                message:WS.t('Existing collections will be replaced. You can undo this change in one step.','Le collezioni esistenti verranno sostituite. Puoi annullare in un solo passaggio.','当前集合将被替换，操作支持单步撤销。'),
                okLabel:WS.t('Replace','Sostituisci','替换'),
                danger:true
              })
              if(!ok||events.signal.aborted)return
            }
            const generated=erToNoerDraft(currentEr,readOpts(),util.uid)
            const nextCols=generated.model.collections as Collection[]
            if(replace){
              state.model.name=generated.model.name
              state.model.collections=nextCols
            }else{
              const existingNames=state.model.collections.map(c=>c.name)
              const offsetX=state.model.collections.length?Math.max(...state.model.collections.map(c=>c.x))+360:0
              for(const c of nextCols){
                c.name=util.uniqueName(c.name,existingNames)
                existingNames.push(c.name)
                c.x+=offsetX
              }
              state.model.collections.push(...nextCols)
            }
            state.sel=nextCols[0]?{cid:nextCols[0].id,fid:null,chid:null}:null
            dirty=true;pushNow();refresh();fitView()
            close()
            ui.toast(WS.t('Generated '+nextCols.length+' collections from ER model','Generate '+nextCols.length+' collezioni dal modello ER','已从 ER 模型生成 '+nextCols.length+' 个集合'),'ok')
          }
          update()
        }
      })
    }

    const renderStandardInspector=__EXAM__?undefined:function renderStandardInspector(collection:Collection,sel:Sel){
      // 0. Live BSON size estimator badge + Validate JSON modal button
      const bsonBox=document.createElement('div')
      bsonBox.className='insp-section'
      bsonBox.dataset.noerBson=''
      bsonBox.style.cssText='display:grid;gap:8px;padding:10px 0;border-bottom:1px solid var(--border)'
      const bsonRow=document.createElement('div')
      bsonRow.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap'
      const bsonText=document.createElement('div')
      bsonText.style.cssText='display:grid;gap:2px;min-width:0'
      const bsonLine=document.createElement('div')
      bsonLine.style.cssText='display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;color:var(--ink-2)'
      const bsonPill=document.createElement('span')
      bsonPill.style.cssText='font-size:10.5px;font-weight:700;padding:2px 7px;border-radius:999px'
      const bsonNums=document.createElement('span')
      bsonNums.style.cssText='font-family:var(--mono);font-size:11.5px'
      bsonLine.append(bsonPill,bsonNums)
      const bsonNote=document.createElement('small')
      bsonNote.className='hint'
      bsonText.append(bsonLine,bsonNote)
      const validateBtn=document.createElement('button')
      validateBtn.type='button'
      validateBtn.className='btn btn--sm'
      validateBtn.dataset.act='validate-json'
      validateBtn.textContent=WS.t('Validate JSON','Valida JSON','校验 JSON')
      validateBtn.onclick=e=>{e.stopPropagation();openValidateJsonModal?.(collection)}
      bsonRow.append(bsonText,validateBtn)
      bsonBox.append(bsonRow)
      const updateBsonBadge=()=>{
        const est=estimateBsonSize(collection as SchemaCollection)
        const riskText=est.risk==='high'
          ?WS.t('BSON High','BSON Alto','BSON 高风险')
          :est.risk==='medium'
            ?WS.t('BSON Med','BSON Medio','BSON 中风险')
            :WS.t('BSON Low','BSON Basso','BSON 低风险')
        bsonPill.textContent=riskText
        if(est.risk==='high'){bsonPill.style.background='var(--danger-soft)';bsonPill.style.color='var(--danger)'}
        else if(est.risk==='medium'){bsonPill.style.background='var(--amber-soft)';bsonPill.style.color='var(--amber)'}
        else{bsonPill.style.background='var(--ok-soft)';bsonPill.style.color='var(--ok)'}
        bsonNums.textContent=WS.t('Typ ','Tip ','约 ')+fmtBytes(est.typicalBytes)+' · '+WS.t('Max ','Max ','上限 ')+fmtBytes(est.maxBytes)
        if(est.unboundedPaths.length){
          bsonNote.textContent=WS.t('Unbounded array: ','Array illimitato: ','无上限数组：')+est.unboundedPaths.slice(0,3).join(', ')+(est.unboundedPaths.length>3?'…':'')
          bsonNote.style.display=''
        }else{
          bsonNote.textContent=WS.t('16 MB BSON limit headroom OK','Margine rispetto al limite BSON 16 MB','16 MB BSON 文档上限余量正常')
          bsonNote.style.display=''
        }
      }
      updateBsonBadge()
      const firstSection=viewRefs.noerTabInsp.querySelector('.insp-section')
      if(firstSection)firstSection.after(bsonBox)
      else viewRefs.noerTabInsp.append(bsonBox)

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
        const rowEl=viewRefs.noerTabInsp.querySelector<HTMLElement>('[data-list-field="'+CSS.escape(f.id)+'"]')
        if(!rowEl)continue
        const actWrap=document.createElement('div')
        actWrap.className='insp-actions'
        actWrap.dataset.embedRefActions=''
        actWrap.style.cssText='display:flex;gap:8px;flex-wrap:wrap;margin-top:6px'
        if(isRef){
          const btn=document.createElement('button')
          btn.type='button'
          btn.className='btn btn--sm'
          btn.dataset.act='convert-embed'
          btn.textContent=WS.t('Convert to embedded…','Converti in incorporato…','转为内嵌文档…')
          btn.onclick=e=>{e.stopPropagation();openConvertToEmbed?.(collection.id,entry.fid,entry.chid)}
          const extBtn=document.createElement('button')
          extBtn.type='button'
          extBtn.className='btn btn--sm'
          extBtn.dataset.act='extended-embed'
          extBtn.textContent=WS.t('Extended reference…','Riferimento esteso…','扩展引用快照…')
          extBtn.onclick=e=>{e.stopPropagation();openExtendedEmbedModal?.(collection.id,entry.dotPath)}
          actWrap.append(btn,extBtn)
        }
        if(isEmbed){
          const btn=document.createElement('button')
          btn.type='button'
          btn.className='btn btn--sm'
          btn.dataset.act='extract-collection'
          btn.textContent=WS.t('Extract to collection…','Estrai in collezione…','提取为独立集合…')
          btn.onclick=e=>{e.stopPropagation();openExtractToCollection?.(collection.id,entry.fid,entry.chid)}
          actWrap.append(btn)
        }
        rowEl.append(actWrap)
      }

      const activeField=selectedField
        ||(openConstraintId?flatFields.find(e=>e.field.id===openConstraintId)?.field:null)
        ||(flatFields.find(e=>e.field.name!=='_id')||flatFields[0])?.field||null

      if(activeField){
        const effectiveType=activeField.type==='array'?(activeField.itemType||'string'):activeField.type
        // 2. Collapsed Field Constraints block
        const cDetails=document.createElement('details')
        cDetails.dataset.fieldConstraints=''
        if(openConstraintId===activeField.id)cDetails.open=true
        cDetails.ontoggle=()=>{openConstraintId=cDetails.open?activeField.id:null}
        const cSum=document.createElement('summary')
        cSum.textContent=WS.t('Field constraints','Vincoli del campo','字段约束')+' · '+activeField.name
        const cBody=document.createElement('div')
        cBody.style.cssText='display:grid;gap:8px;margin-top:8px'
        if(!selectedField&&flatFields.length>1){
          const pickWrap=document.createElement('label')
          pickWrap.style.cssText='display:grid;gap:4px'
          const pickLabel=document.createElement('span')
          pickLabel.textContent=WS.t('Target field','Campo di destinazione','目标字段')
          const pickSel=document.createElement('select')
          for(const entry of flatFields){
            const opt=document.createElement('option')
            opt.value=entry.field.id
            opt.textContent=entry.label
            opt.selected=entry.field.id===activeField.id
            pickSel.append(opt)
          }
          pickSel.onchange=()=>{
            openConstraintId=pickSel.value
            renderInspector()
          }
          pickWrap.append(pickLabel,pickSel)
          cBody.append(pickWrap)
        }
        const commitConstraint=(instant=false)=>{
          updateBsonBadge()
          if(instant){dirty=true;pushNow();refresh({keepInspector:true,keepView:true})}
          else{schedulePush();refresh({keepInspector:true,keepView:true})}
        }
        const addCheck=(label:string,checked:boolean,onChange:(v:boolean)=>void,hintText?:string)=>{
          const wrap=document.createElement('label')
          wrap.style.cssText='display:flex;align-items:center;gap:6px;flex-wrap:wrap'
          const cb=document.createElement('input')
          cb.type='checkbox'
          cb.checked=checked
          cb.onchange=()=>{onChange(cb.checked);commitConstraint(true)}
          const span=document.createElement('span')
          span.textContent=label
          wrap.append(cb,span)
          if(hintText){
            const small=document.createElement('small')
            small.className='hint'
            small.textContent=hintText
            wrap.append(small)
          }
          cBody.append(wrap)
        }
        const addInput=(label:string,value:string,placeholder:string,onChange:(v:string)=>void,type='text')=>{
          const wrap=document.createElement('label')
          wrap.style.cssText='display:grid;gap:4px'
          const span=document.createElement('span')
          span.textContent=label
          const inp=document.createElement('input')
          inp.type=type
          inp.value=value
          inp.placeholder=placeholder
          inp.oninput=()=>onChange(inp.value)
          inp.onchange=()=>{dirty=true;pushNow();renderChecks?.()}
          wrap.append(span,inp)
          cBody.append(wrap)
          return {wrap,inp}
        }

        addCheck(WS.t('Nullable (allow null)','Nullabile (consenti null)','允许为 null'),!!activeField.nullable,v=>{activeField.nullable=v||undefined})

        if(activeField.type==='array'){
          if(activeField.itemType==='mixed'&&activeField.itemTypes?.length){
            const types=document.createElement('small')
            types.textContent=WS.t('Item types','Tipi degli elementi','数组元素类型')+' · '+activeField.itemTypes.join(' | ')
            cBody.append(types)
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
          addInput(WS.t('Min length','Lunghezza minima','最小长度'),activeField.minLength!=null?String(activeField.minLength):'','0',v=>{activeField.minLength=parseOptionalNum(v,true);commitConstraint()},'number').inp.min='0'
          addInput(WS.t('Max length','Lunghezza massima','最大长度'),activeField.maxLength!=null?String(activeField.maxLength):'','255',v=>{activeField.maxLength=parseOptionalNum(v,true);commitConstraint()},'number').inp.min='0'
          const patStatus=document.createElement('small')
          patStatus.style.color='var(--danger)'
          const updatePat=(v:string)=>{
            const trimmed=v
            activeField.pattern=trimmed||undefined
            if(trimmed){
              const res=safePattern(trimmed)
              patStatus.textContent=res.ok?'':res.reason
            }else patStatus.textContent=''
            commitConstraint()
          }
          const {wrap}=addInput(WS.t('Regex pattern','Espressione regolare','正则模式 (pattern)'),activeField.pattern||'','^[a-z0-9_-]+$',updatePat)
          if(activeField.pattern){
            const check=safePattern(activeField.pattern)
            if(!check.ok)patStatus.textContent=check.reason
          }
          wrap.append(patStatus)
          const fmtWrap=document.createElement('label')
          fmtWrap.style.cssText='display:grid;gap:4px'
          const fmtLabel=document.createElement('span')
          fmtLabel.textContent=WS.t('Format','Formato','语义格式 (format)')
          const fmtSel=document.createElement('select')
          for(const [val,txt] of [['',WS.t('(none)','(nessuno)','（无）')],['email','email'],['uri','uri'],['uuid','uuid'],['date','date'],['date-time','date-time'],['ipv4','ipv4'],['ipv6','ipv6'],['hostname','hostname']]){
            const o=document.createElement('option')
            o.value=val;o.textContent=txt;o.selected=(activeField.format||'')===val
            fmtSel.append(o)
          }
          fmtSel.onchange=()=>{activeField.format=fmtSel.value||undefined;commitConstraint(true)}
          fmtWrap.append(fmtLabel,fmtSel)
          cBody.append(fmtWrap)
        }
        if(activeField.type==='array'){
          addInput(WS.t('Min items','Elementi minimi','最少元素数'),activeField.minItems!=null?String(activeField.minItems):'','0',v=>{activeField.minItems=parseOptionalNum(v,true);commitConstraint()},'number').inp.min='0'
          addInput(WS.t('Max items','Elementi massimi','最多元素数'),activeField.maxItems!=null?String(activeField.maxItems):'','50',v=>{activeField.maxItems=parseOptionalNum(v,true);commitConstraint()},'number').inp.min='0'
          addCheck(WS.t('Unique items (within array)','Elementi univoci (nell’array)','数组内元素去重 (uniqueItems)'),!!activeField.uniqueItems,v=>{activeField.uniqueItems=v||undefined})
        }
        if(effectiveType==='object'){
          const apWrap=document.createElement('label')
          apWrap.style.cssText='display:grid;gap:4px'
          const apLabel=document.createElement('span')
          apLabel.textContent=WS.t('Additional properties','Proprietà aggiuntive','额外未声明字段')
          const apSel=document.createElement('select')
          const cur=activeField.additionalProperties===true?'true':activeField.additionalProperties===false?'false':''
          for(const [val,txt] of [['',WS.t('Default (schema default)','Predefinito','默认')],['true',WS.t('Allow','Consenti','允许')],['false',WS.t('Disallow (strict)','Vieta (rigido)','禁止（严格模式）')]]){
            const o=document.createElement('option')
            o.value=val;o.textContent=txt;o.selected=cur===val
            apSel.append(o)
          }
          apSel.onchange=()=>{
            activeField.additionalProperties=apSel.value==='true'?true:apSel.value==='false'?false:undefined
            commitConstraint(true)
          }
          apWrap.append(apLabel,apSel)
          cBody.append(apWrap)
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

        cDetails.append(cSum,cBody)
        viewRefs.noerTabInsp.append(cDetails)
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
        const idxDet=document.createElement('details')
        idxDet.dataset.noerIndexes=''
        if(openIndexes)idxDet.open=true
        idxDet.ontoggle=()=>{openIndexes=idxDet.open}
        const idxSum=document.createElement('summary')
        const idxList=collection.indexes||[]
        idxSum.textContent=WS.t('Indexes','Indici','集合索引')+' · '+idxList.length
        const idxBody=document.createElement('div')
        idxBody.style.cssText='display:grid;gap:8px;margin-top:8px'

        const esrTip=document.createElement('small')
        esrTip.className='hint'
        esrTip.textContent=WS.t(
          'ESR rule: order compound keys Equality → Sort → Range. Leading keys serve prefix queries.',
          'Regola ESR: ordina le chiavi composte Uguaglianza → Ordinamento → Intervallo.',
          'ESR 规则：复合索引键建议按 等值(E) → 排序(S) → 范围(R) 排列，最左前缀支持前置查询。'
        )
        idxBody.append(esrTip)

        const makePathSelect=(current:string,wildcardMode:boolean,onSelect:(v:string)=>void)=>{
          const sel=document.createElement('select')
          sel.style.cssText='min-width:0;flex:1'
          const opts=new Set<string>()
          if(wildcardMode){
            opts.add('$**')
            for(const e of dotPathEntries)if(e.effectiveType==='object')opts.add(e.path+'.$**')
          }
          for(const p of dotPathChoices)opts.add(p)
          if(current)opts.add(current)
          for(const p of opts){
            const o=document.createElement('option')
            o.value=p;o.textContent=p;o.selected=p===current
            sel.append(o)
          }
          sel.onchange=()=>onSelect(sel.value)
          return sel
        }

        idxList.forEach((idx,idxPos)=>{
          const card=document.createElement('div')
          card.style.cssText='border:1px solid var(--border);border-radius:var(--radius-sm);padding:8px;display:grid;gap:6px;background:var(--surface)'

          const top=document.createElement('div')
          top.style.cssText='display:flex;gap:6px;align-items:center'
          const kindSel=document.createElement('select')
          kindSel.style.cssText='min-width:94px'
          for(const k of INDEX_KINDS){
            const o=document.createElement('option')
            o.value=k;o.textContent=k;o.selected=idx.kind===k
            kindSel.append(o)
          }
          kindSel.onchange=()=>{
            const nextKind=kindSel.value as NoerIndexKind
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
          const nameInp=document.createElement('input')
          nameInp.type='text'
          nameInp.placeholder=WS.t('Index name (opt)','Nome indice (opz)','索引名（可选）')
          nameInp.value=idx.name||''
          nameInp.style.cssText='min-width:0;flex:1'
          nameInp.oninput=()=>{idx.name=nameInp.value.trim()||undefined;scheduleMeta()}
          const delIdx=document.createElement('button')
          delIdx.type='button'
          delIdx.className='btn btn--sm btn--danger'
          delIdx.textContent='✕'
          delIdx.title=WS.t('Delete index','Elimina indice','删除索引')
          delIdx.onclick=()=>{
            collection.indexes=(collection.indexes||[]).filter((_,i)=>i!==idxPos)
            if(!collection.indexes.length)delete collection.indexes
            commitMeta(true)
          }
          top.append(kindSel,nameInp,delIdx)
          card.append(top)

          // Index keys list
          idx.keys.forEach((k,kPos)=>{
            const kRow=document.createElement('div')
            kRow.style.cssText='display:flex;gap:6px;align-items:center'
            const fSel=makePathSelect(k.field,idx.kind==='wildcard',v=>{k.field=v;commitMeta(true)})
            const oSel=document.createElement('select')
            oSel.style.cssText='width:96px;flex:0 0 auto'
            for(const ord of INDEX_ORDERS){
              const o=document.createElement('option')
              o.value=String(ord.value);o.textContent=ord.label;o.selected=String(k.order)===String(ord.value)
              oSel.append(o)
            }
            oSel.onchange=()=>{
              k.order=oSel.value==='1'?1:oSel.value==='-1'?-1:(oSel.value as NoerIndexOrder)
              commitMeta(true)
            }
            kRow.append(fSel,oSel)
            if(idx.keys.length>1){
              const rmKey=document.createElement('button')
              rmKey.type='button'
              rmKey.className='btn btn--sm'
              rmKey.textContent='−'
              rmKey.title=WS.t('Remove key','Rimuovi chiave','移除键')
              rmKey.onclick=()=>{
                idx.keys.splice(kPos,1)
                commitMeta(true)
              }
              kRow.append(rmKey)
            }
            card.append(kRow)
          })

          // Flags & Add Key
          const flagsRow=document.createElement('div')
          flagsRow.style.cssText='display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:12px'
          const mkFlag=(lbl:string,checked:boolean,onChange:(v:boolean)=>void)=>{
            const w=document.createElement('label')
            w.style.cssText='display:inline-flex;align-items:center;gap:4px;cursor:pointer'
            const cb=document.createElement('input')
            cb.type='checkbox';cb.checked=checked
            cb.onchange=()=>{onChange(cb.checked);commitMeta(true)}
            const s=document.createElement('span');s.textContent=lbl
            w.append(cb,s)
            return w
          }
          flagsRow.append(
            mkFlag('unique',!!idx.unique,v=>{idx.unique=v||undefined}),
            mkFlag('sparse',!!idx.sparse,v=>{idx.sparse=v||undefined})
          )
          if(idx.kind!=='ttl'&&idx.kind!=='wildcard'){
            const addKeyBtn=document.createElement('button')
            addKeyBtn.type='button'
            addKeyBtn.className='btn btn--sm'
            addKeyBtn.style.marginLeft='auto'
            addKeyBtn.textContent=WS.t('+ Key','+ Chiave','+ 索引键')
            addKeyBtn.onclick=()=>{
              const used=new Set(idx.keys.map(k=>k.field))
              const nextField=dotPathChoices.find(p=>!used.has(p))||dotPathChoices[0]||'_id'
              const nextOrder:NoerIndexOrder=idx.kind==='text'?'text':idx.kind==='hashed'?'hashed':idx.kind==='2dsphere'?'2dsphere':1
              idx.keys.push({field:nextField,order:nextOrder})
              if(idx.kind==='single'&&idx.keys.length>1)idx.kind='compound'
              commitMeta(true)
            }
            flagsRow.append(addKeyBtn)
          }
          card.append(flagsRow)

          if(idx.kind==='ttl'){
            const ttlWrap=document.createElement('label')
            ttlWrap.style.cssText='display:grid;gap:4px;font-size:12px'
            const ttlLbl=document.createElement('span')
            ttlLbl.textContent=WS.t('expireAfterSeconds (TTL)','expireAfterSeconds (TTL)','过期秒数 (expireAfterSeconds)')
            const ttlInp=document.createElement('input')
            ttlInp.type='number';ttlInp.min='0';ttlInp.placeholder='86400'
            ttlInp.value=idx.expireAfterSeconds!==undefined?String(idx.expireAfterSeconds):''
            ttlInp.oninput=()=>{idx.expireAfterSeconds=parseOptionalNum(ttlInp.value,true);scheduleMeta()}
            ttlInp.onchange=()=>{commitMeta(false)}
            ttlWrap.append(ttlLbl,ttlInp)
            card.append(ttlWrap)
          }
          if(idx.kind==='partial'){
            const pfWrap=document.createElement('label')
            pfWrap.style.cssText='display:grid;gap:4px;font-size:12px'
            const pfLbl=document.createElement('span')
            pfLbl.textContent=WS.t('Partial filter expression (JSON)','Espressione filtro parziale (JSON)','部分索引过滤条件 (JSON)')
            const pfInp=document.createElement('input')
            pfInp.type='text';pfInp.placeholder='{"status":"active"}'
            pfInp.value=idx.partialFilter||''
            const pfErr=document.createElement('small')
            pfErr.style.color='var(--danger)'
            const checkPf=(raw:string)=>{
              if(!raw.trim()){pfErr.textContent='';return}
              try{
                const p=JSON.parse(raw)
                pfErr.textContent=p&&typeof p==='object'&&!Array.isArray(p)?'':WS.t('Must be a JSON object','Deve essere un oggetto JSON','必须为 JSON 对象')
              }catch{pfErr.textContent=WS.t('Invalid JSON','JSON non valido','JSON 格式无效')}
            }
            checkPf(pfInp.value)
            pfInp.oninput=()=>{idx.partialFilter=pfInp.value.trim()||undefined;checkPf(pfInp.value);scheduleMeta()}
            pfInp.onchange=()=>{commitMeta(false)}
            pfWrap.append(pfLbl,pfInp,pfErr)
            card.append(pfWrap)
          }
          idxBody.append(card)
        })

        const addIdxBtn=document.createElement('button')
        addIdxBtn.type='button'
        addIdxBtn.className='btn btn--sm'
        addIdxBtn.textContent=WS.t('＋ Add index','＋ Aggiungi indice','＋ 添加索引')
        addIdxBtn.onclick=()=>{
          const pickField=dotPathChoices.find(p=>p!=='_id')||dotPathChoices[0]||'_id'
          collection.indexes=collection.indexes||[]
          collection.indexes.push({
            id:util.uid('idx'),
            kind:'single',
            keys:[{field:pickField,order:1}]
          })
          openIndexes=true
          commitMeta(true)
        }
        idxBody.append(addIdxBtn)
        idxDet.append(idxSum,idxBody)
        viewRefs.noerTabInsp.append(idxDet)
      }

      // 4. Collection Shard Key section
      {
        const skDet=document.createElement('details')
        skDet.dataset.noerShard=''
        if(openShardKey)skDet.open=true
        skDet.ontoggle=()=>{openShardKey=skDet.open}
        const sk=collection.shardKey
        const skSum=document.createElement('summary')
        skSum.textContent=WS.t('Shard key','Chiave di sharding','分片键 (Shard Key)')
          +(sk?.fields?.length?' · '+sk.fields.map(f=>f.field+(f.strategy==='hashed'?':hashed':'')).join(', '):'')
        const skBody=document.createElement('div')
        skBody.style.cssText='display:grid;gap:8px;margin-top:8px'

        const skHint=document.createElement('small')
        skHint.className='hint'
        skHint.textContent=WS.t(
          'Pick high-cardinality fields for balanced chunks. Avoid ranged monotonic _id or timestamp keys.',
          'Scegli campi ad alta cardinalità per distribuire i chunk. Evita chiavi a intervallo monotone (_id/timestamp).',
          '选择高基数字段以均匀分片，避免对单调递增的 _id 或 timestamp 使用范围分片（ranged）。'
        )
        skBody.append(skHint)

        const skFields=sk?.fields||[]
        skFields.forEach((sf,sPos)=>{
          const row=document.createElement('div')
          row.style.cssText='display:flex;gap:6px;align-items:center'
          const fSel=document.createElement('select')
          fSel.style.cssText='min-width:0;flex:1'
          const opts=new Set(dotPathChoices)
          if(sf.field)opts.add(sf.field)
          for(const p of opts){
            const o=document.createElement('option')
            o.value=p;o.textContent=p;o.selected=p===sf.field
            fSel.append(o)
          }
          fSel.onchange=()=>{sf.field=fSel.value;commitMeta(true)}
          const stSel=document.createElement('select')
          stSel.style.cssText='width:96px;flex:0 0 auto'
          for(const [val,lbl] of [['ranged','ranged'],['hashed','hashed']] as const){
            const o=document.createElement('option')
            o.value=val;o.textContent=lbl;o.selected=sf.strategy===val
            stSel.append(o)
          }
          stSel.onchange=()=>{sf.strategy=stSel.value as 'ranged'|'hashed';commitMeta(true)}
          const rmBtn=document.createElement('button')
          rmBtn.type='button'
          rmBtn.className='btn btn--sm btn--danger'
          rmBtn.textContent='✕'
          rmBtn.onclick=()=>{
            if(!collection.shardKey)return
            collection.shardKey.fields.splice(sPos,1)
            if(!collection.shardKey.fields.length)delete collection.shardKey
            commitMeta(true)
          }
          row.append(fSel,stSel,rmBtn)
          skBody.append(row)
        })

        if(skFields.length){
          const uWrap=document.createElement('label')
          uWrap.style.cssText='display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer'
          const uCb=document.createElement('input')
          uCb.type='checkbox';uCb.checked=!!sk?.unique
          uCb.onchange=()=>{
            if(collection.shardKey)collection.shardKey.unique=uCb.checked||undefined
            commitMeta(true)
          }
          const uLbl=document.createElement('span')
          uLbl.textContent=WS.t('Unique shard key','Chiave di sharding univoca','唯一分片键 (unique)')
          uWrap.append(uCb,uLbl)
          skBody.append(uWrap)
        }

        const skAct=document.createElement('div')
        skAct.style.cssText='display:flex;gap:8px;flex-wrap:wrap'
        const addSkBtn=document.createElement('button')
        addSkBtn.type='button'
        addSkBtn.className='btn btn--sm'
        addSkBtn.textContent=WS.t('＋ Add shard field','＋ Aggiungi campo sharding','＋ 添加分片字段')
        addSkBtn.onclick=()=>{
          const used=new Set((collection.shardKey?.fields||[]).map(f=>f.field))
          const pick=dotPathChoices.find(p=>!used.has(p)&&p!=='_id')||dotPathChoices.find(p=>!used.has(p))||'_id'
          collection.shardKey=collection.shardKey||{fields:[]}
          collection.shardKey.fields.push({field:pick,strategy:pick==='_id'?'hashed':'ranged'})
          openShardKey=true
          commitMeta(true)
        }
        skAct.append(addSkBtn)
        if(skFields.length){
          const clrBtn=document.createElement('button')
          clrBtn.type='button'
          clrBtn.className='btn btn--sm'
          clrBtn.textContent=WS.t('Clear','Cancella','清除')
          clrBtn.onclick=()=>{delete collection.shardKey;commitMeta(true)}
          skAct.append(clrBtn)
        }
        skBody.append(skAct)
        skDet.append(skSum,skBody)
        viewRefs.noerTabInsp.append(skDet)
      }

      // 5. Schema Options & Polymorphic Variants (oneOf) section
      {
        const soDet=document.createElement('details')
        soDet.dataset.noerSchemaOpts=''
        if(openSchemaOpts)soDet.open=true
        soDet.ontoggle=()=>{openSchemaOpts=soDet.open}
        const varList=collection.variants||[]
        const soSum=document.createElement('summary')
        soSum.textContent=WS.t('Schema options & variants (oneOf)','Opzioni schema e varianti (oneOf)','模式选项与多态变体 (oneOf)')
          +(varList.length?' · '+varList.length:'')
        const soBody=document.createElement('div')
        soBody.style.cssText='display:grid;gap:8px;margin-top:8px'

        const addOptSelect=(label:string,value:string,choices:[string,string][],onChange:(v:string)=>void)=>{
          const w=document.createElement('label')
          w.style.cssText='display:grid;gap:4px;font-size:12px'
          const s=document.createElement('span');s.textContent=label
          const sel=document.createElement('select')
          for(const [val,txt] of choices){
            const o=document.createElement('option')
            o.value=val;o.textContent=txt;o.selected=value===val
            sel.append(o)
          }
          sel.onchange=()=>onChange(sel.value)
          w.append(s,sel)
          soBody.append(w)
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

        // Discriminator input + datalist of top-level fields
        const discWrap=document.createElement('label')
        discWrap.style.cssText='display:grid;gap:4px;font-size:12px'
        const discLbl=document.createElement('span')
        discLbl.textContent=WS.t('Polymorphic discriminator field','Campo discriminatore polimorfico','多态判别字段 (discriminator)')
        const dlId='nk-disc-'+collection.id
        const dl=document.createElement('datalist')
        dl.id=dlId
        for(const f of collection.fields){
          const o=document.createElement('option')
          o.value=f.name
          dl.append(o)
        }
        const discInp=document.createElement('input')
        discInp.type='text'
        discInp.setAttribute('list',dlId)
        discInp.placeholder='_type'
        discInp.value=collection.discriminator||''
        discInp.oninput=()=>{collection.discriminator=discInp.value.trim()||undefined;scheduleMeta()}
        discInp.onchange=()=>{commitMeta(true)}
        discWrap.append(discLbl,discInp,dl)
        soBody.append(discWrap)

        // Polymorphic variants editor
        const varHead=document.createElement('div')
        varHead.style.cssText='font-size:12px;font-weight:600;color:var(--ink-2);margin-top:4px'
        varHead.textContent=WS.t('Polymorphic variants (oneOf)','Varianti polimorfiche (oneOf)','多态变体分支 (oneOf)')
        soBody.append(varHead)

        const allTypeChoices=fieldTypes()
        varList.forEach((v,vIdx)=>{
          const vCard=document.createElement('div')
          vCard.style.cssText='border:1px solid var(--border);border-radius:var(--radius-sm);padding:8px;display:grid;gap:6px;background:var(--surface)'

          const vTop=document.createElement('div')
          vTop.style.cssText='display:flex;gap:6px;align-items:center'
          const valInp=document.createElement('input')
          valInp.type='text';valInp.placeholder=WS.t('Discriminator value','Valore discriminatore','判别值（如 Vip）')
          valInp.value=v.value||''
          valInp.style.cssText='min-width:0;flex:1'
          valInp.oninput=()=>{v.value=valInp.value;scheduleMeta()}
          valInp.onchange=()=>{commitMeta(true)}
          const lblInp=document.createElement('input')
          lblInp.type='text';lblInp.placeholder=WS.t('Label (opt)','Etichetta (opz)','标签（可选）')
          lblInp.value=v.label||''
          lblInp.style.cssText='min-width:0;flex:1'
          lblInp.oninput=()=>{v.label=lblInp.value.trim()||undefined;scheduleMeta()}
          const delVar=document.createElement('button')
          delVar.type='button';delVar.className='btn btn--sm btn--danger';delVar.textContent='✕'
          delVar.title=WS.t('Delete variant','Elimina variante','删除变体')
          delVar.onclick=()=>{
            collection.variants=(collection.variants||[]).filter((_,i)=>i!==vIdx)
            if(!collection.variants.length)delete collection.variants
            commitMeta(true)
          }
          vTop.append(valInp,lblInp,delVar)
          vCard.append(vTop)

          ;(v.fields||[]).forEach((vf,fIdx)=>{
            const fRow=document.createElement('div')
            fRow.style.cssText='display:flex;gap:6px;align-items:center;flex-wrap:wrap'
            const fnInp=document.createElement('input')
            fnInp.type='text';fnInp.placeholder=WS.t('Field name','Nome campo','字段名')
            fnInp.value=vf.name||''
            fnInp.style.cssText='min-width:80px;flex:1'
            fnInp.oninput=()=>{vf.name=fnInp.value;scheduleMeta()}
            fnInp.onchange=()=>{commitMeta(true)}
            const ftSel=document.createElement('select')
            ftSel.style.cssText='width:96px;flex:0 0 auto'
            for(const tOpt of allTypeChoices){
              const o=document.createElement('option')
              o.value=tOpt.id;o.textContent=tOpt.id;o.selected=vf.type===tOpt.id
              ftSel.append(o)
            }
            ftSel.onchange=()=>{
              vf.type=ftSel.value
              if(vf.type==='array'&&!vf.itemType)vf.itemType='string'
              commitMeta(true)
            }
            const reqLbl=document.createElement('label')
            reqLbl.style.cssText='display:inline-flex;align-items:center;gap:3px;font-size:11.5px;cursor:pointer'
            const reqCb=document.createElement('input')
            reqCb.type='checkbox';reqCb.checked=!!vf.required
            reqCb.onchange=()=>{vf.required=reqCb.checked;commitMeta(true)}
            const reqTxt=document.createElement('span')
            reqTxt.textContent=WS.t('Req','Obb','必填')
            reqLbl.append(reqCb,reqTxt)
            const rmVf=document.createElement('button')
            rmVf.type='button';rmVf.className='btn btn--sm';rmVf.textContent='−'
            rmVf.onclick=()=>{v.fields.splice(fIdx,1);commitMeta(true)}
            fRow.append(fnInp,ftSel,reqLbl,rmVf)
            vCard.append(fRow)
          })

          const addVfBtn=document.createElement('button')
          addVfBtn.type='button';addVfBtn.className='btn btn--sm'
          addVfBtn.textContent=WS.t('＋ Variant field','＋ Campo variante','＋ 变体字段')
          addVfBtn.onclick=()=>{
            v.fields=v.fields||[]
            v.fields.push({
              id:util.uid('fld'),
              name:util.uniqueName('attr',v.fields.map(x=>x.name)),
              type:'string',
              required:true
            })
            commitMeta(true)
          }
          vCard.append(addVfBtn)
          soBody.append(vCard)
        })

        const addVarBtn=document.createElement('button')
        addVarBtn.type='button';addVarBtn.className='btn btn--sm'
        addVarBtn.textContent=WS.t('＋ Add variant','＋ Aggiungi variante','＋ 添加多态变体')
        addVarBtn.onclick=()=>{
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
        }
        soBody.append(addVarBtn)
        soDet.append(soSum,soBody)
        viewRefs.noerTabInsp.append(soDet)
      }

      // 6. Export Schema panel (fixed spacing between buttons + JSON Schema / MongoDB preview toggle)
      const panel=document.createElement('details')
      panel.dataset.schemaExport=''
      if(openSchemaExport)panel.open=true
      panel.ontoggle=()=>{openSchemaExport=panel.open}
      const title=document.createElement('summary')
      title.textContent=WS.t('Export schema','Esporta schema','导出验证模式')+' · '+collection.name
      const actionsWrap=document.createElement('div')
      actionsWrap.className='insp-actions nk-schema-export-actions'
      actionsWrap.style.cssText='display:grid;gap:8px;margin-top:8px'
      const previewBar=document.createElement('div')
      previewBar.setAttribute('role','group')
      previewBar.setAttribute('aria-label',WS.t('Schema preview format','Formato anteprima schema','预览模式格式'))
      previewBar.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-top:10px'
      const previewHost=document.createElement('div')
      previewHost.dataset.schemaPreviewBody=''
      previewHost.style.cssText='margin-top:8px;display:grid;gap:6px;min-width:0'
      panel.append(title,actionsWrap,previewBar,previewHost)
      const keys=collectionKeyMap()
      const previewButtons:HTMLButtonElement[]=[]
      const renderSchemaPreview=()=>{
        for(const btn of previewButtons){
          const isMongo=btn.dataset.schemaPreview==='mongo'
          const active=isMongo===schemaPreviewMongo
          btn.className=active?'btn btn--sm btn--primary':'btn btn--sm'
          btn.setAttribute('aria-pressed',String(active))
        }
        previewHost.replaceChildren()
        try{
          const {schema,notes}=collectionSchemaWithNotes(collection as SchemaCollection,schemaPreviewMongo,keys)
          if(notes.length){
            const noteEl=document.createElement('div')
            noteEl.className='hint'
            noteEl.style.cssText='display:grid;gap:4px;max-height:140px;overflow:auto'
            for(const note of notes){
              const line=document.createElement('small')
              line.textContent='• '+note
              noteEl.append(line)
            }
            previewHost.append(noteEl)
          }else{
            const emptyNote=document.createElement('small')
            emptyNote.className='hint'
            emptyNote.textContent=WS.t('No compatibility notes for this target.','Nessuna nota di compatibilità per questo formato.','当前导出格式无额外兼容说明。')
            previewHost.append(emptyNote)
          }
          const pre=document.createElement('pre')
          pre.className='code'
          pre.style.cssText='margin:0;white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto;font-size:11px'
          pre.textContent=JSON.stringify(schema,null,2)
          previewHost.append(pre)
        }catch(error){
          const errEl=document.createElement('small')
          errEl.style.color='var(--danger)'
          errEl.textContent=WS.t('Error: ','Errore: ','错误：')+(error instanceof Error?error.message:String(error))
          previewHost.append(errEl)
        }
      }
      for(const mongo of [false,true]){
        const pBtn=document.createElement('button')
        pBtn.type='button'
        pBtn.dataset.schemaPreview=mongo?'mongo':'json'
        pBtn.style.cssText='min-width:0;justify-content:center;text-align:center'
        pBtn.textContent=mongo?'MongoDB':'JSON 2020-12'
        pBtn.title=mongo?'MongoDB $jsonSchema':'JSON Schema 2020-12'
        pBtn.onclick=()=>{
          schemaPreviewMongo=mongo
          renderSchemaPreview()
        }
        previewButtons.push(pBtn)
        previewBar.append(pBtn)
      }
      for(const mongo of [false,true]){
        const button=document.createElement('button')
        button.type='button'
        button.className='btn'
        button.textContent=mongo?'MongoDB $jsonSchema':'JSON Schema 2020-12'
        button.onclick=()=>{
          schemaPreviewMongo=mongo
          renderSchemaPreview()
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
        actionsWrap.append(button)
      }
      renderSchemaPreview()
      viewRefs.noerTabInsp.append(panel)
    }

    function renderInspector() {
      if(!__EXAM__)viewRefs.noerTabInsp.querySelectorAll('[data-field-constraints],[data-embed-ref-actions],[data-schema-export],[data-noer-bson],[data-noer-indexes],[data-noer-shard],[data-noer-schema-opts]').forEach(el=>el.remove())
      nkInspector.noer(viewRefs.noerTabInsp,state.model.collections,state.sel,state.refMode,fieldTypes(),ITEM_TYPES,hasChildren,state.sel?allRefs():[],WS.t);
      if(__EXAM__||!state.sel)return
      const collection=getCol(state.sel.cid)
      if(collection)renderStandardInspector?.(collection,state.sel)
    }

    /* ---------------- 检查 ---------------- */
    const checks=__EXAM__?undefined:function checks() {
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
              const tgt = getCol(f.ref);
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
                    const tgt=getCol(child.ref)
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
        if (r.target && r.cid === r.target) info(WS.t('Collection "'+(getCol(r.cid) || {}).name+'" self-references via "'+r.name+'" (e.g. hierarchy).','La collezione "'+(getCol(r.cid) || {}).name+'" si autoreferenzia tramite "'+r.name+'".','集合「' + (getCol(r.cid) || {}).name + '」存在自引用字段「' + r.name + '」（例如树形结构）。'), { cid: r.cid, fid: r.fid, ...(r.chid?{chid:r.chid}:{}) });
      });
      // 双向引用提示（包含嵌套引用）
      const pairs:Record<string,Ref[]>=Object.create(null);
      refs.forEach(function (r) {
        if (!r.target || r.cid === r.target || !getCol(r.target)) return;
        const key = [r.cid, r.target].sort().join('|');
        pairs[key] = pairs[key] || [];
        pairs[key].push(r);
      });
      Object.keys(pairs).forEach(function (k) {
        const list = pairs[k];
        const cids:Record<string,boolean>=Object.create(null);
        list.forEach(function (r) { cids[r.cid] = true; });
        if (Object.keys(cids).length > 1) warn(WS.t('Bidirectional reference between collections ('+list.map(r=>(getCol(r.cid)?.name||'?')+'.'+r.name).join(', ')+'); document models usually keep one direction.','Riferimento bidirezionale tra collezioni ('+list.map(r=>(getCol(r.cid)?.name||'?')+'.'+r.name).join(', ')+'); nei modelli documentali di solito basta una direzione.','两个集合之间存在双向引用（' + list.map(function (r) { const c = getCol(r.cid); return (c ? c.name : '?') + '.' + r.name; }).join('、') + '），文档模型里通常只需要单向引用。'), { cid: list[0].cid, fid: list[0].fid, ...(list[0].chid?{chid:list[0].chid}:{}) });
      });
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
      saveDraft();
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
        confirmRemoval(WS.t,message).then(ok=>{
          if(events.signal.aborted||!ok||getCol(cid)!==c)return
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
      const adj:Record<string,string[]>=Object.create(null);
      cs.forEach(function (c) {
        const g = geo[c.id] || { w: 250, h: 140 };
        byId[c.id] = { w: g.w, h: g.h };
        adj[c.id] = [];
      });
      allRefs().forEach(function (r) {
        if (!r.target || !byId[r.cid] || !byId[r.target] || r.cid === r.target) return;
        if (adj[r.cid].indexOf(r.target) < 0) adj[r.cid].push(r.target);
        if (adj[r.target].indexOf(r.cid) < 0) adj[r.target].push(r.cid);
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
      const file=await DDB.io.pickFile('.json,application/json')
      if(!file||events.signal.aborted)return
      try{
        if(file.text.length>1_000_000)throw Error('≤ 1 MB')
        const {fields,lines}=inferDocuments(JSON.parse(file.text),util.uid)
        const ok=await ui.confirm({
          title:WS.t('Add a collection from JSON?','Aggiungere una collezione da JSON?','从 JSON 添加集合？'),
          message:WS.t('Samples validated. All fields are optional. Review mixed types.','Campioni validati. Tutti i campi sono facoltativi. Verifica i tipi misti.','原始样例已通过验证。所有字段默认为可选，请检查混合类型。')+'\n'+lines.join('\n'),
          okLabel:WS.t('Add','Aggiungi','添加'),danger:false
        })
        if(!ok||events.signal.aborted)return
        const point=viewCenterWorld()
        const col=newCollection(util.uniqueName(util.ident(file.name.replace(/\.json$/i,''))||'collection',state.model.collections.map(c=>c.name)),point.x,point.y)
        col.fields=fields
        state.model.collections.push(col)
        state.sel={cid:col.id,fid:null,chid:null}
        dirty=true;pushNow();refresh();centerCol(col.id)
      }catch{ui.toast(WS.t('Check JSON samples','Controlla i documenti JSON','请检查 JSON 样本')+' · ≤ 1 MB / 1000 × 250','err')}
    }
    function importJSON() {
      DDB.io.pickFile('.json,application/json').then(function (res) {
        if(events.signal.aborted)return
        if (!res) return;
        try {
          const m = JSON.parse(res.text);
          if (!m || !Array.isArray(m.collections)) throw new Error('缺少 collections');
          state.model = normalize(m);
          state.sel = null;
          history.reset();
          refresh();
          fitView();
          ui.toast(WS.t('Imported '+state.model.collections.length+' collections','Importate '+state.model.collections.length+' collezioni','已导入 ' + state.model.collections.length + ' 个集合'), 'ok');
        } catch (e) {
          ui.toast(WS.t('Invalid document model','Modello di documenti non valido','文档模型无效'), 'err');
        }
      });
    }
    function save() {
      DDB.ui.prompt({ title: WS.t('Save document model','Salva modello documentale','保存文档模型'), label: WS.t('Name','Nome','名称'), value: state.model.name || 'Untitled document model' }).then(function (name) {
        if(events.signal.aborted)return
        if (!name) return;
        state.model.name = name;
        if (DDB.store.save('noer', name, state.model)) ui.toast(WS.t('Saved locally: ','Salvato nel browser: ','已保存到浏览器：') + name, 'ok');
        else ui.toast(WS.t('Save failed (storage unavailable)','Salvataggio non riuscito','保存失败（浏览器存储不可用）'), 'err');
        refresh();
      });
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
          remove(name,close){
            if(events.signal.aborted)return
            DDB.store.remove('noer',name)
            close()
            ui.toast(WS.t('Deleted saved model','Modello eliminato','已删除存档'))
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
    listen('click', function (e) {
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
          ui.modal({title:mode,wide:true,body:'<div data-paradigm></div>',onMount(panel,close){
            paradigmEditor(panel,mode,all,fresh,util.uid,WS.t,(next,original)=>{
              if(events.signal.aborted||state.model.collections!==all)return
              if(original)Object.assign(original,next)
              else all.push(next as Collection)
              state.sel={cid:next.id,fid:null,chid:null}
              dirty=true;pushNow();close();refresh();centerCol(next.id)
            })
          }})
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
    });

    listen('input', function (e) {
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
    });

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
      const r = canvasEl.getBoundingClientRect();
      const f = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      zoomAt(e.clientX - r.left, e.clientY - r.top, f);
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
    listen('dblclick', function (e) {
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
    });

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
      } else if (restored) {
        initialFit=window.setTimeout(fitView,60);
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

    /* 触屏双指缩放（手机 / 平板） */
    bindPinch(canvasEl,state,2.4,gesture.interrupt,()=>{applyView();renderEdges()},events.signal)
    return function unmount() {
      clearTimeout(initialFit);events.abort();drafts.dispose();
      steps.cancel();
      updateMap.destroy();
      cards?.destroy();
      raster?.destroy();
      root.replaceChildren();
    };
  }
  DDB.registerTool('noer', { title: 'noER · 文档数据库设计', mount: editorLifetime(mount) });
})();
