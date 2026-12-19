import {attributeLayer} from './attribute-layer'

  const { util, ui, store, io } = DDB;
  const esc = util.esc;

  const TYPES = ['AUTO', 'INT', 'BIGINT', 'VARCHAR(64)', 'VARCHAR(255)', 'TEXT', 'DATE', 'TIMESTAMP', 'DECIMAL(10,2)', 'REAL', 'BOOLEAN'];
  const STORE_KIND = 'er';
  const ER_ICONS = {
    entity: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.3" y="4.5" width="11.4" height="7" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
    rel: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.4 13.6 8 8 13.6 2.4 8Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
    attr: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.2" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8" r="1.5" fill="currentColor"/></svg>',
    pk: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="4.6" cy="8" r="2.1" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M6.8 8h6.6M11.4 8v2M13.4 8v1.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>'
  };


  /* ---------------- 模型 ---------------- */
  function uid(p) { return util.uid(p); }
  function emptyModel() {
    return { version: 1, name: 'Untitled ER model', entities: [], relationships: [], isas: [] };
  }
  function newAttr(name) {return nkFields.attribute(name,uid)}

  function normalize(m) {return nkModels.er(m,uid)}
  function sampleModel() {
    return normalize({
      name: '选课系统 (University)',
      entities: [
        { id: 'ent_person', name: 'Person', x: 520, y: 40, attributes: [
          { name: 'id', type: 'INT', key: true }, { name: 'name', type: 'VARCHAR(64)' }
        ] },
        { id: 'ent_dept', name: 'Department', x: 120, y: 340, attributes: [
          { name: 'id', type: 'INT', key: true }, { name: 'name', type: 'VARCHAR(64)' }
        ] },
        { id: 'ent_prof', name: 'Professor', x: 320, y: 250, attributes: [
          { name: 'email', type: 'VARCHAR(255)' }, { name: 'office', type: 'VARCHAR(64)' }
        ] },
        { id: 'ent_stu', name: 'Student', x: 760, y: 250, attributes: [
          { name: 'email', type: 'VARCHAR(255)' }, { name: 'birthDate', type: 'DATE' }
        ] },
        { id: 'ent_course', name: 'Course', x: 560, y: 560, attributes: [
          { name: 'id', type: 'INT', key: true }, { name: 'title', type: 'VARCHAR(255)' }, { name: 'credits', type: 'INT' }
        ] }
      ],
      relationships: [
        { id: 'rel_belongs', name: 'BelongsTo', x: 300, y: 470, participants: [
          { entityId: 'ent_dept', min: 1, max: 'N', role: '' },
          { entityId: 'ent_stu', min: 0, max: '1', role: '' }
        ] },
        { id: 'rel_teaches', name: 'Teaches', x: 640, y: 420, participants: [
          { entityId: 'ent_prof', min: 0, max: 'N', role: '' },
          { entityId: 'ent_course', min: 0, max: '1', role: '' }
        ] },
        { id: 'rel_enrolls', name: 'Enrolls', x: 780, y: 600, participants: [
          { entityId: 'ent_stu', min: 0, max: 'N', role: '' },
          { entityId: 'ent_course', min: 0, max: 'N', role: '' }
        ], attributes: [{ name: 'grade', type: 'DECIMAL(10,2)' }] }
      ],
      isas: [
        { id: 'isa_person', parentId: 'ent_person', childIds: ['ent_prof', 'ent_stu'], totality: 't', exclusivity: 'e' }
      ]
    });
  }

  /* ---------------- 挂载 ---------------- */
export function mountSurface(root, adaptModel) {
    const isFull = true; // designER basic 已移除，始终是完整版
    const state = {
      model: emptyModel(),
      view: { x: 40, y: 30, s: 1 },
      selected: null,
      selectedAttr: null,
      linking: false,
      linkFrom: null,
      tab: 'insp',
      schema: null,
      inspScroll: 0,
      hintCursor: null
    };
    let histTimer = null;
    let schemaTimer = null;
    let dirty = false;
    let drag = null;
    let attrDrag = null;
    let pan = null;
    let pendingFrame = false;

    /* ---------- DOM ---------- */
    nkLayout(root,'er',isFull);

    const $ = function (sel) { return root.querySelector(sel); };
    const canvasEl = $('#erCanvas');
    const worldEl = $('#erWorld');
    const nodesEl = $('#erNodes');
    const attrNodesEl = $('#erAttrNodes');
    const edgesEl = $('#erEdges');
    const overlayEl = $('#erOverlay');
    const hintEl = $('#erHint');
    const menuEl = $('#erMenu');
    const edgeMenuEl = $('#erEdgeMenu');
    const EDGE_POP = { scale: 0.92, shift: 0.28, open: 200, close: 145 };
    const CPK_POP = { scale: 0.92, shift: 0.28, open: 200, close: 145 };



    /* ---------- 历史 ---------- */
    const history = DDB.createHistory({
      get: function () { return state.model; },
      set: function (m) { state.model = m; },
      limit: 80
    });
    history.reset();


    function pushNow() {
      if (!dirty) return;
      clearTimeout(histTimer);
      dirty = false;
      history.push();
      updateToolbar();
      saveDraft();
    }
    function commitChange() {
      dirty = true;
      pushNow();
    }
    function schedulePush() {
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

    /* ---------- 草稿自动保存（刷新后仍保留） ---------- */
    let draftTimer = null;
    let personal = null, board, composing=false;
    root.addEventListener('compositionstart',()=>composing=true);
    root.addEventListener('compositionend',()=>composing=false);
    const live = DDB.liveShare(root.querySelector('[data-act=live]'), {
      peek: () => state.model,
      get: () => util.clone(state.model),
      cursor:(id,p)=>board?.cursor(id,p),
      follow:id=>board?.follow(id),
      preview:()=>buildStandaloneSvg().svg,
      yieldDrag(id){
        if(board?.yieldDrag(id))return;
        if(drag?.id===id){
          const n=getNode(drag.ntype,id);
          if(n)Object.assign(n,{x:drag.ox,y:drag.oy});
          drag=null;
        }else if(attrDrag?.attrId===id){
          Object.assign(findAttrModel(id),attrDrag.original);
          attrDrag=null;
        }else return;
        renderNodes();drawEdges();
        ui.toast(WS.t('Moving elsewhere','Spostamento in corso','其他成员正在拖动'));
      },
      busy: () => composing || drag || attrDrag || board?.busy() || root.querySelector('[contenteditable=true]'),
      toolbar: updateToolbar,
      lock() { root.inert = true; },
      set(model, first) {
        const next = normalize(model);
        if (first) {
          personal = { model: state.model, view: { ...state.view } };
          state.selected = state.selectedAttr = null;
          root.inert = false;
        }
        const input=document.activeElement;
        const typing=input?.matches('#erTabInsp input[type=text]');
        const binding=typing&&input.dataset.bind;
        const pos=typing&&input.selectionStart;
        clearTimeout(histTimer);
        dirty = false;
        state.model = next;
        history.reset();
        refresh();
        if(binding){
          const field=Array.from(root.querySelectorAll('#erTabInsp input[data-bind]')).find(el=>el.dataset.bind===binding);
          if(field){
            field.focus({preventScroll:true});
            const at=Math.max(0,pos+field.value.length-input.value.length);
            field.setSelectionRange(at,at);
          }
        }
        if (first) fitView();
      },
      restore() {
        root.inert = false;
        if (!personal) return;
        Object.assign(state, personal);
        personal = null;
        state.selected = state.selectedAttr = null;
        attrLayoutCache = {};
        history.reset();
        applyView();
        refresh();
      }
    });
    board=window.boardTools({occupied:()=>!!(drag||attrDrag||pan),resetCache:()=>{attrLayoutCache={}},root,canvas:canvasEl,world:worldEl,state,all:allNodes,select,refresh,applyView,fitView,center:viewCenter,findAttr:findAttrModel,commit:commitChange,edges:drawEdges,live});
    function saveDraft(syncModel=true) {
      if(syncModel){
        live.update();
        if (live.undo) updateToolbar();
      }
      clearTimeout(draftTimer);draftTimer=null;
      if (live.guest) return;
      draftTimer = setTimeout(writeDraft, 200);
    }
    function writeDraft() {
      draftTimer=null;
      if(live.guest)return;
        if (!DDB.draft) return;
        DDB.draft.save('er', { model: state.model, view: state.view });
    }
    function flushDraft(){
      if(!root.isConnected||live.guest||(!draftTimer&&!(dirty)) )return;
      clearTimeout(draftTimer);draftTimer=null;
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
      const d = DDB.draft && DDB.draft.load('er');
      if (!d || !d.model) return false;
      const m = normalize(d.model);
      if (!m.entities.length && !m.relationships.length) return false;
      state.model = m;
      if (d.view && typeof d.view.s === 'number') {
        state.view = {
          x: Number(d.view.x) || 40, y: Number(d.view.y) || 30,
          s: util.clamp(Number(d.view.s) || 1, 0.2, 2.2)
        };
      }
      return true;
    }
    function mutate(fn, opts) {
      opts = opts || {};
      fn(state.model);
      if (opts.history !== false) pushNow();
      refresh(opts);
    }
    function undo() {
      pushNow();
      if (live.undo) { live.undo.undo(); return; }
      if (history.undo()) { normalizeSelection(); refresh(); }
    }
    function redo() {
      if (live.undo) { live.undo.redo(); return; }
      if (history.redo()) { normalizeSelection(); refresh(); }
    }

    /* ---------- 查找 ---------- */
    let renderIndex;
    function getEntity(id) { return renderIndex ? renderIndex.entities.get(id) : state.model.entities.find(function (e) { return e.id === id; }); }
    function getRel(id) { return renderIndex ? renderIndex.rels.get(id) : state.model.relationships.find(function (r) { return r.id === id; }); }
    function getIsa(id) { return state.model.isas.find(function (i) { return i.id === id; }); }
    function getNode(ntype, id) {
      if (ntype === 'entity') return getEntity(id);
      if (ntype === 'relationship') return getRel(id);
      if (ntype === 'isa') return getIsa(id);
      return null;
    }
    function nodeName(n) { return (n && n.name) || '（未命名）'; }
    function allNodes() {return nkRecords.all(state.model)}
    function normalizeSelection() {nkRecords.normalize(state,getNode)}

    /* ---------- 视图 ---------- */
    const panels = window.nkPanels(root,window.WS.t);
    function updateFontGeometry(){
          if(!state.model||root.querySelector('[contenteditable=true]'))return
          attrLayoutCache={};renderNodes();drawEdges()
        }
        document.fonts?.addEventListener('loadingdone',updateFontGeometry)
        const nodeSheet=window.nkNodeCanvas?.(canvasEl,nodesEl,()=>state.view);
    const raster = window.nkEdges?.(canvasEl,edgesEl,()=>state.view);
    const zoomControl = window.nkZoom?.(root.querySelector('#erZoom'), scale => zoomAt(scale/state.view.s));
    function applyView() {
      worldEl.style.transform = 'translate(' + state.view.x + 'px,' + state.view.y + 'px) scale(' + state.view.s + ')';
      board?.paint();
      raster?.view();
      nodeSheet?.view();
      const z = $('#erZoom');
      if (zoomControl) zoomControl.update(state.view.s);
      else if (z) z.textContent = Math.round(state.view.s * 100) + '%';
      // Pan and zoom are local, and never require a CRDT model comparison.
      saveDraft(false);
    }
    function viewCenter() {
      const r = canvasEl.getBoundingClientRect();
      return {
        x: (r.width / 2 - state.view.x) / state.view.s,
        y: (r.height / 2 - state.view.y) / state.view.s
      };
    }
    function fitView(forceMin) {
      const list = allNodes();
      if (!list.length) {
        state.view = { x: 40, y: 30, s: 1 };
        applyView();
        return;
      }
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      list.forEach(function (it) {
        if (it.ntype === 'isa') return;
        const el = elFor(it.node.id);
        const w = el ? nkSize.elementSize(el).w : 180;
        const h = el ? nkSize.elementSize(el).h : 100;
        minX = Math.min(minX, it.node.x);
        minY = Math.min(minY, it.node.y);
        maxX = Math.max(maxX, it.node.x + w);
        maxY = Math.max(maxY, it.node.y + h);
      });
      if (!isFinite(minX)) { state.view = { x: 40, y: 30, s: 1 }; applyView(); return; }
      // 属性小球同样参与取景（它们连在实体/关系周围，会比节点本身更靠外）
      Array.prototype.forEach.call(attrNodesEl.children, function (el) {
        const m = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(el.style.transform || '');
        if (!m) return;
        const x = parseFloat(m[1]), y = parseFloat(m[2]);
        minX = Math.min(minX, x - 30);
        minY = Math.min(minY, y - 26);
        maxX = Math.max(maxX, x + nkSize.elementSize(el).w + 30);
        maxY = Math.max(maxY, y + nkSize.elementSize(el).h + 26);
      });
      const r = canvasEl.getBoundingClientRect();
      const pad = 64;
      const bw = Math.max(maxX - minX, 1);
      const bh = Math.max(maxY - minY, 1);
      const autoMin = r.width < 640 ? 0.2 : (r.width < 900 ? 0.34 : 0.62);
      const minFit = Math.min(forceMin || autoMin, autoMin);
      const s = util.clamp(Math.min((r.width - pad * 2) / bw, (r.height - pad * 2) / bh), minFit, 1.2);
      state.view.s = s;
      state.view.x = r.width / 2 - (minX + bw / 2) * s;
      state.view.y = r.height / 2 - (minY + bh / 2) * s;
      applyView();
    }
    function centerNode(ntype, id) {
      const n = getNode(ntype, id);
      if (!n) return;
      if (ntype === 'isa') {
        const par = n.parentId ? getEntity(n.parentId) : null;
        if (par) { centerNode('entity', par.id); return; }
      }
      const el = elFor(id);
      const w = el ? nkSize.elementSize(el).w : 200;
      const h = el ? nkSize.elementSize(el).h : 100;
      const r = canvasEl.getBoundingClientRect();
      state.view.x = r.width / 2 - (n.x + w / 2) * state.view.s;
      state.view.y = r.height / 2 - (n.y + h / 2) * state.view.s;
      applyView();
    }
    function zoomAt(factor, cx, cy) {
      if (!menuEl.hidden) hideNodeMenu(false);
      if (!edgeMenuEl.hidden) hideEdgeMenu(false);
      const r = canvasEl.getBoundingClientRect();
      const sx = cx == null ? r.width / 2 : cx - r.left;
      const sy = cy == null ? r.height / 2 : cy - r.top;
      const wx = (sx - state.view.x) / state.view.s;
      const wy = (sy - state.view.y) / state.view.s;
      const ns = util.clamp(state.view.s * factor, 0.2, 2.2);
      state.view.x = sx - wx * ns;
      state.view.y = sy - wy * ns;
      state.view.s = ns;
      applyView();
    }

    /* ---------- 渲染：节点 ---------- */
    const nodeById = new Map();
    function elFor(id) { return nodeById.get(id); }

    /* ---------- 渲染：实体 / 关系 / ISA 节点 ---------- */
    /* 某个实体 / 关系下的主键名（含子属性），按模型顺序 */
    function keyNamesOf(owner) {
      const names = [];
      (owner.attributes || []).forEach(function (a) {
        if (a.key) names.push(a.name);
        (a.children || []).forEach(function (c) { if (c.key) names.push(c.name); });
      });
      return names;
    }
    /* 复合键摘要：最多展示两个键名，其余折叠为 +N，避免实体框随键数量无限变宽 */
    function keySummary(names) {
      const shown = names.slice(0, 2);
      let text = shown.join(' + ');
      if (names.length > shown.length) text += ' +' + (names.length - shown.length);
      return text;
    }
    /* ---------- 外键（引用的另一端实体的主键） ---------- */
    function findAttrById(owner, attrId) {
      if (!owner) return null;
      let found = null;
      (owner.attributes || []).forEach(function (a) {
        if (a.id === attrId) found = a;
        (a.children || []).forEach(function (c) { if (c.id === attrId) found = c; });
      });
      return found;
    }
    function keyAttrList(entity) {
      const out = [];
      (entity.attributes || []).forEach(function (a) {
        if (a.key) out.push(a);
        (a.children || []).forEach(function (c) { if (c.key) out.push(c); });
      });
      return out;
    }
    function fkEntries(ent) {
      const out = [];
      (ent.fks || []).forEach(function (f) {
        const target = getEntity(f.refEntityId);
        const ref = findAttrById(target, f.refAttrId);
        const rel = f.relId ? getRel(f.relId) : null;
        if (!target || !ref || !ref.key) return;
        out.push({ fk: f, target: target, ref: ref, rel: rel });
      });
      return out;
    }
    function fkLabel(e) {
      return e.target.name + '.' + e.ref.name;
    }
    function fkIsIdentifying(ent, fk) {
      if (!fk) return false;
      if (typeof fk.inPk === 'boolean') return fk.inPk;
      return ent ? keyAttrList(ent).length === 0 : false;
    }
    /* 外部标识关系（标识外键 / 弱实体标识关系）：用于画布上绘制 chiave esterna / chiave composta */
    function externalIdRelIds(ent) {
      if(!renderIndex||!ent)return collectExternalIds(ent);
      if(!renderIndex.external.has(ent))renderIndex.external.set(ent,collectExternalIds(ent));
      return renderIndex.external.get(ent);
    }
    function collectExternalIds(ent) {
      if (!ent) return [];
      const byRel = {};
      const order = [];
      fkEntries(ent).forEach(function (e) {
        if (!e.rel || !fkIsIdentifying(ent, e.fk)) return;
        if (!byRel[e.rel.id]) {
          byRel[e.rel.id] = { relId: e.rel.id, rel: e.rel, labels: [] };
          order.push(byRel[e.rel.id]);
        }
        byRel[e.rel.id].labels.push(fkLabel(e));
      });
      if (ent.weak) {
        let best = null;
        for (let i = 0; i < state.model.relationships.length; i += 1) {
          const rel = state.model.relationships[i];
          const mine = rel.participants.find(function (p) { return p.entityId === ent.id; });
          if (!mine || mine.max !== '1') continue;
          const others = rel.participants.filter(function (p) { return p.entityId !== ent.id; });
          if (others.length !== 1) continue;
          const owner = getEntity(others[0].entityId);
          if (!owner || owner.id === ent.id) continue;
          if (mine.min === 1) { best = { rel: rel, owner: owner }; break; }
          if (!best) best = { rel: rel, owner: owner };
        }
        if (best && !byRel[best.rel.id]) {
          const ownerKeys = keyNamesOf(best.owner);
          const lbl = best.owner.name + '.' + (ownerKeys[0] || 'id');
          byRel[best.rel.id] = { relId: best.rel.id, rel: best.rel, labels: [lbl] };
          order.push(byRel[best.rel.id]);
        }
      }
      return order;
    }


    /* ---------- 键 chip 详情浮层：点击复合键 / 外键查看完整键名 ---------- */
    let cpkPop = null;
    function cpkLang() {
      const l = String(document.documentElement.lang || 'en').toLowerCase();
      if (l.indexOf('it') === 0) return 'it';
      if (l.indexOf('zh') === 0) return 'zh';
      return 'en';
    }
    function cpkTexts(isComposite, count) {
      const l = cpkLang();
      if (l === 'it') return { title: isComposite ? 'Chiave composta' : 'Chiave', count: count + (count === 1 ? ' chiave' : ' chiavi'), close: 'Chiudi' };
      if (l === 'zh') return { title: isComposite ? '复合键' : '键', count: count + ' 个键', close: '关闭' };
      return { title: isComposite ? 'Composite key' : 'Key', count: count + (count === 1 ? ' key' : ' keys'), close: 'Close' };
    }
    function cpkTitle(isComposite, names) {
      return cpkTexts(isComposite, names.length).title + (cpkLang() === 'zh' ? '：' : ': ');
    }
    function hideCpkPop(animate) {
      if (!cpkPop) return;
      const pop = cpkPop.pop;
      cpkPop = null;
      const remove = function () { if (pop && pop.parentNode) pop.parentNode.removeChild(pop); };
      if (animate && ui.popFrom && pop) ui.popFrom(pop, pop._popAnchor || null, 'close', remove, CPK_POP);
      else remove();
    }
    function showCpkPop(chip) {hideCpkPop(false);cpkPop=nkMenus.keys(chip,cpkTexts,ui,CPK_POP)}
    function toggleCpkPop(chip) {
      if (cpkPop && cpkPop.chip === chip) { hideCpkPop(true); return; }
      showCpkPop(chip);
    }
    function onCpkPointerDown(e) {
      if (!cpkPop) return;
      if (e.target.closest('#cpkPop') || e.target.closest('.er-cpk, .er-fk, .e-keyhit')) return;
      hideCpkPop(true);
    }
    function onCpkKeyDown(e) {
      if (e.key === 'Escape' && cpkPop) { e.preventDefault(); hideCpkPop(true); }
    }
    function onCpkWheel(e) {
      if (!cpkPop || e.target.closest('#cpkPop')) return;
      hideCpkPop(true);
    }
    document.addEventListener('pointerdown', onCpkPointerDown, true);
    document.addEventListener('keydown', onCpkKeyDown);
    window.addEventListener('wheel', onCpkWheel, { passive: true, capture: true });
    edgesEl.addEventListener('click', function (e) {
      const hit = e.target.closest('.e-keyhit');
      if (!hit || state.linking) return;
      e.preventDefault();
      e.stopPropagation();
      toggleCpkPop(hit);
    });
    nodesEl.addEventListener('click', function (e) {
      const chip = e.target.closest('.er-cpk, .er-fk');
      if (!chip || !nodesEl.contains(chip) || state.linking) return;
      e.preventDefault();
      e.stopPropagation();
      toggleCpkPop(chip);
    });
    nodesEl.addEventListener('keydown', function (e) {
      const chip = e.target.closest('.er-cpk, .er-fk');
      if (!chip || !nodesEl.contains(chip) || state.linking) return;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      toggleCpkPop(chip);
    });
    /* 某个实体可选的外键来源：它能参与的每个关系里，另一端实体的主键属性 */
    function fkCandidates(ent) {
      const seen = {};
      const out = [];
      state.model.relationships.forEach(function (r) {
        if (!r.participants.some(function (p) { return p.entityId === ent.id; })) return;
        r.participants.forEach(function (p) {
          if (p.entityId === ent.id) return;
          const other = getEntity(p.entityId);
          if (!other) return;
          keyAttrList(other).forEach(function (a) {
            const key = other.id + '|' + a.id;
            if (seen[key]) return;
            seen[key] = 1;
            out.push({ relId: r.id, relName: r.name, entity: other, attr: a });
          });
        });
      });
      return out;
    }

    function pruneFks() {
      state.model.entities.forEach(function (ent) {
        if (!Array.isArray(ent.fks)) { ent.fks = []; return; }
        ent.fks = ent.fks.filter(function (f) {
          const target = getEntity(f.refEntityId);
          const ref = findAttrById(target, f.refAttrId);
          const rel = f.relId ? getRel(f.relId) : null;
          return !!(target && ref && (!f.relId || rel));
        });
      });
    }
    function clipLabel(name, max) {
      var chars = Array.from(String(name == null ? '' : name));
      if (chars.length <= (max || 14)) return String(name == null ? '' : name);
      return chars.slice(0, max || 14).join('') + '\u2026';
    }
    function relWidth(name) {return nkSize.size('relationship',name).w}
    function renderNodes() {
      nkNodes.er(nodesEl,state.model,clipLabel,relWidth);
      nodeById.clear();
      for(const element of nodesEl.children)nodeById.set(element.dataset.node,element);
      renderAttrNodes();
      paintSelection();
    }

    /* ---------- 渲染：属性小球（每个属性一个连着实体的圆） ---------- */
    function ownerKeyStats(rootKind, rootId) {
      const owner = rootKind === 'entity' ? getEntity(rootId) : getRel(rootId);
      if (!owner) return { top: 0, child: 0, total: 0 };
      if(renderIndex?.keys.has(owner))return renderIndex.keys.get(owner);
      let top = 0, child = 0;
      owner.attributes.forEach(function (a) {
        if (a.key) top++;
        (a.children || []).forEach(function (c) { if (c.key) child++; });
      });
      const stats={top,child,total:top+child};
      renderIndex?.keys.set(owner,stats);
      return stats;
    }
    let attrGroups = []
    const {elements:attrElements,update:updateAttributes}=attributeLayer(attrNodesEl)
    function renderAttrNodes(){
      attrGroups=updateAttributes(state.model,attrLayoutCache,ownerKeyStats,externalIdRelIds)
    }

    /* 找到属性（含子属性）的模型对象 */
    function findAttrModel(id) {return nkRecords.find(state.model,id)||null}

    /* 把属性小球排到所属实体 / 关系 / 父属性周围（椭圆环），并返回位置表
       尺寸很小，名字在外面；自动位置会做一次腾挪，尽量互相不压住 */
    /* 属性小球排布：按槽位确定位置（同一结构永远得到同一位置，不会跳动），
       名字需要的空间不足时整体放大环半径 */
    let attrLayoutCache = {};
    function attrHalfSize(el) {
      if (!el) return { hw: 9, hh: 9 };
      if (el.getAttribute('data-owner-kind') === 'attr') return { hw: 6, hh: 6 };
      if (el.classList && el.classList.contains('is-composite')) return { hw: 17, hh: 9 };
      return { hw: 9, hh: 9 };
    }
    /* 属性小球手动拖拽时记录「所属元素的中心」作为锚点；元素移动时小球跟着平移 */
    function ownerCentre(kind, id) {
      const num = function (m, i) { return m ? parseFloat(m[i]) : 0; };
      if (kind === 'attr') {
        const el = attrElements.get(id);
        if (!el) return { x: 0, y: 0 };
        const m = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(el.style.transform || '');
        const hs = attrHalfSize(el);
        return { x: num(m, 1) + hs.hw, y: num(m, 2) + hs.hh };
      }
      const el = elFor(id);
      if (!el) return { x: 0, y: 0 };
      const m = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(el.style.transform || '');
      return { x: num(m, 1) + nkSize.elementSize(el).w / 2, y: num(m, 2) + nkSize.elementSize(el).h / 2 };
    }
    function edgeAnglesByOwner(geo) {
      const map = {};
      function addAngle(id, ang) {
        if (!id || !isFinite(ang)) return;
        (map[id] = map[id] || []).push(ang);
      }
      state.model.relationships.forEach(function (rel) {
        const rg = geo[rel.id];
        if (!rg) return;
        (rel.participants || []).forEach(function (p) {
          const eg = geo[p.entityId];
          if (!eg) return;
          addAngle(p.entityId, Math.atan2(rg.y - eg.y, rg.x - eg.x));
          addAngle(rel.id, Math.atan2(eg.y - rg.y, eg.x - rg.x));
        });
      });
      state.model.isas.forEach(function (isa) {
        const pg = isa.parentId && geo[isa.parentId];
        if (!pg) return;
        const kids = (isa.childIds || []).map(function (cid) { return { cid: cid, g: geo[cid] }; }).filter(function (k) { return k.g; });
        if (!kids.length) return;
        let vx = 0, vy = 0;
        kids.forEach(function (k) { vx += k.g.x - pg.x; vy += k.g.y - pg.y; });
        addAngle(isa.parentId, Math.atan2(vy, vx));
        kids.forEach(function (k) { addAngle(k.cid, Math.atan2(pg.y - k.g.y, pg.x - k.g.x)); });
      });
      return map;
    }

    function pickOpenSectorAngles(n, blocked) {return nkGeometry.angles(n,blocked)}
    const drawnAttrs = new WeakMap();
    function layoutAttrs(preGeo) {
      const pos = {};
      const geo = preGeo || computeGeo();
      if (!attrGroups.length) return pos;
      const blockedById = edgeAnglesByOwner(geo);
      const changed = [];
      const index=new Map();
      for(const owner of [...state.model.entities,...state.model.relationships]){
        for(const a of owner.attributes){
          index.set(a.id,a);
          for(const c of a.children||[])index.set(c.id,c);
        }
      }
      function ownerBox(kind, id) {
        if (kind === 'attr' && pos[id]) return pos[id];
        return geo[id] || null;
      }
      attrGroups.forEach(function ([k,list,ids]) {
        const kind = k.split(':')[0];
        const id = k.slice(kind.length + 1);
        const owner = ownerBox(kind, id);
        if (!owner) return;
        const isAttrOwner = kind === 'attr';
        const halfW = (owner.w || 18) / 2;
        const halfH = (owner.h || 18) / 2;
        const n = list.length;
        const baseRx = halfW + (isAttrOwner ? 30 : 54);
        const baseRy = halfH + (isAttrOwner ? 26 : 46);
        const blocked = !isAttrOwner ? (blockedById[id] || []) : [];
        const edgeSig = blocked.map(function (a) { return Math.round(a * 4); }).sort().join(',');
        const root = isAttrOwner && geo[list[0].dataset.nid];
        const branch = root ? Math.atan2(owner.y-root.y,owner.x-root.x) : 0;
        const sig = [owner.w,owner.h,edgeSig,board.config.fan,Math.round(branch*32)].join('|');
        let cache = attrLayoutCache[k];
        // Check just the inputs affecting placement. During a drag most owners
        // keep the same centers and never need a DOM measurement or write.
        const valid = cache && cache.sig===sig && cache.rows.length===n && cache.rows.every((rec,i)=>{
          const a=index.get(ids[i]);
          return a && rec.el===list[i] && rec.attrId===a.id && rec.name===a.name &&
            rec.mx===a.x && rec.my===a.y && rec.ox===a.ox && rec.oy===a.oy &&
            rec.dir===a.labelDir && rec.lx===a.labelX && rec.ly===a.labelY &&
            rec.comp===!!a.children?.length && rec.flags===list[i].className;
        });
        if (valid && cache.x===owner.x && cache.y===owner.y) {
          for(const rec of cache.rows){
            rec.model=index.get(rec.attrId);
            pos[rec.attrId]=rec;
          }
          return;
        }
        cache=attrLayoutCache[k]={sig,x:owner.x,y:owner.y,rows:[],map:valid?cache.map:Object.create(null)};
        let openAngles;
        const autoRecs = [];
        // Manual positions win even when their attribute follows an automatic one.
        if(!valid)for(let i=0;i<ids.length;i++){
          const a=index.get(ids[i]);
          if(a?.x==null||a.y==null)continue;
          autoRecs.push({x:a.x+owner.x-(a.ox??owner.x),y:a.y+owner.y-(a.oy??owner.y),
                         labelWidth:nkSize.attributeWidth(list[i].firstElementChild.textContent)});
        }
        list.forEach(function (el, i) {
          const attrId = ids[i];
          const a = index.get(attrId);
          const comp = !!(a && a.children && a.children.length);
          const w = comp ? 34 : (isAttrOwner ? 12 : 18);
          const retained=cache.map[attrId];
          let cx, cy, manual = false;
          if (a && a.x != null && a.y != null) {
            /* 手动拖过的属性：坐标以「拖动时所属元素的中心」为锚点，元素移动时同步位移 */
            const baseX = a.ox != null ? a.ox : owner.x;
            const baseY = a.oy != null ? a.oy : owner.y;
            cx = a.x + (owner.x - baseX);
            cy = a.y + (owner.y - baseY);
            manual = true;
          } else if (cache.map[attrId]) {
            cx = owner.x + cache.map[attrId].dx; cy = owner.y + cache.map[attrId].dy;
          } else if (isAttrOwner) {
            /* 子属性：沿「实体 → 复合属性」向外的方向排成一小簇 */
            const rootId = el.getAttribute('data-nid');
            const root = geo[rootId] || owner;
            let ox = owner.x - root.x, oy = owner.y - root.y;
            const ol = Math.hypot(ox, oy) || 1;
            ox /= ol; oy /= ol;
            const px = -oy, py = ox;
            const pair=Math.floor(i/2), side=i%2===0?1:-1;
            const dist=board.config.fan?84+Math.floor(i/5)*96:72;
            const spread=(pair+.5)*54*side;
            cx = owner.x + ox * dist + px * spread;
            cy = owner.y + oy * dist + py * spread;
            if(board.config.fan){
              const theta=branch+[0,-.58,.58,-1.16,1.16][i%5];
              cx=owner.x+Math.cos(theta)*dist;cy=owner.y+Math.sin(theta)*dist;
            }
            cache.map[attrId] = { dx: cx - owner.x, dy: cy - owner.y };
          } else {
            openAngles ||= pickOpenSectorAngles(n, blocked);
            const ang = openAngles[i] != null ? openAngles[i] : (-Math.PI / 2 + (i * Math.PI * 2) / n);
            const scale=Math.max(1,(i+1)*84/(Math.PI*(baseRx+baseRy)));
            cx = owner.x + Math.cos(ang) * baseRx * scale;
            cy = owner.y + Math.sin(ang) * baseRy * scale;
            cache.map[attrId] = { dx: cx - owner.x, dy: cy - owner.y };
          }
          const labelWidth=retained?.labelWidth??nkSize.attributeWidth(el.firstElementChild.textContent);
          // Place only the newcomer. Earlier siblings retain their offsets.
          if (!manual && !retained) {
            const startX=cx,startY=cy,angle=Math.atan2(cy-owner.y,cx-owner.x);
            for (let step = 0; step < 2 * n; step++) {
              const clash = autoRecs.some(function (prev) {
                const gap = Math.max(70, (labelWidth + prev.labelWidth) / 2 + 38);
                return Math.abs(prev.x - cx) < gap && Math.abs(prev.y - cy) < 38;
              });
              if (!clash) break;
              const radius=44*(step+1);
              cx=startX+Math.cos(angle)*radius;
              cy=startY+Math.sin(angle)*radius;
            }
            cache.map[attrId] = { dx: cx - owner.x, dy: cy - owner.y, labelWidth };
          }
          const rec = { ntype: 'attr', x: cx, y: cy, w, h: isAttrOwner ? 12 : 18, comp, manual, attrId, el, model:a,
            name:a.name,mx:a.x,my:a.y,ox:a.ox,oy:a.oy,dir:a.labelDir,lx:a.labelX,ly:a.labelY,flags:el.className,labelWidth };
          pos[attrId] = rec;
          changed.push(rec);
          cache.rows.push(rec);
          if(!manual)autoRecs.push(rec);
        });
      });
      changed.forEach(function (rec) {
        const el = rec.el;
        const owner = el.getAttribute('data-owner-kind');
        const oid = el.getAttribute('data-owner-id');
        const o = ownerBox(owner, oid);
        const dx = rec.x - (o ? o.x : rec.x), dy = rec.y - (o ? o.y : rec.y);
        let dir = Math.abs(dy) >= Math.abs(dx) ? (dy >= 0 ? 'down' : 'up') : (dx >= 0 ? 'right' : 'left');
        /* Keep composite names perpendicular to the child branch. */
        if (rec.comp) dir = Math.abs(dx) > Math.abs(dy) ? 'up' : 'right';
        const nextDir=rec.model.labelDir||dir;rec.direction=nextDir;
        if(el.dataset.dir!==nextDir)el.dataset.dir=nextDir;
        const lx=rec.model.labelX||0, ly=rec.model.labelY||0;
        const x=Math.round(rec.x-rec.w/2), y=Math.round(rec.y-rec.h/2);
        const prev=drawnAttrs.get(el);
        if(!prev || prev.lx!==lx || prev.ly!==ly)
          el.firstElementChild.style.translate=lx+'px '+ly+'px';
        if(!prev || prev.x!==x || prev.y!==y)
          el.style.transform='translate('+x+'px,'+y+'px)';
        if(!prev || prev.x!==x || prev.y!==y || prev.lx!==lx || prev.ly!==ly)
          drawnAttrs.set(el,{x,y,lx,ly});
      });
      return pos;
    }

    /* ---------- 渲染：连线 ---------- */
    function computeGeo() {return nkSize.geometry(allNodes(),clipLabel)}
    function edgePoint(from, to, shape) {return nkGeometry.edgePoint(from,to,shape)}
    function svgLine(x1,y1,x2,y2,cls,factory=document){
      const l = factory.createElementNS('http://www.w3.org/2000/svg', 'line');
      l.setAttribute('x1', x1); l.setAttribute('y1', y1);
      l.setAttribute('x2', x2); l.setAttribute('y2', y2);
      l.setAttribute('class', 'e-line ' + (cls || ''));
      return l;
    }
    function addCardLabel(layer,x,y,text,total,relId,pid,role){if(layer.labels){layer.labels.push({x,y,text,total,role});return}
      const d = document.createElement('button');
      d.type = 'button';
      d.className = 'er-edge-label er-card' + (total ? ' total' : '');
      d.style.left = x + 'px';
      d.style.top = y + 'px';
      d.setAttribute('data-act', 'edit-card');
      d.setAttribute('data-rel-id', relId);
      d.setAttribute('data-pid', pid);
      d.title = '点击修改基数';
      d.innerHTML = '<span class="card' + (total ? ' total' : '') + '">' + esc(text) + '</span>' +
        (role ? '<span class="role">' + esc(role) + '</span>' : '');
      layer.appendChild(d);
    }
    // Limit indexes to a synchronous paint. Undo and remote edits replace arrays.
    function indexedPaint(paint,arg) {
      if(renderIndex)return paint(arg);
      renderIndex = {entities:new Map(state.model.entities.map(e=>[e.id,e])),
                     rels:new Map(state.model.relationships.map(r=>[r.id,r])),
                     keys:new Map(),external:new Map()};
      try { return paint(arg); } finally { renderIndex = null; }
    }
    function drawEdges(preGeo) {return indexedPaint(paintEdges,preGeo);}
    // Link labels use delegated handlers. Preserve DOM identity (and focus)
    // for unchanged SVG primitives and buttons during pointer updates.
    function patchDrawing(layer, next, start = layer.firstChild) {
      if (!layer.firstChild) { layer.append(next); return; }
      let current=start;
      for(let node=next.firstChild;node;){
        if(!current){layer.append(next);break;}
        const after=current.nextSibling, following=node.nextSibling;
        if(!current.isEqualNode(node))current.replaceWith(node);
        else node.remove();
        current=after;
        node=following;
      }
      while(current){const after=current.nextSibling;current.remove();current=after;}
    }
    let lastStemCount = -1;
    const stemGeometry = new WeakMap();
    const sameShape = (a,b) => a.x===b.x && a.y===b.y && a.w===b.w && a.h===b.h && a.ntype===b.ntype;
    function paintEdges(preGeo,record,positions) {
          const factory=record||document
          const makeLine=(...args)=>svgLine(...args,factory)
      const geo = preGeo || computeGeo();
      const pos = positions||layoutAttrs(geo);
      if(!record)board?.paint();
      const batch = record||document.createDocumentFragment();
      const labels=record||document.createDocumentFragment();
      const attrStems = {};
      const relStems = {};
      // Stems form a contiguous prefix. Reconcile curves from its end.
      let stemCount=0, changed=false;
      let cursor=record?null:edgesEl.firstChild;
      function attrLink(parentShape, attrId, cls) {
        const ap = pos[attrId];
        if (!ap || !parentShape) return;
        stemCount++;
        const old = cursor && stemGeometry.get(cursor);
        const line = old ? cursor : null;
        if (line) cursor = line.nextSibling;
        if (old && old.cls===cls && sameShape(old.parent,parentShape) && sameShape(old.attr,ap)) {
          attrStems[attrId] = old;
          return;
        }
        changed=true;
        const p1 = edgePoint(parentShape, ap, parentShape);
        const p2 = edgePoint(ap, parentShape, ap);
        const ln = line || makeLine(p1.x, p1.y, p2.x, p2.y, cls);
        if (line) {
          ln.setAttribute('x1',p1.x); ln.setAttribute('y1',p1.y);
          ln.setAttribute('x2',p2.x); ln.setAttribute('y2',p2.y);
          if (old.cls!==cls) ln.setAttribute('class','e-line '+cls);
        } else {
          ln.setAttribute('stroke-linecap', 'round');
          batch.appendChild(ln);
        }
        attrStems[attrId] = {p1,p2,cls,parent:parentShape,attr:ap,line:ln};
        stemGeometry.set(ln, attrStems[attrId]);
      }
      // 实体 / 关系 → 属性小球，以及复合属性 → 子属性
      state.model.entities.forEach(function (ent) {
        const g = geo[ent.id];
        if (!g) return;
        ent.attributes.forEach(function (a) {
          attrLink(g, a.id, 'attr');
          (a.children || []).forEach(function (c) { attrLink(pos[a.id], c.id, 'attr child'); });
        });
      });
      state.model.relationships.forEach(function (rel) {
        const g = geo[rel.id];
        if (!g) return;
        rel.attributes.forEach(function (a) {
          attrLink(g, a.id, 'attr');
          (a.children || []).forEach(function (c) { attrLink(pos[a.id], c.id, 'attr child'); });
        });
      });
      function svgCurve(x1, y1, cx, cy, x2, y2, cls) {
        const p = factory.createElementNS('http://www.w3.org/2000/svg', 'path');
        p.setAttribute('d', 'M' + x1.toFixed(1) + ',' + y1.toFixed(1) + ' Q' + cx.toFixed(1) + ',' + cy.toFixed(1) + ' ' + x2.toFixed(1) + ',' + y2.toFixed(1));
        p.setAttribute('class', 'e-line ' + (cls || ''));
        p.setAttribute('fill', 'none');
        return p;
      }
      const drawnSegments=[];
      function segment(start,end,total){
        const dx=end.x-start.x,dy=end.y-start.y,len=Math.hypot(dx,dy);
        if(len<0.1)return;
        const hits=[];
        if(board.config.bridges)for(const [a,b] of drawnSegments){
          const ex=b.x-a.x,ey=b.y-a.y,det=dx*ey-dy*ex;
          if(Math.abs(det)<.01)continue;
          const x=a.x-start.x,y=a.y-start.y;
          const s=(x*ey-y*ex)/det,u=(x*dy-y*dx)/det;
          if(s*len>9&&(1-s)*len>9&&u>.05&&u<.95)hits.push(s*len);
        }
        drawnSegments.push([start,end]);
        const path=factory.createElementNS('http://www.w3.org/2000/svg','path');
        const pt=(s,o=0)=>(start.x+(dx*s-dy*o)/len)+','+(start.y+(dy*s+dx*o)/len);
        let d='M'+pt(0),last=-16;
        for(const h of hits.sort((a,b)=>a-b)){
          if(h-last<15)continue;
          d+=' L'+pt(h-6)+' Q'+pt(h,11)+' '+pt(h+6);last=h;
        }
        path.setAttribute('d',d+' L'+pt(len));path.setAttribute('fill','none');path.setAttribute('class','e-line '+(total?'total':''));
        batch.appendChild(path);
      }
      function drawRelationLink(pa, pb, double, curveOffset,participant,relId) {
        const dx = pb.x - pa.x, dy = pb.y - pa.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len, ny = dx / len;
        if(participant.bendX||participant.bendY){
          const corner={x:(pa.x+pb.x)/2+(participant.bendX||0),y:(pa.y+pb.y)/2+(participant.bendY||0)};
          segment(pa,corner,double);segment(corner,pb,double);
          return {x:corner.x+12,y:corner.y-12,ctrl:null};
        }
        if(!curveOffset&&board.config.lines==='avoid'){
          const obstacles=Object.entries(geo).filter(([id])=>id!==relId&&id!==participant.entityId).map(([,g])=>g);
          const blocked=(s,e)=>obstacles.some(g=>{
            const x=g.w/2+12,y=g.h/2+12;
            const tx=(e.x-s.x)||1e-8,ty=(e.y-s.y)||1e-8;
            const u=[(g.x-x-s.x)/tx,(g.x+x-s.x)/tx],v=[(g.y-y-s.y)/ty,(g.y+y-s.y)/ty];
            return Math.max(0,Math.min(...u),Math.min(...v))<=Math.min(1,Math.max(...u),Math.max(...v));
          });
          if(blocked(pa,pb))for(let i=1;i<=16;i++){
            const mid={x:(pa.x+pb.x)/2+nx*Math.ceil(i/2)*62*(i%2?1:-1),y:(pa.y+pb.y)/2+ny*Math.ceil(i/2)*62*(i%2?1:-1)};
            if(blocked(pa,mid)||blocked(mid,pb))continue;
            segment(pa,mid,double);segment(mid,pb,double);
            return {x:mid.x+8,y:mid.y-12,ctrl:null};
          }
        }
        if (!curveOffset && board.config.lines==='elbow') {
          const mx=(pa.x+pb.x)/2;
          for(const [x,y,u,v] of [[pa.x,pa.y,mx,pa.y],[mx,pa.y,mx,pb.y],[mx,pb.y,pb.x,pb.y]])segment({x,y},{x:u,y:v},double);
          return {x:mx+16,y:(pa.y+pb.y)/2-12,ctrl:null};
        }
        if(!curveOffset && board.config.lines==='curve')curveOffset=54;
        if (!curveOffset) {
          segment(pa,pb,double);
          const t = 0.58;
          const mx = pa.x + dx * t, my = pa.y + dy * t;
          return { x: mx + nx * 14, y: my + ny * 14, ctrl: null };
        }
        const cx = (pa.x + pb.x) / 2 + nx * curveOffset;
        const cy = (pa.y + pb.y) / 2 + ny * curveOffset;
        batch.appendChild(svgCurve(pa.x, pa.y, cx, cy, pb.x, pb.y, double ? 'total' : ''));
        const t = 0.5, mt = 0.5;
        const qx = mt * mt * pa.x + 2 * mt * t * cx + t * t * pb.x;
        const qy = mt * mt * pa.y + 2 * mt * t * cy + t * t * pb.y;
        const sign = curveOffset >= 0 ? 1 : -1;
        return { x: qx + nx * sign * 14, y: qy + ny * sign * 14, ctrl: { x: cx, y: cy } };
      }
      state.model.relationships.forEach(function (rel) {
        const a = geo[rel.id];
        if (!a) return;
        const counts = {};
        rel.participants.forEach(function (p) { counts[p.entityId] = (counts[p.entityId] || 0) + 1; });
        const seen = {};
        rel.participants.forEach(function (p) {
          const b = geo[p.entityId];
          if (!b) return;
          const totalOcc = counts[p.entityId] || 1;
          const idxOcc = seen[p.entityId] || 0;
          seen[p.entityId] = idxOcc + 1;
          const curveOffset = totalOcc > 1 ? (idxOcc - (totalOcc - 1) / 2) * 56 : 0;
          const pa = edgePoint(a, b, a);
          const pb = edgePoint(b, a, b);
          const before=batch.childElementCount;
          const lbl = drawRelationLink(pa, pb, p.min >= 1, curveOffset,p,rel.id);
          for(let i=before;i<batch.childElementCount;i++){
            const edge=batch.children[i];edge.dataset.from=rel.id;edge.dataset.to=p.entityId;
          }
          addCardLabel(labels,lbl.x+(p.labelX||0), lbl.y+(p.labelY||0), '(' + p.min + ',' + p.max + ')', p.min >= 1, rel.id, p.id, p.role);
          const stemKey = rel.id + ':' + p.entityId;
          if (!relStems[stemKey]) relStems[stemKey] = [];
          relStems[stemKey].push({ pb: pb, pa: pa, ctrl: lbl.ctrl, lbl: lbl });
        });
      });
      // chiave composta（多键弧线 + 交叉小圆点 + 端头实心黑圆）与 chiave esterna（外部标识横杠 + 实心黑圆）
      function sampleRelStem(rs, targetDist) {
        if (!rs.ctrl) {
          const dx = rs.pa.x - rs.pb.x, dy = rs.pa.y - rs.pb.y;
          const fullLen = Math.hypot(dx, dy) || 1;
          const d = util.clamp(targetDist, 12, Math.min(26, Math.max(12, fullLen * 0.34)));
          const ux = dx / fullLen, uy = dy / fullLen;
          return {
            p: { x: rs.pb.x + ux * d, y: rs.pb.y + uy * d },
            u: { x: ux, y: uy },
            fullLen: fullLen
          };
        }
        const P0 = rs.pb, P1 = rs.ctrl, P2 = rs.pa;
        const approxLen = Math.hypot(P1.x - P0.x, P1.y - P0.y) + Math.hypot(P2.x - P1.x, P2.y - P1.y);
        const goal = util.clamp(targetDist, 12, Math.min(26, Math.max(12, approxLen * 0.30)));
        let acc = 0, prevX = P0.x, prevY = P0.y, bestT = 0.22;
        const STEPS = 32;
        for (let s = 1; s <= STEPS; s += 1) {
          const t = s / STEPS, mt = 1 - t;
          const x = mt * mt * P0.x + 2 * mt * t * P1.x + t * t * P2.x;
          const y = mt * mt * P0.y + 2 * mt * t * P1.y + t * t * P2.y;
          acc += Math.hypot(x - prevX, y - prevY);
          prevX = x; prevY = y;
          if (acc >= goal) { bestT = t; break; }
        }
        const mt = 1 - bestT;
        const px = mt * mt * P0.x + 2 * mt * bestT * P1.x + bestT * bestT * P2.x;
        const py = mt * mt * P0.y + 2 * mt * bestT * P1.y + bestT * bestT * P2.y;
        const tx = 2 * mt * (P1.x - P0.x) + 2 * bestT * (P2.x - P1.x);
        const ty = 2 * mt * (P1.y - P0.y) + 2 * bestT * (P2.y - P1.y);
        const tl = Math.hypot(tx, ty) || 1;
        return { p: { x: px, y: py }, u: { x: tx / tl, y: ty / tl }, fullLen: approxLen };
      }
      function drawKeyChains(owner, rootKind, rootId) {
        const g = geo[rootId];
        if (!g) return;
        const cx = g.x, cy = g.y;
        const unit = function (ax, ay, bx, by) {
          const dx = bx - ax, dy = by - ay;
          const l = Math.hypot(dx, dy) || 1;
          return { x: dx / l, y: dy / l, len: l };
        };
        const boxMargin = {
          left: cx - g.w / 2 - 7,
          right: cx + g.w / 2 + 7,
          top: cy - g.h / 2 - 7,
          bottom: cy + g.h / 2 + 7
        };
        const safeBox = {
          left: cx - g.w / 2 - 11,
          right: cx + g.w / 2 + 11,
          top: cy - g.h / 2 - 11,
          bottom: cy + g.h / 2 + 11
        };
        const ptInside = function (pt, rect) {
          return pt.x >= rect.left && pt.x <= rect.right && pt.y >= rect.top && pt.y <= rect.bottom;
        };
        const pushOut = function (pt, fallback) {
          if (!ptInside(pt, safeBox)) return pt;
          let d = unit(cx, cy, pt.x, pt.y);
          if (Math.hypot(pt.x - cx, pt.y - cy) < 2 && fallback) d = fallback;
          let tx = Infinity, ty = Infinity;
          if (d.x > 1e-5) tx = (safeBox.right - pt.x) / d.x;
          else if (d.x < -1e-5) tx = (safeBox.left - pt.x) / d.x;
          if (d.y > 1e-5) ty = (safeBox.bottom - pt.y) / d.y;
          else if (d.y < -1e-5) ty = (safeBox.top - pt.y) / d.y;
          const tExit = Math.min(tx, ty);
          if (!isFinite(tExit) || tExit < 0) return pt;
          return { x: pt.x + d.x * (tExit + 2), y: pt.y + d.y * (tExit + 2) };
        };
        const stems = [];
        const usedAttrStems = {};
        (owner.attributes || []).forEach(function (a) {
          if (a.key && attrStems[a.id]) {
            const st = attrStems[a.id];
            const u = unit(st.p1.x, st.p1.y, st.p2.x, st.p2.y);
            const d = Math.min(22, Math.max(12, u.len * 0.46), Math.max(8, u.len - 6));
            stems.push({
              p: { x: st.p1.x + u.x * d, y: st.p1.y + u.y * d },
              u: { x: u.x, y: u.y },
              isExternal: false
            });
            usedAttrStems[a.id] = true;
          }
          (a.children || []).forEach(function (c) {
            if (!c.key) return;
            const st = attrStems[c.id] || (!usedAttrStems[a.id] && attrStems[a.id]);
            if (!st) return;
            const u = unit(st.p1.x, st.p1.y, st.p2.x, st.p2.y);
            const d = Math.min(22, Math.max(12, u.len * 0.46), Math.max(8, u.len - 6));
            stems.push({
              p: { x: st.p1.x + u.x * d, y: st.p1.y + u.y * d },
              u: { x: u.x, y: u.y },
              isExternal: false
            });
            usedAttrStems[a.id] = true;
          });
        });
        const extList = rootKind === 'entity' ? externalIdRelIds(owner) : [];
        extList.forEach(function (item) {
          const rsList = relStems[item.relId + ':' + owner.id];
          const rs = rsList && rsList[0];
          if (!rs) return;
          const approx = Math.hypot(rs.pa.x - rs.pb.x, rs.pa.y - rs.pb.y);
          const samp = sampleRelStem(rs, approx * 0.22);
          stems.push({
            p: samp.p,
            u: samp.u,
            pb: rs.pb,
            isExternal: true,
            lbl: rs.lbl
          });
        });
        if (!stems.length) return;
        const ownNames = keyNamesOf(owner);
        const fkNames = rootKind === 'entity' ? fkEntries(owner).filter(function (e) { return fkIsIdentifying(owner, e.fk); }).map(fkLabel) : [];
        const allKeyNames = ownNames.concat(fkNames.length ? fkNames : extList.reduce(function (acc, it) { return acc.concat(it.labels); }, []));
        const addHit = function (x, y, isComposite) {
          if (!allKeyNames.length) return;
          const hit = factory.createElementNS('http://www.w3.org/2000/svg', 'circle');
          hit.setAttribute('cx', x.toFixed(1));
          hit.setAttribute('cy', y.toFixed(1));
          hit.setAttribute('r', 10);
          hit.setAttribute('class', 'e-keyhit');
          hit.setAttribute('data-keys', JSON.stringify(allKeyNames));
          hit.setAttribute('data-composite', isComposite ? '1' : '0');
          hit.setAttribute('title', allKeyNames.join(' + '));
          batch.appendChild(hit);
        };
        const addCross = function (pt) {
          const dot = factory.createElementNS('http://www.w3.org/2000/svg', 'circle');
          dot.setAttribute('cx', pt.x.toFixed(1));
          dot.setAttribute('cy', pt.y.toFixed(1));
          dot.setAttribute('r', 2.6);
          dot.setAttribute('class', 'e-keycross');
          batch.appendChild(dot);
        };
        const addMainDot = function (pt, isComposite) {
          const dot = factory.createElementNS('http://www.w3.org/2000/svg', 'circle');
          dot.setAttribute('cx', pt.x.toFixed(1));
          dot.setAttribute('cy', pt.y.toFixed(1));
          dot.setAttribute('r', 5.2);
          dot.setAttribute('class', 'e-keydot');
          batch.appendChild(dot);
          addHit(pt.x, pt.y, isComposite);
        };

        // Case A: chiave esterna（单外部标识关系，无自有键）
        if (stems.length === 1 && stems[0].isExternal && ownNames.length === 0) {
          const st = stems[0];
          const P = st.p;
          const pb = st.pb || P;
          // Align bar cleanly with entity face when stem exits top/bottom/side edges
          let bx = -st.u.y, by = st.u.x;
          if (Math.abs(pb.y - cy) >= g.h / 2 - 3 && Math.abs(st.u.y) > 0.35) {
            bx = 1; by = 0;
          } else if (Math.abs(pb.x - cx) >= g.w / 2 - 3 && Math.abs(st.u.x) > 0.35) {
            bx = 0; by = 1;
          }
          const scoreSide = function (sx, sy) {
            const tip = { x: P.x + sx * 25, y: P.y + sy * 25 };
            const mid = { x: P.x + sx * 12, y: P.y + sy * 12 };
            let score = 0;
            if (ptInside(tip, boxMargin) || ptInside(mid, boxMargin)) score -= 1000;
            if (st.lbl) score += Math.hypot(tip.x - st.lbl.x, tip.y - st.lbl.y);
            score += (-sx * 3 - sy * 4);
            return score;
          };
          if (scoreSide(-bx, -by) > scoreSide(bx, by)) { bx = -bx; by = -by; }
          let S = { x: P.x + bx * 25, y: P.y + by * 25 };
          if (ptInside(S, boxMargin)) {
            S = { x: S.x + st.u.x * 7, y: S.y + st.u.y * 7 };
          }
          const Q = { x: P.x - bx * 7, y: P.y - by * 7 };
          const E = { x: P.x - bx * 13 - st.u.x * 4.5, y: P.y - by * 13 - st.u.y * 4.5 };
          const bar = factory.createElementNS('http://www.w3.org/2000/svg', 'path');
          bar.setAttribute('d', 'M' + S.x.toFixed(1) + ',' + S.y.toFixed(1) +
            ' L' + P.x.toFixed(1) + ',' + P.y.toFixed(1) +
            ' Q' + Q.x.toFixed(1) + ',' + Q.y.toFixed(1) + ' ' + E.x.toFixed(1) + ',' + E.y.toFixed(1));
          bar.setAttribute('class', 'e-line keychain');
          bar.setAttribute('fill', 'none');
          batch.appendChild(bar);
          addCross(P);
          addMainDot(S, false);
          return;
        }
        if (stems.length < 2) return;

        // Case B: chiave composta（按角度排序，C1 平滑贝塞尔走线，对边绕开矩形边界）
        const ordered = stems.map(function (st) {
          return { st: st, p: st.p, ang: Math.atan2(st.p.y - cy, st.p.x - cx) };
        }).sort(function (a, b) { return a.ang - b.ang; });
        let maxGap = -1, gapIdx = 0;
        for (let i = 0; i < ordered.length; i += 1) {
          const nextIdx = (i + 1) % ordered.length;
          let gap = ordered[nextIdx].ang - ordered[i].ang;
          if (gap <= 0) gap += Math.PI * 2;
          if (gap > maxGap) { maxGap = gap; gapIdx = i; }
        }
        const seq = [];
        for (let i = 0; i < ordered.length; i += 1) {
          seq.push(ordered[(gapIdx + 1 + i) % ordered.length]);
        }
        const quadCtrl = function (A, B, mode) {
          const dx = B.x - A.x, dy = B.y - A.y;
          const chord = Math.hypot(dx, dy) || 1;
          const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
          let ox = dy / chord, oy = -dx / chord;
          const rdx = mx - cx, rdy = my - cy;
          const dist = Math.hypot(rdx, rdy);
          if (mode === 'narrow') {
            const push = util.clamp(chord * 0.24, 11, 20);
            const raw = { x: mx + ox * push, y: my + oy * push };
            return ptInside(raw, safeBox) ? pushOut(raw, unit(cx, cy, mx, my)) : raw;
          }
          if (dist > 6) {
            if (ox * rdx + oy * rdy < 0) { ox = rdx / dist; oy = rdy / dist; }
            else { ox = (ox + rdx / dist) * 0.5; oy = (oy + rdy / dist) * 0.5; const l = Math.hypot(ox, oy) || 1; ox /= l; oy /= l; }
          }
          const boxR = 1 / (Math.abs(ox) / (g.w / 2 + 16) + Math.abs(oy) / (g.h / 2 + 16));
          const needed = Math.max(14, (boxR + 6) - dist);
          const push = util.clamp(needed * 1.85, 16, 62);
          const raw = { x: mx + ox * push, y: my + oy * push };
          return ptInside(raw, safeBox) ? pushOut(raw, unit(cx, cy, mx, my)) : raw;
        };
        const segs = [];
        for (let i = 0; i < seq.length - 1; i += 1) {
          const A = seq[i].p, B = seq[i + 1].p;
          let dAng = seq[i + 1].ang - seq[i].ang;
          if (dAng <= 0) dAng += Math.PI * 2;
          if (dAng <= 2.35) {
            const c = quadCtrl(A, B, dAng < 1.05 ? 'narrow' : 'corner');
            segs.push({
              h1: { x: A.x + (2 / 3) * (c.x - A.x), y: A.y + (2 / 3) * (c.y - A.y) },
              h2: { x: B.x + (2 / 3) * (c.x - B.x), y: B.y + (2 / 3) * (c.y - B.y) },
              end: B
            });
          } else {
            // Wide / opposite-face span: two C1-continuous cubic arcs smoothly wrapping a padded side tangent
            const midAng = seq[i].ang + dAng / 2;
            const W = {
              x: cx + (g.w / 2 + 24) * Math.cos(midAng),
              y: cy + (g.h / 2 + 24) * Math.sin(midAng)
            };
            const tW = { x: -Math.sin(midAng), y: Math.cos(midAng) };
            const d1 = Math.hypot(W.x - A.x, W.y - A.y);
            const d2 = Math.hypot(B.x - W.x, B.y - W.y);
            const hLen1 = util.clamp(d1 * 0.42, 16, 44);
            const hLen2 = util.clamp(d2 * 0.42, 16, 44);
            const projCorner = function (P) {
              if (Math.abs(tW.y) >= Math.abs(tW.x)) return { x: W.x, y: P.y };
              return { x: P.x, y: W.y };
            };
            const cAW = projCorner(A), cWB = projCorner(B);
            segs.push({
              h1: { x: A.x + (cAW.x - A.x) * 0.56, y: A.y + (cAW.y - A.y) * 0.56 },
              h2: { x: W.x - tW.x * hLen1, y: W.y - tW.y * hLen1 },
              end: W
            });
            segs.push({
              h1: { x: W.x + tW.x * hLen2, y: W.y + tW.y * hLen2 },
              h2: { x: B.x + (cWB.x - B.x) * 0.56, y: B.y + (cWB.y - B.y) * 0.56 },
              end: B
            });
          }
        }
        const firstSeg = segs[0];
        const lastSeg = segs[segs.length - 1];
        const startOut = unit(cx, cy, seq[0].p.x, seq[0].p.y);
        const t0 = unit(seq[0].p.x, seq[0].p.y, firstSeg.h1.x, firstSeg.h1.y);
        const startPt = pushOut({ x: seq[0].p.x - t0.x * 6, y: seq[0].p.y - t0.y * 6 }, startOut);
        const t1 = unit(lastSeg.h2.x, lastSeg.h2.y, lastSeg.end.x, lastSeg.end.y);
        const outDir = unit(cx, cy, lastSeg.end.x, lastSeg.end.y);
        const rawDot = { x: lastSeg.end.x + t1.x * 11, y: lastSeg.end.y + t1.y * 11 };
        let dotPt, endCmd;
        if (!ptInside(rawDot, safeBox)) {
          dotPt = rawDot;
          endCmd = 'L' + dotPt.x.toFixed(1) + ',' + dotPt.y.toFixed(1);
        } else {
          const bend = unit(0, 0, t1.x * 0.45 + outDir.x * 0.85, t1.y * 0.45 + outDir.y * 0.85);
          dotPt = pushOut({ x: lastSeg.end.x + bend.x * 11, y: lastSeg.end.y + bend.y * 11 }, outDir);
          const ctrlEnd = { x: lastSeg.end.x + t1.x * 5, y: lastSeg.end.y + t1.y * 5 };
          endCmd = 'Q' + ctrlEnd.x.toFixed(1) + ',' + ctrlEnd.y.toFixed(1) + ' ' + dotPt.x.toFixed(1) + ',' + dotPt.y.toFixed(1);
        }
        const dParts = [
          'M' + startPt.x.toFixed(1) + ',' + startPt.y.toFixed(1),
          'L' + seq[0].p.x.toFixed(1) + ',' + seq[0].p.y.toFixed(1)
        ];
        segs.forEach(function (s) {
          dParts.push('C' + s.h1.x.toFixed(1) + ',' + s.h1.y.toFixed(1) + ' ' +
            s.h2.x.toFixed(1) + ',' + s.h2.y.toFixed(1) + ' ' +
            s.end.x.toFixed(1) + ',' + s.end.y.toFixed(1));
        });
        dParts.push(endCmd);
        const arc = factory.createElementNS('http://www.w3.org/2000/svg', 'path');
        arc.setAttribute('d', dParts.join(' '));
        arc.setAttribute('class', 'e-line keychain');
        arc.setAttribute('fill', 'none');
        batch.appendChild(arc);
        seq.forEach(function (item) { addCross(item.p); });
        addMainDot(dotPt, true);
      }
      state.model.entities.forEach(function (ent) { drawKeyChains(ent, 'entity', ent.id); });
      state.model.relationships.forEach(function (rel) { drawKeyChains(rel, 'relationship', rel.id); });
      nkIsa.draw(state.model.isas,geo,state.selected,batch,labels,makeLine,record);if(record)return;
patchDrawing(edgesEl,batch,cursor);
      patchDrawing(overlayEl,labels);
      if(changed||lastStemCount!==stemCount)raster?.update(attrStems);
      lastStemCount=stemCount;
    }
    function isaConstraint(isa) {return nkIsa.constraint(isa)}

    /* ---------- 渲染：左侧结构树 ---------- */
    function renderOutline() {
        panels.outline(state.model,state.selected);
        const cnt=$('#erCount');
        if(cnt)cnt.textContent=state.model.entities.length+WS.t(' entities',' entità',' 个实体')+' · '+state.model.relationships.length+WS.t(' relationships',' relazioni',' 个关系');
    }

    /* ---------- 链接（ISA / 关系参与端） ---------- */
    function startLink(mode, node) {
      if (state.linking === mode && state.linkFrom && node && state.linkFrom.id === node.id) {
        cancelLink();
        ui.toast('已取消链接');
        return;
      }
      state.linking = mode;
      state.linkFrom = node ? { ntype: node.type, id: node.id, name: node.name } : null;
      updateLinkHint();
      refresh({ keepInspector: false });
    }
    function cancelLink() {
      state.linking = null;
      state.linkFrom = null;
      updateLinkHint();
      refresh({ keepView: true });
    }
    function resolveLink(ntype, id) {
      const from = state.linkFrom;
      if (!from) return;
      if (from.id === id) { ui.toast('不能链接到自身', 'err'); return; }
      if (state.linking === 'isa') {
        if (from.ntype !== 'entity' || ntype !== 'entity') { ui.toast('ISA 链接需要两个实体', 'err'); return; }
        const child = getEntity(from.id), parent = getEntity(id);
        if (!parent || !child) return;
        const childHas = state.model.isas.find(function (i) { return i.childIds.indexOf(child.id) >= 0; });
        if (childHas) { ui.toast('已有父实体：ISA 不允许继承多个实体', 'err'); return; }
        if (isaWouldCycle(child.id, parent.id)) { ui.toast('不能形成循环继承（实体不能成为自己后代的子实体）', 'err'); return; }
        let isa = state.model.isas.find(function (i) { return i.parentId === parent.id; });
        if (!isa) {
          isa = { id: uid('isa'), type: 'isa', name: 'ISA', x: (parent.x + child.x) / 2, y: (parent.y + child.y) / 2 - 40, parentId: parent.id, childIds: [], totality: 't', exclusivity: 'e' };
          state.model.isas.push(isa);
        }
        isa.childIds.push(child.id);
        cancelLink();
        commitChange();
        select('entity', child.id, null);
        ui.toast(child.name + ' ⇢ ' + parent.name + '：ISA 链接已创建');
      } else if (state.linking === 'part') {
        if (from.ntype !== 'relationship' || ntype !== 'entity') { ui.toast('关系链接需要选择实体', 'err'); return; }
        const rel = getRel(from.id), ent = getEntity(id);
        if (!rel || !ent) return;
        const occ = rel.participants.filter(function (p) { return p.entityId === ent.id; }).length;
        if (occ >= 2) {
          ui.toast(ent.name + ' 已在该关系中连接了两次', 'err'); return;
        }
        rel.participants.push({ id: uid('part'), entityId: ent.id, min: 0, max: 'N', role: '' });
        cancelLink();
        commitChange();
        select('relationship', rel.id, null);
        ui.toast(occ === 1
          ? '已添加自反参与端，建议在右侧设置角色名'
          : (rel.name + ' ⇤ ' + ent.name + '：参与端已添加（默认 (0,N)，可在右侧改基数）'));
      }
    }

    let inspectorHadSelection=false;
    function renderInspector() {
        const host=$('#erTabInsp');
        if(!state.selected){
          panels.overview(host,state.model,!__EXAM__ && isFull?ERSCHEMA.checks(state.model).length:null);
          if(inspectorHadSelection)host.scrollTop=0;
          inspectorHadSelection=false;
          return;
        }
        inspectorHadSelection=true;
        const top=host.scrollTop;
        panels.clearOverview(host);
        nkInspector.er(host,state.model,state.selected,state.selectedAttr,state.linking,TYPES,{
          fkEntries,fkLabel,fkIsIdentifying,fkCandidates,...(__EXAM__ ? {} : {cardHint})
        });
        if(!state.selectedAttr)host.scrollTop=top;}

    let cardHint, renderChecks, renderSchema, rebuildOutputs, schemaTextOf, schemaSqlOf;
    const listeners = new AbortController();
    if (!__EXAM__) {
    cardHint = function(rel) {
      if (rel.participants.length !== 2) return '';
      const ps = rel.participants;
      const m1 = ps[0].max, m2 = ps[1].max;
      if (m1 === '1' && m2 === '1') return '两端最大值均为 1 → 1:1 关系，外键放在完全参与的一侧（并加唯一约束）。';
      if (m1 === 'N' && m2 === 'N') return '两端最大值均为 N → N:M 关系，需要新建关联表。';
      const one = ps[0].max === '1' ? ps[0] : ps[1];
      const many = one === ps[0] ? ps[1] : ps[0];
      const e1 = getEntity(one.entityId), e2 = getEntity(many.entityId);
      return '1:N 关系 → 外键放在 ' + (e1 ? e1.name : '1 端') + '（最大基数为 1 的一侧），引用 ' + (e2 ? e2.name : 'N 端') + ' 的主键。';
    }

    /* ---------- 渲染：检查与输出 ---------- */
    renderChecks = function() {
      const box = $('#erTabChecks');
      const cnt = $('#erCheckCnt');
      let checks = [];
      try { checks = ERSCHEMA.checks(state.model); } catch (e) { checks = []; }
      const issues = checks.filter(function (c) { return c.level !== 'info'; });
      if (cnt) {
        cnt.textContent = issues.length;
        cnt.style.background = issues.length ? 'var(--danger-soft)' : 'var(--surface-2)';
        cnt.style.color = issues.length ? 'var(--danger)' : 'var(--muted)';
      }
      if(state.tab!=='checks')return;
      if(panels)return panels.checks(state.model,checks,state.schema?.tables?.length||0);
      let html = '<div class="insp">';
      html += '<div class="insp-section"><div class="insp-title">模型检查 <span class="hint">' + checks.length + '</span></div>';
      if (!checks.length) {
        html += '<div class="check-ok">✓ 没有发现问题。</div>';
      } else {
        html += '<div class="check-list">' + checks.map(function (c) {
          const go = c.target ? '<button class="cgo" data-act="locate" data-ntype="' + c.target.ntype + '" data-id="' + c.target.id + '">定位</button>' : '';
          return '<div class="check-item ' + c.level + '"><span class="cdot"></span><span class="cmsg">' + esc(c.msg) + '</span>' + go + '</div>';
        }).join('') + '</div>';
      }
      html += '</div>';
      html += '<div class="insp-section"><div class="insp-title">模型概况</div>' + modelStatsHTML() + '</div>';
      html += '</div>';
      box.innerHTML = html;
    }
    }
    function modelStatsHTML() {
      const m = state.model;
      const attrCount = m.entities.reduce(function (s, e) { return s + e.attributes.length; }, 0);
      return '<div class="kv-list">' +
        '<div class="kv"><span class="k">实体</span><span class="v">' + m.entities.length + '</span></div>' +
        '<div class="kv"><span class="k">关系</span><span class="v">' + m.relationships.length + '</span></div>' +
        '<div class="kv"><span class="k">ISA</span><span class="v">' + m.isas.length + '</span></div>' +
        '<div class="kv"><span class="k">属性</span><span class="v">' + attrCount + '</span></div>' +
        '<div class="kv"><span class="k">生成表</span><span class="v">' + (state.schema ? state.schema.tables.length : 0) + '</span></div>' +
        '</div>';
    }

    if (!__EXAM__) {
    window.addEventListener('ddb:sql-unlock',function(){
      if(!DDB.sqlUnlocked()) setTab('insp');
      rebuildOutputs();
      renderSchema();
    }, {signal:listeners.signal});
    renderSchema = function() {
      if(!DDB.sqlUnlocked()){ $('#erTabSchema').replaceChildren(); return; }
      if(state.tab!=='schema')return;
      const box = $('#erTabSchema');
      return window.nkSchema(box,state.schema,window.WS.t);
    }

    /* ---------- 刷新 ---------- */
    rebuildOutputs = function() {
      try {
        state.schema = DDB.sqlUnlocked() ? ERSCHEMA.build(state.model) : null;
      } catch (e) {
        state.schema = null;
        console.error(e);
      }
    }
    }
    function refresh(opts) {return indexedPaint(refreshView,opts);}
    function refreshView(opts) {
      opts = opts || {};
      normalizeSelection();
      pruneFks();
      renderNodes();
      drawEdges();
      renderOutline();
      if (!__EXAM__) {
      rebuildOutputs();
      renderChecks();
      renderSchema();
      }
      if (!opts.keepInspector) renderInspector();
      updateToolbar();
      updateLinkHint();
      hintEl.style.display = (state.model.entities.length||state.model.relationships.length||state.model.isas.length) ? 'none' : 'block';
      saveDraft();
    }
    function updateToolbar() {
      const u = root.querySelector('[data-act="undo"]');
      const r = root.querySelector('[data-act="redo"]');
      if (u) u.disabled = !(live.undo || history).canUndo();
      if (r) r.disabled = !(live.undo || history).canRedo();
    }
    function updateLinkHint() {
      let el = root.querySelector('.er-link-toast');
      if (!state.linking) { if (el) el.remove(); canvasEl.classList.remove('linking'); return; }
      canvasEl.classList.add('linking');
      if (!el) {
        el = document.createElement('div');
        el.className = 'er-link-toast';
        canvasEl.parentNode.appendChild(el);
      }
      if (state.linkFrom) {
        const n = getNode(state.linkFrom.ntype, state.linkFrom.id);
        el.innerHTML = '<b>' + esc(nodeName(n)) + '</b>' +
          '<span>' + (state.linking === 'part'
            ? '　已选中 · 点击实体添加参与端 · Esc 取消'
            : '　已选中 · 点击另一个实体设为父实体 · Esc 取消') + '</span>';
      } else {
        el.textContent = '链接模式 · 先点击起点，再点击目标 · Esc 取消';
      }
    }
    function setTab(name) {
      if (!__EXAM__) {
      if(name==='schema'&&!DDB.sqlUnlocked())return;
      }
      const prev = state.tab;
      state.tab = name;
      if (!__EXAM__) {
      if(name==='checks'){renderChecks();}
      if(name==='schema'){renderSchema();}
      }
      root.querySelectorAll('#erTabs .tab').forEach(function (t) {
        t.classList.toggle('active', t.dataset.tab === name);
      });
      const panels = (__EXAM__ ? ['#erTabInsp'] : ['#erTabInsp', '#erTabChecks', '#erTabSchema']).map(function (sel) { return root.querySelector(sel); });
      const active = __EXAM__ ? panels[0] : name === 'checks' ? panels[1] : (name === 'schema' ? panels[2] : panels[0]);
      if (prev !== name && ui.switchPanel) ui.switchPanel(panels, active);
      else panels.forEach(function (el) { if (el) el.classList.toggle('hidden', el !== active); });
    }

    /* ---------- 元素小菜单：改名 / 删除 / 链接 ---------- */
    function hideNodeMenu(animate) {nkMenus.hide(menuEl,animate,ui,EDGE_POP)}
    function hideEdgeMenu(animate) {nkMenus.hide(edgeMenuEl,animate,ui,EDGE_POP)}

    function showCardMenu(relId, pid, rect) {nkMenus.card({canvasEl,edgeMenuEl,menuEl,ui,EDGE_POP,hideNodeMenu,hideEdgeMenu},relId,pid,rect,getRel(relId)?.participants.find(p=>p.id===pid))}
    function showIsaMenu(isaId, rect) {const isa=getIsa(isaId);if(isa)nkMenus.isa({canvasEl,edgeMenuEl,menuEl,ui,EDGE_POP,hideNodeMenu,hideEdgeMenu},isaId,rect,isaConstraint(isa))}
    function showNodeMenu(ntype, id) {const anchor=ntype==='isa'?[...overlayEl.querySelectorAll('.isa-label')].find(x=>x.dataset.node===id):nodeById.get(id);
        nkMenus.node({canvasEl,edgeMenuEl,menuEl,ui,EDGE_POP,hideNodeMenu,hideEdgeMenu},ntype,id,anchor||null,!!getNode(ntype,id))}
    /* ---------- 选择 ---------- */
    /* 只切换选中类，避免整块 DOM 重建造成一次闪烁 */

    function paintSelection() {nkInteraction.paint(state,nodeById,attrElements,overlayEl);}
    function select(ntype, id, attrId) {nkInteraction.select(state,ntype,id,attrId);paintSelection();renderOutline();renderInspector();updateToolbar();}

    /* ---------- 新建元素 ---------- */
    function uniqueFrom(list, base) {
      return util.uniqueName(base + live.suffix, list.map(function (x) { return x.name; }));
    }
    function focusResult() {
      const match = WS.focusResult;
      if (!match || !root.isConnected) return;
      delete WS.focusResult;
      if (!getNode(match.kind,match.id)) return;
      select(match.kind,match.id,match.attr);
      centerNode(match.kind,match.id);
    }
    window.addEventListener('nkdb:focus',focusResult);
    requestAnimationFrame(focusResult);

    // Score nearby slots without moving any existing element.
    const placementOffsets=(()=>{
      const candidates=[[0,0]];
      for(let ring=1;ring<=10;ring++) for(let i=-ring;i<=ring;i++) {
        candidates.push([i,ring],[i,-ring]);
        if(Math.abs(i)<ring)candidates.push([ring,i],[-ring,i]);
      }
      candidates.sort((a,b)=>Math.hypot(...a)-Math.hypot(...b));
      return candidates;
    })();
    function vacant(x,y) {
      // Mark the small range of candidate centres forbidden by each box.
      // Keep exactly the prior distance ordering and strict overlap bounds.
      const blocked=new Uint8Array(21*21);
      let right=-Infinity;
      for(const b of Object.values(computeGeo())){
        right=Math.max(right,b.x);
        const w=(b.w||170)/2+155,h=(b.h||70)/2+116;
        const left=Math.max(-10,Math.floor((b.x-x-w)/285)+1);
        const last=Math.min(10,Math.ceil((b.x-x+w)/285)-1);
        const top=Math.max(-10,Math.floor((b.y-y-h)/195)+1);
        const bottom=Math.min(10,Math.ceil((b.y-y+h)/195)-1);
        for(let i=left;i<=last;i++)for(let j=top;j<=bottom;j++)blocked[(i+10)*21+j+10]=1;
      }
      for(const [i,j] of placementOffsets)if(!blocked[(i+10)*21+j+10])return {x:x+i*285,y:y+j*195};
      return {x:right+350,y};
    }
    function addEntity(opts) {const c=opts?.center||viewCenter(),n=nkMutations.insert(state.model,'entity',vacant(c.x,c.y),uid,uniqueFrom)
        dirty=true;pushNow();state.selected={ntype:n.type,id:n.id,attrOnly:false};state.selectedAttr=null;refresh();if(opts?.focusName)focusInspectorName();return n}
    function addRelationship() {const c=viewCenter(),n=nkMutations.insert(state.model,'relationship',vacant(c.x,c.y),uid,uniqueFrom)
        dirty=true;pushNow();state.selected={ntype:n.type,id:n.id,attrOnly:false};state.selectedAttr=null;refresh();return n}

    function focusInspectorName() {
      setTimeout(function () {
        const list = root.querySelectorAll('#erTabInsp input[data-bind]');
        for (let i = 0; i < list.length; i += 1) {
          const binding=JSON.parse(list[i].getAttribute('data-bind'));
          if (binding.f==='name' && (!state.selectedAttr || (binding.childId || binding.attrId)===state.selectedAttr)) {
            list[i].focus();
            list[i].select();
            return;
          }
        }
      }, 20);
    }

    function addAttribute(ownerKind, ownerId) {const change=nkFields.editAttribute(state.model,ownerKind,ownerId,undefined,undefined,true,live.suffix,uid,util.uniqueName)
          if(!change)return;state.selectedAttr=change.selected;dirty=true;pushNow();refresh()
          focusInspectorName()
          if(change.first)ui.toast('已添加子属性，「'+change.first+'」现在是复合属性')}
    /* 工具栏 / 左栏的「＋ 属性」：按当前选中推断归属 */
    function addAttributeFromSelection() {
      const sel = state.selected;
      if (!sel) { ui.toast('先选中一个实体或关系，再添加属性'); return; }
      if (sel.ntype === 'entity') { addAttribute('entity', sel.id); return; }
      if (sel.ntype === 'relationship') { addAttribute('rel', sel.id); return; }
      ui.toast('ISA 上不能直接加属性，选中它下面的实体试试', 'warn');
    }

    function pruneEmptyIsas() {
      state.model.isas = state.model.isas.filter(function (i) {
        return i.parentId && i.childIds && i.childIds.length > 0;
      });
    }
    function deleteSelected() {nkRecords.remove(state,getNode,delNode,delAttribute,delChild)}
    function delNode(ntype, id) {const n=getNode(ntype,id);if(!n)return
        const del=()=>{if(getNode(ntype,id)!==n)return
          nkMutations.remove(state.model,ntype,id);state.selected=null;state.selectedAttr=null;dirty=true;pushNow();refresh()
          if(ntype==='entity')ui.toast('已删除实体 '+n.name,'ok')}
        const count=ntype==='entity'&&state.model.relationships.filter(r=>r.participants.some(p=>p.entityId===id)).length
        if(count)ui.confirm({title:'删除实体',message:'删除「'+n.name+'」会同时移除它在 '+count+' 个关系中的参与端。确定继续？',okLabel:'删除',danger:true}).then(ok=>{if(ok)del()})
        else del()}

    function delAttribute(ownerKind, ownerId, attrId) {const change=nkFields.editAttribute(state.model,ownerKind,ownerId,attrId,undefined,false,live.suffix,uid,util.uniqueName)
          if(!change)return;state.selectedAttr=change.selected;dirty=true;pushNow();refresh()

          if(change.first)ui.toast('已添加子属性，「'+change.first+'」现在是复合属性')}

    /* ---------- 几何位置 ---------- */

    /* ---------- 自动布局（感知属性光环 + Barycenter 降交叉 + 碰撞消解） ---------- */
    function autoLayout() {
      const ents = state.model.entities;
      if (!ents.length) return;
      hideNodeMenu(false); hideEdgeMenu(false);
      const geo = computeGeo();
      function estimateHalo(node, w, h) {
        const list = (node && node.attributes) || [];
        if (!list.length) return { hx: 20, hy: 18 };
        const n = list.length;
        const rx = w / 2 + 54;
        const ry = h / 2 + 46;
        const scale = Math.max(1, (n * 84) / (Math.PI * (rx + ry)));
        const hasComp = list.some(function (a) { return a.composite || (a.children && a.children.length); });
        const maxName = list.reduce(function (m, a) { return Math.max(m, String(a.name || '').length); }, 4);
        const labelPad = Math.min(82, 34 + maxName * 4);
        const compPad = hasComp ? 40 : 0;
        return {
          hx: Math.round(rx * scale + labelPad + compPad - w / 2),
          hy: Math.round(ry * scale + 34 + compPad - h / 2)
        };
      }
      const byId = {};
      ents.forEach(function (e) {
        const g = geo[e.id];
        const w = g ? g.w : 180, h = g ? g.h : 64;
        const hl = estimateHalo(e, w, h);
        byId[e.id] = { id: e.id, w: w, h: h, hx: hl.hx, hy: hl.hy };
      });
      const relMeta = {};
      state.model.relationships.forEach(function (rel) {
        const g = geo[rel.id];
        const w = (g && g.w) || relWidth(clipLabel(rel.name, 14));
        const h = (g && g.h) || 92;
        const hl = estimateHalo(rel, w, h);
        relMeta[rel.id] = { w: w, h: h, hx: hl.hx, hy: hl.hy };
      });

      /* 1. ISA hierarchy */
      const parentOf = {}, childrenOf = {};
      state.model.isas.forEach(function (isa) {
        if (!isa.parentId || !byId[isa.parentId]) return;
        (isa.childIds || []).forEach(function (cid) {
          if (!byId[cid] || parentOf[cid]) return;
          parentOf[cid] = isa.parentId;
          (childrenOf[isa.parentId] = childrenOf[isa.parentId] || []).push(cid);
        });
      });
      const depth = {};
      function setDepth(id, d) {
        if (depth[id] != null) return;
        depth[id] = d;
        (childrenOf[id] || []).forEach(function (cid) { setDepth(cid, d + 1); });
      }
      ents.forEach(function (e) { if (!parentOf[e.id]) setDepth(e.id, 0); });
      ents.forEach(function (e) { if (depth[e.id] == null) setDepth(e.id, 0); });

      /* 2. adjacency (relationships + ISA) */
      const adj = {};
      ents.forEach(function (e) { adj[e.id] = []; });
      function linkRel(a, b) {
        if (!a || !b || a === b || !adj[a] || !adj[b]) return;
        if (adj[a].indexOf(b) < 0) adj[a].push(b);
        if (adj[b].indexOf(a) < 0) adj[b].push(a);
      }
      state.model.relationships.forEach(function (rel) {
        const ids = [];
        (rel.participants || []).forEach(function (p) {
          const id = p && (p.entityId || p.entity);
          if (id && byId[id] && ids.indexOf(id) < 0) ids.push(id);
        });
        for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) linkRel(ids[i], ids[j]);
      });
      state.model.isas.forEach(function (isa) {
        if (!isa.parentId || !byId[isa.parentId]) return;
        (isa.childIds || []).forEach(function (cid) { if (byId[cid]) linkRel(isa.parentId, cid); });
      });

      /* 3. BFS levels: ISA roots seed, enforce ISA children strictly rightward */
      const level = {};
      function spread(startId, startLevel) {
        if (!byId[startId] || level[startId] != null) return;
        level[startId] = startLevel;
        const q = [startId];
        for (let qi = 0; qi < q.length; qi++) {
          const id = q[qi];
          (adj[id] || []).forEach(function (n) {
            if (level[n] == null) { level[n] = level[id] + 1; q.push(n); }
          });
        }
      }
      const seeds = ents.filter(function (e) { return !parentOf[e.id]; });
      (seeds.length ? seeds : ents.slice(0, 1)).forEach(function (e) { spread(e.id, depth[e.id] || 0); });
      ents.forEach(function (e) { if (level[e.id] == null) spread(e.id, 0); });
      for (let pass = 0; pass < ents.length; pass += 1) {
        let changed = false;
        state.model.isas.forEach(function (isa) {
          if (!isa.parentId || !byId[isa.parentId]) return;
          (isa.childIds || []).forEach(function (cid) {
            if (byId[cid] && level[isa.parentId] != null && level[cid] <= level[isa.parentId]) {
              level[cid] = level[isa.parentId] + 1;
              changed = true;
            }
          });
        });
        if (!changed) break;
      }

      /* 4. Group into columns + 4-sweep barycenter ordering to minimize edge crossings */
      const levels = [];
      ents.forEach(function (e) {
        const d = level[e.id] || 0;
        (levels[d] = levels[d] || []).push(e.id);
      });
      for (let d = 0; d < levels.length; d++) if (!levels[d]) levels[d] = [];
      for (let sweep = 0; sweep < 4; sweep += 1) {
        const rankOf = {};
        levels.forEach(function (ids) {
          ids.forEach(function (id, idx) { rankOf[id] = idx; });
        });
        const dirs = sweep % 2 === 0
          ? levels.map(function (_, i) { return i; })
          : levels.map(function (_, i) { return levels.length - 1 - i; });
        dirs.forEach(function (d) {
          const ids = levels[d];
          if (ids.length <= 1) return;
          ids.sort(function (a, b) {
            const na = (adj[a] || []).filter(function (x) { return level[x] !== d; });
            const nb = (adj[b] || []).filter(function (x) { return level[x] !== d; });
            const ba = na.length ? na.reduce(function (s, x) { return s + (rankOf[x] || 0); }, 0) / na.length : rankOf[a];
            const bb = nb.length ? nb.reduce(function (s, x) { return s + (rankOf[x] || 0); }, 0) / nb.length : rankOf[b];
            return ba - bb || rankOf[a] - rankOf[b];
          });
        });
      }

      /* 5. Dynamic column & row coordinates respecting true node+attribute halos */
      const colFootW = levels.map(function (ids) {
        return Math.max.apply(null, ids.map(function (id) { return byId[id].w + byId[id].hx * 2; }).concat([200]));
      });
      const buckets = {};
      state.model.relationships.forEach(function (rel, idx) {
        const ids = [];
        (rel.participants || []).forEach(function (p) {
          const id = p && (p.entityId || p.entity);
          if (id && byId[id] && ids.indexOf(id) < 0) ids.push(id);
        });
        const lv = ids.map(function (id) { return level[id] || 0; });
        const lo = lv.length ? Math.min.apply(null, lv) : 0;
        const hi = lv.length ? Math.max.apply(null, lv) : lo;
        const lane = lo < levels.length - 1 ? lo : Math.max(0, levels.length - 1);
        (buckets[lane] = buckets[lane] || []).push({ rel: rel, idx: idx, ids: ids, lo: lo, hi: hi });
      });
      const gutterW = levels.map(function (_, d) {
        const list = buckets[d] || [];
        const maxRelW = list.reduce(function (m, o) {
          const rm = relMeta[o.rel.id];
          return Math.max(m, rm ? rm.w + rm.hx * 2 : 180);
        }, 160);
        const isaOut = state.model.isas.some(function (isa) { return level[isa.parentId] === d; });
        return Math.max(isaOut ? 170 : 120, maxRelW + 84);
      });
      const centersX = [];
      let cursorX = 0;
      levels.forEach(function (_, d) {
        centersX[d] = cursorX + colFootW[d] / 2;
        cursorX += colFootW[d] + (gutterW[d] || 180);
      });

      const pos = {};
      const ROW_GAP = 54;
      levels.forEach(function (ids, d) {
        const heights = ids.map(function (id) { return byId[id].h + byId[id].hy * 2; });
        const total = heights.reduce(function (s, h) { return s + h; }, 0) + Math.max(0, ids.length - 1) * ROW_GAP;
        let yCursor = -total / 2;
        ids.forEach(function (id, idx) {
          const halfFull = heights[idx] / 2;
          pos[id] = { x: centersX[d], y: yCursor + halfFull };
          yCursor += heights[idx] + ROW_GAP;
        });
      });

      /* 6. Position relationship diamonds in empty gutter lanes with crossing minimization */
      function segCross(a, b, c, d) {
        const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y;
        const den = rx * sy - ry * sx;
        if (Math.abs(den) < 1e-9) return false;
        const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
        const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
        return t > 0.04 && t < 0.96 && u > 0.04 && u < 0.96;
      }
      function clipFrom(cx, cy, ex, ey, hw, hh) {
        const dx = ex - cx, dy = ey - cy;
        if (!dx && !dy) return { x: cx, y: cy };
        const tx = dx ? hw / Math.abs(dx) : Infinity;
        const ty = dy ? hh / Math.abs(dy) : Infinity;
        const t = Math.min(1, tx, ty);
        return { x: cx + dx * t, y: cy + dy * t };
      }
      function permute(list) {
        if (list.length <= 1) return [list.slice()];
        const out = [];
        list.forEach(function (item, i) {
          const rest = list.slice(0, i).concat(list.slice(i + 1));
          permute(rest).forEach(function (tail) { out.push([item].concat(tail)); });
        });
        return out;
      }
      function segHitsBox(a, b, cx, cy, hw, hh) {
        for (let i = 1; i <= 9; i += 1) {
          const t = i / 10;
          const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
          if (Math.abs(x - cx) < hw && Math.abs(y - cy) < hh) return true;
        }
        return false;
      }
      const relCenter = {};
      Object.keys(buckets).forEach(function (key) {
        const lane = parseInt(key, 10) || 0;
        const laneX = centersX[lane] + colFootW[lane] / 2 + gutterW[lane] / 2;
        const items = buckets[key].map(function (o) {
          const ys = o.ids.map(function (id) { return pos[id].y; });
          let want = ys.length ? ys.reduce(function (s, y) { return s + y; }, 0) / ys.length : 0;
          // If spanning intermediate column(s), nudge want into clear corridor if an intermediate entity blocks center Y
          if (o.hi - o.lo >= 2) {
            const blockers = [];
            for (let mid = o.lo + 1; mid < o.hi; mid += 1) {
              (levels[mid] || []).forEach(function (eid) { blockers.push(pos[eid].y); });
            }
            if (blockers.some(function (by) { return Math.abs(by - want) < 90; })) {
              const minBy = Math.min.apply(null, blockers);
              const maxBy = Math.max.apply(null, blockers);
              want = (Math.abs(want - (minBy - 140)) <= Math.abs(want - (maxBy + 140))) ? minBy - 140 : maxBy + 140;
            }
          }
          const leftIds = o.ids.slice().sort(function (a, b) { return pos[a].x - pos[b].x || pos[a].y - pos[b].y; });
          const leftKey = leftIds.length ? pos[leftIds[0]].y : want;
          const rm = relMeta[o.rel.id] || { w: 160, h: 92, hx: 20, hy: 18 };
          return { rel: o.rel, idx: o.idx, ids: o.ids, want: want, leftKey: leftKey, h: rm.h + rm.hy * 2 };
        });
        const arr = items.sort(function (a, b) { return a.leftKey - b.leftKey || a.want - b.want || a.idx - b.idx; });
        function layoutOrder(seq) {
          const ys = seq.map(function (o) { return o.want; });
          for (let i = 1; i < ys.length; i += 1) {
            const minGap = (seq[i - 1].h + seq[i].h) / 2 + 34;
            if (ys[i] < ys[i - 1] + minGap) ys[i] = ys[i - 1] + minGap;
          }
          const got = ys.reduce(function (sum, y) { return sum + y; }, 0) / ys.length;
          const wantAvg = seq.reduce(function (sum, o) { return sum + o.want; }, 0) / seq.length;
          const shift = wantAvg - got;
          return seq.map(function (o, i) { return { o: o, y: ys[i] + shift }; });
        }
        function scoreOrder(placed) {
          const spokes = [];
          placed.forEach(function (p) {
            p.o.ids.forEach(function (eid) {
              if (!byId[eid]) return;
              const a = clipFrom(laneX, p.y, pos[eid].x, pos[eid].y, 80, 46);
              const b = clipFrom(pos[eid].x, pos[eid].y, laneX, p.y, byId[eid].w / 2 + 6, byId[eid].h / 2 + 6);
              spokes.push({ rel: p.o.rel.id, eid: eid, a: a, b: b, relIds: p.o.ids });
            });
          });
          let cross = 0, boxHits = 0, dev = 0;
          placed.forEach(function (p) { dev += Math.abs(p.y - p.o.want) * 0.02; });
          for (let i = 0; i < spokes.length; i += 1) {
            for (let j = i + 1; j < spokes.length; j += 1) {
              if (spokes[i].rel === spokes[j].rel || spokes[i].eid === spokes[j].eid) continue;
              if (segCross(spokes[i].a, spokes[i].b, spokes[j].a, spokes[j].b)) cross += 1;
            }
          }
          spokes.forEach(function (s) {
            Object.keys(byId).forEach(function (eid) {
              if (eid === s.eid || s.relIds.indexOf(eid) >= 0) return;
              const g = byId[eid];
              if (segHitsBox(s.a, s.b, pos[eid].x, pos[eid].y, g.w / 2 + g.hx * 0.5, g.h / 2 + g.hy * 0.5)) boxHits += 1;
            });
          });
          return cross * 40 + boxHits * 160 + dev;
        }
        let best = null;
        const orders = arr.length <= 6 ? permute(arr) : [arr];
        if (arr.length > 6 && arr.length <= 24) {
          for (let i=1;i<arr.length;i++) {
            const variant=arr.slice();
            [variant[i-1],variant[i]]=[variant[i],variant[i-1]];
            orders.push(variant);
          }
        }
        orders.forEach(function (seq) {
          const placed = layoutOrder(seq);
          const score = scoreOrder(placed);
          if (!best || score < best.score) best = { score: score, placed: placed };
        });
        (best ? best.placed : []).forEach(function (p) { relCenter[p.o.rel.id] = { cx: laneX, cy: p.y }; });
      });

      /* 7. Final AABB halo relaxation pass: guarantee 0 overlapping boxes or halos */
      const boxes = [];
      ents.forEach(function (e) {
        const p = pos[e.id], b = byId[e.id];
        boxes.push({ kind: 'entity', id: e.id, cx: p.x, cy: p.y, hw: b.w / 2 + b.hx + 14, hh: b.h / 2 + b.hy + 14 });
      });
      state.model.relationships.forEach(function (rel) {
        const c = relCenter[rel.id] || { cx: centersX[0] || 0, cy: 0 };
        const rm = relMeta[rel.id] || { w: 160, h: 92, hx: 20, hy: 18 };
        boxes.push({ kind: 'relationship', id: rel.id, cx: c.cx, cy: c.cy, hw: rm.w / 2 + rm.hx + 14, hh: rm.h / 2 + rm.hy + 14 });
      });
      for (let iter = 0; iter < 28; iter += 1) {
        let moved = false;
        for (let i = 0; i < boxes.length; i += 1) {
          for (let j = i + 1; j < boxes.length; j += 1) {
            const A = boxes[i], B = boxes[j];
            const ox = (A.hw + B.hw) - Math.abs(B.cx - A.cx);
            const oy = (A.hh + B.hh) - Math.abs(B.cy - A.cy);
            if (ox > 0 && oy > 0) {
              moved = true;
              if (oy <= ox * 1.6) {
                const dirY = (B.cy >= A.cy ? 1 : -1) * (oy / 2 + 1);
                A.cy -= dirY; B.cy += dirY;
              } else {
                const dirX = (B.cx >= A.cx ? 1 : -1) * (ox / 2 + 1);
                A.cx -= dirX; B.cx += dirX;
              }
            }
          }
        }
        if (!moved) break;
      }
      const boxById = {};
      boxes.forEach(function (bx) { boxById[bx.id] = bx; });

      /* 8. Shift whole model to positive coords and write back */
      let minX = Infinity, minY = Infinity;
      boxes.forEach(function (bx) {
        minX = Math.min(minX, bx.cx - bx.hw);
        minY = Math.min(minY, bx.cy - bx.hh);
      });
      const sx = 120 - minX, sy = 120 - minY;
      ents.forEach(function (e) {
        if(board.locked(e.id))return;
        const bx = boxById[e.id], b = byId[e.id];
        e.x = Math.round(bx.cx + sx - b.w / 2);
        e.y = Math.round(bx.cy + sy - b.h / 2);
      });
      state.model.relationships.forEach(function (rel) {
        if(board.locked(rel.id))return;
        const bx = boxById[rel.id], rm = relMeta[rel.id];
        rel.x = Math.round(bx.cx + sx - rm.w / 2);
        rel.y = Math.round(bx.cy + sy - rm.h / 2);
      });

      function resetAttrPos(list) {
        (list || []).forEach(function (a) { a.x = null; a.y = null; a.ox = null; a.oy = null; resetAttrPos(a.children); });
      }
      state.model.entities.forEach(function (e) { if(!board.locked(e.id))resetAttrPos(e.attributes); });
      state.model.relationships.forEach(function (r) { if(!board.locked(r.id))resetAttrPos(r.attributes); });
      attrLayoutCache = {};
      refresh();
      fitView(0.35);
      setTimeout(function () { fitView(0.35); }, 30);
      ui.toast('已重新排布', 'ok');
    }

    function saveModel() {
      ui.prompt({ title: '保存模型', label: '模型名称', value: state.model.name, hint: '保存在浏览器中，可随时从「打开」加载。' }).then(function (name) {
        if (!name) return;
        state.model.name = name;
        const ok = store.save(STORE_KIND, name, state.model);
        if (ok) { ui.toast('已保存：' + name, 'ok'); refresh(); }
        else ui.toast('保存失败（localStorage 不可用）', 'err');
      });
    }
    function openModal() {
      const list = store.list(STORE_KIND);
      const body = list.length ? '<div class="store-list">' + list.map(function (rec) {
        return '<div class="store-item"><div><div class="si-name">' + esc(rec.name) + '</div>' +
          '<div class="si-meta">' + util.fmtAgo(rec.savedAt) + '</div></div>' +
          '<div class="si-actions"><button class="btn btn--sm btn--primary" data-open="' + esc(rec.name) + '">打开</button>' +
          '<button class="btn btn--sm btn--danger" data-del="' + esc(rec.name) + '">删除</button></div></div>';
      }).join('') + '</div>' : '<div class="store-empty">还没有保存过模型。先点击工具栏「保存」。</div>';
      const m = ui.modal({
        title: '打开已保存的模型', body: body,
        actions: [{ label: '关闭', onClick: function (close) { close(); } }],
        wide: true
      });
      m.querySelectorAll('[data-open]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          const rec = store.load(STORE_KIND, btn.dataset.open);
          if (!rec) { ui.toast('读取失败', 'err'); return; }
          live.stop(); attrLayoutCache = {};
          state.model = normalize(rec.model);
          history.reset();
          state.selected = null; state.selectedAttr = null;
          refresh();
          setTimeout(fitView, 30);
          ui.toast('已打开：' + rec.name, 'ok');
          const closeBtn = m.querySelector('[data-close]');
          if (closeBtn) closeBtn.click();
          else { const back = document.querySelector('.modal-backdrop'); if (back) back.remove(); }
        });
      });
      m.querySelectorAll('[data-del]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          store.remove(STORE_KIND, btn.dataset.del);
          ui.toast('已删除', 'ok');
          btn.closest('.store-item').remove();
        });
      });
    }
    function fileBaseName() {
      return (state.model.name || 'er-model').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '-');
    }
    function exportJson() {nkExport.json(io,fileBaseName(),state.model);ui.toast('已导出 JSON','ok')}


    if (!__EXAM__) {
    schemaTextOf = function(schema) {return nkSchemaExport.schemaTextOf(schema)}
    schemaSqlOf = function(schema) {return nkSchemaExport.schemaSqlOf(schema)}
    }
    function sendToTranslater() {
      if (!state.model.entities.length && !state.model.relationships.length) {
        ui.toast('先添加实体再转换', 'warn');
        return;
      }
      if (!live.guest && DDB.draft) DDB.draft.save('er', { model: state.model, view: state.view });
      const copyModel = util.clone(state.model);
      window.DDB_TR_HANDOFF = copyModel;
      window.dispatchEvent(new CustomEvent('ddb:translater-load', { detail: { model: copyModel } }));
      location.hash = '#/tools/translater';
    }
    function buildStandaloneSvg() {return nkExport.build({state,board,trace:(geo,pos,target)=>indexedPaint(()=>paintEdges(geo,target,pos)),computeGeo,layoutAttrs,ownerKeyStats,externalIdRelIds,esc,clipLabel,allNodes})}
    function exportSvg() {return nkExport.image('svg',fileBaseName(),!allNodes().length,buildStandaloneSvg,io,ui,board.config)}
    function exportPng() {return nkExport.image('png',fileBaseName(),!allNodes().length,buildStandaloneSvg,io,ui,board.config)}
    function importJson() {
      io.pickFile('.json,.er,application/json').then(function (f) {
        if (!f) return;
        let adapted;
        try {
          const raw = JSON.parse(f.text);
          adapted = adaptModel(raw);
        } catch (e) {
          ui.toast('导入失败：不是有效的 JSON', 'err');
          return;
        }
        const looksEr = adapted && typeof adapted === 'object' &&
          !Array.isArray(adapted.collections) && !adapted.root &&
          (Array.isArray(adapted.entities) || Array.isArray(adapted.relationships));
        if (!looksEr) {
          ui.toast('导入失败：这不是有效的 ER 模型文件', 'err');
          return;
        }
        const applyImport = function () {
          live.stop(); attrLayoutCache = {};
          state.model = normalize(adapted);
          if (/^Imported/.test(String(state.model.name))) {
            state.model.name = f.name.replace(/\.(json|er)$/i, '');
          }
          history.reset();
          state.selected = null; state.selectedAttr = null;
          refresh();
          setTimeout(fitView, 30);
          ui.toast('已导入：' + f.name, 'ok');
        };
        if (allNodes().length) {
          ui.confirm({ title: '导入模型', message: '导入新模型会替换当前画布内容。确定继续？', okLabel: '导入', danger: true }).then(function (ok) {
            if (ok) applyImport();
          });
        } else {
          applyImport();
        }
      });
    }
    function newModel() {
      const go = function () {
        live.stop(); attrLayoutCache = {};
          state.model = emptyModel();
        history.reset();
        state.selected = null; state.selectedAttr = null;
        state.linkFrom = null; state.linking = null;
        state.view = { x: 40, y: 30, s: 1 };
        applyView();
        refresh();
      };
      if (allNodes().length) ui.confirm({ title: '新建模型', message: '当前模型尚未保存的修改会丢失。确定新建空白模型？', okLabel: '新建', danger: true }).then(function (ok) { if (ok) go(); });
      else go();
    }

    /* ---------- 画布交互 ---------- */
    function pointerDown(e) {if(drag||attrDrag||pan)return;
        const start=nkPointer.down(e,{menuEl,edgeMenuEl,canvasEl,state,hideNodeMenu,hideEdgeMenu,resolveLink,cancelLink,
          toast:(...args)=>ui.toast(...args),t:WS.t,findAttrModel,getNode,attrHalfSize,ownerCentre,live});
        if(start)({drag=null,attrDrag=null,pan=null}=start);}
    function pointerMove(e) {if(!nkPointer.owns(e,drag||attrDrag||pan))return;
        if(nkInteraction.move(e,state.view,drag,attrDrag,pan,drawnAttrs,applyView)&&!pendingFrame){
        pendingFrame=true;
        requestAnimationFrame(()=>{
          pendingFrame=false;
          if(drag&&raster?.moveEntity(drag,state.model,attrLayoutCache,drawnAttrs,board.config,overlayEl,clipLabel))board.paint();
          else drawEdges()
        });
      }}
    function pointerUp(e) {if(!nkPointer.owns(e,drag||attrDrag||pan))return;
        const d=drag,a=attrDrag,p=pan;
        drag=attrDrag=pan=null;
        nkPointer.up(e,d,a,p,{menuEl,canvasEl,state,hideNodeMenu,hideEdgeMenu,getNode,findAttrModel,live,
          select,showNodeMenu,save:()=>{dirty=true;pushNow()},drawEdges,renderNodes,applyView,
          outputs:()=>{renderOutline();if(!__EXAM__){rebuildOutputs();renderChecks();renderSchema()}}});}
    function inlineRename(span, old, apply) {nkInteraction.rename(span,old,apply,live,()=>{dirty=true;pushNow();refresh()});}
    function dblClick(e) {if(e.defaultPrevented||state.linking||e.target.closest('[contenteditable=true]'))return;
        const el=nkHits.resolve(canvasEl,e)?.el||e.target;
        const attr=el.closest('[data-attr-node]');
        const node=el.closest('[data-node]');
        const model=attr?findAttrModel(attr.dataset.attrId):node&&getNode(node.dataset.ntype,node.dataset.node);
        const title=attr?attr.querySelector('.er-attr-name'):node?.querySelector('[data-edit-name]');
        if(model&&title)inlineRename(title,model.name,v=>model.name=v);}
    function wheel(e) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      zoomAt(factor, e.clientX, e.clientY);
    }

    /* ---------- 绑定 ---------- */
    function bindInputs(e) {
      const t = e.target.closest('[data-bind]');
      if (!t) return;
      let spec;
      try { spec = JSON.parse(t.getAttribute('data-bind')); } catch (err) { return; }
      let value;
      if (t.type === 'checkbox') value = t.checked;
      else value = t.value;
      const isTextTyping = e.type === 'input' && t.tagName === 'INPUT' && t.type === 'text';
      applyBind(spec, value, t, isTextTyping);
    }
    function applyBind(spec, value, el, isTextTyping) {
      const model = state.model;
      if (spec.t === 'entity') {
        const ent = getEntity(spec.id);
        if (!ent) return;
        if (spec.f === 'weak') ent.weak = !!value;
        else ent.name = String(value);
      } else if (spec.t === 'relationship') {
        const rel = getRel(spec.id);
        if (!rel) return;
        rel.name = String(value);
      } else if (spec.t === 'attr') {
        const owner = spec.owner === 'entity' ? getEntity(spec.ownerId) : getRel(spec.ownerId);
        if (!owner) return;
        const a = owner.attributes.find(function (x) { return x.id === spec.attrId; });
        if (!a) return;
        if (spec.f === 'key') {
      if (!__EXAM__) {
          if (value && a.children && a.children.length) {
            if (typeof ui !== 'undefined') ui.toast('有子属性的属性不能作为主键', 'warn');
            return;
          }
      }
          a.key = !!value;

        } else if (spec.f === 'multi' || spec.f === 'composite') a[spec.f] = !!value;
        else if (spec.f === 'type') a.type = String(value);
        else a.name = String(value);
      } else if (spec.t === 'child') {
        const owner = spec.owner === 'entity' ? getEntity(spec.ownerId) : getRel(spec.ownerId);
        if (!owner) return;
        const a = owner.attributes.find(function (x) { return x.id === spec.attrId; });
        if (!a) return;
        const c = a.children.find(function (x) { return x.id === spec.childId; });
        if (!c) return;
        if (spec.f === 'key') {
      if (!__EXAM__) {
          const other = owner.attributes.some(function (x) { return x.key && x.id !== a.id; });
          if (value && !other) {
            if (typeof ui !== 'undefined') ui.toast('先给这个实体设一个主键，再给子属性设主键', 'warn');
            return;
          }
      }
          c.key = !!value;

        } else if (spec.f === 'type') c.type = String(value);
        else c.name = String(value);
      } else if (spec.t === 'part') {
        const rel = getRel(spec.relId);
        if (!rel) return;
        const p = rel.participants.find(function (x) { return x.id === spec.pid; });
        if (!p) return;
        if (spec.f === 'min') p.min = String(value) === '1' ? 1 : 0;
        else if (spec.f === 'max') p.max = String(value) === 'N' ? 'N' : '1';
        else if (spec.f === 'entityId') p.entityId = String(value);
        else p.role = String(value);
      } else if (spec.t === 'isa') {
        const isa = getIsa(spec.id);
        if (!isa) return;
        if (spec.f === 'preset') {
          const parts = String(value).split(',');
          isa.totality = parts[0] === 'p' ? 'p' : 't';
          isa.exclusivity = parts[1] === 'o' ? 'o' : 'e';
        } else if (spec.f === 'totality') isa.totality = String(value) === 'p' ? 'p' : 't';
        else if (spec.f === 'exclusivity') isa.exclusivity = String(value) === 'o' ? 'o' : 'e';
        else isa.parentId = value ? String(value) : null;
      }
      schedulePush();
      live.update(isTextTyping);
      if (isTextTyping) {
        renderNodes();
        drawEdges();
        renderOutline();
        clearTimeout(schemaTimer);
        schemaTimer = setTimeout(function () {
      if (!__EXAM__) {
          rebuildOutputs();
          renderChecks();
          renderSchema();
      }
          saveDraft();
        }, 180);
      } else {
        clearTimeout(schemaTimer);
        refresh({ keepInspector: true });
      }
    }

    function command(act, btn) {return nkCommands.er(act,btn,{ui,state,canvasEl,live,history,DDB,io,root,nodesEl,resetLayout:()=>{attrLayoutCache={}},addAttribute,addAttributeFromSelection,addChild,addEntity,addParticipant,addRelationship,autoLayout,cancelLink,centerNode,commitChange,delAttribute,delChild,delIsaChild,delNode,delParticipant,drawEdges,exportJson,exportPng,exportSvg,findAttrById,findAttrModel,fitView,fkIsIdentifying,getEntity,getIsa,getNode,getRel,hideEdgeMenu,hideNodeMenu,importJson,inlineRename,keyAttrList,newModel,openModal,pruneEmptyIsas,pushNow,redo,refresh,removeIsa,renderInspector,saveModel,select,sendToTranslater,showCardMenu,startLink,uid,undo,zoomAt,fileBaseName,...(__EXAM__ ? {} : {sampleModel,schemaSqlOf,schemaTextOf})})}
    function addChild(ownerKind, ownerId, attrId) {const change=nkFields.editAttribute(state.model,ownerKind,ownerId,attrId,undefined,true,live.suffix,uid,util.uniqueName)
          if(!change)return;state.selectedAttr=change.selected;dirty=true;pushNow();refresh()

          if(change.first)ui.toast('已添加子属性，「'+change.first+'」现在是复合属性')}
    function delChild(ownerKind, ownerId, attrId, childId) {const change=nkFields.editAttribute(state.model,ownerKind,ownerId,attrId,childId,false,live.suffix,uid,util.uniqueName)
          if(!change)return;state.selectedAttr=change.selected;dirty=true;pushNow();refresh()

          if(change.first)ui.toast('已添加子属性，「'+change.first+'」现在是复合属性')}
    function addParticipant(relId) {const rel=getRel(relId);if(!rel)return
        const occ=nkMutations.participate(state.model.entities,rel,uid)
        if(occ<0)return ui.toast('没有可添加的实体了','warn')
        commitChange();refresh();if(occ===1)ui.toast('已添加自反参与端，建议在右侧设置角色名')}
    function delParticipant(relId, pid) {
      const rel = getRel(relId);
      if (!rel) return;
      rel.participants = rel.participants.filter(function (p) { return p.id !== pid; });
      dirty = true; pushNow(); refresh();
    }
    /* 删除整个泛化：子实体自动变回普通实体 */
    function isaWouldCycle(childId, parentId) {return nkMutations.cycle(state.model.isas,childId,parentId)}

    function removeIsa(isaId) {
      const isa = getIsa(isaId);
      if (!isa) return;
      state.model.isas = state.model.isas.filter(function (i) { return i.id !== isaId; });
      if (state.selected && state.selected.ntype === 'isa' && state.selected.id === isaId) {
        state.selected = null;
        state.selectedAttr = null;
      }
      hideEdgeMenu(false);
      hideNodeMenu(false);
      commitChange();
      refresh();
      ui.toast('泛化已删除，实体已恢复为普通实体');
    }

    function delIsaChild(isaId, childId) {
      const isa = getIsa(isaId);
      if (!isa) return;
      isa.childIds = isa.childIds.filter(function (c) { return c !== childId; });
      pruneEmptyIsas();
      commitChange(); refresh();
    }

    function onClick(e) {
        if(!state.linking&&canvasEl.contains(e.target)){
          const special=nkHits.special(canvasEl,e);
          if(special){if(special.classList.contains('isa-label'))special.click();else toggleCpkPop(special);return}
        }
      if (menuEl && !menuEl.hidden && !e.target.closest('#erMenu') && !e.target.closest('[data-node]') && !e.target.closest('.isa-label')) {
        hideNodeMenu(true);
      }
      if (edgeMenuEl && !edgeMenuEl.hidden && !e.target.closest('#erEdgeMenu') && !e.target.closest('[data-act="edit-card"]') && !e.target.closest('.isa-label')) {
        hideEdgeMenu(true);
      }
      const tabBtn = e.target.closest('#erTabs .tab');
      if (tabBtn) { setTab(tabBtn.dataset.tab); return; }
      const isaLabel = e.target.closest('.isa-label');
      if (isaLabel) {
        select('isa', isaLabel.dataset.node, null);
        showIsaMenu(isaLabel.dataset.node, isaLabel.getBoundingClientRect());
        return;
      }
      const actBtn = e.target.closest('[data-act]');
      if (!actBtn) return;
      const act = actBtn.dataset.act;
      if (!act) return;
      if (actBtn.tagName === 'SELECT') return;
      command(act, actBtn);
    }

    function onKeyDown(e) {
      if (!root.isConnected || !root.offsetParent) return;
      if (util.inField(e)) {
        if (e.key === 'Escape' && e.target && e.target.isContentEditable) return;
        if (!((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 's'))) return;
      }
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); return; }
      if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); saveModel(); return; }
      if (k === 'delete' || k === 'backspace') { if (state.selected) { e.preventDefault(); deleteSelected(); } return; }
      if (k === 'escape') {
        if (edgeMenuEl && !edgeMenuEl.hidden) { hideEdgeMenu(true); return; }
        if (menuEl && !menuEl.hidden) { hideNodeMenu(true); return; }
        if (state.linking) cancelLink();
        else select(null);
        return;
      }
    }

    canvasEl.addEventListener('pointerdown', pointerDown);
    window.addEventListener('pointermove', pointerMove);
    window.addEventListener('pointerup', pointerUp);
    window.addEventListener('pointercancel', pointerUp);window.addEventListener('blur', pointerUp);
    canvasEl.addEventListener('dblclick', dblClick);
    canvasEl.addEventListener('wheel', wheel, { passive: false });
    root.addEventListener('click', onClick);
    root.addEventListener('input', bindInputs);
    root.addEventListener('change', function (e) {
      const sel = e.target && e.target.closest ? e.target.closest('select[data-act]') : null;
      if (sel) { command(sel.getAttribute('data-act'), sel); return; }
      bindInputs(e);
    });
    document.addEventListener('keydown', onKeyDown);
    function onLangChange() {
      if (!__EXAM__) {
      rebuildOutputs();
      }
      renderNodes();
      drawEdges();
      if (!__EXAM__) {
      renderChecks();
      renderSchema();
      }
      renderInspector();
    }
    window.addEventListener('ddb:lang', onLangChange);

    /* ---------- 启动 ---------- */
    if (loadDraft()) history.reset();
    window.WS?.beginModel('er', state.model);
    if (live.guest) root.inert = true;
    applyView();
    refresh();
    updateToolbar();
    if (allNodes().length) setTimeout(function () { if (!state.view.s || state.view.s === 1) fitView(); }, 60);

    root.addEventListener("ddb:invite", live.join);
    const captureReport=()=>{
      if(!root.isConnected||live.guest||!state.model.entities.length)return;
      if(location.hash!=='#/tools/report'&&location.hash!=='#/tools/projects')return;
      clearTimeout(draftTimer);draftTimer=null;
      DDB.draft.save('er',{model:state.model,view:state.view});
      WS.reportSvg={signature:JSON.stringify(state.model),src:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(buildStandaloneSvg().svg)};
    };
    window.addEventListener('hashchange',captureReport,true);
    live.join();

    /* 触屏双指缩放（手机 / 平板） */
    const removePinch = (function () {
      const pts = new Map();
      let active = false, startDist = 0, startS = 1, startVX = 0, startVY = 0;
      let startMid = { x: 0, y: 0 }, swallowUntil = 0;
      function midPoint(r) {
        const list = Array.from(pts.values());
        return { x: (list[0].x + list[1].x) / 2 - r.left, y: (list[0].y + list[1].y) / 2 - r.top };
      }
      function down(e) {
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
      function move(e) {
        if (!pts.has(e.pointerId)) return;
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (!active || pts.size < 2) return;
        const list = Array.from(pts.values());
        const r = canvasEl.getBoundingClientRect();
        const m = midPoint(r);
        const d = Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) || startDist;
        const ns = Math.max(0.2, Math.min(2.4, startS * (d / startDist)));
        const wx = (startMid.x - startVX) / startS;
        const wy = (startMid.y - startVY) / startS;
        state.view.s = ns;
        state.view.x = m.x - wx * ns;
        state.view.y = m.y - wy * ns;
        applyView();
        drawEdges();
        e.preventDefault(); e.stopPropagation();
      }
      function up(e) {
        if (!pts.has(e.pointerId)) return;
        pts.delete(e.pointerId);
        if (active && pts.size < 2) { active = false; swallowUntil = Date.now() + 350; }
      }
      function swallowClick(e) {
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
      listeners.abort();
      window.removeEventListener('nkdb:focus',focusResult);
      releaseDraftListeners();
      window.removeEventListener('hashchange',captureReport,true);
      root.removeEventListener("ddb:invite", live.join);
      live.stop();
      document.fonts?.removeEventListener("loadingdone",updateFontGeometry);board?.destroy();nodeSheet?.destroy();
      raster?.destroy();
      panels?.destroy();
      zoomControl?.destroy();
      if (removePinch) removePinch();
      hideCpkPop(false);
      document.removeEventListener('pointerdown', onCpkPointerDown, true);
      document.removeEventListener('keydown', onCpkKeyDown);
      window.removeEventListener('wheel', onCpkWheel, { capture: true });
      window.removeEventListener('ddb:lang', onLangChange);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointermove', pointerMove);
      window.removeEventListener('pointerup', pointerUp);
      window.removeEventListener('pointercancel', pointerUp);window.removeEventListener('blur', pointerUp);
      clearTimeout(histTimer);
      clearTimeout(draftTimer);draftTimer=null;
      clearTimeout(schemaTimer);
      root.innerHTML = '';
    };
  }
