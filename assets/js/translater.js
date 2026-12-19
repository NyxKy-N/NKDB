/* translatER: hand-write the relational schema of an ER model (load a model or type it yourself) */
(function () {
  'use strict';
  var util = DDB.util, ui = DDB.ui, store = DDB.store, esc = util.esc, uid = util.uid;
  var KIND = 'er';

  function sampleModel() {
    function at(id, name, key) { return { id: id, name: name, type: 'VARCHAR(64)', key: !!key }; }
    return {
      version: 1, name: 'Vendita',
      entities: [
        { id: 'e1', type: 'entity', name: 'PuntoVendita', x: 100, y: 100, attributes: [at('a1', 'ID', true), at('a2', 'nomeResponsabile'), at('a3', 'Indirizzo'), at('a4', 'Telefono')] },
        { id: 'e2', type: 'entity', name: 'Cucina', x: 400, y: 100, attributes: [at('a5', 'Nome', true), at('a6', 'Materiale'), at('a7', 'Prezzo'), at('a8', 'tipoStile'), at('a9', 'nomeDesigner'), at('a10', 'Epoca')] },
        { id: 'e3', type: 'entity', name: 'Cliente', x: 700, y: 100, attributes: [at('a11', 'CF', true), at('a12', 'Indirizzo'), at('a13', 'Nome'), at('a14', 'Cognome')] }
      ],
      relationships: [{
        id: 'r1', type: 'relationship', name: 'Ordinare', x: 400, y: 400, attributes: [at('a15', 'modPagamento'), at('a16', 'Data')],
        participants: [
          { id: 'p1', entityId: 'e1', min: 0, max: 'N', role: '' },
          { id: 'p2', entityId: 'e3', min: 0, max: 'N', role: '' },
          { id: 'p3', entityId: 'e2', min: 0, max: 'N', role: '' }
        ]
      }],
      isas: []
    };
  }

  function norm(m) {
    if (!m || typeof m !== 'object') return null;
    var x = util.clone(m);
    x.entities = Array.isArray(x.entities) ? x.entities : [];
    x.relationships = Array.isArray(x.relationships) ? x.relationships : [];
    return x;
  }

  function safeFileBase(name) {
    var v = String(name || '').trim().replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '-');
    return v ? v + '-' : '';
  }

  function fkGroupKey(a) {
    if (!a || !a.fk) return null;
    if (a._fkGroup) return 'manual:' + a._fkGroup;
    if (a._fk && a._fk.group) return 'ref:' + a._fk.group;
    if (a._fk && a._fk.table) return 'tbl:' + sqlName(a._fk.table);
    return null;
  }

  function groupAttrsByFk(attrs) {
    var counts = {};
    (attrs || []).forEach(function (a) {
      var k = fkGroupKey(a);
      if (k) counts[k] = (counts[k] || 0) + 1;
    });
    var groups = {};
    var out = [];
    (attrs || []).forEach(function (a) {
      var k = fkGroupKey(a);
      if (k && counts[k] > 1) {
        if (!groups[k]) {
          groups[k] = { type: 'fkGroup', attrs: [], table: a._fk && a._fk.table ? sqlName(a._fk.table) : '' };
          out.push(groups[k]);
        }
        groups[k].attrs.push(a);
      } else {
        out.push({ type: 'single', attr: a });
      }
    });
    return out;
  }

  function collectTableFkRefs(t) {
    var order = [];
    var byKey = {};
    (t.attrs || []).forEach(function (a) {
      if (!(a._fk && a._fk.table && a._fk.column)) return;
      var target = sqlName(a._fk.table);
      var k = (fkGroupKey(a) || ('col:' + a.name)) + '|' + target;
      if (!byKey[k]) {
        byKey[k] = { target: target, cols: [], refs: [] };
        order.push(byKey[k]);
      }
      byKey[k].cols.push(a.name);
      byKey[k].refs.push(a._fk.column);
    });
    return order;
  }

  function tableNotationParts(t) {
    var attrs = t.attrs || [];
    var pkAttrs = attrs.filter(function (a) { return a.pk; });
    var restAttrs = attrs.filter(function (a) { return !a.pk; });
    var parts = [];
    if (pkAttrs.length === 1) {
      var p = pkAttrs[0];
      parts.push(p.name + '(PK)' + (p.fk ? '(FK)' : '') + (p._uniq ? '(UQ)' : ''));
    } else if (pkAttrs.length > 1) {
      var pkInner = groupAttrsByFk(pkAttrs).map(function (item) {
        if (item.type === 'fkGroup') {
          return '(' + item.attrs.map(function (a) { return a.name; }).join(', ') + ')(FK)';
        }
        return item.attr.name + (item.attr.fk ? '(FK)' : '');
      }).join(', ');
      parts.push('(' + pkInner + ')(PK)');
    }
    groupAttrsByFk(restAttrs).forEach(function (item) {
      if (item.type === 'fkGroup') {
        parts.push('(' + item.attrs.map(function (a) { return a.name; }).join(', ') + ')(FK)');
      } else {
        var a = item.attr;
        parts.push(a.name + (a.fk ? '(FK)' : '') + (a._uniq ? '(UQ)' : ''));
      }
    });
    return parts;
  }

  function textOf(tables, modelName) {
    var list = (tables || []).filter(function (t) { return t.name || t.attrs.length; });
    if (!list.length) return '';
    var lines = [];
    if (modelName) lines.push('-- Relational Schema: ' + modelName, '');
    list.forEach(function (t) {
      lines.push((t.name || '?') + ' (' + tableNotationParts(t).join(', ') + ')');
    });
    var fkLines = [];
    var uqLines = [];
    list.forEach(function (t) {
      collectTableFkRefs(t).forEach(function (f) {
        if (f.cols.length > 1) {
          fkLines.push('  ' + (t.name || '?') + ' (' + f.cols.join(', ') + ') -> ' + f.target + ' (' + f.refs.join(', ') + ')');
        } else {
          fkLines.push('  ' + (t.name || '?') + '.' + f.cols[0] + ' -> ' + f.target + '.' + f.refs[0]);
        }
      });
      var singleUq = t.attrs.filter(function (a) { return a._uniq; }).map(function (a) { return a.name; });
      if (singleUq.length) uqLines.push('  ' + (t.name || '?') + ' (' + singleUq.join(', ') + ')');
      (t._uniqueGroups || []).forEach(function (grp) {
        if (grp && grp.length) uqLines.push('  ' + (t.name || '?') + ' (' + grp.join(', ') + ')');
      });
    });
    if (fkLines.length) lines.push('', 'Foreign Keys:', fkLines.join('\n'));
    if (uqLines.length) lines.push('', 'Unique Constraints:', uqLines.join('\n'));
    return lines.join('\n');
  }

  function ddlType(a) {
    if (a._type) return String(a._type).toUpperCase();
    if (window.ERSCHEMA && ERSCHEMA.inferType) return ERSCHEMA.inferType(a.name);
    return 'VARCHAR(255)';
  }

  function sqlName(name) { return String(name || '').replace(/[^A-Za-z0-9_]+/g, '_').toUpperCase(); }

  /* Real CREATE TABLE DDL: types and grouped FK constraints travel with the translated schema. */
  function ddlOf(tables, modelName) {
    var valid = (tables || []).filter(function (t) { return t.name && t.attrs.length; });
    if (!valid.length) return '';
    var header = ['-- SQL DDL generated by NKDB translatER'];
    if (modelName) header.push('-- Model: ' + modelName);
    var stmts = valid.map(function (t) {
      var name = sqlName(t.name), pkCount = t.attrs.filter(function (a) { return a.pk; }).length, lines = [], fks = [];
      t.attrs.forEach(function (a) {
        var col = '  ' + a.name + ' ' + ddlType(a);
        if (a.pk && pkCount === 1) col += ' PRIMARY KEY';
        if (a._nn && !(a.pk && pkCount === 1)) col += ' NOT NULL';
        if (a._uniq) col += ' UNIQUE';
        lines.push(col);
      });
      if (pkCount > 1) lines.push('  PRIMARY KEY (' + t.attrs.filter(function (a) { return a.pk; }).map(function (a) { return a.name; }).join(', ') + ')');
      (t._uniqueGroups || []).forEach(function (grp) {
        if (grp && grp.length) lines.push('  UNIQUE (' + grp.join(', ') + ')');
      });
      var seenFkNames = {};
      collectTableFkRefs(t).forEach(function (f) {
        var base = 'fk_' + String(t.name).toLowerCase() + '_' + String(f.cols.length > 1 ? f.target : f.cols[0]).toLowerCase();
        seenFkNames[base] = (seenFkNames[base] || 0) + 1;
        var cname = seenFkNames[base] > 1 ? base + '_' + seenFkNames[base] : base;
        fks.push('  CONSTRAINT ' + cname + ' FOREIGN KEY (' + f.cols.join(', ') + ') REFERENCES ' + f.target + ' (' + f.refs.join(', ') + ')');
      });
      if (fks.length) lines = lines.concat(fks);
      return 'CREATE TABLE ' + name + ' (\n' + lines.join(',\n') + '\n);';
    });
    return header.join('\n') + '\n\n' + stmts.join('\n\n');
  }

  function markdownOf(tables, modelName) {
    var valid = (tables || []).filter(function (t) { return t.name || t.attrs.length; });
    if (!valid.length) return '';
    var out = ['# Relational Schema' + (modelName ? ': ' + modelName : ''), ''];
    var plain = valid.map(function (t) { return (t.name || '?') + ' (' + tableNotationParts(t).join(', ') + ')'; }).join('\n');
    out.push('```text', plain, '```', '');
    valid.forEach(function (t) {
      var attrs = t.attrs || [];
      var pkAttrs = attrs.filter(function (a) { return a.pk; });
      var restAttrs = attrs.filter(function (a) { return !a.pk; });
      var segs = [];
      if (pkAttrs.length === 1) {
        var p = pkAttrs[0];
        segs.push('<u>' + p.name + '</u><sup>PK' + (p.fk ? ', FK' : '') + '</sup>');
      } else if (pkAttrs.length > 1) {
        var pkList = groupAttrsByFk(pkAttrs).map(function (item) {
          if (item.type === 'fkGroup') {
            return '(<u>' + item.attrs.map(function (a) { return a.name; }).join(', ') + '</u>)<sup>FK</sup>';
          }
          return '<u>' + item.attr.name + '</u>' + (item.attr.fk ? '<sup>FK</sup>' : '');
        }).join(', ');
        segs.push('(' + pkList + ')<sup>PK</sup>');
      }
      groupAttrsByFk(restAttrs).forEach(function (item) {
        if (item.type === 'fkGroup') {
          segs.push('(' + item.attrs.map(function (a) { return a.name; }).join(', ') + ')<sup>FK</sup>');
        } else {
          var a = item.attr;
          segs.push(a.name + (a.fk ? '<sup>FK</sup>' : '') + (a._uniq ? '<sup>UQ</sup>' : ''));
        }
      });
      out.push('- **' + (t.name || '?') + '** (' + segs.join(', ') + ')');
    });
    var fkLines = [];
    valid.forEach(function (t) {
      collectTableFkRefs(t).forEach(function (f) {
        if (f.cols.length > 1) {
          fkLines.push('- `' + (t.name || '?') + ' (' + f.cols.join(', ') + ')` -> `' + f.target + ' (' + f.refs.join(', ') + ')`');
        } else {
          fkLines.push('- `' + (t.name || '?') + '.' + f.cols[0] + '` -> `' + f.target + '.' + f.refs[0] + '`');
        }
      });
    });
    if (fkLines.length) out.push('', '## Foreign Keys', '', fkLines.join('\n'));
    if (window.DDB && DDB.sqlUnlocked && DDB.sqlUnlocked()) {
      var ddl = ddlOf(tables, modelName);
      if (ddl) out.push('', '## SQL DDL', '', '```sql', ddl, '```');
    }
    return out.join('\n');
  }

  function mount(root) {
    var state = { model: null, tables: [], issues: [], checked: false, outMode: 'schema' };
    root.innerHTML = [
      '<div class="tool tr-tool">',
      '<div class="tool-bar">',
      '<div class="tool-title">translatER <span class="tool-mode">ER → schema</span></div>',
      '<details class="dd-file-menu"><summary class="btn btn--sm dd-file-sum" aria-label="File"><span>File</span><i class="df-caret">▾</i></summary>',
      '<div class="dd-file-pop">',
      '<button type="button" class="btn btn--sm" data-tr="new">New</button>',
      '<button type="button" class="btn btn--sm" data-tr="sample">Sample ER</button>',
      '<button type="button" class="btn btn--sm" data-tr="open">Open saved ER</button>',
      '<button type="button" class="btn btn--sm" data-tr="import">Import JSON</button>',
      '</div></details>',
      '<span class="sep" data-sql-feature="translate"></span>',
      '<button class="btn btn--sm btn--primary" data-tr="translate" data-sql-feature="translate">Translate</button>',
      '<span class="spacer"></span>',
      '<button class="btn btn--sm" data-tr="done">Done</button>',
      '</div>',
      '<div class="tr-body">',
      '<section class="tr-pane tr-src"><div class="tr-pane-head"><h2>Source ER model</h2><span class="tr-badge" id="trModelName">—</span></div><div class="tr-src-body" id="trSrc"></div></section>',
      '<section class="tr-pane tr-editor-pane"><div class="tr-pane-head"><h2>Relational schema</h2><div class="tr-head-actions">',
      '<button class="btn btn--sm" data-tr="add-table">+ Table</button>',
      '<button class="btn btn--sm" data-tr="copy">Copy</button>',
      '<button class="btn btn--sm" data-tr="download">Download</button>',
      '<button class="btn btn--sm" data-tr="download-sql" data-sql-feature="export-sql" title="Download SQL DDL">SQL</button>',
      '<button class="btn btn--sm" data-tr="download-md" title="Download Markdown">MD</button>',
      '</div></div>',
      '<div class="tr-table-list" id="trTables"></div>',
      '<div class="tr-done" id="trDone"></div>',
      '<div class="tr-out-wrap" id="trOutWrap">',
      '  <div class="tr-out-bar">',
      '    <div class="tr-out-tabs" role="tablist">',
      '      <button type="button" class="tr-out-tab active" data-tr-out="schema" role="tab" aria-selected="true">Schema</button>',
      '      <button type="button" class="tr-out-tab" data-tr-out="sql" data-sql-feature="sql-ddl" role="tab" aria-selected="false">SQL DDL</button>',
      '    </div>',
      '    <button type="button" class="btn btn--sm" data-tr="copy">Copy</button>',
      '  </div>',
      '  <div class="tr-out-schema" id="trOutSchema"></div>',
      '  <pre class="tr-out tr-out-sql hidden" id="trOutSql" data-sql-feature="sql-ddl"></pre>',
      '</div>',
      '</section></div></div>',
      '<div class="tr-chip-menu" id="trMenu" hidden></div>'
    ].join('');
    var $ = function (s) { return root.querySelector(s); };
    var srcEl = $('#trSrc'), tablesEl = $('#trTables'), doneEl = $('#trDone'), outSchemaEl = $('#trOutSchema'), outSqlEl = $('#trOutSql'), nameEl = $('#trModelName'), menuEl = $('#trMenu');
    var CHIP_POP = { scale: 0.92, shift: 0.28, open: 200, close: 145 };

    function tableById(id) { return state.tables.filter(function (t) { return t.id === id; })[0] || null; }
    function names() {
      var out = [];
      if (!state.model) return out;
      state.model.entities.forEach(function (e) { out.push({ name: e.name || '', kind: 'entity', attrs: e.attributes || [] }); });
      state.model.relationships.forEach(function (r) { out.push({ name: r.name || '', kind: 'relationship', attrs: r.attributes || [] }); });
      return out.filter(function (x) { return x.name; });
    }
    function match(name) {
      var up = String(name || '').trim().toUpperCase();
      if (!up) return null;
      var all = names();
      for (var i = 0; i < all.length; i++) if (all[i].name.toUpperCase() === up) return all[i];
      return null;
    }

    function renderSrc() {
      nameEl.textContent = state.model ? (state.model.name || '—') : '—';
      if (!state.model) {
        srcEl.innerHTML = '<div class="tr-empty"><b>No model loaded yet</b><span>' + WS.t('Open an ER model from File or add a table.', 'Apri un modello ER dal menu File o aggiungi una tabella.', '从文件菜单打开 ER 模型，或直接新建一张表。') + '</span></div>';
        return;
      }
      var html = '';
      state.model.entities.forEach(function (e) {
        html += '<div class="tr-src-block"><div class="tr-src-head"><span class="tr-src-kind">Entity</span><b>' + esc(e.name) + '</b></div><div class="tr-src-attrs">' +
          ((e.attributes || []).map(function (a) { return '<span class="tr-src-attr' + (a.key ? ' pk' : '') + '">' + esc(a.name) + (a.key ? '<i>PK</i>' : '') + '</span>'; }).join('') || '<span class="tr-dim">no attributes</span>') + '</div></div>';
      });
      state.model.relationships.forEach(function (r) {
        var parts = (r.participants || []).map(function (p) {
          var e = state.model.entities.filter(function (x) { return x.id === p.entityId; })[0];
          return (e ? e.name : '?') + '(' + p.min + ',' + p.max + ')';
        });
        html += '<div class="tr-src-block"><div class="tr-src-head"><span class="tr-src-kind rel">Relationship</span><b>' + esc(r.name || '(unnamed relationship)') + '</b></div><div class="tr-src-attrs">' +
          (parts.map(function (p) { return '<span class="tr-src-attr">' + esc(p) + '</span>'; }).join('') || '<span class="tr-dim">no participants</span>') +
          ((r.attributes || []).map(function (a) { return '<span class="tr-src-attr">' + esc(a.name) + '</span>'; }).join('')) + '</div></div>';
      });
      srcEl.innerHTML = html || '<div class="tr-empty"><b>The model is empty</b></div>';
    }

    function addTable(name) { var t = { id: uid('t'), name: name || '', attrs: [] }; state.tables.push(t); state.checked = false; return t; }
    function addAttrs(t, raw) {
      String(raw || '').split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (n) {
        if (t.attrs.some(function (a) { return a.name.toUpperCase() === n.toUpperCase(); })) return;
        t.attrs.push({ id: uid('a'), name: n, pk: false, fk: false });
      });
      state.checked = false;
      orderAttrs(t);
    }
    function orderAttrs(t) {
      var pk = [], fk = [], rest = [];
      (t.attrs || []).forEach(function (a, i) {
        a._ord = typeof a._ord === 'number' ? a._ord : i;
        if (a.pk) pk.push(a); else if (a.fk) fk.push(a); else rest.push(a);
      });
      pk.sort(function (a, b) { return a._ord - b._ord; });
      fk.sort(function (a, b) { return a._ord - b._ord; });
      rest.sort(function (a, b) { return a._ord - b._ord; });
      t.attrs = pk.concat(fk, rest);
    }

    function chips(t) {
      if (!t.attrs.length) return '';
      return t.attrs.map(function (a) {
        return '<button type="button" class="tr-chip' + (a.pk ? ' pk' : '') + (a.fk ? ' fk' : '') + '" data-chip="' + a.id + '" data-table="' + t.id + '">' + esc(a.name) + (a.fk ? '<i>(FK)</i>' : '') + '</button>';
      }).join('');
    }
    const boundInputs=new WeakSet();
    function renderTables() {
      if(window.nkNodes){
        nkNodes.tables(tablesEl,state.tables,match,WS.t);
        bind();
        requestAnimationFrame(pkLines);
        return;
      }
      if (!state.tables.length) {
        tablesEl.innerHTML = '<div class="tr-empty tr-empty-editor"><b>No tables yet</b><span>' + WS.t('Add a table and enter its name.', 'Aggiungi una tabella e inserisci il nome.', '添加表后输入表名。') + '</span></div>';
        requestAnimationFrame(pkLines); return;
      }
      tablesEl.innerHTML = state.tables.map(function (t, i) {
        var m = match(t.name);
        return '<div class="tr-table" data-table="' + t.id + '"><div class="tr-table-head"><span class="tr-table-idx">' + (i + 1) + '</span>' +
          '<input class="tr-table-name" data-table-name="' + t.id + '" value="' + esc(t.name) + '" placeholder="table name (entity name)" spellcheck="false">' +
          (m ? '<span class="tr-match">= ' + esc(m.name) + '</span>' : '') +
          '<button class="btn btn--sm tr-del-table" data-del-table="' + t.id + '">Delete</button></div>' +
          '<div class="tr-paren">(<div class="tr-chips" data-chips="' + t.id + '">' + chips(t) + '<span class="tr-pk-line"></span></div>' +
          '<input class="tr-attr-input" data-attr-input="' + t.id + '" placeholder="attributes, comma separated, Enter to add" spellcheck="false">)</div></div>';
      }).join('');
      bind();
      requestAnimationFrame(pkLines);
    }

    function bind() {
      tablesEl.querySelectorAll('[data-table-name]').forEach(function (inp) {
        if(boundInputs.has(inp))return;
        boundInputs.add(inp);
        inp.addEventListener('input', function () {
          var t = tableById(inp.getAttribute('data-table-name')); if (!t) return;
          t.name = inp.value; state.checked = false; clear(); DDB.room.change('translater');
        });
        inp.addEventListener('change', function () { commit(tableById(inp.getAttribute('data-table-name')), inp); });
        inp.addEventListener('keydown', function (e) {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          var t = tableById(inp.getAttribute('data-table-name')); if (!t) return;
          commit(t, inp);
          var next = tablesEl.querySelector('[data-attr-input="' + t.id + '"]'); if (next) next.focus();
        });
      });
      tablesEl.querySelectorAll('[data-attr-input]').forEach(function (inp) {
        if(boundInputs.has(inp))return;
        boundInputs.add(inp);
        inp.addEventListener('keydown', function (e) {
          if (e.key !== 'Enter' && e.key !== ',') return;
          e.preventDefault();
          var t = tableById(inp.getAttribute('data-attr-input')); if (!t) return;
          var raw = inp.value + (e.key === ',' ? ',' : '');
          addAttrs(t, raw); inp.value = '';
          renderTables(); renderOut();
          var again = tablesEl.querySelector('[data-attr-input="' + t.id + '"]'); if (again) again.focus();
        });
        inp.addEventListener('blur', function () {
          var t = tableById(inp.getAttribute('data-attr-input'));
          if (!t || !inp.value.trim()) return;
          addAttrs(t, inp.value); inp.value = ''; renderTables(); renderOut();
        });
      });
      tablesEl.querySelectorAll('[data-chip]').forEach(function (chip) {
        if(boundInputs.has(chip))return;
        boundInputs.add(chip);
        chip.addEventListener('dblclick', function (e) {
          e.preventDefault(); e.stopPropagation();
          var t = tableById(chip.getAttribute('data-table')); if (!t) return;
          var a = t.attrs.filter(function (x) { return x.id === chip.getAttribute('data-chip'); })[0]; if (!a) return;
          hideMenu();
          ui.prompt({ title: 'Rename attribute', label: 'Name', value: a.name }).then(function (v) {
            if (v == null) return;
            var name = String(v).trim();
            if (!name) return;
            a.name = name; state.checked = false;
            renderTables(); renderOut(); clear();
          });
        });
        chip.addEventListener('click', function (e) {
          e.stopPropagation();
          var t = tableById(chip.getAttribute('data-table')); if (!t) return;
          var a = t.attrs.filter(function (x) { return x.id === chip.getAttribute('data-chip'); })[0]; if (!a) return;
          if (menuFor && menuFor.t === t && menuFor.a === a && !menuEl.hidden) { hideMenu(); return; }
          openMenu(t, a, chip);
        });
      });
      tablesEl.querySelectorAll('[data-del-table]').forEach(function (b) {
        if(boundInputs.has(b))return;
        boundInputs.add(b);
        b.addEventListener('click', function () {
          var tid = b.getAttribute('data-del-table');
          var tb = tableById(tid);
          ui.confirm({ title: 'Delete table', message: 'Delete table "' + (tb ? tb.name : '') + '"? Its attributes will be removed too.', okLabel: 'Delete', danger: true }).then(function (ok) {
            if (!ok) return;
            state.tables = state.tables.filter(function (t) { return t.id !== tid; });
            state.checked = false; renderTables(); renderOut(); clear();
          });
        });
      });
    }

    function commit(t, inp) {
      if (!t) return;
      var raw = String(t.name || '').trim(); if (!raw) return;
      var m = match(raw);
      t.name = (m ? m.name : raw).toUpperCase();
      inp.value = t.name;
      renderTables(); renderOut(); clear();
    }

    function pkLines() {
      tablesEl.querySelectorAll('.tr-chips').forEach(function (box) {
        var line = box.querySelector('.tr-pk-line'); if (!line) return;
        var chipsEl = Array.prototype.slice.call(box.querySelectorAll('.tr-chip.pk'));
        box.classList.remove('is-pk-wrapped');
        if (!chipsEl.length) { line.style.display = 'none'; return; }
        var b = box.getBoundingClientRect(), f = chipsEl[0].getBoundingClientRect(), l = chipsEl[chipsEl.length - 1].getBoundingClientRect();
        if (Math.abs(l.top - f.top) > 6) {
          line.style.display = 'none';
          box.classList.add('is-pk-wrapped');
          return;
        }
        line.style.display = 'block';
        line.style.left = (f.left - b.left) + 'px';
        line.style.width = Math.max(10, l.right - f.left) + 'px';
        line.style.top = (f.bottom - b.top + 3) + 'px';
      });
    }

    var menuFor = null;
    function openMenu(t, a, anchor) {
      menuFor = { t: t, a: a };
      menuEl.hidden = false;
      var fkCount = (t.attrs || []).filter(function (x) { return x.fk; }).length;
      menuEl.innerHTML = '<div class="tr-chip-menu-head">' + esc(a.name) + '</div>' +
        '<button type="button" class="tr-menu-item' + (a.pk ? ' on' : '') + '" data-chip-act="pk">' + (a.pk ? 'Unset PK' : 'Set PK') + '</button>' +
        '<button type="button" class="tr-menu-item' + (a.fk ? ' on' : '') + '" data-chip-act="fk">' + (a.fk ? 'Unset FK' : 'Set FK') + '</button>' +
        (a.fk && fkCount > 1 ? '<button type="button" class="tr-menu-item' + (a._fkGroup ? ' on' : '') + '" data-chip-act="fk-group">' + (a._fkGroup ? 'Ungroup FK (' + esc(a._fkGroup) + ')' : 'Group FK') + '</button>' : '') +
        '<button type="button" class="tr-menu-item danger" data-chip-act="del">Delete attribute</button>';
      menuEl.hidden = false;
      var r = anchor.getBoundingClientRect();
      var mw = menuEl.offsetWidth || 210, mh = menuEl.offsetHeight || 150;
      var left = Math.min(Math.max(10, r.left - 6), window.innerWidth - mw - 10);
      var below = r.bottom + 8;
      var above = r.top - mh - 8;
      var top = (below + mh <= window.innerHeight - 10) ? below : above;
      top = Math.max(10, Math.min(top, window.innerHeight - mh - 10));
      menuEl.style.left = left + 'px';
      menuEl.style.top = top + 'px';
      menuEl.classList.remove('open');
      menuEl._anchor = anchor;
      if (ui.popFrom) ui.popFrom(menuEl, anchor, 'open', null, CHIP_POP);
    }
    function hideMenu(immediate) {
      if (!menuEl || menuEl.hidden) return;
      const anchor = menuEl._anchor || null;
      menuFor = null;
      menuEl.classList.remove('open');
      if (immediate === true || !ui.popFrom) { menuEl.hidden = true; return; }
      ui.popFrom(menuEl, anchor, 'close', function () { menuEl.hidden = true; }, CHIP_POP);
    }
    menuEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-chip-act]'); if (!b || !menuFor) return;
      var act = b.getAttribute('data-chip-act'), t = menuFor.t, a = menuFor.a;
      if (act === 'pk') { a.pk = !a.pk; if (a.pk) a._ord = Date.now(); }
      else if (act === 'fk') { a.fk = !a.fk; if (!a.fk) a._fkGroup = ''; if (a.fk) a._ord = Date.now(); }
      else if (act === 'fk-group') {
        if (a._fkGroup) {
          a._fkGroup = '';
        } else {
          hideMenu();
          ui.prompt({ title: 'Composite FK group', label: 'Group name (same label groups FK attributes together)', value: a._fkGroup || 'FK1' }).then(function (v) {
            if (v == null) return;
            var g = String(v).trim();
            if (!g) return;
            a._fkGroup = g; state.checked = false;
            renderTables(); renderOut(); clear();
          });
          return;
        }
      }
      else if (act === 'del') {
        hideMenu();
        ui.confirm({ title: 'Delete attribute', message: 'Delete attribute "' + a.name + '"?', okLabel: 'Delete', danger: true }).then(function (ok) {
          if (!ok) return;
          t.attrs = t.attrs.filter(function (x) { return x.id !== a.id; });
          orderAttrs(t); state.checked = false; renderTables(); renderOut(); clear();
        });
        return;
      }
      orderAttrs(t); state.checked = false; hideMenu(); renderTables(); renderOut(); clear();
    });
    root.addEventListener('click', function (e) {
      if (!menuEl.hidden && !e.target.closest('#trMenu') && !e.target.closest('[data-chip]')) hideMenu();
    });

    function translateAll() {
      if (!state.model || !state.model.entities || !state.model.entities.length) { ui.toast('Load an ER model first', 'warn'); return; }
      var built;
      try { built = ERSCHEMA.build(state.model); } catch (e) { ui.toast('Translate failed', 'err'); return; }
      const previousTables=state.tables.filter(t=>t.name||t.attrs.length);
      const generated = (built.tables || []).map(function (t) {
        var tb = { id: uid('t'), name: String(t.name || '').toUpperCase(), attrs: [], _uniqueGroups: (t.uniqueGroups || []).slice() };
        (t.columns || []).forEach(function (c) {
          tb.attrs.push({
            id: uid('a'),
            name: c.name,
            pk: !!c.pk,
            fk: !!c.fk,
            _uniq: !!c.uniq,
            _type: c.type || '',
            _nn: !!c.nn,
            _fk: (c.fk && typeof c.fk === 'object') ? { table: c.fk.table || '', column: c.fk.column || '', group: c.fk.group || '' } : null,
            _ord: tb.attrs.length
          });
        });
        orderAttrs(tb);
        return tb;
      });
      if(previousTables.length){
        const byName=new Map(previousTables.map(t=>[t.name.toLowerCase(),t]));
        const changes=generated.filter(t=>JSON.stringify(t.attrs.map(x=>x.name))!==JSON.stringify(byName.get(t.name.toLowerCase())?.attrs.map(x=>x.name))).map(x=>x.name);
        const choice=prompt(WS.t('1 Merge new fields · 2 Replace · Cancel to keep current','1 Unisci nuovi campi · 2 Sostituisci · Annulla per mantenere','1 合并新字段 · 2 全部替换 · 取消保留原模式')+'\nΔ '+changes.join(', '),'1');
        if(choice!=='1'&&choice!=='2')return;
        if(choice==='1'){
          for(const table of generated){
            const old=byName.get(table.name.toLowerCase());
            if(!old)previousTables.push(table);
            else for(const col of table.attrs)if(!old.attrs.some(a=>a.name===col.name))old.attrs.push(col);
          }
          state.tables=previousTables;
        }else state.tables=generated;
      }else state.tables=generated;
      state.checked = false;
      renderTables(); renderOut(); clear();
      ui.toast('Translated ' + state.tables.length + ' tables', 'ok');
    }

    function attrHtml(a) {
      var cls = ['tr-rel-attr'];
      if (a.pk) cls.push('tr-rel-pk');
      if (a.fk) cls.push('tr-rel-fk');
      var tip = a._fk && a._fk.table ? (' title="FK → ' + esc(sqlName(a._fk.table) + '.' + a._fk.column) + '"') : '';
      var tags = '';
      if (!a.pk && a.fk) tags += '<sup>(FK)</sup>';
      else if (a.pk && a.fk) tags += '<sup>(FK)</sup>';
      if (a._uniq) tags += '<sup>UQ</sup>';
      return '<span class="' + cls.join(' ') + '"' + tip + '>' + esc(a.name) + tags + '</span>';
    }

    function renderOut(animateSwitch, initial) {
      DDB.room.change('translater');
      if(!DDB.room.guest)DDB.draft.save('translater', {model:state.model,tables:state.tables,sql:isSqlUnlocked()?ddlOf(state.tables,state.model?.name):''}, initial);
      var modelName = state.model ? state.model.name : '';
      var valid = state.tables.filter(function (t) { return t.name || t.attrs.length; });
      if (!valid.length) {
        outSchemaEl.innerHTML = '<div class="tr-out-empty">(empty)</div>';
      } else {
        var relHtml = valid.map(function (t) {
          var attrs = t.attrs || [];
          var pkAttrs = attrs.filter(function (a) { return a.pk; });
          var restAttrs = attrs.filter(function (a) { return !a.pk; });
          var segs = [];
          if (pkAttrs.length === 1) {
            var p = pkAttrs[0];
            var pTip = p._fk && p._fk.table ? (' title="FK → ' + esc(sqlName(p._fk.table) + '.' + p._fk.column) + '"') : '';
            segs.push('<span class="tr-rel-attr tr-rel-pk' + (p.fk ? ' tr-rel-fk' : '') + '"' + pTip + '>' + esc(p.name) + '<span class="tr-rel-tag">(PK)' + (p.fk ? '(FK)' : '') + '</span></span>');
          } else if (pkAttrs.length > 1) {
            var pkInner = groupAttrsByFk(pkAttrs).map(function (item) {
              if (item.type === 'fkGroup') {
                var inner = item.attrs.map(function (a) { return '<span class="tr-rel-attr tr-rel-pk tr-rel-fk">' + esc(a.name) + '</span>'; }).join('<span class="tr-rel-sep">, </span>');
                return '<span class="tr-rel-fk-grp">(<span class="tr-rel-grp-in">' + inner + '</span>)<span class="tr-rel-tag">(FK)</span></span>';
              }
              return attrHtml(item.attr);
            }).join('<span class="tr-rel-sep">, </span>');
            segs.push('<span class="tr-rel-pk-grp">(<span class="tr-rel-grp-in">' + pkInner + '</span>)<span class="tr-rel-tag">(PK)</span></span>');
          }
          groupAttrsByFk(restAttrs).forEach(function (item) {
            if (item.type === 'fkGroup') {
              var gTip = item.table ? (' title="FK → ' + esc(item.table + ' (' + item.attrs.map(function (a) { return a._fk ? a._fk.column : a.name; }).join(', ') + ')') + '"') : '';
              var inner = item.attrs.map(function (a) { return '<span class="tr-rel-attr tr-rel-fk">' + esc(a.name) + '</span>'; }).join('<span class="tr-rel-sep">, </span>');
              segs.push('<span class="tr-rel-fk-grp"' + gTip + '>(<span class="tr-rel-grp-in">' + inner + '</span>)<span class="tr-rel-tag">(FK)</span></span>');
            } else {
              var a = item.attr;
              var aTip = a._fk && a._fk.table ? (' title="FK → ' + esc(sqlName(a._fk.table) + '.' + a._fk.column) + '"') : '';
              segs.push('<span class="tr-rel-attr' + (a.fk ? ' tr-rel-fk' : '') + '"' + aTip + '>' + esc(a.name) + (a.fk ? '<span class="tr-rel-tag">(FK)</span>' : '') + (a._uniq ? '<span class="tr-rel-tag">(UQ)</span>' : '') + '</span>');
            }
          });
          return '<div class="tr-rel-line"><span class="tr-rel-name">' + esc(t.name || '?') + '</span> <span class="tr-rel-p">(</span>' + segs.join('<span class="tr-rel-sep">, </span>') + '<span class="tr-rel-p">)</span></div>';
        }).join('');
        var fkRows = [];
        var uqRows = [];
        valid.forEach(function (t) {
          collectTableFkRefs(t).forEach(function (f) {
            if (f.cols.length > 1) {
              fkRows.push('<div><code>' + esc((t.name || '?') + ' (' + f.cols.join(', ') + ')') + '</code> → <code>' + esc(f.target + ' (' + f.refs.join(', ') + ')') + '</code></div>');
            } else {
              fkRows.push('<div><code>' + esc((t.name || '?') + '.' + f.cols[0]) + '</code> → <code>' + esc(f.target + '.' + f.refs[0]) + '</code></div>');
            }
          });
          var sUq = t.attrs.filter(function (a) { return a._uniq; }).map(function (a) { return a.name; });
          if (sUq.length) uqRows.push('<div><code>' + esc((t.name || '?') + ' (' + sUq.join(', ') + ')') + '</code></div>');
          (t._uniqueGroups || []).forEach(function (grp) {
            if (grp && grp.length) uqRows.push('<div><code>' + esc((t.name || '?') + ' (' + grp.join(', ') + ')') + '</code></div>');
          });
        });
        outSchemaEl.innerHTML = relHtml +
          (fkRows.length ? '<div class="tr-out-meta"><b>Foreign keys</b>' + fkRows.join('') + '</div>' : '') +
          (uqRows.length ? '<div class="tr-out-meta"><b>Unique</b>' + uqRows.join('') + '</div>' : '');
      }
      var ddl = isSqlUnlocked()?ddlOf(state.tables, modelName):'';
      outSqlEl.textContent = ddl || '-- (empty)';
      outSqlEl.classList.toggle('is-empty', !ddl);
      var targetEl = state.outMode === 'sql' ? outSqlEl : outSchemaEl;
      if (animateSwitch && ui.switchPanel) {
        ui.switchPanel([outSchemaEl, outSqlEl], targetEl);
      } else {
        outSchemaEl.classList.toggle('hidden', state.outMode !== 'schema');
        outSqlEl.classList.toggle('hidden', state.outMode !== 'sql');
      }
      root.querySelectorAll('[data-tr-out]').forEach(function (tab) {
        var on = tab.getAttribute('data-tr-out') === state.outMode;
        tab.classList.toggle('active', on);
        tab.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    }
    function clear() { state.issues = []; state.checked = false; /* standard:start */ if(window.nkTools)nkTools.validation(doneEl,null,WS.t);else doneEl.innerHTML = ''; /* standard:end */ }

    function validate() {
      var iss = [], seen = {}, idx = names();
      state.tables.forEach(function (t, i) {
        var label = t.name || ('Table ' + (i + 1)), up = (t.name || '').toUpperCase();
        if (!t.name) iss.push({ lv: 'err', msg: 'Table ' + (i + 1) + ' has no name.' });
        else if (seen[up]) iss.push({ lv: 'err', msg: 'Table name "' + t.name + '" is duplicated.' });
        seen[up] = true;
        if (state.model && !match(t.name)) iss.push({ lv: 'warn', msg: 'Table "' + label + '" has no matching entity or relationship in the ER model (case-insensitive).' });
        if (!t.attrs.length) iss.push({ lv: 'err', msg: 'Table "' + label + '" has no attributes yet.' });
        var as = {};
        t.attrs.forEach(function (a) {
          var au = (a.name || '').toUpperCase();
          if (!a.name) iss.push({ lv: 'err', msg: 'Table "' + label + '" contains an empty attribute name.' });
          else if (as[au]) iss.push({ lv: 'err', msg: 'Table "' + label + '": attribute "' + a.name + '" is duplicated.' });
          as[au] = true;
        });
        if (!t.attrs.some(function (a) { return a.pk; })) iss.push({ lv: 'warn', msg: 'Table "' + label + '" has no primary key (PK) yet.' });
        /* 与 ER 模型对比：多出的属性报错（FK 属性名例外），缺少的属性报错 */
        var m = state.model ? match(t.name) : null;
        if (m && m.attrs && m.attrs.length) {
          var modelNames = {};
          m.attrs.forEach(function (ma) { modelNames[String(ma.name || '').toUpperCase()] = ma.name; });
          var own = {};
          t.attrs.forEach(function (a) {
            var au = String(a.name || '').toUpperCase();
            own[au] = true;
            if (!modelNames[au] && !a.fk) iss.push({ lv: 'err', msg: 'Table "' + label + '": attribute "' + a.name + '" does not exist in the ER entity/relationship. (FK columns are exempt.)' });
          });
          Object.keys(modelNames).forEach(function (k) {
            if (!own[k]) iss.push({ lv: 'err', msg: 'Table "' + label + '" is missing attribute "' + modelNames[k] + '" from the ER model.' });
          });
        }
      });
      if (state.model) {
        var miss = idx.filter(function (x) { return !state.tables.some(function (t) { return t.name.toUpperCase() === x.name.toUpperCase(); }); });
        if (miss.length) iss.push({ lv: 'info', msg: 'The model has ' + miss.length + ' names not present in the schema: ' + miss.map(function (x) { return x.name; }).join(', ') + '.' });
      }
      if (!state.tables.length) iss.push({ lv: 'err', msg: 'No tables yet — press + Table or import a model.' });
      return iss;
    }

    function renderDone() {
      if(window.nkTools)return nkTools.validation(doneEl,state.checked?state.issues:null,WS.t);
      if (!state.checked) { doneEl.innerHTML = ''; return; }
      var errs = state.issues.filter(function (x) { return x.lv === 'err'; }).length;
      var warns = state.issues.filter(function (x) { return x.lv === 'warn'; }).length;
      var head = errs ? '<div class="tr-done-head err">Errors: ' + errs + '' + (warns ? ', ' + warns + ' warnings' : '') + '</div>'
        : warns ? '<div class="tr-done-head warn">No errors, ' + warns + ' warnings</div>'
          : '<div class="tr-done-head ok">Looks good — ready to export</div>';
      doneEl.innerHTML = head + '<ul class="tr-issues">' + state.issues.map(function (x) {
        return '<li class="tr-issue ' + x.lv + '"><span class="tr-dot"></span><span>' + esc(x.msg) + '</span></li>';
      }).join('') + '</ul>';
    }

    function loadModel(m) {
      if(DDB.room.active){
        ui.toast(WS.t('Shared source follows designER','La sorgente segue designER','协作时源模型跟随 designER'),'warn');
        return;
      }
      state.model = norm(m);
      state.tables = [];
      addTable('');
      state.checked = false;
      renderSrc(); renderTables(); renderOut(); clear();
    }

    function openSaved() {
      var list = store.list(KIND);
      if (!list.length) { ui.toast('No saved ER models yet — save one in designER first', 'warn'); return; }
      var m = ui.modal({
        title: 'Open saved ER model', wide: true,
        body: '<div class="store-list">' + list.map(function (r) {
          return '<div class="store-item"><div><div class="si-name">' + esc(r.name) + '</div><div class="si-meta">' + util.fmtAgo(r.savedAt) + '</div></div>' +
          '<div class="si-actions"><button class="btn btn--sm btn--primary" data-open="' + esc(r.name) + '">Load</button></div></div>';
        }).join('') + '</div>',
        actions: [{ label: 'Close', onClick: function (close) { close(); } }]
      });
      m.querySelectorAll('[data-open]').forEach(function (b) {
        b.addEventListener('click', function () {
          var rec = store.load(KIND, b.getAttribute('data-open'));
          if (!rec) { ui.toast('Could not read the model', 'err'); return; }
          if(DDB.room.active)return loadModel(rec.model);
          loadModel(rec.model);
          ui.toast('Loaded: ' + b.getAttribute('data-open'), 'ok');
          var c = m.querySelector('.icon-btn'); if (c) c.click();
        });
      });
    }

    async function importJson() {
      var f = await DDB.io.pickFile('.json,.er,application/json');
      if (!f) return;
      try {
        var data = JSON.parse(f.text);
        if (window.DDB_ER_ADAPT) data = window.DDB_ER_ADAPT(data);
        var model = norm(data && data.model ? data.model : data);
        if (!model || (!model.entities.length && !model.relationships.length)) { ui.toast('This JSON does not contain an ER model', 'err'); return; }
        model.name = model.name || f.name.replace(/\.json$/i, '');
        if(DDB.room.active)return ui.toast(WS.t('Shared source follows designER','La sorgente segue designER','协作时源模型跟随 designER'),'warn');
        loadModel(model);
        ui.toast('Imported: ' + model.name, 'ok');
      } catch (e) { ui.toast('Could not parse the JSON', 'err'); }
    }

    function isSqlUnlocked() { return !!(window.DDB && DDB.sqlUnlocked && DDB.sqlUnlocked()); }

    root.addEventListener('click', function (e) {
      var outTab = e.target.closest('[data-tr-out]');
      if (outTab) {
        var nextMode = outTab.getAttribute('data-tr-out') === 'sql' ? 'sql' : 'schema';
        if (nextMode === 'sql' && !isSqlUnlocked()) return;
        if (nextMode !== state.outMode) {
          state.outMode = nextMode;
          renderOut(true);
        }
        return;
      }
      var btn = e.target.closest('[data-tr]'); if (!btn) return;
      var act = btn.getAttribute('data-tr');
      var modelName = state.model ? state.model.name : '';
      var prefix = safeFileBase(modelName);
      if (act==='new'&&DDB.room.active&&!confirm(WS.t('Clear shared tables?','Eliminare le tabelle condivise?','清空共享表结构？')))return;
      if (act === 'new') { state.tables = []; clear(); renderTables(); renderOut(); ui.toast('New empty schema', 'ok'); }
      else if (act === 'sample') { if(DDB.room.active)return loadModel(sampleModel());loadModel(sampleModel()); ui.toast('Sample ER model loaded', 'ok'); }
      else if (act === 'translate') { if (!isSqlUnlocked()) return; translateAll(); }
      else if (act === 'add-table') {
        addTable(''); renderTables(); renderOut();
        requestAnimationFrame(function () { var a = tablesEl.querySelectorAll('[data-table-name]'); if (a.length) a[a.length - 1].focus(); });
      }
      else if (act === 'open') openSaved();
      else if (act === 'import') importJson();
      else if (act === 'done') { state.issues = validate(); state.checked = true; renderTables(); renderDone(); var n = state.issues.filter(function (x) { return x.lv === 'err'; }).length; ui.toast(n ? 'There are ' + n + ' errors to fix' : 'Check passed', n ? 'warn' : 'ok'); }
      else if (act === 'copy') {
        var copyPayload = state.outMode === 'sql' ? ddlOf(state.tables, modelName) : textOf(state.tables, modelName);
        if (!copyPayload) { ui.toast('Nothing to export yet', 'warn'); return; }
        DDB.io.copy(copyPayload).then(function (ok) { ui.toast(ok ? (state.outMode === 'sql' ? 'SQL DDL copied' : 'Schema copied') : 'Copy failed', ok ? 'ok' : 'err'); });
      }
      else if (act === 'download') {
        var txt = textOf(state.tables, modelName);
        if (!txt) { ui.toast('Nothing to export yet', 'warn'); return; }
        DDB.io.download(prefix + 'schema.txt', txt + '\n', 'text/plain');
      }
      else if (act === 'download-sql') {
        if (!isSqlUnlocked()) return;
        var ddl = ddlOf(state.tables, modelName);
        if (!ddl) { ui.toast('Nothing to export yet', 'warn'); return; }
        DDB.io.download(prefix + 'schema.sql', ddl + '\n', 'application/sql');
        ui.toast('SQL DDL exported', 'ok');
      }
      else if (act === 'download-md') {
        var md = markdownOf(state.tables, modelName);
        if (!md) { ui.toast('Nothing to export yet', 'warn'); return; }
        DDB.io.download(prefix + 'schema.md', md + '\n', 'text/markdown');
        ui.toast('Markdown exported', 'ok');
      }
    });

    function consumeHandoff(model) {
      if (!model) return;
      window.DDB_TR_HANDOFF = null;
      if(DDB.room.active)return;
      loadModel(model);
      ui.toast('Loaded model from designER', 'ok');
    }

    window.addEventListener('ddb:sql-unlock', function () {
      if (!isSqlUnlocked() && state.outMode === 'sql') {
        state.outMode = 'schema';
      }
      renderOut(false);
    });

    const previous=DDB.draft.load('translater');
    if(previous && Array.isArray(previous.tables)){
      state.tables=previous.tables;
      state.model=previous.model;
    }else addTable('');
    renderTables(); renderSrc(); renderOut(false, true);
    DDB.room.attach('translater',{
      root,
      read:()=>structuredClone({tables:state.tables}),
      snapshot:()=>structuredClone({tables:state.tables,model:state.model}),
      write(value){state.tables=value?.tables||[];clear();renderTables();renderOut()},
      source(m){state.model=norm(m);renderSrc();clear()},
      restore(saved){state.model=saved.model;state.tables=saved.tables;clear();renderSrc();renderTables();renderOut()},
      busy:()=>root.isConnected && root.contains(document.activeElement) && document.activeElement.matches('[data-attr-input]') && !!document.activeElement.value
    });
    if (window.DDB_TR_HANDOFF) consumeHandoff(window.DDB_TR_HANDOFF);
    window.addEventListener('ddb:translater-load', function (ev) {
      var m = (ev && ev.detail && ev.detail.model) || window.DDB_TR_HANDOFF;
      if (m) consumeHandoff(m);
    });
  }

  if (window.DDB && DDB.registerTool) DDB.registerTool('translater', { title: 'translatER · ER → schema', mount: mount });
})();
