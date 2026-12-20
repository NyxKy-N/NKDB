declare const nkBindEditorKeys:typeof import("./keymap").bindBoardKeys
import {cardEdges,type CardPath} from './card-edges'
import {bindDraft} from './draft-lifecycle'
export {}
declare const __EXAM__:boolean
type XY={x:number,y:number}
type View=XY&{s:number}
type Expr={id:string,kind:string,name:string,cols:string,pred:string,map:string,cond:string,groupBy:string,aggs:string,children:Expr[],ox:number,oy:number,bx?:number,by?:number,x?:number,y?:number}
type Model={name:string,root:Expr,version:number}
type Snapshot={model:Model,view:View}
type State=Snapshot&{sel:string|null,tab:string}
type Kinds=Record<string,{sym:string,label:string,arity:number,ph?:string,prop?:string,rel?:boolean}>
type History={canUndo():boolean,canRedo():boolean,undo():boolean,redo():boolean,push():void,reset():void}
type Issue={level:string,msg:string,target?:string}
type Branch={n:Expr,ox:number,oy:number}
type Drag={id:string,items:Branch[],pointerId:number}
type Pan={pointerId:number}
type Surface={view():void,destroy():void}
type Adapter={
 root:HTMLElement,cancelDrag(id:string):void,view():View,follow(view:View):void,read():Model,
 snapshot():Snapshot,write(value:Model):void,restore(value:Snapshot):void,busy():boolean
}
declare const WS:{t:(en:string,it:string,zh:string)=>string,beginModel(k:string,m:Model):void}
declare const DDB:{
 registerTool:(k:string,tool:{title:string,mount:(root:HTMLElement)=>()=>void})=>void
 util:{uid(k:string):string,esc(s:string):string,fmtAgo(t:number):string,clamp(n:number,a:number,b:number):number,
 closest(el:EventTarget|null,selector:string):HTMLElement|null,inField(e:KeyboardEvent):boolean}
 ui:{toast(s:string,type?:string):void,switchPanel?(panels:HTMLElement[],active:HTMLElement):void,
 prompt(opts:{title:string,label:string,value:string}):Promise<string|null>,
 modal(opts:{title:string,body:string,wide:boolean,onMount(el:HTMLElement,close:()=>void):void,actions?:unknown[]}):HTMLElement}
 createHistory(opts:{get():string,set(value:string):void,onChange():void,limit:number}):History
 store:{save(k:string,n:string,m:Model):boolean,list(k:string):{name:string,savedAt:number}[],load(k:string,n:string):Snapshot|null,remove(k:string,n:string):void}
 io:{pickFile(a:string):Promise<{name:string,text:string}|null>,download(n:string,t:string,m:string):void,copy(t:string):Promise<boolean>}
 room:{active:boolean,guest:boolean,change(k:string):void,history(k:string):History|null,attach(k:string,a:Adapter):void}
 draft:{clear(k:string):void,save(k:string,s:Snapshot):void,load(k:string):Snapshot|null}
 sqlUnlocked():boolean
}
declare const nkFields:{
 findNode(n:Expr,id:string,parent?:Expr):{node:Expr}|null,
 operation(state:State,kind:string|null,id:string|null,create:(k:string)=>Expr,kinds:Kinds):boolean|string
}
declare const nkLayout:(root:HTMLElement,k:string,full:boolean)=>void
declare const nkMap:(canvas:HTMLElement,world:HTMLElement,state:State,apply:()=>void,fit:()=>void,k:string)=>ReturnType<typeof import('./minimap').minimap>
declare const nkEdges:typeof import('./edges').mountEdges
declare const nkCardCanvas:(canvas:HTMLElement,nodes:HTMLElement,view:()=>View)=>Surface
declare const nkSize:{card(el:HTMLElement):{w:number,h:number}}
declare const nkInspector:{ra(host:HTMLElement,n:Expr|undefined,k:Kinds,text?:string,names?:string[]|null):void}
declare const nkNodes:{layer(el:HTMLElement,rows:unknown[]):void,algebra(n:Expr,def:Kinds[string],lines:{t:string,dim?:boolean}[],names:string[]|null):unknown}
declare const nkTools:{algebra(el:HTMLElement,rows:{id:string,depth:number,text:string}[],selected:string|null,t:typeof WS.t):void}
declare const nkModels:{ra(m:unknown,empty:()=>Model,uid:(k:string)=>string,mkNode:(k:string)=>Expr,kinds:Kinds):Model}
declare const nkExport:{json(io:typeof DDB.io,name:string,m:Model):void}
declare const nkCommands:{ra(action:string,el:HTMLElement,services:Record<string,unknown>):unknown}
declare const nkPointer:{owns(e:Event,owner:Drag|Pan|null):boolean}
declare const nkCardPointer:{
 start(e:PointerEvent,context:object):{card?:Drag,pan?:Pan}|null,
 move(e:PointerEvent,drag:Drag|null,pan:Pan|null,context:object):void,
 end(e:Event,drag:Drag|null,pan:Pan|null,context:object):void
}
;(()=>{

  function slug(s:string) { return String(s).replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '-'); }

  const util = DDB.util;
  const ui = DDB.ui;

  /* ---------------- 操作符定义 ---------------- */
  const KINDS:Kinds = {
    relation: { sym: '▤', label: '关系', arity: 0, rel: true },
    select: { sym: 'σ', label: '选择', arity: 1, prop: 'pred', ph: 'age > 20' },
    project: { sym: 'π', label: '投影', arity: 1, prop: 'cols', ph: 'name, dept' },
    rename: { sym: 'ρ', label: '重命名', arity: 1, prop: 'map', ph: 'S(sid, sname)' },
    join: { sym: '⋈', label: '连接', arity: 2, prop: 'cond', ph: 'S.sid = E.sid' },
    product: { sym: '×', label: '笛卡尔积', arity: 2 },
    union: { sym: '∪', label: '并', arity: 2 },
    intersect: { sym: '∩', label: '交', arity: 2 },
    diff: { sym: '−', label: '差', arity: 2 },
    group: { sym: 'γ', label: '分组聚合', arity: 1 },
    division: { sym: '÷', label: '除', arity: 2 },
    slot: { sym: '＋', label: '占位符', arity: 0 }
  };

  function uid(p?:string) { return util.uid(p || 'n'); }

  function mkNode(kind:string):Expr {
    const def = KINDS[kind];
    const n:Expr = {
      id: uid('ra'), kind: kind, name: '', cols: '', pred: '', map: '',
      cond: '', groupBy: '', aggs: '', children: [], ox: 0, oy: 0
    };
    if (kind === 'relation') { n.name = ''; n.cols = ''; }
    for (let i = 0; i < def.arity; i++) n.children.push(mkNode('slot'));
    return n;
  }

  function emptyModel() {
    return { version: 1, name: 'Untitled expression', root: mkNode('slot') };
  }

  /* 选课系统示例：
     π_{sname, dept} ( σ_{score > 90} ( Student ⋈_{Student.sid = Enrolls.sid} Enrolls ) ) */
  function sampleModel() {
      if(__EXAM__)return emptyModel();
    const student = mkNode('relation');
    student.name = 'Student'; student.cols = 'sid, sname, dept, score';
    const enroll = mkNode('relation');
    enroll.name = 'Enrolls'; enroll.cols = 'sid, cid, score';
    const join = mkNode('join');
    join.cond = 'Student.sid = Enrolls.sid';
    join.children = [student, enroll];
    const sel = mkNode('select');
    sel.pred = 'score > 90';
    sel.children = [join];
    const proj = mkNode('project');
    proj.cols = 'sname, dept';
    proj.children = [sel];
    return { version: 1, name: '选课系统 · 查询示例', root: proj };
  }

  /* ---------------- 工具函数 ---------------- */
  function parseList(s:string) {
    return String(s || '').split(',').map(function (x) { return x.trim(); })
      .filter(Boolean);
  }

  function findNode(n:Expr,id:string,parent?:Expr) {return nkFields.findNode(n,id,parent)}

  function everyNode(n:Expr,fn:(n:Expr)=>void) {
    if (!n) return;
    fn(n);
    n.children.forEach(function (c) { everyNode(c, fn); });
  }

  /* 输出字段推断 */
  function schemaOf(n:Expr, depth=0):{name:string,src:string}[]|null {
      if(__EXAM__)return null;
    depth = depth || 0;
    if (!n || n.kind === 'slot' || depth > 40) return null;
    const c = n.children || [];
    switch (n.kind) {
      case 'relation':
        return parseList(n.cols).map(function (x) { return { name: x, src: n.name || '?' }; });
      case 'select': return schemaOf(c[0], depth + 1);
      case 'project':
        return parseList(n.cols).map(function (x) { return { name: x, src: '' }; });
      case 'rename': {
        const sub = schemaOf(c[0], depth + 1);
        const map = String(n.map || '').trim();
        const m = map.match(/^([A-Za-z_][\w]*)\s*\(([^)]*)\)/);
        if (m) {
          const cols = parseList(m[2]);
          return cols.map(function (x) { return { name: x, src: m[1] }; });
        }
        return sub;
      }
      case 'join': case 'product': {
        const a = schemaOf(c[0], depth + 1), b = schemaOf(c[1], depth + 1);
        if (!a && !b) return null;
        return (a || []).concat(b || []);
      }
      case 'union': case 'intersect': case 'diff':
        return schemaOf(c[0], depth + 1);
      case 'group': {
        const out = parseList(n.groupBy).map(function (x) { return { name: x, src: '' }; });
        parseList(n.aggs).forEach(function (a) {
          const mm = String(a).match(/\bas\s+([A-Za-z_]\w*)/i);
          out.push({ name: mm ? mm[1] : a.split('(')[0].trim().toLowerCase() || 'agg', src: '' });
        });
        return out;
      }
      case 'division': {
        const a = schemaOf(c[0], depth + 1) || [];
        const b = schemaOf(c[1], depth + 1) || [];
        const bn = b.map(function (x) { return x.name; });
        return a.filter(function (x) { return bn.indexOf(x.name) < 0; });
      }
      default: return null;
    }
  }

  function schemaNames(n:Expr) {
      if(__EXAM__)return null;
    const s = schemaOf(n);
    if (!s) return null;
    return s.map(function (x) { return x.name; });
  }

  /* 关系代数表达式文本 */
  function exprOf(n:Expr,depth=0):string {
      if(__EXAM__)return '';
    depth = depth || 0;
    if (!n || n.kind === 'slot' || depth > 40) return '?';
    const c = n.children || [];
    const sub = function (i:number) { return exprOf(c[i], depth + 1); };
    switch (n.kind) {
      case 'relation': return (n.name || '未命名表');
      case 'select': return 'σ_{' + (n.pred || '?') + '}(' + sub(0) + ')';
      case 'project': return 'π_{' + (n.cols || '?') + '}(' + sub(0) + ')';
      case 'rename': return 'ρ_{' + (n.map || '?') + '}(' + sub(0) + ')';
      case 'join': return '(' + sub(0) + ' ⋈_{' + (n.cond || '?') + '} ' + sub(1) + ')';
      case 'product': return '(' + sub(0) + ' × ' + sub(1) + ')';
      case 'union': return '(' + sub(0) + ' ∪ ' + sub(1) + ')';
      case 'intersect': return '(' + sub(0) + ' ∩ ' + sub(1) + ')';
      case 'diff': return '(' + sub(0) + ' − ' + sub(1) + ')';
      case 'group': return 'γ_{' + (n.groupBy || '?') + '; ' + (n.aggs || '?') + '}(' + sub(0) + ')';
      case 'division': return '(' + sub(0) + ' ÷ ' + sub(1) + ')';
      default: return '?';
    }
  }

  /* ---------------- mount ---------------- */
  function mount(root:HTMLElement) {

    const state:State = {
      model: emptyModel(),
      sel: null,
      tab: 'insp',
      view: { x: 60, y: 30, s: 1 }
    };
    let geo:Record<string,{w:number,h:number}>=Object.create(null);
    let histTimer:number|undefined;
    let draftTimer:number|undefined;

    const history = DDB.createHistory({
      get: function () { return JSON.stringify(state.model); },
      set: function (s) {
        try { state.model = JSON.parse(s); } catch (e) { }
        if (state.sel && !findNode(state.model.root, state.sel)) state.sel = null;
        refresh();
      },
      limit: 120,
      onChange: function () { updateToolbar(); }
    });

    /* 草稿：刷新后保留当前表达式 */
    function isEmptyModel(m:Model) { return !m || !m.root || m.root.kind === 'slot'; }
    function saveDraft() {
      DDB.room.change('ra');
      if(DDB.room.active)updateToolbar();
      if(DDB.room.guest){clearTimeout(draftTimer);draftTimer=undefined;return;}
      clearTimeout(draftTimer);draftTimer=undefined;
      draftTimer = setTimeout(writeDraft, 200);
    }
    function writeDraft() {
      draftTimer=undefined;
      if(DDB.room.guest)return;
        if (isEmptyModel(state.model)) { DDB.draft.clear('ra'); return; }
        DDB.draft.save('ra', { model: state.model, view: state.view });
    }
    function flushDraft(){
      if(!root.isConnected||DDB.room.guest||(!draftTimer&&!histTimer) )return;
      clearTimeout(draftTimer);draftTimer=undefined;
      writeDraft();
    }
    const releaseDraftListeners=bindDraft(flushDraft)
    function loadDraft() {
      const d = DDB.draft.load('ra');
      if (!d || !d.model || !d.model.root) return false;
      state.model = normalize(d.model);
      if (d.view && typeof d.view.x === 'number') {
        state.view = { x: d.view.x, y: d.view.y, s: util.clamp(d.view.s || 1, 0.25, 2.2) };
      }
      return !isEmptyModel(state.model);
    }

    nkLayout(root,'ra',true);

    const $ = (sel:string)=>root.querySelector<HTMLElement & {__list?:Issue[]}>(sel)!;
    const canvasEl = $('#raCanvas');
    const worldEl = $('#raWorld');
    const nodesEl = $('#raNodes');
    const edgesEl = root.querySelector<SVGElement>('#raEdges')!;

    /* ---------- 历史 ---------- */
    function pushNow() { clearTimeout(histTimer);histTimer=undefined; history.push(); updateToolbar(); saveDraft(); }
    function schedulePush() {
      DDB.room.change('ra');
      clearTimeout(histTimer);histTimer=undefined;
      histTimer = setTimeout(function () { histTimer=undefined;history.push(); saveDraft(); }, 500);
    }
    function undo() { const shared=DDB.room.history('ra');if(shared){shared.undo();updateToolbar();return;} if (history.undo()) { state.sel = null; refresh(); } }
    function redo() { const shared=DDB.room.history('ra');if(shared){shared.redo();updateToolbar();return;} if (history.redo()) { state.sel = null; refresh(); } }

    /* ---------- 视图 ---------- */
    const cards = nkCardCanvas?.(canvasEl,nodesEl,()=>state.view);
    const raster = nkEdges?.(canvasEl,edgesEl,()=>state.view);
    const updateMap = nkMap(canvasEl,worldEl,state,applyView,fitView,'ra');
    const paintConnections=cardEdges(edgesEl,raster,updateMap)
    function applyView() {
      raster?.view();
      cards?.view();
      updateMap();
      worldEl.style.transform = 'translate(' + state.view.x + 'px, ' + state.view.y + 'px) scale(' + state.view.s + ')';
      worldEl.style.transformOrigin = '0 0';
      const z = $('#raZoom');
      if (z) z.textContent = Math.round(state.view.s * 100) + '%';
    }    function zoomAt(cx:number, cy:number, factor:number) {
      const v = state.view;
      const ns = util.clamp(v.s * factor, 0.25, 2.2);
      const k = ns / v.s;
      v.x = cx - (cx - v.x) * k;
      v.y = cy - (cy - v.y) * k;
      v.s = ns;
      applyView();
    }
    function fitView() {
      const b = bounds();
      if (!b) return;
      const pad = 70;
      const cw = canvasEl.clientWidth, ch = canvasEl.clientHeight;
      if (!cw || !ch) return;
      const s = util.clamp(Math.min((cw - pad * 2) / b.w, (ch - pad * 2) / b.h), 0.3, 1.35);
      state.view.s = s;
      state.view.x = (cw - b.w * s) / 2 - b.x * s;
      state.view.y = (ch - b.h * s) / 2 - b.y * s;
      applyView();
    }
    function bounds() {
      const all:Expr[] = [];
      everyNode(state.model.root, function (n) { all.push(n); });
      const placed = all.filter((n):n is Expr & XY=>typeof n.x==='number' && typeof n.y==='number');
      if (!placed.length) return null;
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      placed.forEach(function (n) {
        const g = geo[n.id] || { w: 160, h: 60 };
        x1 = Math.min(x1, n.x); y1 = Math.min(y1, n.y);
        x2 = Math.max(x2, n.x + g.w); y2 = Math.max(y2, n.y + g.h);
      });
      return { x: x1, y: y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1) };
    }

    /* ---------- 布局 ---------- */
    const V_GAP = 82, H_GAP = 30;
    function relayout() {
      const rootNode = state.model.root;
      if (!rootNode) return;
      // 自底向上计算子树宽度
      const widths:Record<string,number> = Object.create(null);
      function measureW(n:Expr):number {
        const g = geo[n.id] || { w: 170 };
        if (!n.children.length) { widths[n.id] = g.w; return g.w; }
        let total = 0;
        n.children.forEach(function (c, i) {
          total += measureW(c) + (i ? H_GAP : 0);
        });
        widths[n.id] = Math.max(g.w, total);
        return widths[n.id];
      }
      measureW(rootNode);
      let maxY = 0;
      function place(n:Expr, left:number, top:number) {
        const g = geo[n.id] || { w: 170, h: 60 };
        const w = widths[n.id];
        n.bx = left + (w - g.w) / 2;
        n.by = top;
        n.x = n.bx + (n.ox || 0);
        n.y = n.by + (n.oy || 0);
        maxY = Math.max(maxY, top + g.h);
        if (!n.children.length) return;
        let childLeft = left;
        const totalKids = n.children.reduce(function (s, c) { return s + widths[c.id]; }, 0) + H_GAP * (n.children.length - 1);
        childLeft = left + (w - totalKids) / 2;
        n.children.forEach(function (c) {
          place(c, childLeft, top + g.h + V_GAP);
          childLeft += widths[c.id] + H_GAP;
        });
      }
      place(rootNode, 0, 0);
      return maxY;
    }

    /* ---------- 节点渲染 ---------- */
    function infoLines(n:Expr) {
      const out:{t:string,dim?:boolean}[]=[];
      if (n.kind === 'relation') {
        if (!n.name) out.push({ t: '（未命名基表）', dim: true });
        else out.push({ t: n.name });
        if (n.cols) out.push({ t: '(' + n.cols + ')', dim: true });
      } else if (n.kind === 'select') {
        out.push({ t: n.pred ? 'σ.cond = ' + n.pred : 'σ.cond = ？', dim: !n.pred });
      } else if (n.kind === 'project') {
        out.push({ t: n.cols ? 'π.cols = ' + n.cols : 'π.cols = ？', dim: !n.cols });
      } else if (n.kind === 'rename') {
        out.push({ t: n.map ? 'ρ.map = ' + n.map : 'ρ.map = ？', dim: !n.map });
      } else if (n.kind === 'join') {
        out.push({ t: n.cond ? '⋈.cond = ' + n.cond : '⋈.cond = ？', dim: !n.cond });
      } else if (n.kind === 'group') {
        out.push({ t: n.groupBy ? 'γ.groupBy = ' + n.groupBy : 'γ.groupBy = ？', dim: !n.groupBy });
        out.push({ t: n.aggs ? 'γ.aggs = ' + n.aggs : 'γ.aggs = ？', dim: !n.aggs });
      }
      return out;
    }

    function renderNodes() {
      // 空模型（根就是一个占位符）时用画布中央的提示代替节点，避免重复占位
      const emptyRoot = !state.model.root || state.model.root.kind === 'slot';
      const list:Expr[]=[];
      if (!emptyRoot) everyNode(state.model.root, function (n) { list.push(n); });
      nkNodes.layer(nodesEl,list.map(n=>{
        const names = __EXAM__?null:schemaNames(n);
        return nkNodes.algebra(n,KINDS[n.kind]||KINDS.slot,n.kind==='slot'?[]:infoLines(n),names);
      }));

      geo=Object.create(null);
      const index=new Map(list.map(n=>[n.id,n]));
      // 先测量，再布局，再定位
      const els = nodesEl.querySelectorAll<HTMLElement>('.ra-node');
      els.forEach(function (el) {

        geo[el.dataset.node!] = nkSize.card(el);
      });
      if (!emptyRoot) relayout();
      els.forEach(function (el) {
        const id = el.dataset.node!;
        const n=index.get(id);
        if (!n) return;
        el.style.left = n.x + 'px';
        el.style.top = n.y + 'px';
        el.classList.toggle('selected', state.sel === id);
      });
      const hint = $('#raHint');
      if (hint) hint.style.display = emptyRoot ? '' : 'none';
    }

    function renderEdges() {
      const parts:CardPath[]=[];
      function walk(n:Expr) {
        if (!n || !n.children.length || n.x===undefined || n.y===undefined) return;
        const gp = geo[n.id] || { w: 170, h: 60 };
        const px = n.x + gp.w / 2, py = n.y + gp.h;
        n.children.forEach(function (c) {
          if(c.x===undefined || c.y===undefined)return;
          const gc = geo[c.id] || { w: 170, h: 60 };
          const cx = c.x + gc.w / 2, cy = c.y;
          const mid = (py + cy) / 2;
          parts.push({role:c.kind==='slot'?'slot':'algebra',
            d:'M'+px+','+py+' C'+px+','+mid+' '+cx+','+mid+' '+cx+','+cy})
          walk(c);
        });
      }
      walk(state.model.root);
      paintConnections(parts)
    }

    /* ---------- 大纲 ---------- */
    function renderOutline() {
      const box = $('#raOutline');
      if (!box) return;
      const rows:{id:string,depth:number,text:string}[]=[];
      function walk(n:Expr,depth:number) {
        const def = KINDS[n.kind] || KINDS.slot;
        let label = def.label;
        if (n.kind === 'relation') label = n.name || '（未命名）';
        else if (n.kind === 'select') label = 'σ ' + (n.pred || '…');
        else if (n.kind === 'project') label = 'π ' + (n.cols || '…');
        else if (n.kind === 'rename') label = 'ρ ' + (n.map || '…');
        else if (n.kind === 'join') label = '⋈ ' + (n.cond || '…');
        else if (n.kind === 'group') label = 'γ ' + (n.groupBy || '…');
        rows.push({id:n.id,depth,text:def.sym+' '+label});
        n.children.forEach(child=>walk(child,depth+1))
      }
      if (state.model.root) walk(state.model.root, 0);
      return nkTools.algebra(box,rows,state.sel,WS.t);

    }

    /* ---------- 属性面板 ---------- */

    function renderInspector() {const host=$('#raTabInsp');
        if(!host)return;
        const selected=state.sel ? findNode(state.model.root,state.sel):null;
        if(__EXAM__)return nkInspector.ra(host,selected?.node,KINDS);
        nkInspector.ra(host,selected?.node,KINDS, selected?undefined:exprOf(state.model.root),selected?schemaNames(selected.node):undefined);}

    /* ---------- 检查 ---------- */
    function checks() {
      if(__EXAM__)return [] as Issue[];
      const list:Issue[]=[];
      (function walk(n:Expr) {
        if (!n) return;
        const def = KINDS[n.kind] || KINDS.slot;
        if (n.kind === 'slot') {
          list.push({ level: 'err', msg: '存在未填充的占位符，表达式不完整。', target: n.id });
          return;
        }
        if (n.kind === 'relation') {
          if (!n.name) list.push({ level: 'err', msg: '基表缺少表名。', target: n.id });
          if (!parseList(n.cols).length) list.push({ level: 'err', msg: '基表「' + (n.name || '未命名') + '」缺少字段列表。', target: n.id });
        }
        if (n.kind === 'select' && !String(n.pred || '').trim()) list.push({ level: 'err', msg: 'σ 选择缺少条件。', target: n.id });
        if (n.kind === 'project' && !parseList(n.cols).length) list.push({ level: 'err', msg: 'π 投影缺少字段。', target: n.id });
        if (n.kind === 'rename' && !String(n.map || '').trim()) list.push({ level: 'warn', msg: 'ρ 重命名缺少规则。', target: n.id });
        if (n.kind === 'join' && !String(n.cond || '').trim()) list.push({ level: 'err', msg: '⋈ 连接缺少连接条件。', target: n.id });
        if (n.kind === 'group') {
          if (!String(n.groupBy || '').trim()) list.push({ level: 'warn', msg: 'γ 聚合未指定分组字段。', target: n.id });
          if (!String(n.aggs || '').trim()) list.push({ level: 'err', msg: 'γ 聚合缺少聚合函数。', target: n.id });
        }
        n.children.forEach(walk);
      })(state.model.root);

      (function walk2(n:Expr) {
        if (!n || n.kind === 'slot') return;
        const kids = n.children.filter(function (c) { return c.kind !== 'slot'; });
        if (n.kind === 'project' && kids[0]) {
          const child = schemaNames(kids[0]);
          const cols = parseList(n.cols);
          if (child) {
            cols.forEach(function (c) {
              const base = c.indexOf('.') >= 0 ? c.slice(c.lastIndexOf('.')+1) : c;
              if (child.indexOf(base) < 0) list.push({ level: 'warn', msg: 'π 字段「' + c + '」不在子表达式输出中（' + child.join(', ') + '）。', target: n.id });
            });
          }
        }
        if (n.kind === 'union' && n.children[0] && n.children[1]) {
          const a = schemaNames(n.children[0]), b = schemaNames(n.children[1]);
          if (a && b && a.length !== b.length) {
            list.push({ level: 'warn', msg: '∪ 并运算两侧字段数不一致（' + a.length + ' vs ' + b.length + '）。', target: n.id });
          }
        }
        if (n.kind === 'join') {
          const cond = String(n.cond || '');
          if (cond && cond.indexOf('=') < 0 && cond.indexOf('>') < 0 && cond.indexOf('<') < 0) {
            list.push({ level: 'info', msg: '⋈ 连接条件看起来不像比较运算，请确认。', target: n.id });
          }
        }
        n.children.forEach(walk2);
      })(state.model.root);

      if (!list.length) list.push({ level: 'ok', msg: '表达式完整，没有发现问题。' });
      return list;
    }

    function renderChecks() {
      if(__EXAM__)return;
      const box = $('#raTabChecks');
      const cnt = $('#raCheckCnt');
      if (!box) return;
      const list = checks();
      const errs = list.filter(function (c) { return c.level === 'err'; }).length;
      const warns = list.filter(function (c) { return c.level === 'warn'; }).length;
      if (cnt) cnt.textContent = errs ? String(errs) : (warns ? String(warns) : '');
      box.__list = list;
      if (list.length === 1 && list[0].level === 'ok') {
        box.innerHTML = '<div class="insp"><div class="check-ok">✓ ' + util.esc(list[0].msg) + '</div></div>';
        return;
      }
      box.innerHTML = '<div class="insp"><div class="check-list">' + list.map(function (c, i) {
        return '<div class="check-item ' + c.level + '"><span class="cdot"></span><span class="cmsg">' + util.esc(c.msg) + '</span>' +
          (c.target ? '<span class="cgo" data-act="locate-check" data-idx="' + i + '">定位</span>' : '') + '</div>';
      }).join('') + '</div></div>';
    }

    /* ---------- 表达式输出 ---------- */
    function unlock(){
      if(__EXAM__)return;
      if(!DDB.sqlUnlocked())setTab('insp');
      renderExpr();
    }
    if(!__EXAM__)window.addEventListener('ddb:sql-unlock',unlock);
    function renderExpr() {
      if(__EXAM__)return;
      if(!DDB.sqlUnlocked()){root.querySelector('#raTabExpr')?.replaceChildren();return;}
      const box = $('#raTabExpr');
      if (!box) return;
      const txt = exprOf(state.model.root);
      const schema = schemaNames(state.model.root);
      box.innerHTML = '<div class="insp">' +
        '<div class="insp-section"><div class="insp-title">关系代数表达式</div>' +
        '<div class="code-wrap"><button class="code-copy" data-act="copy-expr">复制</button>' +
        '<pre class="code ra-expr">' + util.esc(txt) + '</pre></div></div>' +
        '<div class="insp-section"><div class="insp-title">输出字段</div>' +
        (schema ? '<div class="ra-cols" style="padding:0">' + schema.map(function (x) { return '<span>' + util.esc(x) + '</span>'; }).join('') + '</div>'
          : '<div class="hint">无法推断（表达式不完整）。</div>') + '</div>' +
        '<div class="insp-section"><div class="insp-title">导出</div><div class="insp-actions">' +
        '<button class="btn btn--sm" data-act="export-expr">下载 .txt</button>' +
        '<button class="btn btn--sm" data-act="export-json">导出 JSON</button>' +
        '<button class="btn btn--sm" data-act="import-json">导入 JSON</button></div></div>' +
        '<div class="insp-section"><div class="insp-title">运算符说明</div><div class="hint">' +
        'σ 选择 · π 投影 · ρ 重命名 · ⋈ 连接 · × 积 · ∪ 并 · ∩ 交 · − 差 · γ 聚合 · ÷ 除。</div></div>' +
        '</div>';
    }

    function setTab(name:string) {
      const prev = state.tab;
      state.tab = name;
      root.querySelectorAll('[data-tab]').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-tab')! === state.tab);
      });
      const ids:Record<string,string> = __EXAM__?{insp:'#raTabInsp'}:{ insp: '#raTabInsp', checks: '#raTabChecks', expr: '#raTabExpr' };
      const panels = Object.keys(ids).map(function (k) { return $(ids[k]); });
      const active = $(ids[name]);
      if (prev !== name && ui.switchPanel) ui.switchPanel(panels, active);
      else panels.forEach(function (el) { if (el) el.classList.toggle('hidden', el !== active); });
    }
    function updateToolbar() {
      const u = root.querySelector<HTMLButtonElement>('[data-act="undo"]');
      const r = root.querySelector<HTMLButtonElement>('[data-act="redo"]');
      if (u) { u.disabled = !(DDB.room.history('ra')||history).canUndo(); u.style.opacity = u.disabled ? '.5' : ''; }
      if (r) { r.disabled = !(DDB.room.history('ra')||history).canRedo(); r.style.opacity = r.disabled ? '.5' : ''; }
      root.querySelectorAll('[data-tab]').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-tab')! === state.tab);
      });
      const ids:Record<string,string> = __EXAM__?{insp:'#raTabInsp'}:{ insp: '#raTabInsp', checks: '#raTabChecks', expr: '#raTabExpr' };
      Object.keys(ids).forEach(function (k) {
        const el = $(ids[k]);
        if (el) el.classList.toggle('hidden', state.tab !== k);
      });
    }

    /* ---------- 数据操作 ---------- */
    // 未选中时：若只有一个空占位符则填充它
    function addOp(kind:string) {const result=nkFields.operation(state,kind,state.sel,mkNode,KINDS)
        if(result===true){pushNow();refresh()}else if(result)ui.toast(result,'warn')}

    function deleteNode(id:string) {if(nkFields.operation(state,null,id,mkNode,KINDS)){pushNow();refresh()}}

    /* ---------- 保存 / 打开 / 导入导出 ---------- */
    function save() {
      ui.prompt({ title: '保存表达式', label: '名称', value: state.model.name || 'Untitled expression' }).then(function (name) {
        if (!name) return;
        state.model.name = name;
        if (DDB.store.save('ra', name, state.model)) ui.toast('已保存「' + name + '」', 'ok');
        else ui.toast('保存失败：浏览器存储不可用', 'err');
      });
    }
    function open() {
      const items = DDB.store.list('ra');
      const body = items.length
        ? '<div class="store-list">' + items.map(function (it) {
          return '<div class="store-item"><div><div class="si-name">' + util.esc(it.name) + '</div>' +
            '<div class="si-meta">' + util.esc(util.fmtAgo(it.savedAt)) + '</div></div>' +
            '<div class="si-actions"><button class="btn btn--sm" data-open="' + util.esc(it.name) + '">打开</button>' +
            '<button class="btn btn--sm btn--danger" data-del="' + util.esc(it.name) + '">删除</button></div></div>';
        }).join('') + '</div>'
        : '<div class="store-empty">还没有保存过表达式。</div>';
      const m = ui.modal({
        title: '打开表达式', body: body, wide: false,
        onMount: function (el, close) {
          el.addEventListener('click', function (e) {
            const o = util.closest(e.target, '[data-open]');
            if (o) {
              const rec = DDB.store.load('ra', o.getAttribute('data-open')!);
              if (rec && rec.model) { state.model = normalize(rec.model); state.sel = null; history.reset(); refresh(); fitView(); close(); }
              return;
            }
            const d = util.closest(e.target, '[data-del]');
            if (d) {
              const name = d.getAttribute('data-del')!;
              DDB.store.remove('ra', name);
              d.closest('.store-item')?.remove();
              ui.toast('已删除「' + name + '」');
            }
          });
        }
      });
      void m;
    }
    function exportJSON() {nkExport.json(DDB.io,slug(state.model.name||'relational-algebra')+'.ra',state.model)}
    function importJSON() {
      DDB.io.pickFile('.json,application/json').then(function (f) {
        if (!f) return;
        try {
          const obj = JSON.parse(f.text);
          state.model = normalize(obj);
          state.sel = null; history.reset(); refresh(); fitView();
          ui.toast('已导入 ' + f.name, 'ok');
        } catch (e) { ui.toast('导入失败：JSON 解析错误', 'err'); }
      });
    }
    function exportExpr() {
      if(__EXAM__)return;DDB.io.download(slug(state.model.name||'relational-algebra')+'.txt',exprOf(state.model.root)+'\n','text/plain');ui.toast('已下载表达式文本','ok')}
    function copyExpr(btn:HTMLElement) {
      if(__EXAM__)return;
      DDB.io.copy(exprOf(state.model.root)).then(function (ok) {
        ui.toast(ok ? '已复制表达式' : '复制失败，请手动选择', ok ? 'ok' : 'err');
        if (btn) { btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制'; }, 1200); }
      });
    }

    /* ---------- 规范化 ---------- */
    function normalize(model:unknown) {return nkModels.ra(model,emptyModel,uid,mkNode,KINDS)}

    /* ---------- 命令 ---------- */
    function command(act:string, el:HTMLElement) {return nkCommands.ra(act,el,{ui,state,canvasEl,history,addOp,applyView,deleteNode,emptyModel,everyNode,exportJSON,fitView,importJSON,open,pushNow,redo,refresh,save,scrollSelectedIntoView,undo,zoomAt,...(__EXAM__?{}:{$,copyExpr,exportExpr,renderExpr,sampleModel,setTab})})}

    function scrollSelectedIntoView(){
      if(!state.sel)return
      const node=findNode(state.model.root,state.sel)?.node
      const size=geo[state.sel]
      if(node?.x===undefined||node.y===undefined||!size)return
      const {view}=state
      const w=canvasEl.clientWidth,h=canvasEl.clientHeight
      const left=node.x*view.s+view.x,top=node.y*view.s+view.y
      if(left>=40 && top>=40 && left+size.w*view.s<=w-40 && top+size.h*view.s<=h-40)return
      view.x=w/2-(node.x+size.w/2)*view.s
      view.y=h/2-(node.y+size.h/2)*view.s
      applyView()
    }

    /* ---------- 刷新 ---------- */
    function refresh(opts:{keepInspector?:boolean}={}) {
      opts = opts || {};
      renderNodes();
      renderEdges();
      renderOutline();
      if(!__EXAM__){renderChecks();renderExpr()}
      if (!opts.keepInspector) renderInspector();
      updateToolbar();
      saveDraft();
    }

    /* ---------- 事件 ---------- */
    root.addEventListener('click', function (e) {
      const tab = util.closest(e.target, '[data-tab]');
      if (tab && root.contains(tab)) {
        const name = tab.getAttribute('data-tab')!;
        if (!__EXAM__ && name === 'checks') renderChecks();
        else if (!__EXAM__ && name === 'expr') renderExpr();
        setTab(name);
        return;
      }
      const bindEl = util.closest(e.target, '[data-bind]');
      if (bindEl) return;
      const actEl = util.closest(e.target, '[data-act]');
      if (actEl && root.contains(actEl)) { command(actEl.getAttribute('data-act')!, actEl); return; }
      if (util.closest(e.target, '.tool-left') || util.closest(e.target, '.tool-right')) return;
      const nodeEl = util.closest(e.target, '.ra-node');
      if (nodeEl) {
        state.sel = nodeEl.getAttribute('data-node');
        state.tab = 'insp';
        refresh();
        scrollSelectedIntoView();
        return;
      }
      state.sel = null;
      refresh();
    });

    root.addEventListener('input', function (e) {
      const el = e.target as HTMLInputElement;
      if (!el || !el.getAttribute || !el.getAttribute('data-bind')) return;
      const key = el.getAttribute('data-bind');
      const r = state.sel ? findNode(state.model.root, state.sel) : null;
      if (!r) return;
      if(key==='name'||key==='cols'||key==='pred'||key==='cond'||key==='aggs'||key==='groupBy'||key==='map')r.node[key]=el.value;
      else return;
      schedulePush();
      refresh({ keepInspector: true });
    });
    root.addEventListener('change', function (e) {
      const el = e.target as HTMLInputElement;
      if (!el || !el.getAttribute || !el.getAttribute('data-bind')) return;
      pushNow();
      refresh({ keepInspector: true });
    });

    canvasEl.addEventListener('wheel', function (e) {
      e.preventDefault();
      const rect = canvasEl.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? 1.12 : 1 / 1.12);
    }, { passive: false });

    let pan:Pan|null=null;
    let nodeDrag:Drag|null=null;
    function subtreeOf(id:string) {
      const found = findNode(state.model.root, id);
      const list:Branch[]=[];
      if (!found) return list;
      everyNode(found.node, function (n) { list.push({ n: n, ox: n.ox || 0, oy: n.oy || 0 }); });
      return list;
    }

        function contextForGesture(){
          return {root,canvasEl,state,applyView,room:DDB.room,renderEdges,pushNow,
            busy:()=>ui.toast(WS.t('In use','In uso','其他成员正在拖动')),
            subtreeOf,finish:(id:string)=>{state.sel=id;pushNow();refresh();scrollSelectedIntoView()}};
        }
        canvasEl.addEventListener('pointerdown',e=>{
          if(nodeDrag||pan)return;
          const start=nkCardPointer.start(e,contextForGesture());
          if(start){nodeDrag=start.card||null;pan=start.pan||null}
        });
        function onPointerMove(e:PointerEvent){
          if(nodeDrag||pan)nkCardPointer.move(e,nodeDrag,pan,contextForGesture())
        }
        function onPointerUp(e:Event){
          if(!nkPointer.owns(e,nodeDrag||pan))return;
          const d=nodeDrag,p=pan;
          nodeDrag=pan=null;
          nkCardPointer.end(e,d,p,contextForGesture())
        }
        window.addEventListener('blur',onPointerUp);
      window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    nkBindEditorKeys(root,{delete:()=>{if(state.sel)deleteNode(state.sel)},'zoom-selection':()=>{if(state.sel)scrollSelectedIntoView()}})
    function onKeyDown(e:KeyboardEvent) {
      if(e.isComposing||e.keyCode===229||e.defaultPrevented||e.altKey||root.inert||document.querySelector("dialog[open],#modalHost .modal-backdrop"))return
      if (!root.isConnected || !root.offsetParent) return;
      if (util.inField(e)) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (ctrl && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (ctrl && k === 'y') { e.preventDefault(); redo(); return; }
      if (ctrl && k === 's') { e.preventDefault(); save(); return; }
      if (k === 'delete' || k === 'backspace') {
        if (state.sel) { e.preventDefault(); deleteNode(state.sel); }
        return;
      }
      if (k === 'escape') { if (state.sel) { state.sel = null; refresh(); } return; }
      if (k === 'l' && !ctrl) { refresh(); fitView(); }
    }
    document.addEventListener('keydown', onKeyDown);

    /* ---------- 初始化 ---------- */
    const restored = loadDraft();
    state.model = normalize(state.model);
    if (restored) history.reset();
    WS.beginModel('ra', state.model);
    applyView();
    refresh();
    const initialFit=restored ? setTimeout(fitView,60) : undefined;

    function applyShared(value:Model) {
      clearTimeout(draftTimer);draftTimer=undefined; clearTimeout(histTimer);histTimer=undefined;

      state.model = normalize(value || emptyModel());
      if(state.sel&&!findNode(state.model.root,state.sel))state.sel=null; history.reset(); refresh();
    }
    DDB.room.attach('ra',{
      root,
      cancelDrag(id){
        if(nodeDrag?.id!==id)return;
        nodeDrag.items.forEach(it=>Object.assign(it.n,{ox:it.ox,oy:it.oy}));
        nodeDrag=null;refresh();
      },
      view:()=>({...state.view}),
      follow:v=>{Object.assign(state.view,v);applyView()},
      read(){
        const model=structuredClone(state.model);
        everyNode(model.root,n=>{delete n.x;delete n.y;delete n.bx;delete n.by});
        return model;
      },
      snapshot:()=>structuredClone({model:state.model,view:state.view}),
      write:applyShared,
      restore(saved){state.view=saved.view;applyShared(saved.model);applyView()},
      busy:()=> (!!root.querySelector('.dragging'))
    });

    /* 触屏双指缩放（手机 / 平板） */
    const removePinch = (function () {
      const pts = new Map<number,XY>();
      let active = false, startDist = 0, startS = 1, startVX = 0, startVY = 0;
      let startMid = { x: 0, y: 0 }, swallowUntil = 0;
      function midPoint(r:DOMRect) {
        const list = Array.from(pts.values());
        return { x: (list[0].x + list[1].x) / 2 - r.left, y: (list[0].y + list[1].y) / 2 - r.top };
      }
      function down(e:PointerEvent) {
        if(e.target instanceof Element && e.target.closest('.nk-map'))return;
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
        const ns = Math.max(0.25, Math.min(2.2, startS * (d / startDist)));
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
      if(!__EXAM__)window.removeEventListener('ddb:sql-unlock',unlock);
      clearTimeout(initialFit);
      releaseDraftListeners();
      if (removePinch) removePinch();
      clearTimeout(histTimer);histTimer=undefined;
      clearTimeout(draftTimer);draftTimer=undefined;
      if (!DDB.room.guest)writeDraft();
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);window.removeEventListener('blur',onPointerUp);
      cards?.destroy();
      updateMap.destroy();
      raster?.destroy();
      root.innerHTML = '';
    };
  }
  DDB.registerTool('ra', { title: 'designQT basic · 关系代数', mount: mount });
})();
