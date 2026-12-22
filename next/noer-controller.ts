import {fields,parentField} from './field-tree'
import {convertRefToEmbed,documentSchemaWithNotes,erToNoerDraft,extractEmbedToCollection,inferDocuments,safePattern,type Collection as SchemaCollection,type ErInputModel,type ErToNoerOptions,type Field as SchemaField,type NoerSource} from './noer-schema'
import {confirmRemoval} from './removal'
import {linkInk} from './link-ink'
import {beforeDocuments,traceReference} from './tool-feedback'
import {dialogOpen} from './dialog-open'
import {savedModels} from './saved-models'
import {cardView} from './card-view'
import {editorLifetime} from './editor-lifetime'
import {bindPinch} from './card-pinch'
import {bindCards} from './card-pointer'
import {referenceLabels,validation} from './editor-feedback'
declare const nkBindEditorKeys:typeof import("./keymap").bindBoardKeys
import {cardEdges,type CardPath} from './card-edges'
import {editorPending,editorHistory} from './editor-pending'
export {}
declare const __EXAM__:boolean
type XY={x:number,y:number}
type View=XY&{s:number}
type Field=Omit<SchemaField,'id'|'children'>&{id:string,children?:Field[]}
type Collection=XY&{id:string,name:string,fields:Field[],sources?:NoerSource[]}
type Model={version?:number,name:string,collections:Collection[]}
type Sel={cid:string,fid:string|null,chid:string|null}
type State={model:Model,view:View,sel:Sel|null,tab:string,refMode:boolean,refFrom:string|null}
type Draft=Pick<State,'model'|'view'>
type Ref={cid:string,fid:string,chid?:string,target?:string,name:string}
type Target={cid:string,fid?:string,chid?:string}
type Issue={level:'err'|'warn'|'info',msg:string,target?:Target}
type Refresh={keepView?:boolean,keepInspector?:boolean}
type History={canUndo():boolean,canRedo():boolean,undo():boolean,redo():boolean,push():void,reset():void}
type UID=(kind:string)=>string
type Unique=(base:string,taken:string[])=>string
type Translate=(en:string,it:string,zh:string)=>string
type Layer={view:()=>void,destroy:()=>void}
declare const WS:{t:Translate,beginModel:(kind:string,m:Model)=>void}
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
  io:{pickFile:(accept:string)=>Promise<{name:string,text:string}|null>}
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
    let samplesBtn:HTMLButtonElement|undefined,fromErBtn:HTMLButtonElement|undefined
    if(!__EXAM__){
      const filePop=root.querySelector('.dd-file-pop')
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
    window.addEventListener('ddb:lang',()=>{
      if(samplesBtn)samplesBtn.textContent=WS.t('Infer from JSON samples','Da documenti JSON','从 JSON 样本推断')
      if(fromErBtn)fromErBtn.textContent=WS.t('From ER model…','Da modello ER…','从 ER 模型生成…')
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
          if (sc.id === tc.id) {
            const x = gs.x + gs.w, y = gs.y + 40;
            const d = 'M' + x + ',' + y + ' C' + (x + 90) + ',' + (y - 40) + ' ' + (x + 90) + ',' + (y + 70) + ' ' + x + ',' + (y + 50);
            paths.push({d,role:'reference'})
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
          const active = state.sel && state.sel.cid === sc.id && state.sel.fid === r.fid;
          paths.push({role:active?'active':'reference',d:'M'+sp.x+','+sp.y+' L'+tp.x+','+tp.y})
          if(newRef===r.fid)traceReference(worldEl,paths[paths.length-1].d)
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
    const numericTypes=new Set(['integer','long','double','decimal128','number','timestamp'])
    const stringTypes=new Set(['string','objectId','uuid','date','binary'])
    const parseScalarValue=(raw:string,kind:string):unknown=>{
      const s=raw.trim()
      if(!s)return undefined
      if(s==='null')return null
      if(kind==='boolean'||s==='true'||s==='false')return s==='true'?true:s==='false'?false:s
      if(numericTypes.has(kind)){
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

    function openConvertToEmbed(cid:string,fid:string,chid?:string){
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

    function openExtractToCollection(cid:string,fid:string,chid?:string){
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

    function readErModel():ErInputModel|null{
      const raw=DDB.room.active
        ?(DDB.room.currentER?.()||(DDB.room.initial?.('er') as {model?:ErInputModel}|null)?.model)
        :(DDB.draft.load('er') as unknown as {model?:ErInputModel}|null)?.model
      return raw&&Array.isArray(raw.entities)&&raw.entities.length?raw:null
    }

    function openFromErWizard(){
      const erModel=readErModel()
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
            const currentEr=readErModel()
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

    function renderInspector() {
      viewRefs.noerTabInsp.querySelectorAll('[data-field-constraints],[data-embed-ref-actions],[data-schema-export]').forEach(el=>el.remove())
      nkInspector.noer(viewRefs.noerTabInsp,state.model.collections,state.sel,state.refMode,fieldTypes(),ITEM_TYPES,hasChildren,state.sel?allRefs():[],WS.t);
      if(__EXAM__||!state.sel)return
      const collection=getCol(state.sel.cid)
      if(!collection)return

      // Locate selected field (top-level or nested) for constraints; attach embed/ref buttons onto matching field rows.
      const selField=state.sel.fid?findField(collection.id,state.sel.fid):null
      const selectedField=selField?(state.sel.chid?fields(selField.children||[]).find(x=>x.id===state.sel!.chid)||null:selField):null
      const flatFields:{field:Field,fid:string,chid?:string,label:string}[]=[]
      for(const top of collection.fields){
        flatFields.push({field:top,fid:top.id,label:top.name})
        const walk=(node:Field,prefix:string,depth:number)=>{
          if(depth>32)return
          for(const ch of node.children||[]){
            const path=prefix+'.'+ch.name
            flatFields.push({field:ch,fid:top.id,chid:ch.id,label:path})
            if(hasChildren(ch))walk(ch,path+(ch.type==='array'?'[]':''),depth+1)
          }
        }
        if(hasChildren(top))walk(top,top.name+(top.type==='array'?'[]':''),1)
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
          btn.onclick=e=>{e.stopPropagation();openConvertToEmbed(collection.id,entry.fid,entry.chid)}
          actWrap.append(btn)
        }
        if(isEmbed){
          const btn=document.createElement('button')
          btn.type='button'
          btn.className='btn btn--sm'
          btn.dataset.act='extract-collection'
          btn.textContent=WS.t('Extract to collection…','Estrai in collezione…','提取为独立集合…')
          btn.onclick=e=>{e.stopPropagation();openExtractToCollection(collection.id,entry.fid,entry.chid)}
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

        if(numericTypes.has(effectiveType)){
          addInput(WS.t('Minimum','Minimo','最小值'),activeField.minimum!=null?String(activeField.minimum):'','0',v=>{activeField.minimum=parseOptionalNum(v);commitConstraint()},'number')
          addInput(WS.t('Maximum','Massimo','最大值'),activeField.maximum!=null?String(activeField.maximum):'','100',v=>{activeField.maximum=parseOptionalNum(v);commitConstraint()},'number')
          addInput(WS.t('Exclusive minimum','Minimo esclusivo','严格下界 (>)'),activeField.exclusiveMinimum!=null?String(activeField.exclusiveMinimum):'','',v=>{activeField.exclusiveMinimum=parseOptionalNum(v);commitConstraint()},'number')
          addInput(WS.t('Exclusive maximum','Massimo esclusivo','严格上界 (<)'),activeField.exclusiveMaximum!=null?String(activeField.exclusiveMaximum):'','',v=>{activeField.exclusiveMaximum=parseOptionalNum(v);commitConstraint()},'number')
        }
        if(stringTypes.has(effectiveType)){
          addInput(WS.t('Min length','Lunghezza minima','最小长度'),activeField.minLength!=null?String(activeField.minLength):'','0',v=>{activeField.minLength=parseOptionalNum(v,true);commitConstraint()},'number')
          addInput(WS.t('Max length','Lunghezza massima','最大长度'),activeField.maxLength!=null?String(activeField.maxLength):'','255',v=>{activeField.maxLength=parseOptionalNum(v,true);commitConstraint()},'number')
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
          addInput(WS.t('Min items','Elementi minimi','最少元素数'),activeField.minItems!=null?String(activeField.minItems):'','0',v=>{activeField.minItems=parseOptionalNum(v,true);commitConstraint()},'number')
          addInput(WS.t('Max items','Elementi massimi','最多元素数'),activeField.maxItems!=null?String(activeField.maxItems):'','50',v=>{activeField.maxItems=parseOptionalNum(v,true);commitConstraint()},'number')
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

      // 3. Export Schema panel (fixed spacing between buttons!)
      const panel=document.createElement('details')
      panel.dataset.schemaExport=''
      const title=document.createElement('summary')
      title.textContent=WS.t('Export schema','Esporta schema','导出验证模式')+' · '+collection.name
      const actionsWrap=document.createElement('div')
      actionsWrap.className='insp-actions nk-schema-export-actions'
      actionsWrap.style.cssText='display:grid;gap:8px;margin-top:8px'
      panel.append(title,actionsWrap)
      const keys=new Map(state.model.collections.map(c=>[c.id,(c.fields.find(f=>f.name==='_id')??c.fields.find(f=>f.key))?.type||'objectId']))
      for(const mongo of [false,true]){
        const button=document.createElement('button')
        button.type='button'
        button.className='btn'
        button.textContent=mongo?'MongoDB $jsonSchema':'JSON Schema 2020-12'
        button.onclick=()=>{
          try{
            const {schema,notes}=documentSchemaWithNotes(collection.fields as SchemaField[],mongo,keys,collection.name)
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
      try{
        const previewNotes=documentSchemaWithNotes(collection.fields as SchemaField[],false,keys,collection.name).notes
        if(previewNotes.length){
          const noteEl=document.createElement('div')
          noteEl.className='hint'
          noteEl.style.cssText='margin-top:8px;display:grid;gap:4px'
          for(const note of previewNotes.slice(0,4)){
            const line=document.createElement('small')
            line.textContent='• '+note
            noteEl.append(line)
          }
          panel.append(noteEl)
        }
      }catch{}
      viewRefs.noerTabInsp.append(panel)
    }

    /* ---------------- 检查 ---------------- */
    const checks=__EXAM__?undefined:function checks() {
      const out:Issue[] = [];
      const err = function (m:string,t?:Target) { out.push({ level: 'err', msg: m, target: t }); };
      const warn = function (m:string,t?:Target) { out.push({ level: 'warn', msg: m, target: t }); };
      const info = function (m:string,t?:Target) { out.push({ level: 'info', msg: m, target: t }); };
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
        c.fields.forEach(function (f) {
          const ft = { cid: c.id, fid: f.id };
          const fl = f.name || WS.t('(Unnamed field)','(Campo senza nome)','（未命名字段）');
          if (!f.name || !f.name.trim()) err(WS.t('Collection "'+label+'" has an unnamed field.','La collezione "'+label+'" contiene un campo senza nome.','集合「' + label + '」存在未命名字段。'), ft);
          else if (fnames[f.name.toLowerCase()]) err(WS.t('Duplicate field "'+f.name+'" in collection "'+label+'".','Campo duplicato "'+f.name+'" nella collezione "'+label+'".','集合「' + label + '」字段名重复：「' + f.name + '」。'), ft);
          else fnames[f.name.toLowerCase()] = true;
          if (f.required) requiredCount += 1;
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
            if (!f.itemType) warn(WS.t('Array field "'+label+'.'+fl+'" has no item type specified.','Il campo array "'+label+'.'+fl+'" non specifica il tipo degli elementi.','数组字段「' + label + '.' + fl + '」没有指定元素类型。'), ft);
            if (f.itemType === 'object' && !(f.children || []).length) warn(WS.t('Array of objects "'+label+'.'+fl+'" has no element structure yet.','L\'array di oggetti "'+label+'.'+fl+'" non definisce ancora la struttura degli elementi.','文档数组字段「' + label + '.' + fl + '」还没有描述元素结构。'), ft);
          }
          if(hasChildren(f)){
            const visit=(node:Field,path:string,depth:number)=>{
              if(depth>32)return
              const seen=new Set<string>()
              for(const child of node.children||[]){
                const name=child.name.trim().toLowerCase()
                const childPath=path+'.'+child.name
                if(seen.has(name))err(WS.t('Duplicate field','Campo duplicato','字段重复')+' · '+childPath,{...ft,chid:child.id})
                seen.add(name)
                if(hasChildren(child))visit(child,childPath+(child.type==='array'?'[]':''),depth+1)
              }
            }
            visit(f,label+'.'+fl,0)
          }
          if(f.minimum!=null&&f.maximum!=null&&f.minimum>f.maximum)err(label+'.'+fl+' · minimum > maximum',ft)
          if(f.minLength!=null&&f.maxLength!=null&&f.minLength>f.maxLength)err(label+'.'+fl+' · minLength > maxLength',ft)
          if(f.minItems!=null&&f.maxItems!=null&&f.minItems>f.maxItems)err(label+'.'+fl+' · minItems > maxItems',ft)
          if(f.pattern){
            const pat=safePattern(f.pattern)
            if(!pat.ok)err(label+'.'+fl+' · pattern: '+pat.reason,ft)
          }
          fields(f.children || []).forEach(function (ch) {
            const ct = { cid: c.id, fid: f.id, chid: ch.id };
            if (!ch.name || !ch.name.trim()) err(WS.t('Nested field under "'+label+'.'+fl+'" has no name.','Un campo annidato in "'+label+'.'+fl+'" non ha nome.','嵌套字段「' + label + '.' + fl + '」存在未命名字段。'), ct);
            if ((ch.type === 'ref'||ch.type==='array'&&ch.itemType==='ref') && !ch.ref) err(WS.t('Nested reference "'+label+'.'+fl+'.'+(ch.name || '?')+'" has no target collection.','Il riferimento annidato "'+label+'.'+fl+'.'+(ch.name || '?')+'" non ha destinazione.','嵌套引用字段「' + label + '.' + fl + '.' + (ch.name || '?') + '」没有选择目标集合。'), ct);
            if ((ch.type === 'ref'||ch.type==='array'&&ch.itemType==='ref') && ch.ref && !getCol(ch.ref)) err(WS.t('Target collection of nested reference "'+label+'.'+fl+'.'+(ch.name || '?')+'" does not exist.','La collezione di destinazione di "'+label+'.'+fl+'.'+(ch.name || '?')+'" non esiste.','嵌套引用字段「' + label + '.' + fl + '.' + (ch.name || '?') + '」的目标集合不存在。'), ct);
            if(ch.minimum!=null&&ch.maximum!=null&&ch.minimum>ch.maximum)err(label+'.'+fl+'.'+ch.name+' · minimum > maximum',ct)
            if(ch.minLength!=null&&ch.maxLength!=null&&ch.minLength>ch.maxLength)err(label+'.'+fl+'.'+ch.name+' · minLength > maxLength',ct)
            if(ch.minItems!=null&&ch.maxItems!=null&&ch.minItems>ch.maxItems)err(label+'.'+fl+'.'+ch.name+' · minItems > maxItems',ct)
            if(ch.pattern){
              const pat=safePattern(ch.pattern)
              if(!pat.ok)err(label+'.'+fl+'.'+ch.name+' · pattern: '+pat.reason,ct)
            }
          });
        });
        if (c.fields.length && !requiredCount) info(WS.t('Collection "'+label+'" has no required fields yet.','La collezione "'+label+'" non ha campi obbligatori.','集合「' + label + '」没有任何必填字段，考虑把关键字段标记为必填。'), t);
        const uniq = c.fields.filter(function (f) { return f.unique; });
        if (uniq.length) info(label+' · '+WS.t('Unique indexes require separate setup','Configura separatamente gli indici univoci','唯一索引需要单独配置')+' · '+uniq.map(f=>f.name).join(', '),t);
      });
      allRefs().forEach(function (r) {
        if (r.target && r.cid === r.target && !r.chid) info(WS.t('Collection "'+(getCol(r.cid) || {}).name+'" self-references via "'+r.name+'" (e.g. hierarchy).','La collezione "'+(getCol(r.cid) || {}).name+'" si autoreferenzia tramite "'+r.name+'".','集合「' + (getCol(r.cid) || {}).name + '」存在自引用字段「' + r.name + '」（例如树形结构）。'), { cid: r.cid, fid: r.fid });
      });
      // 双向引用提示
      const pairs:Record<string,Ref[]>=Object.create(null);
      allRefs().forEach(function (r) {
        if (!r.target || r.chid) return;
        const key = [r.cid, r.target].sort().join('|');
        pairs[key] = pairs[key] || [];
        pairs[key].push(r);
      });
      Object.keys(pairs).forEach(function (k) {
        const list = pairs[k];
        const cids:Record<string,boolean>=Object.create(null);
        list.forEach(function (r) { cids[r.cid] = true; });
        if (Object.keys(cids).length > 1) warn(WS.t('Bidirectional reference between collections ('+list.map(r=>(getCol(r.cid)?.name||'?')+'.'+r.name).join(', ')+'); document models usually keep one direction.','Riferimento bidirezionale tra collezioni ('+list.map(r=>(getCol(r.cid)?.name||'?')+'.'+r.name).join(', ')+'); nei modelli documentali di solito basta una direzione.','两个集合之间存在双向引用（' + list.map(function (r) { const c = getCol(r.cid); return (c ? c.name : '?') + '.' + r.name; }).join('、') + '），文档模型里通常只需要单向引用。'), { cid: list[0].cid });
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
        obj.itemType = value;
        if (value === 'object' && !Array.isArray(obj.children)) obj.children = [];
      } else if (d.k === 'ref') {
        obj.ref = value;
      } else if (d.k === 'required' || d.k === 'unique' || d.k === 'key') {
        obj[d.k] = isCheck && !!value;
      }
    }

    /* ---------------- 导出 / 存档 ---------------- */
    function exportJSON() {nkExport.json(DDB.io,util.ident(state.model.name)+'.noer',state.model)}
    async function importSample(){
      const file=await DDB.io.pickFile('.json,application/json')
      if(!file||events.signal.aborted)return
      try{
        if(file.text.length>1_000_000)throw Error('≤ 1 MB')
        const {fields,lines}=inferDocuments(JSON.parse(file.text),util.uid)
        const ok=await ui.confirm({
          title:WS.t('Add a collection from JSON?','Aggiungere una collezione da JSON?','从 JSON 添加集合？'),
          message:WS.t('All fields are optional. Review mixed types.','Tutti i campi sono facoltativi. Verifica i tipi misti.','所有字段默认为可选，请检查混合类型。')+'\n'+lines.join('\n'),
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
      }
    }
    function setRefMode(on:boolean) {
      state.refMode = !!on;
      state.refFrom = null;markTargets();
      updateToolbar();
      renderInspector();
      if (state.refMode) ui.toast(WS.t('Reference mode: click source collection, then target collection','Modalità riferimento: clicca prima la collezione sorgente, poi quella di destinazione','引用模式：先点源集合，再点目标集合'), 'info');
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
        if(!__EXAM__&&actEl.dataset.act==='infer-json'){void importSample();return}
        if(!__EXAM__&&actEl.dataset.act==='from-er'){openFromErWizard();return}
        if(!__EXAM__&&(actEl.dataset.act==='convert-embed'||actEl.dataset.act==='extract-collection'))return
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
        ui.toast(WS.t('Source selected; click the target collection','Sorgente selezionata; clicca la collezione di destinazione','已选择源集合，请点击被引用的集合'), 'info');
        return;
      }
      const from = state.refFrom;
      if (from === targetCid) { state.refFrom = null;markTargets(); ui.toast(WS.t('Reference selection cancelled','Selezione riferimento annullata','已取消引用选择')); return; }
      const src = getCol(from), tgt = getCol(targetCid);
      state.refFrom = null;markTargets();
      if (!src || !tgt) return;
      DDB.ui.prompt({
        title: WS.t('Create reference field','Crea campo di riferimento','创建引用字段'),
        label: WS.t('Field name in "'+src.name+'" referencing "'+tgt.name+'"','Nome campo in "'+src.name+'" che punta a "'+tgt.name+'"','在「' + src.name + '」中新增引用「' + tgt.name + '」的字段名'),
        value: util.lowerFirst(tgt.name) + 'Ref',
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

    /* 键盘 */
    function removeSelection(){
      if (state.sel?.fid) deleteField(state.sel.cid, state.sel.fid, state.sel.chid)
      else if (state.sel?.cid) deleteCollection(state.sel.cid)
    }
    nkBindEditorKeys(root,{delete:removeSelection,'zoom-selection':()=>{if(state.sel?.cid)centerCol(state.sel.cid)}})
    function onKeyDown(e:KeyboardEvent) {
      if(e.isComposing||e.keyCode===229||e.defaultPrevented||e.altKey||root.inert||dialogOpen())return
      if (!root.isConnected || !root.offsetParent) return;
      if (util.inField(e)) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey?redo():undo(); }
      else if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (state.sel?.cid) { e.preventDefault(); removeSelection(); }
      } else if (!ctrl && e.key.toLowerCase() === 'l') { setRefMode(!state.refMode); }
      else if (e.key === 'Escape') {
        if (state.refMode) setRefMode(false);
        else if (state.sel) { state.sel = null; refresh(); }
      }
    }
    document.addEventListener('keydown', onKeyDown,{signal:events.signal});

    /* ---------------- 初始化 ---------------- */
    function boot() {
      const restored = loadDraft();
      state.model = normalize(state.model);
      if (restored) history.reset();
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
