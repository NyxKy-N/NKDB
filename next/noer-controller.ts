export {}
declare const __EXAM__:boolean
type XY={x:number,y:number}
type View=XY&{s:number}
type Field={id:string,name:string,type:string,children?:Field[],itemType?:string,ref?:string,key?:boolean,unique?:boolean,required?:boolean}
type Collection=XY&{id:string,name:string,fields:Field[]}
type Model={version?:number,name:string,collections:Collection[]}
type Sel={cid:string,fid:string|null,chid:string|null}
type State={model:Model,view:View,sel:Sel|null,tab:string,refMode:boolean,refFrom:string|null}
type Draft=Pick<State,'model'|'view'>
type Ref={cid:string,fid:string,chid?:string,target?:string,name:string}
type Target={cid:string,fid?:string,chid?:string}
type Issue={level:'err'|'warn'|'info',msg:string,target?:Target}
type Refresh={keepView?:boolean,keepInspector?:boolean}
type History={canUndo():boolean,canRedo():boolean,undo():boolean,redo():boolean,push():void,reset():void}
type Drag={cid:string,ox:number,oy:number,pointerId:number}
type Pan={pointerId:number}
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
  room:{active:boolean,guest:boolean,history:(k:string)=>History|null,change:(k:string)=>void,attach:(k:string,o:{root:HTMLElement,cancelDrag:(id:string)=>void,view:()=>View,follow:(v:View)=>void,read:()=>Model,snapshot:()=>Draft,write:(m:Model)=>void,restore:(d:Draft)=>void,busy:()=>boolean})=>void}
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
declare const nkLayout:(root:HTMLElement,kind:string,standard:boolean)=>void
declare const nkNodes:{collections:(host:HTMLElement,items:Collection[],sel:Sel|null,nested:(f:Field)=>boolean,ref:(cid:string,fid:string,chid?:string)=>Collection|null|undefined,t:Translate)=>void}
declare const nkTools:{collections:(host:HTMLElement,items:Collection[],id:string|undefined,t:Translate)=>void}
declare const nkInspector:{noer:(el:HTMLElement,items:Collection[],sel:Sel|null,mode:boolean,types:{id:string,label:string}[],choices:string[],nested:(f:Field)=>boolean,refs:Ref[],t:Translate)=>void}
declare const nkCommands:{noer:(act:string,el:HTMLElement,context:object)=>void}
declare const nkExport:{json:(io:typeof DDB.io,name:string,m:Model)=>void}
declare const nkPointer:{owns:(e:Event,owner:Drag|Pan|null)=>boolean}
declare const nkCardPointer:{start:(e:PointerEvent,c:object)=>{card?:Drag,pan?:Pan}|undefined,move:(e:PointerEvent,d:Drag|null,p:Pan|null,c:object)=>void,end:(e:Event,d:Drag|null,p:Pan|null,c:object)=>void}
declare const nkCardCanvas:(canvas:HTMLElement,nodes:HTMLElement,view:()=>View)=>Layer|undefined
declare const nkEdges:(canvas:HTMLElement,edges:SVGElement,view:()=>View)=>Layer|undefined
declare const nkMap:(canvas:HTMLElement,world:HTMLElement,state:State,apply:()=>void,fit:()=>void,k:string)=>(()=>void)&{destroy:()=>void}

(function () {
  'use strict';
  const util = DDB.util;

  const TYPES = [
    { id: 'string', label: 'string' },
    { id: 'number', label: 'number' },
    { id: 'boolean', label: 'boolean' },
    { id: 'date', label: 'date' },
    { id: 'objectId', label: 'objectId' },
    { id: 'object', label: 'object（嵌套文档）' },
    { id: 'array', label: 'array（数组）' },
    { id: 'ref', label: 'ref（引用集合）' },
    { id: 'mixed', label: 'mixed（任意）' }
  ];
  const ITEM_TYPES = ['string', 'number', 'boolean', 'date', 'objectId', 'object', 'mixed'];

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

  function hasChildren(f:Field) { return (f.type === 'object' || f.type === 'array') && f.itemType !== 'string'; }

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
    let histTimer:number|undefined;
    let draftTimer:number|undefined;
    let dirty = false;
    let drag:Drag|null=null;
    let pan:Pan|null=null;
    let geo:Record<string,XY&{w:number,h:number}>=Object.create(null);

    nkLayout(root,'noer',!__EXAM__);

    const $=(sel:string)=>root.querySelector<HTMLElement>(sel)!;
    const canvasEl = $('#noerCanvas');
    const worldEl = $('#noerWorld');
    const nodesEl = $('#noerNodes');
    const edgesEl = root.querySelector<SVGElement>('#noerEdges')!;
    const overlayEl = $('#noerOverlay');
    const hintEl = $('#noerHint');

    /* ---------------- 历史 ---------------- */
    const history = DDB.createHistory({
      get: function () { return state.model; },
      set: function (m) { state.model = normalize(m); },
      limit: 80
    });
    history.reset();

    /* 草稿：刷新后保留当前编辑内容 */
    function saveDraft() {
      DDB.room.change('noer');
      if(DDB.room.active)updateToolbar();
      if(DDB.room.guest){clearTimeout(draftTimer);draftTimer=undefined;return;}
      clearTimeout(draftTimer);draftTimer=undefined;
      draftTimer = setTimeout(writeDraft, 200);
    }
    function writeDraft() {
      draftTimer=undefined;
      if(DDB.room.guest)return;
        DDB.draft.save('noer', { model: state.model, view: state.view });
    }
    function flushDraft(){
      if(!root.isConnected||DDB.room.guest||(!draftTimer&&!(dirty)) )return;
      clearTimeout(draftTimer);draftTimer=undefined;
      writeDraft();
    }
    window.addEventListener('pagehide',flushDraft,true);
    window.addEventListener('nkdb:flush',flushDraft,true);
    window.addEventListener('hashchange',flushDraft,true);
    function releaseDraftListeners(){
      window.removeEventListener('pagehide',flushDraft,true);
      window.removeEventListener('nkdb:flush',flushDraft,true);
      window.removeEventListener('hashchange',flushDraft,true);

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

    function pushNow() {
      if (!dirty) return;
      clearTimeout(histTimer);
      dirty = false;
      history.push();
      updateToolbar();
      saveDraft();
    }
    function schedulePush() {
      DDB.room.change('noer');
      dirty = true;
      clearTimeout(histTimer);
      histTimer = setTimeout(function () {
        if (!dirty) return;
        dirty = false;
        history.push();
        updateToolbar();
        saveDraft();
      }, 500);
    }
    function undo() { const shared=DDB.room.history('noer');if(shared){shared.undo();updateToolbar();return;}
      pushNow();
      if (history.undo()) { normalizeSel(); refresh(); }
      else ui.toast('没有可撤销的操作');
    }
    function redo() { const shared=DDB.room.history('noer');if(shared){shared.redo();updateToolbar();return;}
      if (history.redo()) { normalizeSel(); refresh(); }
      else ui.toast('没有可重做的操作');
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
        const ch = (f.children || []).find(function (x) { return x.id === chid; });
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
        if (state.sel.chid && !(f.children || []).some(function (x) { return x.id === state.sel?.chid; })) state.sel.chid = null;
      }
    }
    function allRefs() {
      const out:Ref[] = [];
      state.model.collections.forEach(function (c) {
        c.fields.forEach(function (f) {
          if (f.type === 'ref') out.push({ cid: c.id, fid: f.id, name: f.name, target: f.ref });
          (f.children || []).forEach(function (ch) {
            if (ch.type === 'ref') out.push({ cid: c.id, fid: f.id, chid: ch.id, name: f.name + '.' + ch.name, target: ch.ref });
          });
        });
      });
      return out;
    }

    /* ---------------- 视图 ---------------- */
    const cards = nkCardCanvas?.(canvasEl,nodesEl,()=>state.view);
    const raster = nkEdges?.(canvasEl,edgesEl,()=>state.view);
    const updateMap = nkMap(canvasEl,worldEl,state,applyView,fitView,'noer');
    function applyView() {
      raster?.view();
      cards?.view();
      updateMap();
      worldEl.style.transform = 'translate(' + state.view.x + 'px,' + state.view.y + 'px) scale(' + state.view.s + ')';
      const z = $('#noerZoom');
      if (z) z.textContent = Math.round(state.view.s * 100) + '%';
    }
    function zoomAt(cx:number,cy:number,factor:number) {
      const s0 = state.view.s;
      const s1 = util.clamp(s0 * factor, 0.25, 2.4);
      if (s1 === s0) return;
      state.view.x = cx - (cx - state.view.x) * (s1 / s0);
      state.view.y = cy - (cy - state.view.y) * (s1 / s0);
      state.view.s = s1;
      applyView();
    }
    function fitView() {
      const cs = state.model.collections;
      if (!cs.length) { state.view = { x: 40, y: 30, s: 1 }; applyView(); return; }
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
      applyView();
    }
    function centerCol(id:string) {
      const c = getCol(id);
      if (!c) return;
      const g = geo[id];
      const w = g ? g.w : 250, h = g ? g.h : 120;
      state.view.s = Math.max(state.view.s, 0.75);
      state.view.x = canvasEl.clientWidth / 2 - (c.x + w / 2) * state.view.s;
      state.view.y = canvasEl.clientHeight / 2 - (c.y + h / 2) * state.view.s;
      applyView();
    }

    /* ---------------- 渲染：节点 ---------------- */
    function renderNodes() {
      nkNodes.collections(nodesEl,state.model.collections,state.sel,hasChildren,getRefTarget,WS.t);
      geo=Object.create(null);
      const byId=new Map(state.model.collections.map(c=>[c.id,c]));
      for(const el of nodesEl.children){
        if(!(el instanceof HTMLElement)||!el.dataset.col)continue
        const c=byId.get(el.dataset.col);
        if(c)geo[c.id]={x:c.x,y:c.y,...nkSize.card(el)};
      }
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
      const defs = '<defs><marker id="noerArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="context-stroke"/></marker></defs>';
      const refs = allRefs();
      const groups:Record<string,Ref[]>=Object.create(null);
      refs.forEach(function (r) {
        if (!r.target) return;
        const key = [r.cid, r.target].sort().join('|');
        groups[key] = groups[key] || [];
        groups[key].push(r);
      });
      const paths:string[]=[];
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
            paths.push('<path class="e-line" d="' + d + '" marker-end="url(#noerArrow)"/>');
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
          paths.push('<path class="e-line' + (active ? ' active' : '') + '" d="M' + sp.x + ',' + sp.y + ' L' + tp.x + ',' + tp.y + '" marker-end="url(#noerArrow)"/>');
          labels.push({ x: (sp.x + tp.x) / 2, y: (sp.y + tp.y) / 2, text: r.name });
        });
      });
      edgesEl.innerHTML = defs + paths.join('');
      overlayEl.innerHTML = labels.map(function (l) {
        return '<span class="er-edge-label" style="left:' + l.x + 'px;top:' + l.y + 'px"><span class="card">' + util.esc(l.text) + '</span></span>';
      }).join('');
    }

    /* ---------------- 渲染：左栏 / 顶栏 ---------------- */
    function renderOutline() {
      const box = $('#noerOutline');
      const cs = state.model.collections;
      const cnt = $('#noerCount');
      if (cnt) cnt.textContent = cs.length + WS.t(' collections',' raccolte',' 个集合');
      return nkTools.collections(box,cs,state.sel?.cid,WS.t);
    }
    function setTab(name:string) {
      if (state.tab === name) return;
      state.tab = name;
      root.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('active', t.getAttribute('data-tab')! === state.tab); });
      if(__EXAM__){$('#noerTabInsp').classList.remove('hidden');return}
      const pInsp = $('#noerTabInsp'), pChecks = $('#noerTabChecks');
      const target = name === 'checks' ? pChecks : pInsp;
      if (ui.switchPanel) ui.switchPanel([pInsp, pChecks], target);
      else {
        if (pInsp) pInsp.classList.toggle('hidden', name !== 'insp');
        if (pChecks) pChecks.classList.toggle('hidden', name !== 'checks');
      }
    }
    function updateToolbar() {
      root.querySelectorAll<HTMLButtonElement>('[data-act="undo"]').forEach(function (b) { b.disabled = !(DDB.room.history('noer')||history).canUndo(); b.style.opacity = (DDB.room.history('noer')||history).canUndo() ? '' : '.45'; });
      root.querySelectorAll<HTMLButtonElement>('[data-act="redo"]').forEach(function (b) { b.disabled = !(DDB.room.history('noer')||history).canRedo(); b.style.opacity = (DDB.room.history('noer')||history).canRedo() ? '' : '.45'; });
      root.querySelectorAll<HTMLButtonElement>('[data-act="ref-mode"]').forEach(function (b) { b.classList.toggle('btn--primary', state.refMode); });
      root.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('active', t.getAttribute('data-tab')! === state.tab); });
      ['insp', 'checks'].forEach(function (t) {
        const panel = $('#noerTab' + t.charAt(0).toUpperCase() + t.slice(1));
        if (panel) panel.classList.toggle('hidden', t !== state.tab);
      });
      const sel = $('#noerTabInsp');
      if (state.refMode) sel.classList.add('ref');
      canvasEl.classList.toggle('linking', state.refMode);
    }

    /* ---------------- 渲染：属性面板 ---------------- */

    function renderInspector() {nkInspector.noer($('#noerTabInsp'),state.model.collections,state.sel,state.refMode,TYPES,ITEM_TYPES,hasChildren,state.sel?allRefs():[],WS.t);}

    /* ---------------- 检查 ---------------- */
    const checks=__EXAM__?undefined:function checks() {
      const out:Issue[] = [];
      const err = function (m:string,t?:Target) { out.push({ level: 'err', msg: m, target: t }); };
      const warn = function (m:string,t?:Target) { out.push({ level: 'warn', msg: m, target: t }); };
      const info = function (m:string,t?:Target) { out.push({ level: 'info', msg: m, target: t }); };
      const cs = state.model.collections;
      if (!cs.length) { info('文档模型还是空的，先添加一个集合。'); return out; }
      const names:Record<string,boolean>=Object.create(null);
      cs.forEach(function (c) {
        const t = { cid: c.id };
        const label = c.name || '（未命名集合）';
        if (!c.name || !c.name.trim()) err('存在未命名的集合。', t);
        const lower = (c.name || '').trim().toLowerCase();
        if (lower) {
          if (names[lower]) err('集合名重复：「' + c.name + '」。', t);
          names[lower] = true;
          if (!/^[a-z][a-z0-9_]*$/i.test(c.name)) warn('集合名「' + c.name + '」不是推荐的命名风格（小写字母/数字/下划线）。', t);
        }
        if (!c.fields.length) warn('集合「' + label + '」没有任何字段。', t);
        const hasId = c.fields.some(function (f) { return f.name === '_id' || f.key; });
        if (!hasId) info('集合「' + label + '」没有 _id 字段，生成时会自动补上默认 _id。', t);
        const fnames:Record<string,boolean>=Object.create(null);
        let requiredCount = 0;
        c.fields.forEach(function (f) {
          const ft = { cid: c.id, fid: f.id };
          const fl = f.name || '（未命名字段）';
          if (!f.name || !f.name.trim()) err('集合「' + label + '」存在未命名字段。', ft);
          else if (fnames[f.name.toLowerCase()]) err('集合「' + label + '」字段名重复：「' + f.name + '」。', ft);
          else fnames[f.name.toLowerCase()] = true;
          if (f.required) requiredCount += 1;
          if (f.type === 'ref') {
            if (!f.ref) err('引用字段「' + label + '.' + fl + '」没有选择目标集合。', ft);
            else {
              const tgt = getCol(f.ref);
              if (!tgt) err('引用字段「' + label + '.' + fl + '」的目标集合已被删除。', ft);
              else {
                const tk = tgt.fields.some(function (x) { return x.name === '_id' || x.key; });
                if (!tk) warn('引用字段「' + label + '.' + fl + '」的目标集合「' + tgt.name + '」没有 _id 字段。', ft);
              }
            }
          }
          if (f.type === 'object' && !(f.children || []).length) warn('嵌套文档字段「' + label + '.' + fl + '」还没有子字段。', ft);
          if (f.type === 'array') {
            if (!f.itemType) warn('数组字段「' + label + '.' + fl + '」没有指定元素类型。', ft);
            if (f.itemType === 'object' && !(f.children || []).length) warn('文档数组字段「' + label + '.' + fl + '」还没有描述元素结构。', ft);
          }
          (f.children || []).forEach(function (ch) {
            const ct = { cid: c.id, fid: f.id, chid: ch.id };
            if (!ch.name || !ch.name.trim()) err('嵌套字段「' + label + '.' + fl + '」存在未命名字段。', ct);
            if (ch.type === 'ref' && !ch.ref) err('嵌套引用字段「' + label + '.' + fl + '.' + (ch.name || '?') + '」没有选择目标集合。', ct);
            if (ch.type === 'ref' && ch.ref && !getCol(ch.ref)) err('嵌套引用字段「' + label + '.' + fl + '.' + (ch.name || '?') + '」的目标集合不存在。', ct);
          });
        });
        if (c.fields.length && !requiredCount) info('集合「' + label + '」没有任何必填字段，考虑把关键字段标记为必填。', t);
        const uniq = c.fields.filter(function (f) { return f.unique; });
        if (uniq.length) info('集合「' + label + '」的唯一字段会生成唯一索引：' + uniq.map(function (f) { return f.name; }).join(', ') + '。', t);
      });
      allRefs().forEach(function (r) {
        if (r.target && r.cid === r.target && !r.chid) info('集合「' + (getCol(r.cid) || {}).name + '」存在自引用字段「' + r.name + '」（例如树形结构）。', { cid: r.cid, fid: r.fid });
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
        if (Object.keys(cids).length > 1) warn('两个集合之间存在双向引用（' + list.map(function (r) { const c = getCol(r.cid); return (c ? c.name : '?') + '.' + r.name; }).join('、') + '），文档模型里通常只需要单向引用。', { cid: list[0].cid });
      });
      return out;
    }
    const renderChecks=__EXAM__?undefined:function renderChecks() {
      const list = checks!();
      const bad = list.filter(function (x) { return x.level !== 'info'; }).length;
      const cnt = $('#noerCheckCnt');
      if (cnt) { cnt.textContent = String(bad); cnt.style.display = bad ? '' : 'none'; }
      const box = $('#noerTabChecks');
      if (!list.length) { box.innerHTML = '<div class="check-ok">✓ 模型看起来没有问题</div>'; return; }
      if (!bad) box.innerHTML = '<div class="check-ok" style="margin-bottom:10px">✓ 没有错误或警告</div>';
      const order = { err: 0, warn: 1, info: 2 };
      const sorted = list.slice().sort(function (a, b) { return order[a.level] - order[b.level]; });
      box.innerHTML = '<div class="check-list">' + sorted.map(function (c, i) {
        const go = c.target ? '<span class="cgo" data-act="locate-check" data-idx="' + i + '">定位</span>' : '';
        return '<div class="check-item ' + c.level + '"><span class="cdot"></span><span class="cmsg">' + util.esc(c.msg) + '</span>' + go + '</div>';
      }).join('') + '</div>';
      Object.assign(box,{__list:sorted});
    }

    /* ---------------- 刷新 ---------------- */
    function refresh(opts?:Refresh) {
      opts = opts || {};
      renderNodes();
      renderEdges();
      renderOutline();
      if (!opts.keepInspector) renderInspector();
      renderChecks?.();
      updateToolbar();
      saveDraft();
      if (!opts.keepView) applyView();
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
      ui.toast('已添加集合 ' + col.name, 'ok');
    }
    function addField(cid:string,f?:Field) {const c=getCol(cid);if(!c)return
        const nf=nkFields.addField(c.fields,newField,util.uniqueName,false,f)
        state.sel={cid,fid:nf.id,chid:null};dirty=true;pushNow();refresh();ui.toast('已添加字段 '+nf.name,'ok')}
    function addChild(cid:string,fid:string) {const f=findField(cid,fid);if(!f)return
        const ch=nkFields.addField(f.children??=[],newChild,util.uniqueName,true)
        state.sel={cid,fid,chid:ch.id};dirty=true;pushNow();refresh()}
    function deleteCollection(cid:string) {const c=getCol(cid);if(!c)return
        const count=allRefs().filter(r=>r.target===cid).length
        const message='删除集合「'+c.name+'」会同时删除它的 '+c.fields.length+' 个字段。'+(count?'另有 '+count+' 个引用字段指向它，删除后这些引用将失效。':'')
        ui.confirm({title:'删除集合',message,okLabel:'删除',danger:true}).then(ok=>{
          if(!ok||getCol(cid)!==c)return
          nkFields.removeCollection(state.model,cid);if(state.sel?.cid===cid)state.sel=null
          dirty=true;pushNow();refresh();ui.toast('已删除集合 '+c.name,'ok')})}
    function deleteField(cid:string,fid:string,chid:string|null) {const result=nkFields.deleteField(state,cid,fid,chid)
        if(result===false)ui.toast('集合至少保留一个字段，可通过删除集合来移除它','warn')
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
      ui.toast('已自动布局', 'ok');
    }

    /* ---------------- 绑定编辑 ---------------- */
    function applyBind(d:{cid:string,fid:string,chid?:string,t:string,k:string}, value:string|boolean, isCheck=false) {
      if(typeof value==='boolean'){
        const field=findField(d.cid,d.fid)
        const target=d.t==='child'?field?.children?.find(ch=>ch.id===d.chid):field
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
      const obj = d.t === 'child' ? (f.children || []).find(function (x) { return x.id === d.chid; }) : f;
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
    function exportJSON() {nkExport.json(DDB.io,util.ident(state.model.name)+'.noer',state.model);ui.toast('已导出模型 JSON','ok')}
    function importJSON() {
      DDB.io.pickFile('.json,application/json').then(function (res) {
        if (!res) return;
        try {
          const m = JSON.parse(res.text);
          if (!m || !Array.isArray(m.collections)) throw new Error('缺少 collections');
          state.model = normalize(m);
          state.sel = null;
          history.reset();
          refresh();
          fitView();
          ui.toast('已导入 ' + state.model.collections.length + ' 个集合', 'ok');
        } catch (e) {
          ui.toast(WS.t('Invalid document model','Modello di documenti non valido','文档模型无效'), 'err');
        }
      });
    }
    function save() {
      DDB.ui.prompt({ title: '保存文档模型', label: '名称', value: state.model.name || 'Untitled document model' }).then(function (name) {
        if (!name) return;
        state.model.name = name;
        if (DDB.store.save('noer', name, state.model)) ui.toast('已保存到浏览器：' + name, 'ok');
        else ui.toast('保存失败（浏览器存储不可用）', 'err');
        refresh();
      });
    }
    function open() {
      const list = DDB.store.list('noer');
      if (!list.length) { ui.toast('还没有保存的文档模型', 'info'); return; }
      const body = '<div class="store-list">' + list.map(function (r) {
        return '<div class="store-item"><div><div class="si-name">' + util.esc(r.name) + '</div>' +
          '<div class="si-meta">' + util.fmtAgo(r.savedAt) + '</div></div>' +
          '<div class="si-actions"><button class="btn btn--sm" data-load="' + util.esc(r.name) + '">打开</button>' +
          '<button class="btn btn--sm btn--danger" data-rm="' + util.esc(r.name) + '">删除</button></div></div>';
      }).join('') + '</div>';
      DDB.ui.modal({
        title: '打开已保存的文档模型', body: body, wide: false,
        onMount: function (modal, close) {
          modal.querySelectorAll('[data-load]').forEach(function (b) {
            b.addEventListener('click', function () {
              const rec = DDB.store.load('noer', b.getAttribute('data-load')!);
              if (!rec || !rec.model) { ui.toast('读取失败', 'err'); return; }
              close();
              state.model = normalize(rec.model);
              state.sel = null;
              history.reset();
              refresh();
              fitView();
              ui.toast('已打开：' + rec.name, 'ok');
            });
          });
          modal.querySelectorAll('[data-rm]').forEach(function (b) {
            b.addEventListener('click', function () {
              const name = b.getAttribute('data-rm')!;
              ui.confirm({ title: '删除存档', message: '确定删除「' + name + '」？', danger: true, okLabel: '删除' }).then(function (ok) {
                if (!ok) return;
                DDB.store.remove('noer', name);
                close();
                ui.toast('已删除存档');
              });
            });
          });
        }
      });
    }
    function setRefMode(on:boolean) {
      state.refMode = !!on;
      state.refFrom = null;
      updateToolbar();
      renderInspector();
      if (state.refMode) ui.toast('引用模式：先点源集合，再点目标集合', 'info');
    }

    /* ---------------- 命令 ---------------- */
    function command(act:string,el:HTMLElement) {return nkCommands.noer(act,el,{ui,state,canvasEl,history,addChild,addCollection,addField,autoLayout,centerCol,deleteCollection,deleteField,emptyModel,exportJSON,fitView,importJSON,open,redo,refresh,save,setRefMode,undo,zoomAt,...(__EXAM__?{}:{$,normalize,sampleModel,updateToolbar})})}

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
        command(actEl.getAttribute('data-act')!, actEl);
        return;
      }
      // 左右侧栏内的点击不改变画布选中
      if (util.closest(e.target, '.tool-left') || util.closest(e.target, '.tool-right')) return;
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
      if (state.refMode) state.refFrom = null;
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
        state.refFrom = targetCid;
        ui.toast('已选择源集合，请点击被引用的集合', 'info');
        return;
      }
      const from = state.refFrom;
      if (from === targetCid) { state.refFrom = null; ui.toast('已取消引用选择'); return; }
      const src = getCol(from), tgt = getCol(targetCid);
      state.refFrom = null;
      if (!src || !tgt) return;
      DDB.ui.prompt({
        title: '创建引用字段',
        label: '在「' + src.name + '」中新增引用「' + tgt.name + '」的字段名',
        value: util.lowerFirst(tgt.name) + 'Ref',
        hint:__EXAM__?undefined: 'ref 字段存放目标集合的 _id。'
      }).then(function (name) {
        if (!name) return;
        const f = newField(name, 'ref');
        f.ref = tgt.id;
        src.fields.push(f);
        state.sel = { cid: src.id, fid: f.id, chid: null };
        state.refMode = false;
        dirty=true;pushNow();
        refresh();
        ui.toast('已创建引用字段 ' + src.name + '.' + name, 'ok');
      });
    }

    /* 画布：平移 / 缩放 / 拖拽 */
    canvasEl.addEventListener('wheel', function (e) {
      e.preventDefault();
      const r = canvasEl.getBoundingClientRect();
      const f = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      zoomAt(e.clientX - r.left, e.clientY - r.top, f);
    }, { passive: false });

        function contextForGesture(){
          return {root,canvasEl,state,applyView,room:DDB.room,renderEdges,pushNow,
            busy:()=>ui.toast(WS.t('In use','In uso','其他成员正在拖动')),
            getCol,renderNodes};
        }
        canvasEl.addEventListener('pointerdown',e=>{
          if(drag||pan)return;
          const start=nkCardPointer.start(e,contextForGesture());
          if(start){drag=start.card||null;pan=start.pan||null}
        });
        function onPointerMove(e:PointerEvent){
          if(drag||pan)nkCardPointer.move(e,drag,pan,contextForGesture())
        }
        function onPointerUp(e:Event){
          if(!nkPointer.owns(e,drag||pan))return;
          const d=drag,p=pan;
          drag=pan=null;
          nkCardPointer.end(e,d,p,contextForGesture())
        }
        window.addEventListener('blur',onPointerUp);
      window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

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
    function onKeyDown(e:KeyboardEvent) {
      if (!root.isConnected || !root.offsetParent) return;
      if (util.inField(e)) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if(e.isComposing||e.defaultPrevented)return
      if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey?redo():undo(); }
      else if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      else if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (state.sel && state.sel.fid) { e.preventDefault(); deleteField(state.sel.cid, state.sel.fid, state.sel.chid); }
        else if (state.sel && state.sel.cid) { e.preventDefault(); deleteCollection(state.sel.cid); }
      } else if (e.key.toLowerCase() === 'l') { setRefMode(!state.refMode); }
      else if (e.key === 'Escape') {
        if (state.refMode) setRefMode(false);
        else if (state.sel) { state.sel = null; refresh(); }
      }
    }
    document.addEventListener('keydown', onKeyDown);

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
      clearTimeout(draftTimer);draftTimer=undefined; clearTimeout(histTimer);
      dirty=false;state.refMode=false;state.refFrom=null;
      state.model = normalize(value || emptyModel());
      normalizeSel(); history.reset(); refresh();
    }
    DDB.room.attach('noer',{
      root,
      cancelDrag(id){
        if(drag?.cid!==id)return;
        const target=getCol(id);if(target)Object.assign(target,{x:drag.ox,y:drag.oy});drag=null;renderNodes();renderEdges();
      },
      view:()=>({...state.view}),
      follow:v=>{Object.assign(state.view,v);applyView()},
      read:()=>structuredClone(state.model),
      snapshot:()=>structuredClone({model:state.model,view:state.view}),
      write:applyShared,
      restore(saved){state.view=saved.view;applyShared(saved.model);applyView()},
      busy:()=>!!drag || (!!root.querySelector('.dragging'))
    });

    /* 触屏双指缩放（手机 / 平板） */
    const removePinch = (function () {
      const pts=new Map<number,XY>();
      let active = false, startDist = 0, startS = 1, startVX = 0, startVY = 0;
      let startMid = { x: 0, y: 0 }, swallowUntil = 0;
      function midPoint(r:DOMRect) {
        const list = Array.from(pts.values());
        return { x: (list[0].x + list[1].x) / 2 - r.left, y: (list[0].y + list[1].y) / 2 - r.top };
      }
      function down(e:PointerEvent) {
        if(e.target instanceof Element&&e.target.closest('.nk-map'))return;
        if (e.pointerType === 'mouse') return;
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.size !== 2) return;
        const list = Array.from(pts.values());
        const r = canvasEl.getBoundingClientRect();
        active = true;
        startDist = Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) || 1;
        startS = state.view.s; startVX = state.view.x; startVY = state.view.y;
        startMid = midPoint(r);
        swallowUntil = Date.now() + 500;
        e.preventDefault(); e.stopPropagation();
      }
      function move(e:PointerEvent) {
        if (!pts.has(e.pointerId)) return;
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (!active || pts.size < 2) return;
        const list = Array.from(pts.values());
        const r = canvasEl.getBoundingClientRect();
        const m = midPoint(r);
        const d = Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) || startDist;
        const ns = Math.max(0.25, Math.min(2.4, startS * (d / startDist)));
        const wx = (startMid.x - startVX) / startS;
        const wy = (startMid.y - startVY) / startS;
        state.view.s = ns;
        state.view.x = m.x - wx * ns;
        state.view.y = m.y - wy * ns;
        applyView();
        renderEdges();
        e.preventDefault(); e.stopPropagation();
      }
      function up(e:PointerEvent) {
        if (!pts.has(e.pointerId)) return;
        pts.delete(e.pointerId);
        if (active && pts.size < 2) { active = false; swallowUntil = Date.now() + 350; }
      }
      function swallowClick(e:MouseEvent) {
        if (Date.now() < swallowUntil) { e.preventDefault(); e.stopPropagation(); }
      }
      canvasEl.addEventListener('pointerdown', down, true);
      window.addEventListener('pointermove', move, { passive: false, capture: true });
      window.addEventListener('pointerup', up, true);
      window.addEventListener('pointercancel', up, true);
      canvasEl.addEventListener('click', swallowClick, true);
      return function () {
        canvasEl.removeEventListener('pointerdown', down, true);
        window.removeEventListener('pointermove', move, true);
        window.removeEventListener('pointerup', up, true);
        window.removeEventListener('pointercancel', up, true);
        canvasEl.removeEventListener('click', swallowClick, true);
      };
    })();
    return function unmount() {
      clearTimeout(initialFit);events.abort();releaseDraftListeners();
      if (removePinch) removePinch();
      clearTimeout(histTimer);
      clearTimeout(draftTimer);
      if (!DDB.room.guest && (dirty||draftTimer||state.model.collections.length)) {
        DDB.draft.save('noer', { model: state.model, view: state.view });
      }
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);window.removeEventListener('blur',onPointerUp);
      updateMap.destroy();
      cards?.destroy();
      raster?.destroy();
      root.replaceChildren();
    };
  }
  DDB.registerTool('noer', { title: 'noER · 文档数据库设计', mount: mount });
})();
