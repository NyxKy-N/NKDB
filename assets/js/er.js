/* ================================================================
   er.js · designER 画布编辑器
   实体-关系模型：实体、属性小球、关系、ISA；检查与逻辑模式重构由 er-schema.js 提供
   ================================================================ */
(function () {
  'use strict';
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
  function newAttr(name) {
    return { id: uid('a'), name: name || 'attr1', type: 'AUTO', key: false, partial: false, multi: false, nocard: true, composite: false, x: null, y: null, children: [] };
  }
  function numOrNull(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }
  /* section */
  /* designerdb.io .er wrapper (itemsArray) */
  function adaptModel(raw) {
    if (!raw || typeof raw !== 'object') return raw;
    var src = raw;
    if (raw.erDesign && raw.erDesign.model) src = raw.erDesign.model;
    else if (raw.model && (raw.model.itemsArray || raw.model.entities)) src = raw.model;
    if (src && Array.isArray(src.itemsArray)) return convertItemsModel(src, raw);
    if (src && Array.isArray(src.entities)) return src;
    return raw;
  }
  function typeFor(name, isId) {
    if (typeof ERSCHEMA !== 'undefined' && ERSCHEMA.guessType) {
      var t = ERSCHEMA.guessType(name);
      return t || (isId ? 'INT' : 'VARCHAR(64)');
    }
    return isId ? 'INT' : 'VARCHAR(64)';
  }
  function convertItemsModel(src, root) {
    var items = src.itemsArray || [];
    var byId = {};
    items.forEach(function (it) { if (it && it._id != null) byId[it._id] = it; });
    var eId = function (n) { return 'ent_er' + n; };
    var rId = function (n) { return 'rel_er' + n; };
    var aId = function (n) { return 'a_er' + n; };
    var model = { version: 1, name: 'Imported .er model', entities: [], relationships: [], isas: [] };
    var entBy = {}, relBy = {}, extWeak = {};
    items.forEach(function (it) {
      if (!it) return;
      if (it.__type === 'Entity') {
        var ent = { id: eId(it._id), type: 'entity', name: it._name || 'Entity', x: Number(it._x) || 0, y: Number(it._y) || 0, weak: !!it._weak, attributes: [] };
        model.entities.push(ent); entBy[it._id] = ent;
      } else if (it.__type === 'Relationship') {
        var rel = { id: rId(it._id), type: 'relationship', name: it._name || 'Relationship', x: Number(it._x) || 0, y: Number(it._y) || 0, participants: [], attributes: [] };
        model.relationships.push(rel); relBy[it._id] = rel;
      }
    });
    var parseCard = function (v) {
      var parts = String(v || '0_N').split('_');
      var min = String(parts[0]) === '1' ? 1 : 0;
      var max = String(parts[1] || 'N').toUpperCase() === 'N' ? 'N' : '1';
      return { min: min, max: max };
    };
    /* .er files carry a (min,max) on every attribute: (1,1) is the default plain
       attribute, (0,1) an optional single one, (0|1,N) a multi-valued one. */
    var parseAttrCard = function (v) {
      var m = /^\(?\s*([01])\s*[_,:;]\s*([1nN])\s*\)?$/.exec(String(v == null ? '' : v).trim());
      if (!m || (m[1] === '1' && m[2].toUpperCase() === '1')) return null;
      return { min: m[1] === '1' ? 1 : 0, max: m[2].toUpperCase() };
    };
    var attrMap = {};
    var mkAttr = function (it) {
      var card = parseAttrCard(it._cardinality);
      return { id: aId(it._id), name: it._name || 'attr', type: typeFor(it._name, !!it._identifier), key: !!it._identifier, partial: false, multi: card ? card.max === 'N' : false, min: card ? card.min : 0, nocard: !card, composite: false, x: null, y: null, children: [] };
    };
    items.forEach(function (it) {
      if (!it) return;
      if (it.__type === 'Attribute') { var a = mkAttr(it); attrMap[it._id] = a; }
    });
    items.forEach(function (it) {
      if (!it) return;
      if (it.__type === 'Participation') {
        var rel = relBy[it._relationshipId]; var ent = entBy[it._entityId];
        if (!rel || !ent) return;
        var c = parseCard(it._cardinality);
        /* .er marks the identifying relationship of a weak entity on the
           weak side as _externalIdentifier: its key comes from the owner. */
        if (it._externalIdentifier) extWeak[it._entityId] = true;
        rel.participants.push({ id: 'p_er' + it._id, entityId: ent.id, min: c.min, max: c.max, role: it._role || '' });
      } else if (it.__type === 'Attribute') {
        var parent = byId[it._parentId]; var attr = attrMap[it._id];
        if (!parent || !attr) return;
        if (parent.__type === 'Entity' && entBy[parent._id]) entBy[parent._id].attributes.push(attr);
        else if (parent.__type === 'Relationship' && relBy[parent._id]) relBy[parent._id].attributes.push(attr);
        else if (parent.__type === 'Attribute' && attrMap[parent._id]) {
          var pa = attrMap[parent._id];
          pa.composite = true; pa.children.push({ id: attr.id, name: attr.name, type: attr.type, key: false, partial: false, multi: attr.multi, min: attr.min || 0, nocard: attr.nocard, x: null, y: null });
        }
      }
    });
    Object.keys(extWeak).forEach(function (eid) {
      var e = entBy[eid];
      if (!e) return;
      e.weak = true;
    });
    /* Generalization / GeneralizationChild -> isas */
    var genList = items.filter(function (it) { return it && it.__type === 'Generalization'; });
    var gchild = items.filter(function (it) { return it && it.__type === 'GeneralizationChild'; });
    genList.forEach(function (g) {
      var parent = entBy[g._entityId];
      if (!parent) return;
      var kids = gchild.filter(function (c) { return c._generalizationId === g._id; })
        .map(function (c) { return entBy[c._entityId]; })
        .filter(Boolean)
        .map(function (e) { return e.id; });
      if (!kids.length) return;
      var kind = String(g._type || 't_e');
      model.isas.push({
        id: 'isa_er' + g._id, type: 'isa', name: 'ISA', x: 0, y: 0,
        parentId: parent.id, childIds: kids,
        totality: kind.charAt(0) === 't' ? 't' : 'p',
        exclusivity: kind.charAt(2) === 'e' ? 'e' : 'o'
      });
    });
    return model;
  }
  window.DDB_ER_ADAPT = adaptModel;
  window.DDB_ER_IMPORT = function(raw) {
    const source = adaptModel(raw?.data?.er || raw);
    if (!Array.isArray(source?.entities) || !(source.entities.length || source.relationships?.length))
      throw Error('ER');
    WS.check(source);
    const model = normalize(source);
    const nodes = [...model.entities, ...model.relationships, ...model.isas];
    if (new Set(nodes.map(n => n.id)).size !== nodes.length) throw Error('Duplicate ID');
    // Coordinates are optional in interchange JSON. Preserve positioned diagrams.
    const originals = [...source.entities, ...(source.relationships || [])];
    nodes.slice(0, originals.length).forEach((node,i) => {
      if (originals[i].x == null || originals[i].y == null) {
        node.x = 40 + (i % 4) * 270;
        node.y = 40 + Math.floor(i / 4) * 190;
      }
    });
    return model;
  };

  function labelStyle(a) {
    return { labelX:numOrNull(a.labelX)||0,labelY:numOrNull(a.labelY)||0,
      labelDir:['up','down','left','right'].includes(a.labelDir)?a.labelDir:'' };
  }
  function normalizeAttr(a) {
    return {
      ...labelStyle(a), id: a.id || uid('a'),
      name: a.name || 'attr',
      type: a.type || 'AUTO',
      key: !!a.key,
      partial: !!a.partial,
      multi: !!a.multi,
      min: Number(a.min) === 1 ? 1 : 0,
      nocard: !!a.nocard,
      composite: !!a.composite,
      x: numOrNull(a.x),
      y: numOrNull(a.y),
      ox: numOrNull(a.ox),
      oy: numOrNull(a.oy),
      children: (a.children || []).map(function (c) {
        return { ...labelStyle(c), id: c.id || uid('c'), name: c.name || 'child', type: c.type || 'AUTO', key: !!c.key, partial: !!c.partial, multi: !!c.multi, min: Number(c.min) === 1 ? 1 : 0, nocard: c.nocard !== false, x: numOrNull(c.x), y: numOrNull(c.y),
          ox: numOrNull(c.ox), oy: numOrNull(c.oy) };
      })
    };
  }
  function normalize(m) {
    const model = (m && typeof m === 'object') ? m : {};
    const normalized = {
      version: 1,
      name: model.name || 'Untitled ER model',
      locked:(model.locked||[]).map(l=>({id:l.id})),
      annotations:(model.annotations||[]).map(a=>({id:a.id,name:String(a.name),author:String(a.author||''),at:numOrNull(a.at)||0,parentId:a.parentId||'',target:a.target||'',x:numOrNull(a.x)||0,y:numOrNull(a.y)||0,color:String(a.color||''),region:!!a.region,resolved:!!a.resolved})),
      entities: (model.entities || []).map(function (e) {
        return {
          id: e.id || uid('ent'), type: 'entity', name: e.name || 'Entity',
          x: Number(e.x) || 0, y: Number(e.y) || 0, weak: !!e.weak,
          attributes: (e.attributes || []).map(normalizeAttr),
          fks: (e.fks || []).map(function (f) {
            return {
              id: f.id || uid('fk'),
              refEntityId: f.refEntityId || '',
              refAttrId: f.refAttrId || '',
              relId: f.relId || '',
              inPk: typeof f.inPk === 'boolean' ? f.inPk : null
            };
          })
        };
      }),
      relationships: (model.relationships || []).map(function (r) {
        return {
          id: r.id || uid('rel'), type: 'relationship', name: r.name || 'Relationship',
          x: Number(r.x) || 0, y: Number(r.y) || 0,
          participants: (r.participants || []).map(function (p) {
            return {
              ...labelStyle(p), bendX:numOrNull(p.bendX)||0, bendY:numOrNull(p.bendY)||0, id: p.id || uid('p'), entityId: p.entityId || '',
              min: String(p.min) === '1' ? 1 : 0,
              max: String(p.max) === 'N' ? 'N' : '1',
              role: p.role || ''
            };
          }),
          attributes: (r.attributes || []).map(normalizeAttr)
        };
      }),
      isas: (model.isas || []).map(function (i) {
        return {
          id: i.id || uid('isa'), type: 'isa', name: i.name || 'ISA',
          x: Number(i.x) || 0, y: Number(i.y) || 0,
          parentId: i.parentId || null,
          childIds: (i.childIds || []).slice(),
          totality: i.totality === 'p' ? 'p' : 't',
          exclusivity: i.exclusivity === 'o' ? 'o' : 'e'
        };
      })
    };
    return normalized;
  }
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
  function mount(root, ctx) {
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
    root.innerHTML = [
      '<div class="tool">',
      '  <div class="tool-bar">',
      '    <div class="tool-title"><b>designER</b><span class="tool-mode">' + (isFull ? 'FULL' : 'BASIC') + '</span></div>',
            '    <details class="dd-file-menu"><summary class="btn btn--sm dd-file-sum" aria-label="File"><span>File</span><i class="df-caret">▾</i></summary>',
      '      <div class="dd-file-pop">',
    '    <button class="btn btn--sm" data-act="new" title="新建空白模型">新建</button>',
          '    <button class="btn btn--sm" data-act="sample" title="载入示例：选课系统">示例</button>',
          '    <button class="btn btn--sm" data-act="save" title="保存到浏览器 (Ctrl+S)">保存</button>',
          '    <button class="btn btn--sm" data-act="open">打开</button>',
          '    <button class="btn btn--sm" data-act="export-json" title="导出为 .json 文件">导出 JSON</button>',
          '    <button class="btn btn--sm" data-act="export-svg" title="导出为 .svg 矢量图">导出 SVG</button>',
          '    <button class="btn btn--sm" data-act="export-png" title="导出为 .png 图片">导出 PNG</button>',
          '    <button class="btn btn--sm" data-act="import-json" title="从 .json 文件导入">导入</button>',
      '      </div>',
      '    </details>',
          '    <button class="btn btn--sm" data-act="live">P2P</button>',
      '    <span class="sep"></span>',
      '    <button class="btn btn--sm" data-act="undo" title="撤销 (Ctrl+Z)">↶</button>',
      '    <button class="btn btn--sm" data-act="redo" title="重做 (Ctrl+Y)">↷</button>',
      '    <span class="sep"></span>',
      '    <button class="btn btn--sm" data-act="add-entity">＋ 实体</button>',
      '    <button class="btn btn--sm" data-act="add-rel">＋ 关系</button>',
      '    <button class="btn btn--sm" data-act="add-attr-sel" title="给选中的实体 / 关系添加属性">＋ 属性</button>',
      '    <span class="sep"></span>',
      '    <button class="btn btn--sm" data-act="layout" title="重新排布所有元素">自动布局</button>',
      '  </div>',
      '  <div class="tool-body">',
      '    <aside class="tool-left">',
      '      <div class="panel-body">',
      '        <div class="panel-title">添加元素</div>',
      '        <button class="btn btn--sm btn--block er-add-btn" data-act="add-entity"><i class="er-ico">' + ER_ICONS.entity + '</i><span class="cn">实体</span><span class="en">Entity</span><span class="it">Entità</span></button>',
      '        <button class="btn btn--sm btn--block er-add-btn" data-act="add-rel"><i class="er-ico">' + ER_ICONS.rel + '</i><span class="cn">关系</span><span class="en">Relationship</span><span class="it">Associazione</span></button>',
      '        <button class="btn btn--sm btn--block er-add-btn" data-act="add-attr-sel" title="给选中的实体 / 关系添加属性"><i class="er-ico">' + ER_ICONS.attr + '</i><span class="cn">属性</span><span class="en">Attribute</span><span class="it">Attributo</span></button>',
      '        <div class="hint">属性以小球围绕实体；点击编辑，拖动移动。</div>',
      '      </div>',
      '      <div class="panel-body">',
      '        <div class="panel-title">模型结构 <span class="hint" id="erCount"></span></div>',
      '        <div class="outline-list" id="erOutline"></div>',
      '      </div>',
      '      <div class="panel-body">',
      '        <div class="panel-title">快捷键</div>',
      '        <div class="hint">Ctrl+Z / Ctrl+Y 撤销重做 · Delete 删除 · Esc 取消<br>双击改名 · 滚轮缩放 · 拖动平移</div>',
      '      </div>',
      '    </aside>',
      '    <div class="tool-canvas">',
      '      <div class="canvas" id="erCanvas">',
      '        <div class="world" id="erWorld">',
      '          <svg class="edges" id="erEdges"></svg>',
      '          <div class="overlay" id="erOverlay"></div>',
      '          <div class="nodes" id="erNodes"></div>',
      '          <div class="attr-layer" id="erAttrNodes"></div>',
      '        </div>',
      '        <div class="canvas-hint" id="erHint">',
      '          <b>空白模型</b><span>从「＋ 实体」开始，或载入示例</span>',
      '          <div style="margin-top:14px;pointer-events:auto"><button class="btn btn--sm btn--primary" data-act="sample">载入示例模型</button></div>',
      '        </div>',
      '        <div class="node-menu" id="erMenu" hidden></div>',
      '        <div class="node-menu edge-menu" id="erEdgeMenu" hidden></div>',
      '      </div>',
      '      <div class="canvas-tools">',
      '        <div class="zoom-chip">',
      '          <button data-act="zoom-out" title="缩小">−</button>',
      '          <span class="zval" id="erZoom">100%</span>',
      '          <button data-act="zoom-in" title="放大">＋</button>',
      '          <button data-act="zoom-fit" title="适应画布">⤢</button>',
      '        </div>',
      '      </div>',
      '      <div class="canvas-legend">',
      '        <span><i class="lg-ico">' + ER_ICONS.entity + '</i><span>实体</span></span><span><i class="lg-ico">' + ER_ICONS.rel + '</i><span>关系</span></span><span><i class="lg-ico">' + ER_ICONS.attr + '</i><span>属性</span></span><span><i class="lg-ico">' + ER_ICONS.pk + '</i><span>主键</span></span><span>(min,max) 参与基数</span>',
      '      </div>',
      '    </div>',
      '    <aside class="tool-right">',
      '      <div class="tabbar" id="erTabs">',
      '        <button class="tab active" data-tab="insp">属性</button>',
      '        <button class="tab" data-tab="checks">检查<span class="cnt" id="erCheckCnt">0</span></button>',
      '        <button class="tab" data-tab="schema">逻辑模式</button>',
      '      </div>',
      '      <div class="tab-panel" id="erTabInsp"></div>',
      '      <div class="tab-panel hidden" id="erTabChecks"></div>',
      '      <div class="tab-panel hidden" id="erTabSchema"></div>',
      '    </aside>',
      '  </div>',
      '</div>'
    ].join('\n');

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
    let menuCloseTimer = 0;
    let edgeCloseTimer = 0;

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
    board=window.boardTools({resetCache:()=>{attrLayoutCache={}},root,canvas:canvasEl,world:worldEl,state,all:allNodes,select,refresh,applyView,fitView,center:viewCenter,findAttr:findAttrModel,commit:commitChange,edges:drawEdges,live});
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
    function allNodes() {
      return state.model.entities.map(function (n) { return { ntype: 'entity', node: n }; })
        .concat(state.model.relationships.map(function (n) { return { ntype: 'relationship', node: n }; }))
        .concat(state.model.isas.map(function (n) { return { ntype: 'isa', node: n }; }));
    }
    function normalizeSelection() {
      if (state.selected) {
        const n = getNode(state.selected.ntype, state.selected.id);
        if (!n) { state.selected = null; state.selectedAttr = null; }
        else if (state.selectedAttr) {
          const list = state.selected.ntype === 'relationship' ? n.attributes : (state.selected.ntype === 'entity' ? n.attributes : []);
          if (!list.some(function (a) { return a.id === state.selectedAttr || (a.children || []).some(c => c.id === state.selectedAttr); })) state.selectedAttr = null;
        }
      }
      if (state.linkFrom && !getNode(state.linkFrom.ntype, state.linkFrom.id)) state.linkFrom = null;
    }

    /* ---------- 视图 ---------- */
    const panels = window.nkPanels?.(root,window.WS.t);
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
        const w = el ? el.offsetWidth : 180;
        const h = el ? el.offsetHeight : 100;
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
        maxX = Math.max(maxX, x + el.offsetWidth + 30);
        maxY = Math.max(maxY, y + el.offsetHeight + 26);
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
      const w = el ? el.offsetWidth : 200;
      const h = el ? el.offsetHeight : 100;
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
    function compoundKeyHTML() {
      return '';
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

    function entityKeyHTML() {
      return '';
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
    function showCpkPop(chip) {
      let names = [];
      try { names = JSON.parse(chip.getAttribute('data-keys') || '[]'); } catch (err) { names = []; }
      if (!names.length) return;
      hideCpkPop(false);
      const isComposite = chip.classList.contains('er-cpk') || chip.getAttribute('data-composite') === '1';
      const txt = cpkTexts(isComposite, names.length);
      const pop = document.createElement('div');
      pop.className = 'cpk-pop';
      pop.id = 'cpkPop';
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', txt.title);
      pop.innerHTML = '<div class="cpk-pop-head"><span class="cpk-pop-title">' + esc(txt.title) + '</span>' +
        '<span class="cpk-pop-count">' + esc(txt.count) + '</span></div>' +
        '<ul class="cpk-pop-list">' + names.map(function (n, i) {
          return '<li><span class="cpk-pop-idx">' + (i + 1) + '</span><span class="cpk-pop-name">' + esc(n) + '</span></li>';
        }).join('') + '</ul>';
      pop._popAnchor = chip;
      document.body.appendChild(pop);
      const r = chip.getBoundingClientRect();
      const pr = pop.getBoundingClientRect();
      let left = r.left + r.width / 2 - pr.width / 2;
      left = Math.min(Math.max(10, left), window.innerWidth - pr.width - 10);
      let top = r.bottom + 8;
      if (top + pr.height > window.innerHeight - 10) top = Math.max(10, r.top - pr.height - 8);
      pop.style.left = Math.round(left) + 'px';
      pop.style.top = Math.round(top) + 'px';
      cpkPop = { chip: chip, pop: pop };
      if (ui.popFrom) ui.popFrom(pop, chip, 'open', null, CPK_POP);
    }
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
    function fkInspHTML(ent) {
      const list = fkEntries(ent);
      const cands = fkCandidates(ent);
      let body = '';
      if (list.length) {
        body += '<div class="fk-list">' + list.map(function (e) {
          const isPk = fkIsIdentifying(ent, e.fk);
          return '<div class="fk-row">' +
            '<span class="fk-name" title="外键 ' + esc(fkLabel(e)) + '">' + esc(e.ref.name) + ' → ' + esc(fkLabel(e)) + '</span>' +
            '<button type="button" class="fk-pk-toggle' + (isPk ? ' on' : '') + '" title="切换是否参与实体主键 / 复合标识 (PK)" aria-pressed="' + (isPk ? 'true' : 'false') + '" data-act="toggle-fk-pk" data-entity-id="' + ent.id + '" data-fk-id="' + e.fk.id + '">PK</button>' +
            '<button class="icon-x" title="删除外键" data-act="del-fk" data-entity-id="' + ent.id + '" data-fk-id="' + e.fk.id + '">✕</button>' +
            '</div>';
        }).join('') + '</div>';
      } else {
/* standard:start */        body += '<div class="hint">还没有外键。添加后可标记为外部标识（PK），在画布中显示外键标识符号。</div>';/* standard:end */
      }
      if (cands.length) {
        body += '<div class="fk-add">' +
          '<select data-act="fk-pick" data-entity-id="' + ent.id + '">' +
          cands.map(function (c) {
            return '<option value="' + esc(c.entity.id + '|' + c.attr.id + '|' + c.relId) + '">' +
              esc(c.entity.name + '.' + c.attr.name + '（经 ' + c.relName + '）') + '</option>';
          }).join('') +
          '</select>' +
          '<button class="btn btn--sm" data-act="add-fk" data-entity-id="' + ent.id + '">＋ 添加外键</button>' +
          '</div>';
      } else {
/* standard:start */        body += '<div class="hint">先让该实体参与关系，另一端实体的主键才能作为外键。</div>';/* standard:end */
      }
      if(!body)return '';
      return '<div class="insp-section"><div class="insp-title">外键 Foreign key <span class="hint">' + list.length + '</span></div>' +
        body + '</div>';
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
    function entityNodeHTML(ent) {
      return '<div class="er-node er-entity' + (ent.weak ? ' weak' : '') + '" data-node="' + ent.id + '" data-ntype="entity" style="transform:translate(' + Math.round(ent.x) + 'px,' + Math.round(ent.y) + 'px)">' +
        '<div class="er-entity-head">' +
        '<span class="er-entity-name" data-edit-name title="' + esc(ent.name) + '">' + esc(clipLabel(ent.name, 14)) + '</span></div>' +
        entityKeyHTML(ent) +
        '</div>';
    }

    function relWidth(name) {
      var w = 24;
      Array.from(String(name || '')).forEach(function (ch) { w += /[\u4e00-\u9fff]/.test(ch) ? 13 : 7.6; });
      return Math.max(160, Math.min(340, Math.round(w + 44)));
    }
    function relNodeHTML(rel) {
      var shown = clipLabel(rel.name, 14);
      var rw = relWidth(shown);
      return '<div class="er-node er-rel" data-node="' + rel.id + '" data-ntype="relationship" style="width:' + rw + 'px;transform:translate(' + Math.round(rel.x) + 'px,' + Math.round(rel.y) + 'px)">' +
        '<svg class="er-diamond" width="' + rw + '" height="92" viewBox="0 0 160 92" preserveAspectRatio="none" aria-hidden="true">' +
        '<polygon points="80,6 154,46 80,86 6,46"></polygon></svg>' +
        '<div class="er-rel-title" data-edit-name title="' + esc(rel.name) + '">' + esc(shown) + '</div>' +
        compoundKeyHTML(rel) +
        '</div>';
    }

    // Reconcile by model ID. Geometry and collaborator overlays are applied
    // separately, so a change to one label need not recreate its neighbours.
    const markup = new WeakMap();
    function patchLayer(layer, parts, attr) {
      if(!layer.firstChild){
        layer.innerHTML=parts.map(part=>part[1]).join('');
        Array.from(layer.children).forEach((el,i)=>markup.set(el,parts[i]?.[1]));
        return;
      }
      const byId=new Map(Array.from(layer.children, el=>[el.dataset[attr],el]));
      let cursor=layer.firstElementChild;
      for(const [id,html] of parts){
        let el=byId.get(id);
        byId.delete(id);
        if(!el || markup.get(el)!==html){
          const template=document.createElement('template');
          template.innerHTML=html;
          const next=template.content.firstElementChild;
          markup.set(next,html);
          if(el===cursor)cursor=next;
          if(el)el.replaceWith(next);
          el=next;
        }
        if(el!==cursor)layer.insertBefore(el,cursor);
        cursor=el.nextElementSibling;
      }
      while(cursor){
        const next=cursor.nextElementSibling;
        cursor.remove();
        cursor=next;
      }
    }
    function renderNodes() {
      if(window.nkNodes) nkNodes.er(nodesEl,state.model,clipLabel,relWidth);
      else {
        const parts=state.model.entities.map(e=>[e.id,entityNodeHTML(e)]);
        for(const r of state.model.relationships)parts.push([r.id,relNodeHTML(r)]);
        patchLayer(nodesEl,parts,'node');
      }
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
    function attrNodeHTML(a, ownerKind, ownerId, rootKind, rootId, ownerEnt) {
      const isWeak = ownerEnt && ownerEnt.weak;
      const extCount = (rootKind === 'entity' && ownerEnt) ? externalIdRelIds(ownerEnt).length : 0;
      const keyCount = ownerKeyStats(rootKind, rootId).total + extCount;
      const cls = ['er-attr-node'];
      if (a.multi) cls.push('is-multi');
      if (a.key) {
        if (keyCount > 1) cls.push('is-key-white');
        else cls.push(isWeak ? 'is-partial' : 'is-key');
      }
      if (a.children && a.children.length) cls.push('is-composite');
      if(window.nkNodes){
        // Keep only immutable display values. History and P2P can replace model
        // objects without changing the attribute layer or its membership.
        const prev=attrViews[attrCursor], classes=cls.join(' ');
        const index=attrCursor++;
        if(prev && prev.id===a.id && prev.name===a.name && prev.classes===classes &&
          prev.ownerKind===ownerKind && prev.ownerId===ownerId && prev.rootKind===rootKind &&
          prev.rootId===rootId && prev.min===a.min && prev.nocard===a.nocard)return prev.vnode;
        const vnode=nkNodes.attribute(a,cls,ownerKind,ownerId,rootKind,rootId);
        attrViews[index]={id:a.id,name:a.name,classes,ownerKind,ownerId,rootKind,rootId,min:a.min,nocard:a.nocard,vnode};
        attrChanged=true;
        return vnode;
      }
      return '<div class="' + cls.join(' ') + '" data-attr-node data-attr-id="' + a.id + '"' +
        ' data-owner-kind="' + ownerKind + '" data-owner-id="' + ownerId + '"' +
        ' data-nid="' + rootId + '" data-nk="' + rootKind + '" data-dir="up">' +
        '<span class="er-attr-name">' + esc(a.name) + '</span>' +
        (a.nocard ? '' : '<span class="er-attr-card">(' + (a.multi ? String(a.min || 0) + ',N' : '0,1') + ')</span>') +
        '</div>';
    }
    let attrGroups = [], attrCursor=0, attrChanged=false;
    const attrViews=[],attrElements=new Map();
    function renderAttrNodes() {
      attrCursor=0;
      attrChanged=false;
      const parts = [];
      state.model.entities.forEach(function (ent) {
        ent.attributes.forEach(function (a) {
          parts.push([a.id,attrNodeHTML(a, 'entity', ent.id, 'entity', ent.id, ent)]);
          (a.children || []).forEach(function (c) {
            parts.push([c.id,attrNodeHTML(c, 'attr', a.id, 'entity', ent.id, ent)]);
          });
        });
      });
      state.model.relationships.forEach(function (rel) {
        rel.attributes.forEach(function (a) {
          parts.push([a.id,attrNodeHTML(a, 'rel', rel.id, 'relationship', rel.id, null)]);
          (a.children || []).forEach(function (c) {
            parts.push([c.id,attrNodeHTML(c, 'attr', a.id, 'relationship', rel.id, null)]);
          });
        });
      });
      if(window.nkNodes){
        if(!attrChanged && attrViews.length===attrCursor)return;
        attrViews.length=attrCursor;
        nkNodes.layer(attrNodesEl,parts.map(p=>p[1]));
      }
      else patchLayer(attrNodesEl,parts,'attrId');
      // Membership changes only when the node layer is reconciled.
      const groups = new Map();
      attrElements.clear();
      for (const el of attrNodesEl.children) {
        attrElements.set(el.dataset.attrId,el);
        const key = el.dataset.ownerKind + ':' + el.dataset.ownerId;
        if (!groups.has(key)) groups.set(key,[]);
        groups.get(key).push(el);
      }
      for (const key of Object.keys(attrLayoutCache)) if (!groups.has(key)) delete attrLayoutCache[key];
      attrGroups = [...groups].sort(([a],[b]) => Number(a.startsWith('attr:')) - Number(b.startsWith('attr:')))
        .map(([key,els])=>[key,els,els.map(el=>el.dataset.attrId)]);
    }

    /* 找到属性（含子属性）的模型对象 */
    function findAttrModel(id) {
      let found = null;
      function scan(list) {
        (list || []).forEach(function (a) {
          if (found) return;
          if (a.id === id) { found = a; return; }
          scan(a.children);
        });
      }
      state.model.entities.forEach(function (e) { if (!found) scan(e.attributes); });
      state.model.relationships.forEach(function (r) { if (!found) scan(r.attributes); });
      return found;
    }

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
      return { x: num(m, 1) + el.offsetWidth / 2, y: num(m, 2) + el.offsetHeight / 2 };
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
    function angDiff(a, b) {
      let d = Math.abs(a - b) % (Math.PI * 2);
      return d > Math.PI ? Math.PI * 2 - d : d;
    }
    function pickOpenSectorAngles(n, blocked) {
      if (!n) return [];
      const SAMPLES = 48;
      const cands = [];
      for (let s = 0; s < SAMPLES; s += 1) {
        const ang = -Math.PI / 2 + (s * Math.PI * 2) / SAMPLES;
        let minBlock = Math.PI;
        for (let b = 0; b < blocked.length; b += 1) {
          minBlock = Math.min(minBlock, angDiff(ang, blocked[b]));
        }
        // Mild bias for cardinal top/bottom/side positions over corners
        const cardBias = 0.08 * (Math.cos(ang * 2) * Math.cos(ang * 2) - 0.5);
        cands.push({ ang, blockScore:minBlock, bias:cardBias, distance:Math.PI });
      }
      const chosen = [];
      for (let i = 0; i < n; i += 1) {
        let best = null, bestScore = -1e9;
        for (let j = 0; j < cands.length; j += 1) {
          const c = cands[j];
          if (i) c.distance = Math.min(c.distance,angDiff(c.ang,chosen[i-1]));
          const minSelf=c.distance;
          const blockPenalty = c.blockScore < 0.44 ? -500 * (0.44 - c.blockScore) : Math.min(c.blockScore, 1.05) * 4;
          const arcDist = chosen.length ? minSelf * 10 : 0;
          const score = blockPenalty + arcDist + c.bias;
          if (score > bestScore) { bestScore = score; best = c.ang; }
        }
        chosen.push(best != null ? best : (-Math.PI / 2 + (i * Math.PI * 2) / n));
      }
      // Preserve the greedy order so adding a sibling never changes earlier angles.
      return chosen;
    }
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
                         labelWidth:list[i].firstElementChild.offsetWidth});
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
          const labelWidth=retained?.labelWidth??el.firstElementChild.offsetWidth;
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
        const nextDir=rec.model.labelDir||dir;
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
    function computeGeo() {
      const geo = {};
      allNodes().forEach(function (it) {
        const el = elFor(it.node.id);
        let w = el ? el.offsetWidth : 0;
        let h = el ? el.offsetHeight : 0;
        if (!w || !h) {
          if (it.ntype === 'entity') { w = 200; h = 120; }
          else if (it.ntype === 'relationship') { w = 160; h = 92; }
          else { w = 0; h = 0; }
        }
        geo[it.node.id] = { x: it.node.x + w / 2, y: it.node.y + h / 2, w: w, h: h, ntype: it.ntype };
      });
      return geo;
    }
    function edgePoint(from, to, shape) {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      let t;
      if (shape.ntype === 'entity') {
        const hw = (shape.w || 160) / 2 + 1;
        const hh = (shape.h || 64) / 2 + 1;
        const cr = Math.min(14, hw * 0.45, hh * 0.45);
        const ax = Math.abs(ux), ay = Math.abs(uy);
        let tb = Math.min(ax > 1e-6 ? hw / ax : Infinity, ay > 1e-6 ? hh / ay : Infinity);
        const px = ax * tb, py = ay * tb;
        const ix = hw - cr, iy = hh - cr;
        if (cr > 1 && px > ix && py > iy) {
          const dot = ax * ix + ay * iy;
          const disc = dot * dot - (ix * ix + iy * iy - cr * cr);
          if (disc >= 0) tb = dot + Math.sqrt(disc);
        }
        t = tb;
      } else if (shape.ntype === 'relationship') {
        t = 1 / (Math.abs(ux) / ((shape.w || 160) * 74 / 160) + Math.abs(uy) / ((shape.h || 92) * 40 / 92));
      } else if (shape.ntype === 'attr') {
        const hw = (shape.w || 18) / 2, hh = (shape.h || 18) / 2;
        t = 1 / (Math.hypot(ux / hw, uy / hh) || 1);
      } else {
        t = 30;
      }
      t = Math.min(t, len);
      return { x: from.x + ux * t, y: from.y + uy * t, ux: ux, uy: uy };
    }
    function svgLine(x1, y1, x2, y2, cls) {
      const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      l.setAttribute('x1', x1); l.setAttribute('y1', y1);
      l.setAttribute('x2', x2); l.setAttribute('y2', y2);
      l.setAttribute('class', 'e-line ' + (cls || ''));
      return l;
    }
    function addCardLabel(layer, x, y, text, total, relId, pid, role) {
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
    function paintEdges(preGeo) {
      const geo = preGeo || computeGeo();
      const pos = layoutAttrs(geo);
      board?.paint();
      const batch = document.createDocumentFragment();
      const labels=document.createDocumentFragment();
      const attrStems = {};
      const relStems = {};
      // Stems form a contiguous prefix. Reconcile curves from its end.
      let stemCount=0, changed=false;
      let cursor = edgesEl.firstChild;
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
        const ln = line || svgLine(p1.x, p1.y, p2.x, p2.y, cls);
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
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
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
        const path=document.createElementNS('http://www.w3.org/2000/svg','path');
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
          const hit = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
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
          const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          dot.setAttribute('cx', pt.x.toFixed(1));
          dot.setAttribute('cy', pt.y.toFixed(1));
          dot.setAttribute('r', 2.6);
          dot.setAttribute('class', 'e-keycross');
          batch.appendChild(dot);
        };
        const addMainDot = function (pt, isComposite) {
          const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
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
          const bar = document.createElementNS('http://www.w3.org/2000/svg', 'path');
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
        const arc = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        arc.setAttribute('d', dParts.join(' '));
        arc.setAttribute('class', 'e-line keychain');
        arc.setAttribute('fill', 'none');
        batch.appendChild(arc);
        seq.forEach(function (item) { addCross(item.p); });
        addMainDot(dotPt, true);
      }
      state.model.entities.forEach(function (ent) { drawKeyChains(ent, 'entity', ent.id); });
      state.model.relationships.forEach(function (rel) { drawKeyChains(rel, 'relationship', rel.id); });
      state.model.isas.forEach(function (isa) {
        if (!isa.parentId) return;
        const par = geo[isa.parentId];
        if (!par) return;
        const kids = isa.childIds.map(function (cid) { return geo[cid]; }).filter(Boolean);
        let vx = 0, vy = 0;
        kids.forEach(function (k) { vx += k.x - par.x; vy += k.y - par.y; });
        if (!kids.length) { vx = 0; vy = 1; }
        const vertical = Math.abs(vy) >= Math.abs(vx);
        const sign = (vertical ? vy : vx) >= 0 ? 1 : -1;
        const ux = vertical ? 0 : sign, uy = vertical ? sign : 0;
        const px = -uy, py = ux;
        const ax = par.x + (vertical ? 0 : sign * (par.w / 2 + 1));
        const ay = par.y + (vertical ? sign * (par.h / 2 + 1) : 0);
        const TW = 8.5, TD = 15;
        const tri = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        tri.setAttribute('points', [
          ax + ',' + ay,
          (ax + ux * TD + px * TW) + ',' + (ay + uy * TD + py * TW),
          (ax + ux * TD - px * TW) + ',' + (ay + uy * TD - py * TW)
        ].join(' '));
        tri.setAttribute('class', 'e-isa-tri');
        batch.appendChild(tri);
        const projs = kids.map(function (k) {
          const halfAlong = vertical ? (k.h || 64) / 2 : (k.w || 160) / 2;
          const along = (k.x - ax) * ux + (k.y - ay) * uy;
          return {
            k: k,
            along: along,
            nearAlong: along - halfAlong,
            off: (k.x - ax) * px + (k.y - ay) * py
          };
        });
        const fwd = projs.filter(function (o) { return o.nearAlong > TD + 14; });
        let busDist = TD + 28;
        if (fwd.length) {
          const minNear = Math.min.apply(null, fwd.map(function (o) { return o.nearAlong; }));
          busDist = util.clamp(Math.round((TD + minNear) * 0.48), TD + 18, 128);
        }
        const bx = ax + ux * busDist, by = ay + uy * busDist;
        batch.appendChild(svgLine(ax + ux * TD, ay + uy * TD, bx, by, 'isa'));
        if (projs.length) {
          const forwardDrops = [];
          const sideDrops = [];
          projs.forEach(function (o) {
            const k = o.k;
            const hw = (k.w || 160) / 2, hh = (k.h || 64) / 2;
            if (o.nearAlong >= busDist) {
              const tx = vertical ? k.x : (sign > 0 ? k.x - hw : k.x + hw);
              const ty = vertical ? (sign > 0 ? k.y - hh : k.y + hh) : k.y;
              forwardDrops.push({ t: o.off, x: tx, y: ty });
            } else {
              const sideSign = o.off >= 0 ? -1 : 1;
              const tx = vertical ? (k.x + sideSign * hw) : k.x;
              const ty = vertical ? k.y : (k.y + sideSign * hh);
              sideDrops.push({ tx: tx, ty: ty, sideSign: sideSign });
            }
          });
          forwardDrops.forEach(function (d) {
            const jx = bx + px * d.t, jy = by + py * d.t;
            const dLen = Math.hypot(d.x - jx, d.y - jy);
            d.r = (Math.abs(d.t) > 6 && dLen > 14) ? Math.min(8, Math.abs(d.t) * 0.45, dLen * 0.45) : 0;
          });
          const allBusT = [0].concat(forwardDrops.map(function (d) { return d.t; }));
          const tMin = Math.min.apply(null, allBusT), tMax = Math.max.apply(null, allBusT);
          const minDrop = forwardDrops.find(function (d) { return d.t === tMin; });
          const maxDrop = forwardDrops.find(function (d) { return d.t === tMax; });
          const trimMin = (minDrop && tMin < 0) ? minDrop.r : 0;
          const trimMax = (maxDrop && tMax > 0) ? maxDrop.r : 0;
          if ((tMax - trimMax) - (tMin + trimMin) > 0.5) {
            batch.appendChild(svgLine(bx + px * (tMin + trimMin), by + py * (tMin + trimMin), bx + px * (tMax - trimMax), by + py * (tMax - trimMax), 'isa'));
          }
          forwardDrops.forEach(function (d) {
            const jx = bx + px * d.t, jy = by + py * d.t;
            if (d.r > 0) {
              const sDir = d.t > 0 ? -1 : 1;
              const pStart = { x: jx + px * sDir * d.r, y: jy + py * sDir * d.r };
              const pEnd = { x: jx + ux * d.r, y: jy + uy * d.r };
              const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
              path.setAttribute('d', 'M' + pStart.x.toFixed(1) + ',' + pStart.y.toFixed(1) +
                ' Q' + jx.toFixed(1) + ',' + jy.toFixed(1) + ' ' + pEnd.x.toFixed(1) + ',' + pEnd.y.toFixed(1) +
                ' L' + d.x.toFixed(1) + ',' + d.y.toFixed(1));
              path.setAttribute('class', 'e-line isa');
              path.setAttribute('fill', 'none');
              batch.appendChild(path);
            } else {
              batch.appendChild(svgLine(jx, jy, d.x, d.y, 'isa'));
            }
          });
          sideDrops.forEach(function (d) {
            const c1x = vertical ? (d.tx + d.sideSign * 16) : bx;
            const c1y = vertical ? by : (d.ty + d.sideSign * 16);
            const c2x = vertical ? c1x : d.tx;
            const c2y = vertical ? d.ty : c1y;
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', 'M' + bx.toFixed(1) + ',' + by.toFixed(1) +
              ' L' + c1x.toFixed(1) + ',' + c1y.toFixed(1) +
              ' L' + c2x.toFixed(1) + ',' + c2y.toFixed(1) +
              ' L' + d.tx.toFixed(1) + ',' + d.ty.toFixed(1));
            path.setAttribute('class', 'e-line isa');
            path.setAttribute('fill', 'none');
            batch.appendChild(path);
          });
        }
        // Constraint label (t,e): anchored cleanly beside the trunk midpoint.
        const selected = state.selected && state.selected.ntype === 'isa' && state.selected.id === isa.id;
        const lab = document.createElement('button');
        lab.type = 'button';
        lab.className = 'isa-label' + (selected ? ' selected' : '');
        lab.setAttribute('data-node', isa.id);
        lab.setAttribute('data-ntype', 'isa');
        lab.setAttribute('aria-label', '选择泛化约束 ' + isaConstraint(isa));
        lab.textContent = '(' + isaConstraint(isa) + ')';
        const trunkMid = TD + Math.max(12, Math.min(20, (busDist - TD) / 2));
        lab.style.left = Math.round(ax + ux * trunkMid + px * 24) + 'px';
        lab.style.top = Math.round(ay + uy * trunkMid + py * 24) + 'px';
        labels.appendChild(lab);
      });
      patchDrawing(edgesEl,batch,cursor);
      patchDrawing(overlayEl,labels);
      if(changed||lastStemCount!==stemCount)raster?.update(attrStems);
      lastStemCount=stemCount;
    }
    function isaConstraint(isa) {
      return (isa.totality || 't') + ',' + (isa.exclusivity || 'e');
    }

    /* ---------- 渲染：左侧结构树 ---------- */
    function renderOutline() {
      if(panels){
        panels.outline(state.model,state.selected);
        const cnt=$('#erCount');
        if(cnt)cnt.textContent=state.model.entities.length+WS.t(' entities',' entità',' 个实体')+' · '+state.model.relationships.length+WS.t(' relationships',' relazioni',' 个关系');
        return;
      }
      const box = $('#erOutline');
      const items = [], ids=[];
      state.model.entities.forEach(function (ent) {
        ids.push(ent.id);
        const sel = state.selected && state.selected.ntype === 'entity' && state.selected.id === ent.id;
        items.push('<button class="outline-item' + (sel ? ' active' : '') + '" data-act="locate" data-ntype="entity" data-id="' + ent.id + '">' +
          '<span class="oi-name">' + esc(ent.name) + '</span><span class="oi-meta">' + ent.attributes.length + '</span></button>');
      });
      state.model.relationships.forEach(function (rel) {
        ids.push(rel.id);
        const sel = state.selected && state.selected.ntype === 'relationship' && state.selected.id === rel.id;
        items.push('<button class="outline-item' + (sel ? ' active' : '') + '" data-act="locate" data-ntype="relationship" data-id="' + rel.id + '">' +
          '<span class="oi-name">◇ ' + esc(rel.name) + '</span><span class="oi-meta">' + rel.participants.length + '端</span></button>');
      });
      state.model.isas.forEach(function (isa) {
        ids.push(isa.id);
        const sel = state.selected && state.selected.ntype === 'isa' && state.selected.id === isa.id;
        items.push('<button class="outline-item' + (sel ? ' active' : '') + '" data-act="locate" data-ntype="isa" data-id="' + isa.id + '">' +
          '<span class="oi-name">△ ' + esc(isa.name) + '</span><span class="oi-meta">' + isa.childIds.length + ' 子</span></button>');
      });
      if(items.length)patchLayer(box,items.map((html,i)=>[ids[i],html]),'id');
      else box.innerHTML = '<div class="hint" style="padding:6px 8px">还没有元素，点击上方按钮添加。</div>';
      const cnt = $('#erCount');
      if (cnt) cnt.textContent = state.model.entities.length + ' 个实体 · ' + state.model.relationships.length + ' 个关系';
    }

    /* ---------- 渲染：属性面板 ---------- */
    function b(spec) { return "data-bind='" + JSON.stringify(spec) + "'"; }

    function attrTagList(a, isWeakOwner) {
      const tags = [];
      if (a.key) tags.push(isWeakOwner ? '部分键' : 'PK');
      if (a.multi) tags.push('多值');
      if (a.children && a.children.length) tags.push('复合');
      return tags.map(function (t) { return '<span class="tag">' + t + '</span>'; }).join('');
    }
    function attrListHTML(attrs, ownerKind, ownerId, isWeakOwner, rootKind, rootId) {
      if (!attrs.length) return '<div class="hint">还没有属性，用上方「＋ 属性」添加。</div>';
      return '<div class="attr-editor">' + attrs.map(function (a) {
        const sel = state.selectedAttr === a.id ? ' sel' : '';
        return '<div class="attr-row' + sel + '" data-act="sel-attr" data-nk="' + rootKind + '" data-nid="' + rootId + '"' +
          ' data-owner="' + ownerKind + '" data-owner-id="' + ownerId + '" data-attr-id="' + a.id + '">' +
          '<span class="an">' + esc(a.name) + '</span><span class="tags">' + attrTagList(a, isWeakOwner) + '</span></div>';
      }).join('') + '</div>';
    }
    function attrDetailHTML(ownerKind, ownerId, attrId, isWeakOwner, rootKind, rootId) {
      const owner = ownerKind === 'entity' ? getEntity(ownerId) : getRel(ownerId);
      if (!owner) return '';
      let a = owner.attributes.find(function (x) { return x.id === attrId; });
      let child = null;
      if (!a) {
        owner.attributes.forEach(function (x) {
          (x.children || []).forEach(function (c) { if (c.id === attrId) { a = x; child = c; } });
        });
      }
      if (!a) return '';
      const back = '<div class="insp-actions" style="margin-bottom:10px"><button class="btn btn--sm" data-act="attr-close">← 返回属性列表</button></div>';
      const typeOptions = function (cur) {
        const val = cur || 'AUTO';
        return TYPES.map(function (tp) {
          const lbl = tp === 'AUTO' ? 'AUTO（自动推断）' : tp;
          return '<option value="' + esc(tp) + '"' + (tp === val ? ' selected' : '') + '>' + esc(lbl) + '</option>';
        }).join('');
      };
      function cardinalityField(a) {
        const cardVal = a.nocard ? 'none' : (a.multi ? (a.min === 1 ? 'multi1' : 'multi0') : 'opt');
        return '<label class="field"><span>基数 Cardinality</span><select data-act="attr-card" data-owner="' + ownerKind + '" data-owner-id="' + ownerId + '" data-attr-id="' + a.id + '">' +
        '<option value="none"' + (cardVal === 'none' ? ' selected' : '') + '>普通必填 (1,1)</option>' +
        '<option value="opt"' + (cardVal === 'opt' ? ' selected' : '') + '>可选单值 (0,1)</option>' +
        '<option value="multi0"' + (cardVal === 'multi0' ? ' selected' : '') + '>多值可选 (0,N)</option>' +
        '<option value="multi1"' + (cardVal === 'multi1' ? ' selected' : '') + '>多值必填 (1,N)</option>' +
        '</select></label>';
      }
      if (child) {
        const otherKey = owner.attributes.some(function (x) { return x.key && x.id !== a.id; });
        return '<div class="insp-section">' +
          '<div class="insp-title">子属性 <span class="badge">' + (child.key ? '复合主键成员' : '普通') + '</span></div>' +
          back +
          '<label class="field"><span>名称</span><input type="text" ' + b({ t: 'child', owner: ownerKind, ownerId: ownerId, attrId: a.id, childId: child.id, f: 'name' }) + ' value="' + esc(child.name) + '"></label>' +
          '<label class="field"><span>类型</span><select ' + b({ t: 'child', owner: ownerKind, ownerId: ownerId, attrId: a.id, childId: child.id, f: 'type' }) + '>' + typeOptions(child.type) + '</select></label>' +
          cardinalityField(child) +
          '<div class="hint">属于属性「' + esc(a.name) + '」 · 实体 ' + esc(owner.name) + '</div>' +
          '<label class="check"><input type="checkbox" ' + b({ t: 'child', owner: ownerKind, ownerId: ownerId, attrId: a.id, childId: child.id, f: 'key' }) + (child.key ? ' checked' : '') /* standard:start */ + (otherKey ? '' : ' disabled') /* standard:end */ + '> 作为复合主键的一部分</label>' +
/* standard:start */          '<div class="hint">' + (otherKey ? '和其它主键属性一起组成复合键。' : '先在实体里设置一个主键属性，子属性才能加入复合键。') + '</div>' +/* standard:end */
          '<div class="insp-actions"><button class="btn btn--sm btn--danger" data-act="del-child" data-owner="' + ownerKind + '" data-owner-id="' + ownerId + '" data-attr-id="' + a.id + '" data-child-id="' + child.id + '">删除子属性</button></div>' +
          '</div>';
      }
      const comp = !!(a.children && a.children.length);
      const ownerLabel = ownerKind === 'entity' ? '实体 ' + owner.name : '关系 ' + owner.name;
      let rows = '';
      if (comp) {
        const otherKey = owner.attributes.some(function (x) { return x.key && x.id !== a.id; });
        rows = '<div class="insp-title" style="margin-top:14px">子属性</div><div class="attr-children">' + a.children.map(function (c) {
          return '<div class="attr-child-row">' +
            '<input type="text" ' + b({ t: 'child', owner: ownerKind, ownerId: ownerId, attrId: a.id, childId: c.id, f: 'name' }) + ' value="' + esc(c.name) + '" placeholder="子属性">' +
            '<label class="check check--mini" title="' + 'PK' + '"><input type="checkbox" ' + b({ t: 'child', owner: ownerKind, ownerId: ownerId, attrId: a.id, childId: c.id, f: 'key' }) + (c.key ? ' checked' : '') /* standard:start */ + (otherKey ? '' : ' disabled') /* standard:end */ + '> PK</label>' +
            '<button class="icon-x" title="编辑子属性" data-act="sel-child" data-nk="' + rootKind + '" data-nid="' + rootId + '" data-attr-id="' + a.id + '" data-child-id="' + c.id + '">›</button>' +
            '<button class="icon-x" title="删除子属性" data-act="del-child" data-owner="' + ownerKind + '" data-owner-id="' + ownerId + '" data-attr-id="' + a.id + '" data-child-id="' + c.id + '">✕</button>' +
            '</div>';
        }).join('') + '</div>';
      }
      return '<div class="insp-section">' +
        '<div class="insp-title">属性 <span class="badge">' + esc(a.name) + '</span></div>' +
        back +
        '<label class="field"><span>名称</span><input type="text" ' + b({ t: 'attr', owner: ownerKind, ownerId: ownerId, attrId: a.id, f: 'name' }) + ' value="' + esc(a.name) + '"></label>' +
        (comp ? '' : '<label class="field"><span>类型</span><select ' + b({ t: 'attr', owner: ownerKind, ownerId: ownerId, attrId: a.id, f: 'type' }) + '>' + typeOptions(a.type) + '</select></label>') +
        '<div class="hint" style="margin-bottom:8px">属于 ' + esc(ownerLabel) + '</div>' +
        cardinalityField(a) +
        (comp
          ? '' /* standard:start */ + '<div class="hint">有子属性的属性不能作主键；主键可由子属性组成。</div>' /* standard:end */
          : '<label class="check"><input type="checkbox" ' + b({ t: 'attr', owner: ownerKind, ownerId: ownerId, attrId: a.id, f: 'key' }) + (a.key ? ' checked' : '') + '> ' + (isWeakOwner ? '部分键（弱实体标识）' : '主键 / 标识属性') + '</label>') +
/* standard:start */        '<div class="hint">单主键为黑球；多主键为白球并连成复合键。</div>' +/* standard:end */
        rows +
        '<div class="insp-actions" style="margin-top:10px">' +
        '<button class="btn btn--sm" data-act="add-child" data-owner="' + ownerKind + '" data-owner-id="' + ownerId + '" data-attr-id="' + a.id + '">＋ 添加子属性</button>' +
        '<button class="btn btn--sm btn--danger" data-act="del-attr" data-owner="' + ownerKind + '" data-owner-id="' + ownerId + '" data-attr-id="' + a.id + '">删除属性</button>' +
        '</div></div>';
    }

    function inspEmpty() {
      return '<div class="insp">' +
        '<div class="insp-empty">未选中元素。点击画布元素查看属性。</div>' +
        '<div class="insp-section"><div class="insp-title">当前模型</div>' +
        '<div class="kv-list">' +
        '<div class="kv"><span class="k">模型名</span><span class="v">' + esc(state.model.name) + '</span></div>' +
        '<div class="kv"><span class="k">实体</span><span class="v">' + state.model.entities.length + '</span></div>' +
        '<div class="kv"><span class="k">关系</span><span class="v">' + state.model.relationships.length + '</span></div>' +
        '<div class="kv"><span class="k">ISA</span><span class="v">' + state.model.isas.length + '</span></div>' +
        (isFull ? '<div class="kv"><span class="k">检查</span><span class="v">' + (ERSCHEMA.checks(state.model).length) + '</span></div>' : '') +
        '</div></div>' +
        '<div class="insp-section"><div class="insp-title">提示</div>' +
        '<div class="hint">属性以小球围绕实体；「链接实体」可建 ISA 或加参与端。</div></div>' +
        '</div>';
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

    function renderInspector() {
      const box = $('#erTabInsp');
      state.inspScroll = box.scrollTop;
      const sel = state.selected;
      if (!sel && panels) {
        panels.overview(box,state.model,isFull?ERSCHEMA.checks(state.model).length:null);
        box.scrollTop=0;return;
      }
      panels?.clearOverview(box);
      if (!sel) { box.innerHTML = inspEmpty(); box.scrollTop = 0; return; }
      let html = '<div class="insp">';
      if (sel.ntype === 'entity') {
        const ent = getEntity(sel.id);
        if (!ent) { box.innerHTML = inspEmpty(); return; }
        html += '<div class="insp-section">' +
          '<div class="insp-title">实体 <span class="badge">' + (ent.weak ? '弱实体' : '强实体') + '</span></div>' +
          '<label class="field"><span>名称</span><input type="text" ' + b({ t: 'entity', id: ent.id, f: 'name' }) + ' value="' + esc(ent.name) + '"></label>' +
          '<label class="check"><input type="checkbox" ' + b({ t: 'entity', id: ent.id, f: 'weak' }) + (ent.weak ? ' checked' : '') + '> 弱实体（由所有者实体标识）</label>' +
/* standard:start */          '<div class="hint">' + (ent.weak ? '弱实体主键 = 所有者实体主键 + 部分键。' : '强实体至少需要一个主键属性。') + '</div>' +/* standard:end */
          '</div>';
        const entAttrSel = state.selectedAttr && ent.attributes.some(function (x) {
          return x.id === state.selectedAttr || (x.children || []).some(function (c) { return c.id === state.selectedAttr; });
        });
        const focusAttr = !!entAttrSel;
        if (entAttrSel) {
          html += attrDetailHTML('entity', ent.id, state.selectedAttr, ent.weak, 'entity', ent.id);
        } else {
          html += '<div class="insp-section"><div class="insp-title">属性 <span class="hint">' + ent.attributes.length + '</span></div>' +
            attrListHTML(ent.attributes, 'entity', ent.id, ent.weak, 'entity', ent.id) +
            '<div class="hint">点小球可编辑；用上方「＋ 属性」新增。</div>' +
            '</div>';
        }
        if (focusAttr) { html += '</div>'; box.innerHTML = html; box.scrollTop = 0; return; }
        html += fkInspHTML(ent);
        const asParent = state.model.isas.find(function (i) { return i.parentId === ent.id; });
        const asChild = state.model.isas.find(function (i) { return i.childIds.indexOf(ent.id) >= 0; });
        const sup = asChild ? getEntity(asChild.parentId) : null;
        html += '<div class="insp-section"><div class="insp-title">ISA 泛化</div>' +
          '<button class="btn btn--sm btn--block ' + (state.linking === 'isa' ? 'btn--on' : 'btn--primary') + '" data-act="link-isa" data-id="' + ent.id + '">' +
          (state.linking === 'isa' ? '正在链接…点击另一个实体' : '链接实体（连成 ISA）') + '</button>' +
          (asParent ? '<div class="kv"><span class="k">子实体</span><span class="v">' + asParent.childIds.map(function (cid) {
            const e = getEntity(cid);
            return esc(e ? e.name : '（已删除）');
          }).join('、') + '</span></div>' : '') +
          (sup ? '<div class="kv"><span class="k">父实体</span><span class="v">' + esc(sup.name) +
            ' <button class="icon-x" title="解除继承" data-act="unlink-isa" data-id="' + ent.id + '">✕</button></span></div>' : '') +
          '<div class="hint">' + (state.linking === 'isa'
            ? '再点击另一个实体，它将成为「' + esc(ent.name) + '」的父实体。'
            : '点按钮后再点另一个实体，当前实体将继承对方（对方为父实体）。') + '</div>' +
          '</div>';
        const parts = state.model.relationships.filter(function (r) {
          return r.participants.some(function (p) { return p.entityId === ent.id; });
        });
        html += '<div class="insp-section"><div class="insp-title">参与的关系</div>' +
          (parts.length ? parts.map(function (r) {
            const p = r.participants.find(function (x) { return x.entityId === ent.id; });
            return '<div class="kv"><span class="k">' + esc(r.name) + '</span><span class="v">(' + p.min + ',' + p.max + ')</span></div>';
          }).join('') : '<div class="hint">尚未参与任何关系。</div>') + '</div>';
        html += '<div class="insp-section"><div class="insp-actions">' +
          '<button class="btn btn--sm" data-act="locate" data-ntype="entity" data-id="' + ent.id + '">居中显示</button>' +
          '<button class="btn btn--sm btn--danger" data-act="del-node" data-ntype="entity" data-id="' + ent.id + '">删除实体</button></div></div>';
      } else if (sel.ntype === 'relationship') {
        const rel = getRel(sel.id);
        if (!rel) { box.innerHTML = inspEmpty(); return; }
        html += '<div class="insp-section">' +
          '<div class="insp-title">关系 <span class="badge">' + rel.participants.length + ' 端</span></div>' +
          '<label class="field"><span>名称</span><input type="text" ' + b({ t: 'relationship', id: rel.id, f: 'name' }) + ' value="' + esc(rel.name) + '"></label>' +
          '</div>';
        const relAttrSel = state.selectedAttr && rel.attributes.some(function (x) {
          return x.id === state.selectedAttr || (x.children || []).some(function (c) { return c.id === state.selectedAttr; });
        });
        const focusAttr = !!relAttrSel;
        if (!focusAttr) {
        html += '<div class="insp-section"><div class="insp-title">参与实体</div><div class="participant-list">' +
          (rel.participants.length ? rel.participants.map(function (p) {
            return '<div class="participant">' +
              '<div class="participant-top">' +
              '<select style="width:auto;flex:1" ' + b({ t: 'part', relId: rel.id, pid: p.id, f: 'entityId' }) + '>' +
              state.model.entities.map(function (e) {
                return '<option value="' + e.id + '"' + (e.id === p.entityId ? ' selected' : '') + '>' + esc(e.name) + '</option>';
              }).join('') +
              '</select>' +
              '<button class="icon-x" title="移除该端" data-act="del-part" data-rel-id="' + rel.id + '" data-pid="' + p.id + '">✕</button>' +
              '</div>' +
              '<div class="participant-card">' +
              '<label>最小基数<select ' + b({ t: 'part', relId: rel.id, pid: p.id, f: 'min' }) + '>' +
              '<option value="0"' + (p.min === 0 ? ' selected' : '') + '>0</option>' +
              '<option value="1"' + (p.min === 1 ? ' selected' : '') + '>1</option></select></label>' +
              '<label>最大基数<select ' + b({ t: 'part', relId: rel.id, pid: p.id, f: 'max' }) + '>' +
              '<option value="1"' + (p.max === '1' ? ' selected' : '') + '>1</option>' +
              '<option value="N"' + (p.max === 'N' ? ' selected' : '') + '>N</option></select></label>' +
              '</div>' +
              '<label class="participant-role"><span>角色名</span><input type="text" ' + b({ t: 'part', relId: rel.id, pid: p.id, f: 'role' }) + ' value="' + esc(p.role || '') + '" placeholder="可选，自反关系建议填写"></label>' +
              '</div>';
          }).join('') : '<div class="hint">还没有参与实体。</div>') +
          '</div>' +
          '<div class="insp-actions" style="margin-top:8px">' +
          '<button class="btn btn--sm ' + (state.linking === 'part' ? 'btn--on' : 'btn--primary') + '" data-act="link-part" data-rel-id="' + rel.id + '">' +
          (state.linking === 'part' ? '正在链接…点击实体' : '链接实体（添加参与端）') + '</button>' +
          '<button class="btn btn--sm" data-act="add-part" data-rel-id="' + rel.id + '">＋ 添加参与端</button>' +
          '</div>' +
/* standard:start */          '<div class="hint">参与端 (min,max)：N 表示多；min=1 为完全参与（双线）。</div>' +/* standard:end */
          '</div>';
        }
        if (relAttrSel) {
          html += attrDetailHTML('rel', rel.id, state.selectedAttr, false, 'relationship', rel.id);
        } else {
          html += '<div class="insp-section"><div class="insp-title">关系属性 <span class="hint">' + rel.attributes.length + '</span></div>' +
            attrListHTML(rel.attributes, 'rel', rel.id, false, 'relationship', rel.id) +
/* standard:start */            (rel.participants.length === 2 ? '<div class="hint">两端的最大基数决定重构方式：<br>' + cardHint(rel) + '</div>' : '') +/* standard:end */
            '</div>';
        }
        if (focusAttr) { html += '</div>'; box.innerHTML = html; box.scrollTop = 0; return; }
        html += '<div class="insp-section"><div class="insp-actions">' +
          '<button class="btn btn--sm" data-act="locate" data-ntype="relationship" data-id="' + rel.id + '">居中显示</button>' +
          '<button class="btn btn--sm btn--danger" data-act="del-node" data-ntype="relationship" data-id="' + rel.id + '">删除关系</button></div></div>';
      } else if (sel.ntype === 'isa') {
        const isa = getIsa(sel.id);
        if (!isa) { box.innerHTML = inspEmpty(); return; }
        html += '<div class="insp-section">' +
          '<div class="insp-title">ISA 泛化</div>' +
          '<label class="field"><span>父实体</span><select ' + b({ t: 'isa', id: isa.id, f: 'parentId' }) + '>' +
          '<option value="">— 未设置 —</option>' +
          state.model.entities.map(function (e) {
            return '<option value="' + e.id + '"' + (e.id === isa.parentId ? ' selected' : '') + '>' + esc(e.name) + '</option>';
          }).join('') +
          '</select></label>' +
          (function () {
            const cur = (isa.totality || 't') + ',' + (isa.exclusivity || 'e');
            const opts = [
              ['t,e', '全参与 · 排他（t, e）'],
              ['t,o', '全参与 · 重叠（t, o）'],
              ['p,e', '部分参与 · 排他（p, e）'],
              ['p,o', '部分参与 · 重叠（p, o）']
            ];
            return '<label class="field"><span>泛化类别</span><select ' + b({ t: 'isa', id: isa.id, f: 'preset' }) + '>' +
              opts.map(function (o) {
                return '<option value="' + o[0] + '"' + (o[0] === cur ? ' selected' : '') + '>' + o[1] + '</option>';
              }).join('') +
              '</select></label>' +
              '<div class="hint">约束显示在连接线上，点击也可选中。全参与＝每个父实体实例必须有子实体；排他＝只能属于一个子实体。</div>';
          })() +
          '</div>';
        html += '<div class="insp-section"><div class="insp-title">子实体 <span class="hint">' + isa.childIds.length + '</span></div>' +
          (isa.childIds.length ? isa.childIds.map(function (cid) {
            const e = getEntity(cid);
            return '<div class="kv"><span class="k">' + (e ? esc(e.name) : '（已删除）') + '</span>' +
              '<span class="v"><button class="icon-x" data-act="del-isa-child" data-isa-id="' + isa.id + '" data-child-id="' + cid + '">✕</button></span></div>';
          }).join('') : '<div class="hint">还没有子实体。</div>') +
          '</div>';
        html += '<div class="insp-section"><div class="insp-actions">' +
          '<button class="btn btn--sm" data-act="locate" data-ntype="isa" data-id="' + isa.id + '">居中显示</button>' +
          '<button class="btn btn--sm btn--danger" data-act="del-isa" data-id="' + isa.id + '">删除 ISA</button></div></div>';
      }
      html += '</div>';
      box.innerHTML = html;
      if (state.inspScroll) box.scrollTop = state.inspScroll;
    }

    function cardHint(rel) {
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
    function renderChecks() {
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

    window.addEventListener('ddb:sql-unlock',function(){
      if(!DDB.sqlUnlocked()) setTab('insp');
      rebuildOutputs();
      renderSchema();
    });
    function renderSchema() {
      if(!DDB.sqlUnlocked()){ $('#erTabSchema').replaceChildren(); return; }
      if(state.tab!=='schema')return;
      const box = $('#erTabSchema');
      if(window.nkSchema)return window.nkSchema(box,state.schema,window.WS.t);
      let html = '<div class="insp">';
      if (!state.schema || !state.schema.tables.length) {
        html += '<div class="insp-empty">还没有实体；先添加实体与属性。</div>';
        box.innerHTML = html + '</div>';
        return;
      }
      html += '<div class="insp-section"><div class="insp-title">逻辑关系模式 <span class="hint">' + state.schema.tables.length + '</span></div>';
      html += '<div class="schema-actions">' +
        '<button type="button" class="btn btn--sm" data-act="copy-schema">复制模式</button>' +
        '<button type="button" class="btn btn--sm" data-act="export-sql" data-sql-feature="export-sql">导出 SQL</button>' +
        '<button type="button" class="btn btn--sm btn--primary" data-act="send-translater">去 translatER 练习</button>' +
        '</div>';
      html += state.schema.tables.map(function (t) {
        const uqRows = (t.uniqueGroups || []).map(function (grp) {
          return '<div class="schema-uniq-row">UNIQUE (' + esc(grp.join(', ')) + ')</div>';
        }).join('');
        return '<div class="schema-table">' +
          '<div class="schema-table-head">' + esc(t.name) + '<span class="src">' + esc(t.sourceLabel || '') + '</span></div>' +
          t.columns.map(function (c) {
            const badges = [];
            if (c.pk) badges.push('<span class="badge badge--pk">PK</span>');
            if (c.fk) badges.push('<span class="badge badge--fk">FK</span>');
            if (c.uniq) badges.push('<span class="badge badge--uniq">UNIQUE</span>');
            if (c.nn && !c.pk) badges.push('<span class="badge">NOT NULL</span>');
            return '<div class="schema-col"><span class="cn">' + esc(c.name) + '</span>' +
              (c.fk ? '<span class="hint" style="font-size:10px">→ ' + esc(c.fk.table) + '.' + esc(c.fk.column) + '</span>' : '') +
              '<span class="badges">' + badges.join('') + '</span>' +
              '<span class="ct">' + esc(c.type) + '</span></div>';
          }).join('') +
          uqRows +
          '</div>';
      }).join('');
      html += '</div>';
      if (state.schema.warnings && state.schema.warnings.length) {
        html += '<div class="insp-section schema-warnings"><div class="insp-title">重构警告 <span class="hint">' + state.schema.warnings.length + '</span></div>' +
          '<div class="check-list">' + state.schema.warnings.map(function (w) {
            return '<div class="check-item warn"><span class="cdot"></span><span class="cmsg">' + esc(w) + '</span></div>';
          }).join('') + '</div></div>';
      }
      if (state.schema.notes.length) {
        html += '<div class="insp-section"><div class="insp-title">重构步骤</div><div class="schema-notes">' +
          state.schema.notes.map(function (n, i) {
            return '<div class="schema-note"><span class="n">' + (i + 1) + '.</span><span>' + esc(n) + '</span></div>';
          }).join('') + '</div></div>';
      }
      box.innerHTML = html + '</div>';
    }

    /* ---------- 刷新 ---------- */
    function rebuildOutputs() {
      try {
        state.schema = DDB.sqlUnlocked() ? ERSCHEMA.build(state.model) : null;
      } catch (e) {
        state.schema = null;
        console.error(e);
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
      rebuildOutputs();
      renderChecks();
      renderSchema();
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
      if(name==='schema'&&!DDB.sqlUnlocked())return;
      const prev = state.tab;
      state.tab = name;
      if(name==='checks'){renderChecks();}
      if(name==='schema'){renderSchema();}
      root.querySelectorAll('#erTabs .tab').forEach(function (t) {
        t.classList.toggle('active', t.dataset.tab === name);
      });
      const panels = ['#erTabInsp', '#erTabChecks', '#erTabSchema'].map(function (sel) { return root.querySelector(sel); });
      const active = name === 'checks' ? panels[1] : (name === 'schema' ? panels[2] : panels[0]);
      if (prev !== name && ui.switchPanel) ui.switchPanel(panels, active);
      else panels.forEach(function (el) { if (el) el.classList.toggle('hidden', el !== active); });
    }

    /* ---------- 元素小菜单：改名 / 删除 / 链接 ---------- */
    function hideNodeMenu(animate) {
      if (!menuEl || menuEl.hidden) return;
      clearTimeout(menuCloseTimer);
      menuEl.classList.remove('closing');
      if (animate === false || !ui.popFrom) { menuEl.hidden = true; return; }
      ui.popFrom(menuEl, menuEl._popAnchor || null, 'close', function () { menuEl.hidden = true; }, EDGE_POP);
    }
    function hideEdgeMenu(animate) {
      if (!edgeMenuEl || edgeMenuEl.hidden) return;
      clearTimeout(edgeCloseTimer);
      edgeMenuEl.classList.remove('closing');
      if (animate === false || !ui.popFrom) { edgeMenuEl.hidden = true; return; }
      ui.popFrom(edgeMenuEl, edgeMenuEl._popAnchor || null, 'close', function () { edgeMenuEl.hidden = true; }, EDGE_POP);
    }
    function placeMenu(el, rect) {
      if (!el) return;
      const cr = canvasEl.getBoundingClientRect();
      let x = rect ? rect.left - cr.left + rect.width / 2 : 40;
      let y = rect ? rect.bottom - cr.top + 8 : 40;
      el.hidden = false;
      el.classList.remove('closing');
      const mw = el.offsetWidth || 190, mh = el.offsetHeight || 140;
      x = x - mw / 2;
      x = util.clamp(x, 8, Math.max(8, cr.width - mw - 8));
      y = util.clamp(y, 8, Math.max(8, cr.height - mh - 8));
      el.style.left = Math.round(x) + 'px';
      el.style.top = Math.round(y) + 'px';
    }
    function showCardMenu(relId, pid, rect) {
      const rel = getRel(relId);
      if (!rel) return;
      const p = rel.participants.find(function (x) { return x.id === pid; });
      if (!p) return;
      hideNodeMenu(false);
      if (edgeMenuEl && !edgeMenuEl.hidden && edgeMenuEl.dataset.kind === 'card' && edgeMenuEl.dataset.pid === pid) { hideEdgeMenu(true); return; }
      clearTimeout(edgeCloseTimer);
      edgeMenuEl.dataset.kind = 'card';
      edgeMenuEl.dataset.relId = relId;
      edgeMenuEl.dataset.pid = pid;
      const opt = function (act, v, label, on) {
        return '<button type="button" class="edge-menu-opt' + (on ? ' on' : '') + '" data-act="' + act + '" data-v="' + v + '" data-rel-id="' + relId + '" data-pid="' + pid + '">' + label + '</button>';
      };
      edgeMenuEl.innerHTML =
        '<div class="edge-menu-head">基数 <b>(' + p.min + ',' + p.max + ')</b></div>' +
        '<div class="edge-menu-row"><span>最少</span>' + opt('set-min', '0', '0', p.min === 0) + opt('set-min', '1', '1', p.min === 1) + '</div>' +
        '<div class="edge-menu-row"><span>最多</span>' + opt('set-max', '1', '1', p.max === '1') + opt('set-max', 'N', 'N', p.max === 'N') + '</div>' +
        '<div class="edge-menu-foot"><button type="button" class="node-menu-item danger" data-act="del-part" data-rel-id="' + relId + '" data-pid="' + pid + '">删除该参与端</button></div>';
      edgeMenuEl._popAnchor = rect;
      placeMenu(edgeMenuEl, rect);
      if (ui.popFrom) ui.popFrom(edgeMenuEl, rect, 'open', null, EDGE_POP);
    }
    function showIsaMenu(isaId, rect) {
      const isa = getIsa(isaId);
      if (!isa) return;
      hideNodeMenu(false);
      if (edgeMenuEl && !edgeMenuEl.hidden && edgeMenuEl.dataset.kind === 'isa' && edgeMenuEl.dataset.id === isaId) { hideEdgeMenu(true); return; }
      clearTimeout(edgeCloseTimer);
      edgeMenuEl.dataset.kind = 'isa';
      edgeMenuEl.dataset.id = isaId;
      const opts = [
        ['t,e', '全参与 · 排他（t, e）'],
        ['t,o', '全参与 · 重叠（t, o）'],
        ['p,e', '部分参与 · 排他（p, e）'],
        ['p,o', '部分参与 · 重叠（p, o）']
      ];
      const tot = isa.totality || 't';
      const exc = isa.exclusivity || 'e';
      edgeMenuEl.innerHTML = '<div class="edge-menu-head">泛化类别 <b>(' + tot + ',' + exc + ')</b></div>' +
        opts.map(function (o) {
          const on = tot === o[0][0] && exc === o[0][2];
          return '<button type="button" class="node-menu-item' + (on ? ' on' : '') + '" data-act="set-isa" data-v="' + o[0] + '" data-id="' + isaId + '">' + o[1] + '</button>';
        }).join('') +
        '<div class="edge-menu-foot"><button type="button" class="node-menu-item danger" data-act="del-isa" data-id="' + isaId + '">删除泛化</button></div>';
      edgeMenuEl._popAnchor = rect;
      placeMenu(edgeMenuEl, rect);
      if (ui.popFrom) ui.popFrom(edgeMenuEl, rect, 'open', null, EDGE_POP);
    }
    function showNodeMenu(ntype, id) {
      if (!menuEl) return;
      if (!menuEl.hidden && menuEl.dataset.ntype === ntype && menuEl.dataset.node === id) { hideNodeMenu(true); return; }
      let n = null;
      try { n = getNode(ntype, id); } catch (e) { n = null; }
      if (!n) { hideNodeMenu(false); return; }
      hideEdgeMenu(false);
      clearTimeout(menuCloseTimer);
      menuEl.classList.remove('closing');
      menuEl.dataset.ntype = ntype;
      menuEl.dataset.node = id;
      const items = ['<button type="button" class="node-menu-item" data-act="menu-rename" data-ntype="' + ntype + '" data-id="' + id + '">改名</button>'];
      if (ntype === 'entity') items.push('<button type="button" class="node-menu-item" data-act="menu-link-isa" data-id="' + id + '">链接（ISA）</button>');
      if (ntype === 'relationship') items.push('<button type="button" class="node-menu-item" data-act="menu-link-part" data-rel-id="' + id + '">链接（参与端）</button>');
      items.push('<button type="button" class="node-menu-item danger" data-act="menu-del" data-ntype="' + ntype + '" data-id="' + id + '">删除</button>');
      menuEl.innerHTML = items.join('');
      const cr = canvasEl.getBoundingClientRect();
      let x = 40, y = 40;
      let anchor = null;
      if (ntype === 'isa') {
        const lab = overlayEl.querySelector('.isa-label[data-node="' + id + '"]');
        if (lab) { anchor = lab; const r = lab.getBoundingClientRect(); x = r.left - cr.left + r.width / 2; y = r.bottom - cr.top + 6; }
      } else {
        const el = nodesEl.querySelector('[data-node="' + id + '"]');
        if (el) { anchor = el; const r = el.getBoundingClientRect(); x = r.left - cr.left + r.width / 2; y = r.bottom - cr.top + 6; }
      }
      menuEl.hidden = false;
      const mw = menuEl.offsetWidth || 120, mh = menuEl.offsetHeight || 110;
      x = x - mw / 2;
      x = util.clamp(x, 8, Math.max(8, cr.width - mw - 8));
      y = util.clamp(y, 8, Math.max(8, cr.height - mh - 8));
      menuEl.style.left = Math.round(x) + 'px';
      menuEl.style.top = Math.round(y) + 'px';
      menuEl._popAnchor = anchor;
      if (ui.popFrom) ui.popFrom(menuEl, anchor, 'open', null, EDGE_POP);
    }
    /* ---------- 选择 ---------- */
    /* 只切换选中类，避免整块 DOM 重建造成一次闪烁 */
    let selectedElement,selectedAttribute;
    function paintSelection() {
      const sel = state.selected;
      const node=sel && !sel.attrOnly ? nodeById.get(sel.id) : null;
      const attr=sel && state.selectedAttr ? attrElements.get(state.selectedAttr) : null;
      if(selectedElement!==node)selectedElement?.classList.remove('selected');
      if(selectedAttribute!==attr)selectedAttribute?.classList.remove('selected');
      selectedElement=node;
      selectedAttribute=attr;
      if(node)node.classList.toggle('selected',node.dataset.ntype===sel.ntype);
      if(attr)attr.classList.toggle('selected',attr.dataset.nid===sel.id);
      overlayEl.querySelectorAll('.isa-label').forEach(function (el) {
        const on = !!sel && sel.ntype === 'isa' && sel.id === el.getAttribute('data-node');
        el.classList.toggle('selected', on);
      });
    }
    function select(ntype, id, attrId) {
      if (ntype && id) {
        state.selected = { ntype: ntype, id: id, attrOnly: !!attrId };
        state.selectedAttr = attrId || null;
      } else {
        state.selected = null;
        state.selectedAttr = null;
      }
      paintSelection();
      renderOutline();
      renderInspector();
      updateToolbar();
    }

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
    function addEntity(opts) {
      opts = opts || {};
      const c = opts.center || viewCenter();
      const name = uniqueFrom(state.model.entities, 'Entity');
      const ent = {
        id: uid('ent'), type: 'entity', name: name,
        x: 0, y: 0,
        weak: false,
        attributes: []
      };
      const slot=vacant(c.x,c.y);
      ent.x=Math.round(slot.x-100); ent.y=Math.round(slot.y-60);
      state.model.entities.push(ent);
      dirty = true;
      pushNow();
      state.selected = {ntype:'entity',id:ent.id,attrOnly:false};
      state.selectedAttr = null;
      refresh();
      if (opts.focusName) focusInspectorName();
      return ent;
    }
    function addRelationship() {
      const c = viewCenter();
      const rel = {
        id: uid('rel'), type: 'relationship',
        name: uniqueFrom(state.model.relationships, 'Relationship'),
        x: Math.round(c.x - 75), y: Math.round(c.y - 54),
        participants: [], attributes: []
      };
      const slot=vacant(c.x,c.y);
      rel.x=Math.round(slot.x-75); rel.y=Math.round(slot.y-54);
      state.model.relationships.push(rel);
      dirty = true;
      pushNow();
      state.selected = {ntype:'relationship',id:rel.id,attrOnly:false};
      state.selectedAttr = null;
      refresh();
      return rel;
    }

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

    function addAttribute(ownerKind, ownerId) {
      const owner = ownerKind === 'entity' ? getEntity(ownerId) : getRel(ownerId);
      if (!owner) return;
      const names = owner.attributes.map(function (a) { return a.name; });
      const attr = newAttr(util.uniqueName('attr' + live.suffix, names));
      owner.attributes.push(attr);
      state.selectedAttr = attr.id;
      dirty = true;
      pushNow();
      refresh();
      focusInspectorName();
    }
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
    function deleteSelected() {
      if (!state.selected) return;
      const sel = state.selected;
      if (state.selectedAttr && (sel.ntype === 'entity' || sel.ntype === 'relationship')) {
        const ownerKind = sel.ntype === 'entity' ? 'entity' : 'rel';
        const owner = ownerKind === 'entity' ? getEntity(sel.id) : getRel(sel.id);
        if (owner) {
          const top = owner.attributes.find(function (a) { return a.id === state.selectedAttr; });
          if (top) { delAttribute(ownerKind, sel.id, state.selectedAttr); return; }
          for (let i = 0; i < owner.attributes.length; i += 1) {
            const parentAttr = owner.attributes[i];
            if ((parentAttr.children || []).some(function (c) { return c.id === state.selectedAttr; })) {
              delChild(ownerKind, sel.id, parentAttr.id, state.selectedAttr);
              return;
            }
          }
        }
      }
      delNode(sel.ntype, sel.id);
    }
    function delNode(ntype, id) {
      const n = getNode(ntype, id);
      if (!n) return;
      const isEntity = ntype === 'entity';
      if (isEntity) {
        const related = state.model.relationships.filter(function (r) {
          return r.participants.some(function (p) { return p.entityId === id; });
        });
        const del = function () {
          state.model.entities = state.model.entities.filter(function (e) { return e.id !== id; });
          state.model.relationships.forEach(function (r) {
            r.participants = r.participants.filter(function (p) { return p.entityId !== id; });
          });
          state.model.relationships = state.model.relationships.filter(function (r) { return r.participants.length > 0; });
          state.model.isas = state.model.isas.filter(function (i) { return i.parentId !== id; });
          state.model.isas.forEach(function (i) {
            i.childIds = i.childIds.filter(function (c) { return c !== id; });
          });
          pruneEmptyIsas();
          state.selected = null; state.selectedAttr = null;
          dirty = true;
          pushNow();
          refresh();
          ui.toast('已删除实体 ' + n.name, 'ok');
        };
        if (related.length) {
          ui.confirm({ title: '删除实体', message: '删除「' + n.name + '」会同时移除它在 ' + related.length + ' 个关系中的参与端。确定继续？', okLabel: '删除', danger: true }).then(function (ok) { if (ok) del(); });
        } else del();
        return;
      }
      if (ntype === 'relationship') {
        state.model.relationships = state.model.relationships.filter(function (r) { return r.id !== id; });
      } else if (ntype === 'isa') {
        state.model.isas = state.model.isas.filter(function (i) { return i.id !== id; });
      }
      state.selected = null; state.selectedAttr = null;
      dirty = true;
      pushNow();
      refresh();
    }

    function delAttribute(ownerKind, ownerId, attrId) {
      const owner = ownerKind === 'entity' ? getEntity(ownerId) : getRel(ownerId);
      if (!owner) return;
      owner.attributes = owner.attributes.filter(function (a) { return a.id !== attrId; });

      state.selectedAttr = null;
      dirty = true;
      pushNow();
      refresh();
    }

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
    function exportJson() {
      io.download(fileBaseName() + '.json', JSON.stringify(state.model, null, 2), 'application/json');
      ui.toast('已导出 JSON', 'ok');
    }
    function schemaGroupKey(c) {
      if (!c || !c.fk) return null;
      if (c.fk.group) return 'g:' + c.fk.group;
      if (c.fk.table) return 't:' + String(c.fk.table).toUpperCase();
      return null;
    }
    function schemaGroupByFk(cols) {
      const counts = {};
      cols.forEach(function (c) {
        const k = schemaGroupKey(c);
        if (k) counts[k] = (counts[k] || 0) + 1;
      });
      const groups = {}, out = [];
      cols.forEach(function (c) {
        const k = schemaGroupKey(c);
        if (k && counts[k] > 1) {
          if (!groups[k]) {
            groups[k] = { type: 'fkGroup', cols: [] };
            out.push(groups[k]);
          }
          groups[k].cols.push(c);
        } else {
          out.push({ type: 'single', col: c });
        }
      });
      return out;
    }
    function schemaTextOf(schema) {
      if (!schema || !schema.tables || !schema.tables.length) return '';
      return schema.tables.map(function (t) {
        const cols = t.columns || [];
        const pks = cols.filter(function (c) { return c.pk; });
        const rest = cols.filter(function (c) { return !c.pk; });
        const parts = [];
        if (pks.length === 1) {
          const p = pks[0];
          parts.push(p.name + '(PK)' + (p.fk ? '(FK)' : '') + (p.uniq ? '(UQ)' : ''));
        } else if (pks.length > 1) {
          const pkInner = schemaGroupByFk(pks).map(function (item) {
            if (item.type === 'fkGroup') return '(' + item.cols.map(function (c) { return c.name; }).join(', ') + ')(FK)';
            return item.col.name + (item.col.fk ? '(FK)' : '');
          }).join(', ');
          parts.push('(' + pkInner + ')(PK)');
        }
        schemaGroupByFk(rest).forEach(function (item) {
          if (item.type === 'fkGroup') {
            parts.push('(' + item.cols.map(function (c) { return c.name; }).join(', ') + ')(FK)');
          } else {
            const c = item.col;
            parts.push(c.name + (c.fk ? '(FK)' : '') + (c.uniq ? '(UQ)' : ''));
          }
        });
        return t.name + ' (' + parts.join(', ') + ')';
      }).join('\n');
    }
    function schemaSqlOf(schema) {
      if (!schema || !schema.tables || !schema.tables.length) return '';
      const sqlIdent = function (s) { return String(s || '').replace(/[^A-Za-z0-9_\u4e00-\u9fff]+/g, '_'); };
      return schema.tables.map(function (t) {
        const tname = sqlIdent(t.name);
        const pks = t.columns.filter(function (c) { return c.pk; });
        const lines = [];
        const fkOrder = [];
        const fkByKey = {};
        t.columns.forEach(function (c) {
          let col = '  ' + sqlIdent(c.name) + ' ' + (c.type || 'VARCHAR(255)');
          if (c.pk && pks.length === 1) col += ' PRIMARY KEY';
          if (c.nn && !(c.pk && pks.length === 1)) col += ' NOT NULL';
          if (c.uniq) col += ' UNIQUE';
          lines.push(col);
          if (c.fk && c.fk.table && c.fk.column) {
            const gk = (schemaGroupKey(c) || ('c:' + c.name)) + '|' + sqlIdent(c.fk.table);
            if (!fkByKey[gk]) {
              fkByKey[gk] = { table: sqlIdent(c.fk.table), cols: [], refs: [] };
              fkOrder.push(fkByKey[gk]);
            }
            fkByKey[gk].cols.push(sqlIdent(c.name));
            fkByKey[gk].refs.push(sqlIdent(c.fk.column));
          }
        });
        if (pks.length > 1) {
          lines.push('  PRIMARY KEY (' + pks.map(function (c) { return sqlIdent(c.name); }).join(', ') + ')');
        }
        (t.uniqueGroups || []).forEach(function (grp) {
          if (grp && grp.length) {
            lines.push('  UNIQUE (' + grp.map(sqlIdent).join(', ') + ')');
          }
        });
        fkOrder.forEach(function (f) {
          lines.push('  FOREIGN KEY (' + f.cols.join(', ') + ') REFERENCES ' + f.table + ' (' + f.refs.join(', ') + ')');
        });
        return 'CREATE TABLE ' + tname + ' (\n' + lines.join(',\n') + '\n);';
      }).join('\n\n');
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
    function buildStandaloneSvg() {
      const geo = computeGeo();
      const pos = layoutAttrs(geo);
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      const expand = function (x1, y1, x2, y2) {
        minX = Math.min(minX, x1); minY = Math.min(minY, y1);
        maxX = Math.max(maxX, x2); maxY = Math.max(maxY, y2);
      };
      state.model.entities.forEach(function (ent) {
        const g = geo[ent.id];
        if (g) expand(ent.x, ent.y, ent.x + g.w, ent.y + g.h);
      });
      state.model.relationships.forEach(function (rel) {
        const g = geo[rel.id];
        if (g) expand(rel.x, rel.y, rel.x + g.w, rel.y + g.h);
      });
      Object.keys(pos).forEach(function (aid) {
        const p = pos[aid];
        const pad = Math.max(84, p.el.querySelector('.er-attr-name').offsetWidth + 62);
        expand(p.x - pad, p.y - 38, p.x + pad, p.y + 38);
      });
      Array.prototype.forEach.call(overlayEl.children, function (el) {
        const lx = parseFloat(el.style.left), ly = parseFloat(el.style.top);
        if (isFinite(lx) && isFinite(ly)) expand(lx - 36, ly - 20, lx + 36, ly + 20);
      });
      if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 480; maxY = 300; }
      const pad = 48;
      const vx = Math.round(minX - pad), vy = Math.round(minY - pad);
      const vw = Math.max(320, Math.round(maxX - minX + pad * 2));
      const vh = Math.max(200, Math.round(maxY - minY + pad * 2));
      const parts = [];
      parts.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + vw + '" height="' + vh + '" viewBox="' + vx + ' ' + vy + ' ' + vw + ' ' + vh + '">');
      parts.push('<style>' +
        'text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif;fill:#1a1c22;}' +
        '.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;}' +
        '.e-line{stroke:#9aa8c9;stroke-width:1.6;fill:none;}' +
        '.e-line.thick,.e-line.isa{stroke:#2b2720;stroke-width:1.9;fill:none;stroke-linecap:round;stroke-linejoin:round;}' +
        '.e-line.total{stroke:#3c4356;stroke-width:1.6;}' +
        '.e-line.attr{stroke:#8697bd;stroke-width:1.7;}' +
        '.e-line.attr.child{stroke-dasharray:5 4;stroke:#93a3c4;stroke-width:1.6;}' +
        '.e-line.keychain{stroke:#17140f;stroke-width:1.9;stroke-linecap:round;fill:none;}' +
        '.e-keydot,.e-keycross{fill:#17140f;}' +
        '.e-keyhit{fill:none;stroke:none;}' +
        '.e-isa-tri{fill:#ffffff;stroke:#2b2720;stroke-width:1.9;stroke-linejoin:round;}' +
        '.ent-box{fill:#ffffff;stroke:#3c4356;stroke-width:2;}' +
        '.ent-weak{fill:none;stroke:#3c4356;stroke-width:1.4;}' +
        '.rel-dia{fill:#ffffff;stroke:#3c4356;stroke-width:2;stroke-linejoin:round;}' +
        '.attr-ball{fill:#ffffff;stroke:#3c4356;stroke-width:1.7;}' +
        '.attr-ball.key{fill:#1a1c22;stroke:#1a1c22;}' +
        '.attr-ball.child{stroke-dasharray:3 2;stroke-width:1.4;}' +
        '.attr-txt{font-size:11px;font-weight:500;}' +
        '.attr-txt.key{font-weight:700;text-decoration:underline;}' +
        '.attr-card{font-size:9.5px;fill:#6b7280;}' +
        '.card-box{fill:#ffffff;stroke:#cdd6ea;stroke-width:1;}' +
        '.card-box.total{fill:#1a1c22;stroke:#1a1c22;}' +
        '.card-txt{font-size:10.5px;font-weight:600;fill:#3c4356;}' +
        '.card-txt.total{fill:#ffffff;}' +
        '.role-txt{font-size:9.5px;fill:#6b7280;}' +
        '.isa-box{fill:#fbfcff;stroke:#d6deee;stroke-width:1;}' +
        '.isa-txt{font-size:10.5px;font-weight:700;fill:#3c4356;}' +
        '</style>');
      if(!board.config.transparent)parts.push('<rect x="' + vx + '" y="' + vy + '" width="' + vw + '" height="' + vh + '" fill="#fafafc"/>');
      parts.push('<g>' + edgesEl.innerHTML + '</g>');
      state.model.entities.forEach(function (ent) {
        const g = geo[ent.id];
        if (!g) return;
        const w = g.w, h = g.h, x = ent.x, y = ent.y;
        parts.push('<g>');
        parts.push('<rect class="ent-box" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="10" ry="10"/>');
        if (ent.weak) {
          parts.push('<rect class="ent-weak" x="' + (x + 4) + '" y="' + (y + 4) + '" width="' + Math.max(8, w - 8) + '" height="' + Math.max(8, h - 8) + '" rx="7" ry="7"/>');
        }
        parts.push('<text x="' + (x + w / 2) + '" y="' + (y + h / 2 + 5) + '" text-anchor="middle" font-size="13.5" font-weight="700">' + esc(clipLabel(ent.name, 14)) + '</text>');
        parts.push('</g>');
      });
      state.model.relationships.forEach(function (rel) {
        const g = geo[rel.id];
        if (!g) return;
        const w = g.w, h = g.h, x = rel.x, y = rel.y;
        const pts = [
          (x + w / 2) + ',' + (y + 6),
          (x + w - 6) + ',' + (y + h / 2),
          (x + w / 2) + ',' + (y + h - 6),
          (x + 6) + ',' + (y + h / 2)
        ].join(' ');
        parts.push('<g>');
        parts.push('<polygon class="rel-dia" points="' + pts + '"/>');
        parts.push('<text x="' + (x + w / 2) + '" y="' + (y + h / 2 + 4) + '" text-anchor="middle" font-size="12.5" font-weight="600">' + esc(clipLabel(rel.name, 14)) + '</text>');
        parts.push('</g>');
      });
      function drawSvgAttr(a, ownerKind, rootKind, rootId, ownerEnt) {
        const p = pos[a.id];
        if (!p) return;
        const isWeak = ownerEnt && ownerEnt.weak;
        const extCount = (rootKind === 'entity' && ownerEnt) ? externalIdRelIds(ownerEnt).length : 0;
        const keyCount = ownerKeyStats(rootKind, rootId).total + extCount;
        const singleKey = a.key && keyCount === 1;
        const whiteKey = a.key && keyCount > 1;
        const r = ownerKind === 'attr' ? 6 : 9;
        const cls = ['attr-ball'];
        if (singleKey) cls.push('key');
        if (ownerKind === 'attr') cls.push('child');
        parts.push('<g>');
        if (p.comp) {
          parts.push('<rect class="' + cls.join(' ') + '" x="' + (p.x - 17) + '" y="' + (p.y - 9) + '" width="34" height="18" rx="9" ry="9"/>');
        } else {
          parts.push('<circle class="' + cls.join(' ') + '" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + r + '"/>');
          if (a.multi) {
            parts.push('<circle fill="none" stroke="' + (singleKey ? '#ffffff' : '#3c4356') + '" stroke-width="1.2" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + Math.max(3, r - 3) + '"/>');
          }
        }
        const dir = (p.el && p.el.getAttribute('data-dir')) || 'up';
        const card = a.nocard ? '' : (' (' + (a.multi ? String(a.min || 0) + ',N' : '0,1') + ')');
        const label = esc(a.name) + (card ? '<tspan class="attr-card">' + esc(card) + '</tspan>' : '');
        const txtCls = 'attr-txt' + (a.key ? ' key' : '');
        let tx = p.x, ty = p.y - r - 5, anchor = 'middle';
        if (dir === 'down') { ty = p.y + r + 13; }
        else if (dir === 'left') { tx = p.x - (p.comp ? 21 : r + 5); ty = p.y + 4; anchor = 'end'; }
        else if (dir === 'right') { tx = p.x + (p.comp ? 21 : r + 5); ty = p.y + 4; anchor = 'start'; }
        else { ty = p.y - (p.comp ? 13 : r + 5); }
        tx+=a.labelX||0;ty+=a.labelY||0;
        parts.push('<text class="' + txtCls + '" x="' + tx.toFixed(1) + '" y="' + ty.toFixed(1) + '" text-anchor="' + anchor + '"' +
          (singleKey && isWeak ? ' text-decoration="underline"' : '') + (whiteKey ? ' font-weight="700"' : '') + '>' + label + '</text>');
        parts.push('</g>');
      }
      state.model.entities.forEach(function (ent) {
        ent.attributes.forEach(function (a) {
          drawSvgAttr(a, 'entity', 'entity', ent.id, ent);
          (a.children || []).forEach(function (c) { drawSvgAttr(c, 'attr', 'entity', ent.id, ent); });
        });
      });
      state.model.relationships.forEach(function (rel) {
        rel.attributes.forEach(function (a) {
          drawSvgAttr(a, 'rel', 'relationship', rel.id, null);
          (a.children || []).forEach(function (c) { drawSvgAttr(c, 'attr', 'relationship', rel.id, null); });
        });
      });
      Array.prototype.forEach.call(overlayEl.children, function (el) {
        const lx = parseFloat(el.style.left), ly = parseFloat(el.style.top);
        if (!isFinite(lx) || !isFinite(ly)) return;
        if (el.classList.contains('isa-label')) {
          const txt = el.textContent.trim();
          const bw = Math.max(38, txt.length * 7.5 + 12);
          parts.push('<g><rect class="isa-box" x="' + (lx - bw / 2) + '" y="' + (ly - 10) + '" width="' + bw + '" height="20" rx="6" ry="6"/>' +
            '<text class="isa-txt mono" x="' + lx + '" y="' + (ly + 3.5) + '" text-anchor="middle">' + esc(txt) + '</text></g>');
          return;
        }
        const cardEl = el.querySelector('.card');
        const roleEl = el.querySelector('.role');
        const txt = cardEl ? cardEl.textContent.trim() : '';
        const role = roleEl ? roleEl.textContent.trim() : '';
        const isTotal = el.classList.contains('total');
        const bw = Math.max(34, txt.length * 7 + 10);
        parts.push('<g><rect class="card-box' + (isTotal ? ' total' : '') + '" x="' + (lx - bw / 2) + '" y="' + (ly - 9) + '" width="' + bw + '" height="18" rx="5" ry="5"/>' +
          '<text class="card-txt mono' + (isTotal ? ' total' : '') + '" x="' + lx + '" y="' + (ly + 3.5) + '" text-anchor="middle">' + esc(txt) + '</text>' +
          (role ? '<text class="role-txt" x="' + lx + '" y="' + (ly + 19) + '" text-anchor="middle">' + esc(role) + '</text>' : '') +
          '</g>');
      });
      for(const note of state.model.annotations||[]){
        if(note.resolved||note.parentId)continue;
        const n=allNodes().find(it=>it.node.id===note.target)?.node;
        const x=(n?.x||0)+note.x,y=(n?.y||0)+note.y;
        parts.push('<text x="'+x+'" y="'+y+'" font-size="12">'+esc(note.name)+'</text>');
      }
      parts.push('</svg>');
      return { svg: parts.join('\n'), width: vw, height: vh };
    }
    function exportSvg() {
      if (!allNodes().length) { ui.toast('模型还是空的', 'warn'); return; }
      const out = buildStandaloneSvg();
      io.download(fileBaseName() + '.svg', out.svg, 'image/svg+xml');
      ui.toast('已导出 SVG', 'ok');
    }
    function exportPng() {
      if (!allNodes().length) { ui.toast('模型还是空的', 'warn'); return; }
      const out = buildStandaloneSvg();
      const svgBlob = new Blob([out.svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.onload = function () {
        const scale = Math.min(board.config.hd?4:2, 8192 / Math.max(out.width, out.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(out.width * scale);
        canvas.height = Math.round(out.height * scale);
        const ctx2 = canvas.getContext('2d');
        ctx2.fillStyle = '#fafafc';
        if(!board.config.transparent)ctx2.fillRect(0, 0, canvas.width, canvas.height);
        ctx2.scale(scale, scale);
        ctx2.drawImage(img, 0, 0);
        URL.revokeObjectURL(url);
        canvas.toBlob(function (pngBlob) {
          if (!pngBlob) { ui.toast('导出 PNG 失败', 'err'); return; }
          const filename = fileBaseName() + '.png';
          const fallback = function () {
            const pu = URL.createObjectURL(pngBlob);
            const a = document.createElement('a');
            a.href = pu; a.download = filename;
            document.body.appendChild(a); a.click();
            setTimeout(function () { URL.revokeObjectURL(pu); a.remove(); }, 300);
          };
          if (window.showSaveFilePicker) {
            window.showSaveFilePicker({
              suggestedName: filename,
              types: [{ description: 'PNG image', accept: { 'image/png': ['.png'] } }]
            }).then(function (h) {
              return h.createWritable().then(function (w) { return w.write(pngBlob).then(function () { return w.close(); }); });
            }).catch(function (err) {
              if (!err || err.name !== 'AbortError') fallback();
            });
          } else {
            fallback();
          }
          ui.toast('已导出 PNG', 'ok');
        }, 'image/png');
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        ui.toast('导出 PNG 失败', 'err');
      };
      img.src = url;
    }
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
    function pointerDown(e) {
      if (e.button === 2) return;
      const downNode = e.target.closest('[data-node]');
      menuEl._toggleIntent = null;
      if (menuEl && !menuEl.hidden && !e.target.closest('#erMenu, [data-attr-node], .isa-label')) {
        if (downNode && menuEl.dataset.ntype === downNode.dataset.ntype && menuEl.dataset.node === downNode.dataset.node) {
          menuEl._toggleIntent = downNode.dataset.ntype + '|' + downNode.dataset.node;
        } else hideNodeMenu(false);
      }
      if (edgeMenuEl && !edgeMenuEl.hidden && !e.target.closest('#erEdgeMenu, [data-act="edit-card"], .isa-label')) hideEdgeMenu(false);
      const keyChipEl = e.target.closest('.er-cpk, .er-fk, .e-keyhit');
      if (keyChipEl && e.button === 0 && !state.linking) {
        return;
      }
      if (e.target.closest('[contenteditable]')) return;
      const ctrlEl = e.target.closest('[data-act], button, a, input, select, textarea');
      if (ctrlEl) return; // 让按钮 / 输入控件自己拿到 click
      const attrEl = e.target.closest('[data-attr-node]');
      const nodeEl = e.target.closest('[data-node]');
      if (state.linking && e.button === 0) {
        if (nodeEl) resolveLink(nodeEl.dataset.ntype, nodeEl.dataset.node);
        else if (attrEl) ui.toast('请点击实体或关系本身来建立链接', 'warn');
        else { cancelLink(); ui.toast('已取消链接'); }
        return;
      }
      if (attrEl) {
        if (e.button !== 0) return;
        const attrId = attrEl.dataset.attrId;
        const a = findAttrModel(attrId);
        if (!a) return;
        const m = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(attrEl.style.transform || '');
        const hs = attrHalfSize(attrEl);
        const cx = m ? parseFloat(m[1]) + hs.hw : 0;
        const cy = m ? parseFloat(m[2]) + hs.hh : 0;
        const ownKind = attrEl.getAttribute('data-owner-kind');
        const ownId = attrEl.getAttribute('data-owner-id');
        const anchor = ownerCentre(ownKind, ownId);
        if(!live.lease(attrId))return ui.toast(WS.t('In use','In uso','其他成员正在拖动'));
        const original={x:a.x,y:a.y,ox:a.ox,oy:a.oy};
        attrDrag = {original,
          el: attrEl, attrId: attrId, sx: e.clientX, sy: e.clientY,
          ox: cx, oy: cy, ax: anchor.x, ay: anchor.y, moved: false,
          hw: hs.hw, hh: hs.hh,
          nk: attrEl.dataset.nk, nid: attrEl.dataset.nid
        };
        return;
      }
      if (e.button === 1 || (e.button === 0 && !nodeEl)) {
        pan = { sx: e.clientX, sy: e.clientY, vx: state.view.x, vy: state.view.y, moved: false };
        canvasEl.classList.add('panning');
        e.preventDefault();
        return;
      }
      if (!nodeEl) return;
      const id = nodeEl.dataset.node;
      const n = getNode(nodeEl.dataset.ntype, id);
      if (!n) return;
      if(!live.lease(id))return ui.toast(WS.t('In use','In uso','其他成员正在拖动'));
      drag = {
        el: nodeEl, ntype: nodeEl.dataset.ntype, id: id,
        sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, moved: false
      };
    }
    function pointerMove(e) {
      if (attrDrag) {
        const dx = (e.clientX - attrDrag.sx) / state.view.s;
        const dy = (e.clientY - attrDrag.sy) / state.view.s;
        if (Math.abs(e.clientX - attrDrag.sx) > 3 || Math.abs(e.clientY - attrDrag.sy) > 3) attrDrag.moved = true;
        if (!attrDrag.moved) return;
        const a = findAttrModel(attrDrag.attrId);
        if (!a) return;
        const cx = Math.round(attrDrag.ox + dx), cy = Math.round(attrDrag.oy + dy);
        a.x = cx; a.y = cy; a.ox = attrDrag.ax; a.oy = attrDrag.ay;
        drawnAttrs.delete(attrDrag.el);
        attrDrag.el.style.transform = 'translate(' + (cx - attrDrag.hw) + 'px,' + (cy - attrDrag.hh) + 'px)';
        if (!pendingFrame) {
          pendingFrame = true;
          requestAnimationFrame(function () { pendingFrame = false; drawEdges(); });
        }
        return;
      }
      if (drag) {
        const dx = (e.clientX - drag.sx) / state.view.s;
        const dy = (e.clientY - drag.sy) / state.view.s;
        if (Math.abs(e.clientX - drag.sx) > 3 || Math.abs(e.clientY - drag.sy) > 3) drag.moved = true;
        if (!drag.moved) return;
        const n = getNode(drag.ntype, drag.id);
        if (!n) return;
        const unit = document.documentElement.classList.contains('ws-grid') ? 16 : 1;
        n.x = Math.round((drag.ox + dx)/unit)*unit;
        n.y = Math.round((drag.oy + dy)/unit)*unit;
        markup.delete(drag.el);
        drag.el.style.transform = 'translate(' + n.x + 'px,' + n.y + 'px)';
        if (!pendingFrame) {
          pendingFrame = true;
          requestAnimationFrame(function () { pendingFrame = false; drawEdges(); });
        }
        return;
      }
      if (pan) {
        state.view.x = pan.vx + (e.clientX - pan.sx);
        state.view.y = pan.vy + (e.clientY - pan.sy);
        pan.moved = true;
        applyView();
      }
    }
    function pointerUp(e) {
      if(drag||attrDrag)live.lease('');
      if (attrDrag) {
        const d = attrDrag;
        attrDrag = null;
        select(d.nk, d.nid, d.attrId);
        if (d.moved) { dirty = true; pushNow(); }
        drawEdges();
      }
      if (drag) {
        const d = drag;
        drag = null;
        if (d.moved) {
          dirty = true;
          pushNow();
          renderOutline();
          rebuildOutputs(); renderChecks(); renderSchema();
          drawEdges();
        } else {
          const intent = menuEl && menuEl._toggleIntent;
          if (menuEl) menuEl._toggleIntent = null;
          if (intent && intent === d.ntype + '|' + d.id) { hideNodeMenu(true); select(d.ntype, d.id, null); return; }
          select(d.ntype, d.id, null);
          showNodeMenu(d.ntype, d.id);
        }
      }
      if (pan) {
        const wasPan = pan.moved;
        pan = null;
        canvasEl.classList.remove('panning');
        if (!wasPan) {
          hideNodeMenu(true);
          hideEdgeMenu(true);
          select(null);
        }
      }
    }
    function inlineRename(span, old, apply) {
      if (!span) return;
      markup.delete(span.closest('[data-node],[data-attr-node]'));
      span.setAttribute('contenteditable', 'true');
      span.focus();
      const r = document.createRange();
      r.selectNodeContents(span);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      let finished = false;
      const outside = function (ev) {
        if (!span.contains(ev.target)) finish(true);
      };
      document.addEventListener('pointerdown', outside, true);
      const onRenameKey = function (ev) {
        if (ev.isComposing) { ev.stopPropagation(); return; }
        if (ev.key === 'Enter') { ev.preventDefault(); span.blur(); }
        else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
        ev.stopPropagation();
      };
      const stream=e=>{
        if(e.isComposing)return;
        if(!live.active||finished)return;
        const v=span.textContent.trim();
        if(v){apply(v);live.update(true)}
      };
      span.addEventListener('input',stream);
      const finish = function (commit) {
        if (finished) return;
        finished = true;
        span.removeEventListener('input',stream);
        if(live.active&&(!commit||!span.textContent.trim()||span.textContent.trim()===old)){
          apply(old);live.update(true);
        }
        document.removeEventListener('pointerdown', outside, true);
        span.removeEventListener('keydown', onRenameKey);
        span.removeAttribute('contenteditable');
        const v = span.textContent.trim();
        if (commit && v && v !== old) {
          apply(v);
          dirty = true;
          pushNow();
          refresh();
        } else {
          span.textContent = old;
        }
      };
      span.addEventListener('keydown', onRenameKey);
      span.addEventListener('blur', function () { finish(true); }, { once: true });
    }
    function dblClick(e) {
      if(e.defaultPrevented||state.linking||e.target.closest('[contenteditable=true]'))return;
      const attrEl = e.target.closest('[data-attr-node]');
      if (attrEl) {
        const a = findAttrModel(attrEl.dataset.attrId);
        if (!a) return;
        inlineRename(attrEl.querySelector('.er-attr-name'), a.name, function (v) { a.name = v; });
        return;
      }
      const span = e.target.closest('[data-edit-name]');
      if (!span) return;
      const nodeEl = e.target.closest('[data-node]');
      if (!nodeEl) return;
      const n = getNode(nodeEl.dataset.ntype, nodeEl.dataset.node);
      if (!n) return;
      span.textContent = n.name;
      inlineRename(span, n.name, function (v) { n.name = v; });
    }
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
/* standard:start */          if (value && a.children && a.children.length) {
            if (typeof ui !== 'undefined') ui.toast('有子属性的属性不能作为主键', 'warn');
            return;
          }
/* standard:end */          a.key = !!value;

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
/* standard:start */          const other = owner.attributes.some(function (x) { return x.key && x.id !== a.id; });
          if (value && !other) {
            if (typeof ui !== 'undefined') ui.toast('先给这个实体设一个主键，再给子属性设主键', 'warn');
            return;
          }
/* standard:end */          c.key = !!value;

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
          rebuildOutputs();
          renderChecks();
          renderSchema();
          saveDraft();
        }, 180);
      } else {
        clearTimeout(schemaTimer);
        refresh({ keepInspector: true });
      }
    }

    function command(act, btn) {
      const d = btn ? btn.dataset : {};
      switch (act) {
        case 'new': newModel(); break;
        case 'sample':
          live.stop(); attrLayoutCache = {};
          state.model = sampleModel();
          state.selected = null; state.selectedAttr = null;
          autoLayout();
          history.reset();
          setTimeout(function () { fitView(0.42); }, 80);
          setTimeout(function () { fitView(0.42); }, 240);
          ui.toast('已载入示例：选课系统', 'ok');
          break;
        case 'live': live.toggle(); break;
        case 'save': saveModel(); break;
        case 'open': openModal(); break;
        case 'export-json': exportJson(); break;
        case 'export-svg': exportSvg(); break;
        case 'export-png': exportPng(); break;
        case 'copy-schema': {
          if(!DDB.sqlUnlocked())break;
          const txt = schemaTextOf(state.schema);
          if (!txt) { ui.toast('没有可复制的模式', 'warn'); break; }
          io.copy(txt).then(function (ok) {
            ui.toast(ok ? '已复制逻辑模式' : '复制失败，请手动选择', ok ? 'ok' : 'err');
          });
          break;
        }
        case 'export-sql': {
          if (window.DDB && DDB.sqlUnlocked && !DDB.sqlUnlocked()) break;
          const sql = schemaSqlOf(state.schema);
          if (!sql) { ui.toast('没有可导出的 SQL', 'warn'); break; }
          io.download(fileBaseName() + '.sql', sql + '\n', 'application/sql');
          ui.toast('已导出 SQL', 'ok');
          break;
        }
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
          select(btn.dataset.nk || 'entity', btn.dataset.nid, btn.dataset.childId);
          break;
        case 'sel-attr':
          select(d.nk, d.nid, d.attrId);
          break;
        case 'edit-card':
          showCardMenu(d.relId, d.pid, btn.getBoundingClientRect());
          break;
        case 'set-min':
        case 'set-max': {
          const rel = getRel(d.relId);
          if (!rel) break;
          const part = rel.participants.find(function (x) { return x.id === d.pid; });
          if (!part) break;
          if (act === 'set-min') part.min = d.v === '1' ? 1 : 0;
          else part.max = d.v === 'N' ? 'N' : '1';
          commitChange();
          refresh({ keepInspector: true });
          hideEdgeMenu(false);
          (function (relId, pid) {
            setTimeout(function () {
              var lbl = canvasEl.querySelector('[data-act="edit-card"][data-rel-id="' + relId + '"][data-pid="' + pid + '"]');
              if (lbl) showCardMenu(relId, pid, lbl.getBoundingClientRect());
            }, 0);
          })(d.relId, d.pid);
          break;
        }
        case 'set-isa': {
          const isa = getIsa(d.id);
          if (!isa) break;
          const bits = String(d.v).split(',');
          isa.totality = bits[0] === 'p' ? 'p' : 't';
          isa.exclusivity = bits[1] === 'o' ? 'o' : 'e';
          commitChange();
          refresh({ keepInspector: true });
          hideEdgeMenu(false);
          break;
        }
        case 'unlink-isa': {
          const ent = getEntity(d.id);
          if (!ent) break;
          state.model.isas.forEach(function (i) { i.childIds = i.childIds.filter(function (c) { return c !== ent.id; }); });
          pruneEmptyIsas();
          commitChange(); refresh(); ui.toast('已解除继承关系');
          break;
        }
        case 'attr-card': {
          const a = findAttrModel(d.attrId);
          if (!a) break;
          const v = btn.value;
          if (v === 'none') { a.nocard = true; a.multi = false; a.min = 1; }
          else if (v === 'opt' || v === '1') { a.nocard = false; a.multi = false; a.min = 0; }
          else if (v === 'multi1') { a.nocard = false; a.multi = true; a.min = 1; }
          else { a.nocard = false; a.multi = true; a.min = 0; }
          commitChange(); refresh();
          ui.toast(a.nocard ? '已设为普通必填 (1,1)' : (a.multi ? ('已设为多值属性 (' + a.min + ',N)') : '已设为可选单值 (0,1)'));
          break;
        }
        case 'layout':
          pushNow();
          autoLayout();
          if (state.model.entities.length) commitChange();
          break;
        case 'zoom-in': zoomAt(1.15); break;
        case 'zoom-out': zoomAt(1 / 1.15); break;
        case 'zoom-fit': fitView(); break;
        case 'locate':
          select(d.ntype, d.id);
          centerNode(d.ntype, d.id);
          break;
        case 'del-node': select(d.ntype, d.id); delNode(d.ntype, d.id); break;
        case 'add-attr': addAttribute(d.kind === 'rel' ? 'rel' : 'entity', d.id); break;
        case 'add-attr-sel': addAttributeFromSelection(); break;
        case 'add-fk': {
          const ent = getEntity(d.entityId);
          if (!ent) break;
          const pick = root.querySelector('[data-act="fk-pick"][data-entity-id="' + ent.id + '"]');
          if (!pick || !pick.value) { ui.toast('没有可用的外键来源（另一端实体需要主键）', 'warn'); break; }
          const parts = pick.value.split('|');
          const refEntityId = parts[0], refAttrId = parts[1], relId = parts[2];
          const target = getEntity(refEntityId);
          const ref = findAttrById(target, refAttrId);
          if (!target || !ref) break;
          if (!Array.isArray(ent.fks)) ent.fks = [];
          if (ent.fks.some(function (f) { return f.refEntityId === refEntityId && f.refAttrId === refAttrId && f.relId === relId; })) {
            ui.toast('这个外键已经存在', 'warn'); break;
          }
          ent.fks.push({
            id: uid('fk'),
            refEntityId: refEntityId,
            refAttrId: refAttrId,
            relId: relId,
            inPk: keyAttrList(ent).length === 0
          });
          commitChange(); refresh();
          ui.toast('已添加外键 ' + ref.name + ' → ' + target.name, 'ok');
          break;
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
          ui.toast('已删除外键', 'ok');
          break;
        }
        case 'menu-rename': {
          hideNodeMenu();
          const ntype = d.ntype, nid = d.id;
          if (ntype === 'isa') {
            const isa = getIsa(nid);
            if (!isa) break;
            ui.prompt({ title: '重命名泛化', label: '名称', value: isa.name }).then(function (v) {
              if (!v) return;
              isa.name = v;
              commitChange(); refresh();
            });
            break;
          }
          const sel = ntype === 'entity' ? '.er-entity[data-node="' + nid + '"] .er-entity-name' : '.er-rel[data-node="' + nid + '"] .er-rel-title';
          const span = nodesEl.querySelector(sel);
          const node = getNode(ntype, nid);
          if (!span || !node) break;
          span.textContent = node.name;
          inlineRename(span, node.name, function (v) {
            node.name = v;
          });
          break;
        }
        case 'menu-del': hideNodeMenu(); delNode(d.ntype, d.id); break;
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
        case 'del-attr': delAttribute(d.owner, d.ownerId, d.attrId); break;
        case 'add-child': addChild(d.owner, d.ownerId, d.attrId); break;
        case 'del-child': delChild(d.owner, d.ownerId, d.attrId, d.childId); break;
        case 'add-part': addParticipant(d.relId); break;
        case 'del-part': hideEdgeMenu(false); delParticipant(d.relId, d.pid); break;
        case 'del-isa-child': delIsaChild(d.isaId, d.childId); break;
        case 'del-isa': removeIsa(d.id || d.isaId); break;
        default: break;
      }
    }
    function addChild(ownerKind, ownerId, attrId) {
      const owner = ownerKind === 'entity' ? getEntity(ownerId) : getRel(ownerId);
      if (!owner) return;
      const a = owner.attributes.find(function (x) { return x.id === attrId; });
      if (!a) return;
      const firstChild = !a.children.length;
      a.children.push({ id: uid('c'), nocard: true, min: 1, multi: false, name: util.uniqueName('child' + live.suffix, a.children.map(function (c) { return c.name; })), type: 'AUTO' });
      a.composite = true; // 属性上再加属性 → 自动复合
      state.selectedAttr = a.id;
      dirty = true; pushNow(); refresh();
      if(firstChild)ui.toast('已添加子属性，「' + a.name + '」现在是复合属性');
    }
    function delChild(ownerKind, ownerId, attrId, childId) {
      const owner = ownerKind === 'entity' ? getEntity(ownerId) : getRel(ownerId);
      if (!owner) return;
      const a = owner.attributes.find(function (x) { return x.id === attrId; });
      if (!a) return;
      a.children = a.children.filter(function (c) { return c.id !== childId; });

      a.composite = a.children.length > 0;
      state.selectedAttr = a.id;
      dirty = true; pushNow(); refresh();
    }
    function addParticipant(relId) {
      const rel = getRel(relId);
      if (!rel) return;
      const counts = {};
      rel.participants.forEach(function (p) { counts[p.entityId] = (counts[p.entityId] || 0) + 1; });
      const free = state.model.entities.find(function (e) { return !counts[e.id]; }) ||
        state.model.entities.find(function (e) { return (counts[e.id] || 0) < 2; });
      if (!free) { ui.toast('没有可添加的实体了', 'warn'); return; }
      const occ = counts[free.id] || 0;
      rel.participants.push({ id: uid('p'), entityId: free.id, min: 0, max: 'N', role: '' });
      commitChange(); refresh();
      if (occ === 1) ui.toast('已添加自反参与端，建议在右侧设置角色名');
    }
    function delParticipant(relId, pid) {
      const rel = getRel(relId);
      if (!rel) return;
      rel.participants = rel.participants.filter(function (p) { return p.id !== pid; });
      dirty = true; pushNow(); refresh();
    }
    /* 删除整个泛化：子实体自动变回普通实体 */
    function isaWouldCycle(childId, parentId) {
      var cur = parentId, guard = 0;
      while (cur && guard < 64) {
        if (cur === childId) return true;
        var up = state.model.isas.find(function (i) { return i.childIds.indexOf(cur) >= 0; });
        cur = up ? up.parentId : null;
        guard += 1;
      }
      return false;
    }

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
    window.addEventListener('pointercancel', pointerUp);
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
      rebuildOutputs();
      renderNodes();
      drawEdges();
      renderChecks();
      renderSchema();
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
      window.removeEventListener('nkdb:focus',focusResult);
      releaseDraftListeners();
      window.removeEventListener('hashchange',captureReport,true);
      root.removeEventListener("ddb:invite", live.join);
      live.stop();
      nodeSheet?.destroy();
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
      window.removeEventListener('pointercancel', pointerUp);
      clearTimeout(histTimer);
      clearTimeout(draftTimer);draftTimer=null;
      clearTimeout(schemaTimer);
      root.innerHTML = '';
    };
  }

  if (window.DDB && DDB.registerTool) DDB.registerTool('er', { title: 'designER · 关系模型', mount: mount });
})();
