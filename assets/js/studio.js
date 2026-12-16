(() => {
  'use strict';
  const {
    t,
    id,
    list,
    meta,
    current,
    create,
    open,
    file,
    pack,
    data,
    get,
    save,
    snapshot,
    json,
    set,
    modules,
    extras,
    load,
    prefs,
  } = WS;
  const esc = (x) => DDB.util.esc(String(x ?? '')),
    uid = DDB.util.uid;
  const toast = (x) => DDB.ui.toast(String(x)),
    fail = (e) => toast(e.message || e);
  const dl = (name, v) =>
    DDB.io.download(name, typeof v === 'string' ? v : JSON.stringify(v, null, 2), 'text/plain');
  const go = (k) => {
    location.hash = '#/tools/' + k;
  };
  const restricted = new Set(
    'bridge sample generate complete schema tr reverse ra steps tree catalog latex compare optimize infer stage insert edit'.split(
      ' ',
    ),
  );
  const blocked = (key) => !DDB.sqlUnlocked() && restricted.has(key.split(':')[0]);
  const button = (k, label, cls = '') =>
    blocked(k) ? '' : '<button class="' + cls + '" data-do="' + k + '">' + esc(label) + '</button>';
  const input = (k, v = '', ph = '') =>
    '<input id="' + k + '" value="' + esc(v) + '" placeholder="' + esc(ph) + '">';
  const area = (k, v, rows = 6) =>
    '<textarea spellcheck="false" id="' + k + '" rows="' + rows + '">' + esc(v) + '</textarea>';
  const card = (title, s) => '<article><h2>' + esc(title) + '</h2>' + s + '</article>';
  const pre = (v) => '<pre>' + esc(v) + '</pre>';
  const row = (...v) => '<div class="ws-row">' + v.join('') + '</div>';
  const table = (fields, values) =>
    '<div class="ws-table"><table><thead><tr>' +
    fields.map((v) => '<th>' + esc(v) + '</th>').join('') +
    '</tr></thead><tbody>' +
    values
      .slice(0, 500)
      .map((r) => '<tr>' + r.map((v) => '<td>' + esc(v === null ? 'NULL' : v) + '</td>').join('') + '</tr>')
      .join('') +
    '</tbody></table></div><small>' +
    values.length +
    ' ' +
    t('rows', 'righe', '行') +
    (values.length > 500 ? ' · ' + t('showing first 500', 'prime 500', '显示前 500 行') : '') +
    '</small>';
  const pick = (accept, cb, multiple = false) => {
    const a = document.createElement('input');
    a.type = 'file';
    a.accept = accept;
    a.multiple = multiple;
    a.onchange = async () => {
      try {
        for (const f of a.files) await cb(f);
      } catch (e) {
        fail(e);
      }
    };
    a.click();
  };
  const translate = (s) => window.DDB_I18N?.text(s) || s;
  const quote = (s) => '"' + String(s).replaceAll('"', '""') + '"';
  const sqlLiteral = (s) => (s == null ? 'NULL' : "'" + String(s).replaceAll("'", "''") + "'");
  const sqlKey = id + '/db';
  async function engine(opts, blank = false) {
    await load('assets/vendor/sqlite.js');
    const bytes = blank ? null : await file(sqlKey);
    const url = URL.createObjectURL(new Blob([window.sqlWorkerSource], { type: 'text/javascript' }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    try {
      return await new Promise((ok, no) => {
        const timeout = setTimeout(() => no(Error(t('Query timed out', 'Tempo scaduto', '查询超时'))), 15000);
        worker.onmessage = (e) => {
          clearTimeout(timeout);
          e.data.error ? no(Error(e.data.error)) : ok(e.data);
        };
        worker.onerror = (e) => {
          clearTimeout(timeout);
          no(Error(e.message));
        };
        worker.postMessage({ ...opts, bytes });
      });
    } finally {
      worker.terminate();
    }
  }
  function diff(a, b) {
    const lines = (o, path = '') =>
      o && typeof o === 'object'
        ? Object.entries(o).flatMap(([k, v]) => lines(v, path + '/' + k))
        : [path + ' = ' + String(o)];
    const A = new Set(lines(a)),
      B = new Set(lines(b));
    return (
      [
        ...Array.from(A)
          .filter((x) => !B.has(x))
          .map((x) => '− ' + x),
        ...Array.from(B)
          .filter((x) => !A.has(x))
          .map((x) => '+ ' + x),
      ].join('\n') || '✓'
    );
  }
  const pages = {};
  const tips = {
    projects: [
      'Choose a project to continue or restore an earlier version as a copy.',
      'Apri un progetto o ripristina una versione precedente come copia.',
      '打开项目继续编辑，或把历史版本恢复为副本。',
    ],
    sql: [
      'Run the example to create a table, then edit the query and inspect the results.',
      'Esegui l’esempio per creare una tabella, poi modifica la query e controlla i risultati.',
      '运行示例创建数据表，再修改查询并查看结果。',
    ],
    normalize: [
      'Enter attributes and dependencies to find keys and check normal forms.',
      'Inserisci attributi e dipendenze per trovare le chiavi e verificare le forme normali.',
      '填写属性和依赖关系，查找候选键并检查范式。',
    ],
    documents: [
      'Paste JSON documents to inspect their structure or test a pipeline locally.',
      'Incolla documenti JSON per esaminare la struttura o provare una pipeline in locale.',
      '粘贴 JSON 文档，查看结构或在本地运行聚合查询。',
    ],
    bridge: [
      'Review how your ER diagram becomes tables, keys and SQL.',
      'Scopri come lo schema ER diventa tabelle, chiavi e codice SQL.',
      '查看 ER 图中的实体和联系如何转换为表、键和 SQL。',
    ],
    learn: [
      'Choose an exercise and build your solution in the editor before checking it.',
      'Scegli un esercizio, crea la soluzione nell’editor e controllala.',
      '选择练习，在编辑器里完成设计，再检查答案。',
    ],
    report: [
      'Preview the project and use Print to save a PDF.',
      'Controlla il progetto e usa Stampa per salvare un PDF.',
      '预览项目报告，通过打印保存 PDF。',
    ],
    preferences: [
      'Adjust the workspace appearance and keyboard shortcuts.',
      'Personalizza l’aspetto dell’area di lavoro e le scorciatoie.',
      '调整工作区外观和快捷键。',
    ],
  };
  const fold = (title, body) =>
    '<details class="ws-fold"><summary>' + esc(title) + '</summary>' + body + '</details>';
  const appHeader = document.querySelector('.app-header');
  if (appHeader && window.ResizeObserver) {
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--ws-header-height', appHeader.offsetHeight + 'px');
    }).observe(appHeader);
  }
  function mount(root, k) {
    let page;
    function draw() {
      root.dataset.i18nSkip = '';
      root.innerHTML =
        '<div class="ws-shell"><aside><a class="ws-logo" href="#/tools/projects">deepDB <small>2.3.5</small></a>' +
        Object.entries(modules)
          .filter(([key]) => !blocked(key))
          .map(
            ([m, f], i) =>
              '<a class="' +
              (k === m ? 'current' : '') +
              '" href="#/tools/' +
              m +
              '"><small>0' +
              (i + 1) +
              '</small> ' +
              esc(f()) +
              '</a>',
          )
          .join('') +
        '<hr>' +
        ['er', 'translater', 'noer', 'ra']
          .map(
            (m, i) =>
              '<a href="#/tools/' + m + '">' + ['designER', 'translatER', 'noER', 'designQT'][i] + '</a>',
          )
          .join('') +
        '</aside><section><header><small>' +
        esc(current().name) +
        ' / ' +
        esc(t('Workspace', 'Spazio di lavoro', '工作区')) +
        '</small><h1>' +
        esc(modules[k]()) +
        '</h1><p class="ws-tip">' +
        esc(
          k === 'sql' && !DDB.sqlUnlocked()
            ? t(
                'Write SQLite queries and run them with Ctrl+Enter.',
                'Scrivi query SQLite ed eseguile con Ctrl+Invio.',
                '输入 SQLite 查询，按 Ctrl+Enter 运行。',
              )
            : t(...tips[k]),
        ) +
        '</p></header><main></main></section></div>';
      const main = root.querySelector('main'),
        $ = (q) => main.querySelector(q),
        v = (name) => $('#' + name).value;
      const activeLink = root.querySelector('aside a.current');
      if (activeLink) {
        activeLink.setAttribute('aria-current', 'page');
        const sidebar = activeLink.parentElement;
        if (sidebar.scrollWidth > sidebar.clientWidth)
          sidebar.scrollLeft =
            activeLink.offsetLeft - sidebar.offsetLeft - (sidebar.clientWidth - activeLink.offsetWidth) / 2;
        if (activeLink.getBoundingClientRect().bottom > sidebar.getBoundingClientRect().bottom)
          sidebar.scrollTop =
            activeLink.getBoundingClientRect().bottom - sidebar.getBoundingClientRect().bottom + 10;
      }
      const actions = {};
      function describe() {
        const labels = {
          student: t('Student or ID', 'Studente o matricola', '学生姓名或学号'),
          requirements: t('Report notes', 'Note della relazione', '报告备注'),
          outlang: t('Report language', 'Lingua della relazione', '报告语言'),
          orientation: t('Orientation', 'Orientamento', '纸张方向'),
          paper: t('Paper size', 'Formato carta', '纸张大小'),
          nickname: t('Name shown to collaborators', 'Nome visibile ai collaboratori', '协作显示名称'),
          font: t('Text size', 'Dimensione testo', '文字大小'),
          bg: t('Canvas color', 'Colore della tela', '画布底色'),
          attrs: t('Attributes', 'Attributi', '属性集'),
          rules: t('Dependencies · one per line', 'Dipendenze · una per riga', '依赖关系 · 每行一条'),
          x: t('Closure of', 'Chiusura di', '求闭包的属性'),
          decomposition: t('Proposed split', 'Decomposizione proposta', '待检查的分解'),
          collection: t('Collection', 'Collezione', '集合名称'),
          docs: t('Document list', 'Elenco documenti', '文档列表'),
          exercise: t('Exercise', 'Esercizio', '选择练习'),
          style: t('Notation', 'Notazione', '表示法'),
          strategy: t('Inheritance mapping', 'Strategia di ereditarietà', '继承映射'),
        };
        for (const [key, name] of Object.entries(labels)) {
          const control = $('#' + key);
          if (!control || control.closest('label')) continue;
          const wrap = document.createElement('label');
          wrap.className = 'ws-labeled';
          wrap.textContent = name;
          control.before(wrap);
          wrap.append(control);
        }
      }
      page = { main, $, v, actions, draw };
      main.onclick = async (e) => {
        const b = e.target.closest('[data-do]');
        if (!b) return;
        if (blocked(b.dataset.do)) return;
        const [cmd, ...args] = b.dataset.do.split(':');
        try {
          await actions[cmd]?.(...args);
        } catch (err) {
          fail(err);
        }
      };
      Promise.resolve(pages[k](page))
        .then(describe)
        .catch((e) => {
          main.innerHTML = pre(e.message);
        });
    }
    root.addEventListener('ws:refresh', draw);
    addEventListener('ddb:lang', () => {
      if (root.isConnected) draw();
    });
    draw();
  }
  for (const k of Object.keys(modules))
    DDB.registerTool(k, { title: modules[k](), mount: (r) => mount(r, k) });
  pages.projects = async ({ main, $, v, actions: a, draw }) => {
    const history = (await file(id + '/history')) || [];
    const active = current();
    const importOne = async (f) => {
      const o = JSON.parse(await f.text());
      if (o.format === 'deepDB/batch' && Array.isArray(o.projects)) {
        for (const x of o.projects) if (x.format === 'deepDB/2') await create(x.name, x, null);
        draw();
        return;
      }
      if (o.format !== 'deepDB/2' || !o.data) throw Error('Invalid .deepdb');
      await create(o.name, o);
    };
    main.innerHTML =
      row(
        button('resume', t('Continue', 'Continua', '继续编辑'), 'primary'),
        button('new', '＋ ' + t('New project', 'Nuovo progetto', '新建项目')),
        button('import', t('Import', 'Importa', '导入')),
        button('export', t('Export project', 'Esporta progetto', '导出项目')),
        button('batch', t('Export all', 'Esporta tutto', '全部导出')),
        button('snap', t('Save version', 'Salva versione', '保存版本')),
      ) +
      row(
        input('query', '', t('Search name or folder', 'Cerca nome o cartella', '搜索名称或文件夹')),
        '<select id="sort"><option value="recent">' +
          t('Recent', 'Recenti', '最近') +
          '</option><option>A–Z</option><option>★</option><option value="trash">' +
          t('Trash', 'Cestino', '回收站') +
          '</option></select>',
      ) +
      '<div class="ws-cards"></div>' +
      card(
        t('Version history', 'Cronologia', '历史版本'),
        '<p>' +
          t(
            'Last 30 versions. Restore creates a copy.',
            'Ultime 30 versioni. Il ripristino crea una copia.',
            '保留最近 30 版，恢复时创建副本。',
          ) +
          '</p>' +
          history
            .map(({ label, at, author }, i) =>
              row(
                '<b>' +
                  esc(label) +
                  '</b><small>' +
                  esc(author) +
                  ' · ' +
                  new Date(at).toLocaleString() +
                  '</small>',
                button('diff:' + i, t('Compare', 'Confronta', '对比')),
                button('restore:' + i, t('Restore copy', 'Ripristina copia', '恢复副本')),
              ),
            )
            .join('') +
          '<div id="diff"></div>',
      ) +
      fold(
        t('Private server', 'Server privato', '私人服务器'),
        '<p>' +
          t(
            'Optional shared backups. Only use a trusted HTTPS server.',
            'Backup opzionali. Usa solo un server HTTPS affidabile.',
            '可选共享备份，仅使用可信 HTTPS 服务。',
          ) +
          '</p>' +
          row(
            input('server', json('server', '/api/projects/'), 'HTTPS'),
            '<input type="password" id="token" placeholder="Token">',
            input('room', id, 'Project ID'),
            button('push', t('Upload version', 'Carica versione', '上传版本')),
            button('pull', t('Download copy', 'Scarica copia', '下载副本')),
          ),
      );
    if (DDB.sqlUnlocked() && !json('tour', false)) {
      main.insertAdjacentHTML(
        'afterbegin',
        card(
          t('Your first model', 'Il primo modello', '开始第一个项目'),
          row(
            button('guide', '1 · designER'),
            button('bridge', t('2 · Generate SQL', '2 · Genera SQL', '2 · 生成 SQL')),
            button('lab', '3 · SQL Lab'),
            button('dismiss', t('Dismiss', 'Nascondi', '隐藏引导')),
          ) +
            '<p>' +
            t(
              'Create an entity or open File → Sample. Check the model, then run its schema in SQL Lab. Ctrl+K opens tools.',
              'Crea una entità o apri File → Esempio. Controlla il modello, poi esegui lo schema in SQL Lab. Ctrl+K apre gli strumenti.',
              '创建实体或通过文件菜单载入示例，检查模型，再去 SQL Lab 运行建表语句。按 Ctrl+K 快速切换工具。',
            ) +
            '</p>',
        ),
      );
      Object.assign(a, {
        guide: () => go('er'),
        bridge: () => go('bridge'),
        lab: () => go('sql'),
        dismiss: () => {
          set('tour', true);
          draw();
        },
      });
    }
    const render = () => {
      const mode = v('sort');
      const items = list()
        .filter(
          (p) =>
            !!p.deleted === (mode === 'trash') &&
            (mode !== '★' || p.star) &&
            [p.name, p.folder].join(' ').toLowerCase().includes(v('query').toLowerCase()),
        )
        .sort((x, y) => (mode === 'A–Z' ? x.name.localeCompare(y.name) : y.updated - x.updated));
      $('.ws-cards').innerHTML =
        items
          .map((p) => {
            const b = (cmd, l) => button(cmd + ':' + p.id, l);
            const preview = (p.preview || []).slice(0, 6);
            return (
              '<article class="' +
              (p.id === id ? 'ws-active' : '') +
              '"><div class="ws-preview">' +
              (preview.length
                ? preview.map((n) => '<span>' + esc(n) + '</span>').join('')
                : '<strong>ER</strong>') +
              '</div><small>' +
              esc(p.folder || '/') +
              ' · ' +
              new Date(p.updated).toLocaleDateString() +
              '</small><h2>' +
              esc(p.name) +
              '</h2>' +
              row(
                p.deleted
                  ? b('trash', t('Restore', 'Ripristina', '恢复'))
                  : b('open', t('Open', 'Apri', '打开')),
                fold(
                  t('Manage', 'Gestisci', '管理'),
                  row(
                    b('tab', t('New tab', 'Nuova scheda', '新标签页')),
                    b('star', p.star ? '★' : '☆'),
                    b('rename', t('Edit', 'Modifica', '编辑')),
                    b('duplicate', t('Duplicate', 'Duplica', '复制')),
                    p.id !== id && !p.deleted ? b('trash', t('Trash', 'Cestino', '移入回收站')) : '',
                  ),
                ),
              ) +
              '</article>'
            );
          })
          .join('') || '<p>—</p>';
    };
    $('#sort').onchange = $('#query').oninput = render;
    render();
    main.ondragover = (e) => e.preventDefault();
    main.ondrop = (e) => {
      e.preventDefault();
      if (e.dataTransfer.files[0]) importOne(e.dataTransfer.files[0]).catch(fail);
    };
    const find = (pid) => list().find((p) => p.id === pid);
    const server = async (push) => {
      const url = new URL(v('server').replace(/\/?$/, '/') + encodeURIComponent(v('room')), location.href);
      if (!['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol !== 'https:')
        throw Error('HTTPS required');
      if (!v('token')) throw Error('Token required');
      const res = await fetch(url, {
        headers: { Authorization: 'Bearer ' + v('token'), 'Content-Type': 'application/json' },
        method: push ? 'POST' : 'GET',
        body: push ? JSON.stringify(await pack()) : undefined,
        redirect: 'error',
      });
      if (!res.ok) throw Error('HTTP ' + res.status);
      set('server', v('server'));
      if (push) toast('✓');
      else {
        const o = await res.json();
        await create(o.name, o);
      }
    };
    Object.assign(a, {
      push: () => server(true),
      pull: () => server(false),
      resume: () => go('er'),
      new: () => create(prompt(t('Project name', 'Nome progetto', '项目名'))),
      open: (pid) => (pid === id ? go('er') : open(pid)),
      star: (pid) => {
        meta({ star: !find(pid).star }, pid);
        render();
      },
      trash: (pid) => {
        meta({ deleted: !find(pid).deleted }, pid);
        render();
      },
      rename: (pid) => {
        const p = find(pid),
          name = prompt(t('Name', 'Nome', '名称'), p.name);
        if (!name) return;
        meta({ name, folder: prompt(t('Folder', 'Cartella', '文件夹'), p.folder || '') ?? p.folder }, pid);
        draw();
      },
      tab: (pid) => {
        const url = new URL(location.href);
        url.searchParams.set('project', pid);
        url.hash = '/tools/er';
        window.open(url.href, '_blank', 'noopener');
      },
      batch: async () =>
        dl('workspace.deepdb', {
          format: 'deepDB/batch',
          projects: await Promise.all(
            list()
              .filter((p) => !p.deleted)
              .map((p) => WS.readProject(p.id)),
          ),
        }),
      duplicate: async (pid) => create(find(pid).name + ' (2)', await WS.readProject(pid)),
      import: () => pick('.deepdb', importOne),
      export: async () => dl(active.name + '.deepdb', await pack()),
      snap: async () => {
        const name = prompt(t('Version name', 'Nome versione', '版本名'));
        if (name) {
          await snapshot(name);
          draw();
        }
      },
      restore: (i) => create(active.name + ' · ' + history[i].label, history[i].obj),
      diff: (i) => ($('#diff').innerHTML = pre(diff(history[i].obj.data, data()).slice(0, 30000))),
    });
  };
  function ddl(model) {
    return ERSCHEMA.build(model)
      .tables.map((x) => {
        const cols = x.columns.map(
          (c) =>
            quote(c.name) + ' ' + (c.type || 'TEXT') + (c.nn ? ' NOT NULL' : '') + (c.uniq ? ' UNIQUE' : ''),
        );
        const keys = x.columns.filter((c) => c.pk).map((c) => quote(c.name));
        if (keys.length) cols.push('PRIMARY KEY (' + keys.join(', ') + ')');
        for (const g of x.uniqueGroups || [])
          if (g.length) cols.push('UNIQUE (' + g.map(quote).join(', ') + ')');
        const groups = new Map();
        for (const c of x.columns)
          if (c.fk?.table) {
            const k = c.fk.group || c.fkGroup || c.fk.table;
            const group = groups.get(k) || [];
            group.push(c);
            groups.set(k, group);
          }
        for (const group of groups.values())
          cols.push(
            'FOREIGN KEY (' +
              group.map((c) => quote(c.name)).join(',') +
              ') REFERENCES ' +
              quote(group[0].fk.table) +
              ' (' +
              group.map((c) => quote(c.fk.column)).join(',') +
              ')',
          );
        return 'CREATE TABLE ' + quote(x.name) + ' (\n  ' + cols.join(',\n  ') + '\n);';
      })
      .join('\n\n');
  }
  function modelER() {
    const m = get('er')?.model;
    if (!m?.entities?.length)
      throw Error(t('Open an ER model first', 'Apri un modello ER', '请先创建 ER 模型'));
    return m;
  }
  function toER(schema) {
    const entities = schema.map(({ name, fields, unique }, i) => ({
      id: uid('ent'),
      name,
      x: 80 + (i % 3) * 340,
      y: 80 + Math.floor(i / 3) * 280,
      attributes: fields.map((c) => ({
        id: uid('a'),
        name: c.name,
        type: c.type || 'AUTO',
        key: !!c.pk,
        nocard: !!(c.notnull || c.pk),
        children: [],
      })),
      fks: [],
    }));
    const relationships = [];
    schema.forEach((s, i) => {
      const e = entities[i];
      for (const id of new Set(s.refs.map((r) => r.id))) {
        const refs = s.refs.filter((r) => r.id === id),
          a = refs[0],
          target = entities.find((x) => x.name === a.table);
        if (!target) continue;
        const rid = uid('rel'),
          single = s.unique.some(
            (u) => u.length === refs.length && u.every((n) => refs.some((r) => r.from === n)),
          );
        const required = refs.every((r) => e.attributes.find((y) => y.name === r.from)?.nocard);
        relationships.push({
          id: rid,
          name: e.name + '_' + a.from,
          x: (e.x + target.x) / 2,
          y: (e.y + target.y) / 2 + 90,
          attributes: [],
          participants: [
            { id: uid('p'), entityId: e.id, min: +required, max: '1' },
            { id: uid('p'), entityId: target.id, min: 0, max: single ? '1' : 'N' },
          ],
        });
        refs.forEach((r) => {
          const key =
            target.attributes.find((y) => y.name === r.to) || target.attributes.filter((y) => y.key)[r.seq];
          if (key) e.fks.push({ id: uid('fk'), refEntityId: target.id, refAttrId: key.id, relId: rid });
        });
      }
    });
    return { version: 1, name: 'SQLite', entities, relationships, isas: [] };
  }
  function algebra(root) {
    const steps = [],
      labels = [],
      tex = [];
    function visit(n) {
      if (!n || n.kind === 'slot') throw Error('Incomplete expression');
      const children = n.children.map(visit),
        [x, y] = children;
      const from = (i) => '(' + children[i] + ') AS ' + quote(n.children[i].name || 'T' + i);
      let q,
        op = n.kind;
      if (op === 'relation') q = 'SELECT DISTINCT * FROM ' + quote(n.name);
      else if (op === 'select') q = 'SELECT * FROM ' + from(0) + ' WHERE ' + n.pred;
      else if (op === 'project') q = 'SELECT DISTINCT ' + n.cols + ' FROM ' + from(0);
      else if (op === 'join' || op === 'product')
        q =
          'SELECT DISTINCT * FROM ' +
          from(0) +
          (op === 'product' ? ' CROSS JOIN ' : n.cond ? ' JOIN ' : ' NATURAL JOIN ') +
          from(1) +
          (op === 'join' && n.cond ? ' ON ' + n.cond : '');
      else if (op === 'group')
        q =
          'SELECT ' +
          [n.groupBy, n.aggs].filter(Boolean).join(',') +
          ' FROM ' +
          from(0) +
          (n.groupBy ? ' GROUP BY ' + n.groupBy : '');
      else if (op === 'rename') {
        const names = n.map.match(/\(([^)]+)\)/)?.[1];
        q = names ? 'WITH renamed(' + names + ') AS (' + x + ') SELECT * FROM renamed' : x;
      } else if (op === 'division') {
        const cols = (i) =>
          n.children[i].cols
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
        const div = cols(1),
          keep = cols(0).filter((c) => !div.includes(c));
        if (!keep.length || !div.length) throw Error('÷ requires two named column lists');
        q =
          'SELECT DISTINCT ' +
          keep.map(quote) +
          ' FROM (' +
          x +
          ') a WHERE NOT EXISTS (SELECT 1 FROM (' +
          y +
          ') b WHERE NOT EXISTS (SELECT 1 FROM (' +
          x +
          ') z WHERE ' +
          [
            ...keep.map((c) => 'a.' + quote(c) + ' IS z.' + quote(c)),
            ...div.map((c) => 'b.' + quote(c) + ' IS z.' + quote(c)),
          ].join(' AND ') +
          '))';
      } else
        q =
          'SELECT * FROM ' +
          from(0) +
          ' ' +
          { diff: 'EXCEPT', union: 'UNION', intersect: 'INTERSECT' }[op] +
          ' SELECT * FROM ' +
          from(1);
      steps.push(q);
      labels.push(op + ' ' + (n.name || n.pred || n.cols || ''));
      return q;
    }
    const sql = visit(root);
    return { steps, labels, sql };
  }
  const sampleSQL =
    "CREATE TABLE IF NOT EXISTS Student (sid INTEGER PRIMARY KEY, sname TEXT, dept TEXT, score INTEGER);\nINSERT OR IGNORE INTO Student VALUES (1,'Ada','CS',94),(2,'Luca','Math',78),(3,'Mei','CS',97);\nSELECT * FROM Student;";
  pages.sql = async ({ main, $, v, actions: a }) => {
    const d = get('sql') || { code: DDB.sqlUnlocked() ? sampleSQL : '', history: [] };
    main.innerHTML =
      row(
        button('run', t('Run', 'Esegui', '运行') + '  Ctrl+Enter', 'primary'),
        button('format', t('Format', 'Formatta', '格式化')),
        button('plan', t('Query plan', 'Piano di esecuzione', '执行计划')),
        button('sample', t('Example', 'Esempio', '示例')),
      ) +
      '<div class="ws-split">' +
      card(
        t('Database tables', 'Tabelle del database', '数据库表'),
        '<div id="tables"></div>' +
          row(
            button('csv', t('Import CSV', 'Importa CSV', '导入 CSV')),
            button('download', t('Download database', 'Scarica database', '下载数据库')),
            button('insert', '＋ ' + t('Row', 'Riga', '行')),
            button('generate', t('Generate rows', 'Genera dati', '生成数据')),
          ),
      ) +
      card(
        'SQL',
        area('code', d.code, 10) +
          '<div class="ws-row"><select id="suggest"></select>' +
          button('complete', t('Insert', 'Inserisci', '插入')) +
          button('save', t('Save SQL', 'Salva SQL', '保存 SQL')) +
          button('load', t('Open SQL', 'Apri SQL', '打开 SQL')) +
          '</div><details><summary>' +
          t('Query history', 'Cronologia', '查询历史') +
          '</summary><div id="queries"></div></details>',
      ) +
      '</div>' +
      card(
        t('Results', 'Risultati', '执行结果'),
        row(
          button('out', t('Export CSV', 'Esporta CSV', '导出 CSV')),
          button('edit', t('Edit cell', 'Modifica cella', '修改单元格')),
        ) +
          '<div id="results" role="status">' +
          t(
            'Run a query to see results here.',
            'Esegui una query per vedere i risultati.',
            '运行查询后在这里查看结果。',
          ) +
          '</div>',
      ) +
      (DDB.sqlUnlocked()
        ? fold(
            t('Model conversion', 'Conversione dei modelli', '模型转换'),
            row(
              button('schema', t('Generate SQL from ER', 'Genera SQL dallo schema ER', '从 ER 图生成 SQL')),
              button('tr', t('Use translatER tables', 'Usa tabelle di translatER', '使用 translatER 表')),
              button(
                'reverse',
                t('Create ER project from tables', 'Crea progetto ER dalle tabelle', '从数据表新建 ER 项目'),
              ),
            ),
          ) +
          fold(
            t('Relational algebra · designQT', 'Algebra relazionale · designQT', '关系代数 · designQT'),
            row(
              button('ra', t('Generate SQL from tree', 'Genera SQL dall’albero', '从查询树生成 SQL')),
              button('steps', t('Run tree', 'Esegui albero', '逐步运行')),
              button('tree', t('Build tree from SQL', 'Crea albero da SQL', '从 SQL 生成查询树')),
              button(
                'catalog',
                t('Send tables to designQT', 'Invia tabelle a designQT', '发送数据表到 designQT'),
              ),
              button('latex', t('Export LaTeX', 'Esporta LaTeX', '导出 LaTeX')),
              button('compare', t('Compare results', 'Confronta risultati', '比较结果')),
              button('optimize', t('Optimize tree', 'Ottimizza albero', '优化查询树')),
            ),
          )
        : '');
    let schema = [],
      last,
      active,
      busy = false;
    const code = $('#code');
    const syntax = document.createElement('pre');
    syntax.className = 'ws-syntax';
    syntax.setAttribute('aria-hidden', 'true');
    const container = document.createElement('div');
    container.className = 'ws-code';
    code.before(container);
    container.append(syntax, code);
    const highlight = () => {
      syntax.innerHTML =
        esc(code.value).replace(
          /\b(SELECT|FROM|WHERE|INSERT|CREATE|INTO|ORDER|GROUP|BY|AS|IN|UPDATE|DELETE|VALUES|JOIN|ON|AND|OR|TABLE|IF|NOT|EXISTS|LIMIT|PRIMARY|FOREIGN|KEY|NULL|UNIQUE|INTEGER|TEXT|REFERENCES|DISTINCT|SET|WITH|HAVING)\b/gi,
          '<b>$1</b>',
        ) + '\n';
      syntax.scrollTop = code.scrollTop;
      syntax.scrollLeft = code.scrollLeft;
    };
    code.setAttribute('aria-label', 'SQL');
    code.onscroll = () => {
      syntax.scrollTop = code.scrollTop;
      syntax.scrollLeft = code.scrollLeft;
    };
    highlight();
    const persist = () => {
      highlight();
      d.code = code.value;
      save('sql', d);
    };
    function change(s) {
      code.value = s;
      persist();
      code.focus();
    }
    const render = (r) => {
      schema = r.schema;
      $('#tables').innerHTML =
        schema
          .map(
            (s, i) =>
              '<details open><summary>' +
              (DDB.sqlUnlocked() ? button('view:' + i, s.name) : esc(s.name)) +
              '</summary>' +
              s.fields
                .map(
                  (c) =>
                    '<div class="ws-field">' +
                    esc(c.name) +
                    ' <small>' +
                    esc(c.type) +
                    (c.pk ? ' · PK' : '') +
                    '</small></div>',
                )
                .join('') +
              '</details>',
          )
          .join('') ||
        '<p>' +
          t(
            'No tables yet. Run a query or import CSV.',
            'Nessuna tabella. Esegui una query o importa un CSV.',
            '暂无数据表。请运行建表语句或导入 CSV。',
          ) +
          '</p>';
      $('#suggest').innerHTML = [
        'SELECT',
        'FROM',
        'WHERE',
        'JOIN',
        'GROUP BY',
        'ORDER BY',
        'LIMIT',
        ...schema.flatMap((s) => [s.name, ...s.fields.map((c) => c.name)]),
      ]
        .map((s) => '<option>' + esc(s) + '</option>')
        .join('');
      $('#queries').innerHTML = d.history.map((s, i) => button('query:' + i, s.slice(0, 84))).join('');
    };
    async function run(sql, opts = {}) {
      if (busy) return;
      busy = true;
      $('#results').textContent = '…';
      try {
        const r = await engine({ sql, ...opts });
        await file(sqlKey, r.bytes);
        if (sql) {
          d.history = [sql, ...d.history.filter((x) => x !== sql)].slice(0, 25);
          persist();
        }
        render(r);
        last = r.result.at(-1);
        $('#results').innerHTML = r.result.map((x) => table(x.columns, x.values)).join('') || '✓';
      } catch (e) {
        $('#results').innerHTML = pre(e.message);
        const token = e.message.match(/near "([^"]+)"/)?.[1];
        if (token) {
          const i = code.value.indexOf(token);
          if (i >= 0) {
            code.focus();
            code.setSelectionRange(i, i + token.length);
          }
        }
      } finally {
        busy = false;
      }
    }
    code.oninput = persist;
    code.onkeydown = (e) => {
      if (DDB.sqlUnlocked() && e.ctrlKey && e.code === 'Space') {
        e.preventDefault();
        const prefix = code.value.slice(0, code.selectionStart).match(/\w+$/)?.[0] || '';
        const opt = Array.from($('#suggest').options).find((o) =>
          o.value.toLowerCase().startsWith(prefix.toLowerCase()),
        );
        if (opt) {
          code.setRangeText(opt.value + ' ', code.selectionStart - prefix.length, code.selectionEnd, 'end');
          persist();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        a.run();
      }
    };
    const ra = () => {
      const r = get('ra')?.model?.root;
      if (!r) throw Error('Open designQT');
      return algebra(r);
    };
    Object.assign(a, {
      run: () => run(code.value.substring(code.selectionStart, code.selectionEnd) || v('code')),
      sample: () => change(sampleSQL),
      format: async () => change((await extras()).format(v('code'), { language: 'sqlite' })),
      plan: () => run('EXPLAIN QUERY PLAN ' + v('code')),
      save: () => dl('query.sql', v('code')),
      load: () => pick('.sql', async (f) => change(await f.text())),
      query: (i) => change(d.history[i]),
      complete: () => {
        code.setRangeText(v('suggest') + ' ', code.selectionStart, code.selectionEnd, 'end');
        code.focus();
        persist();
      },
      schema: () => change(ddl(modelER())),
      tr: () => change(get('translater')?.sql || '-- translatER'),
      view: (i) => {
        active = schema[i];
        change('SELECT * FROM ' + quote(active.name) + ' LIMIT 500;');
        return a.run();
      },
      download: async () => {
        const bytes = await file(sqlKey);
        if (!bytes) return;
        const u = URL.createObjectURL(new Blob([bytes]));
        const el = document.createElement('a');
        el.href = u;
        el.download = 'deepdb.sqlite';
        el.click();
        setTimeout(() => URL.revokeObjectURL(u), 2000);
      },
      csv: () =>
        pick('.csv', async (f) => {
          const table = prompt('Table', f.name.replace(/\.csv$/i, ''));
          if (table)
            await run('', {
              mode: 'csv',
              table,
              rows: (await extras()).Papa.parse(await f.text(), { skipEmptyLines: true }).data,
            });
        }),
      out: async () => {
        if (last) dl('results.csv', (await extras()).Papa.unparse([last.columns, ...last.values]));
      },
      insert: () => {
        if (!active) throw Error('Select table');
        const r = prompt(
          'JSON',
          JSON.stringify(Object.fromEntries(active.fields.map((f) => [f.name, null]))),
        );
        if (!r) return;
        const obj = JSON.parse(r);
        change(
          'INSERT INTO ' +
            quote(active.name) +
            ' (' +
            Object.keys(obj).map(quote) +
            ') VALUES (' +
            Object.values(obj).map(sqlLiteral) +
            ');',
        );
      },
      generate: () => {
        if (!active) throw Error('Select table');
        change(
          Array.from(
            { length: 5 },
            (_, i) =>
              'INSERT INTO ' +
              quote(active.name) +
              ' VALUES (' +
              active.fields
                .map((f) =>
                  f.pk || /int|real|numeric/i.test(f.type) ? i + 1 : sqlLiteral(f.name + '_' + (i + 1)),
                )
                .join(', ') +
              ');',
          ).join('\n'),
        );
      },
      edit: () => {
        if (!active || !last) throw Error('Select table');
        const keys = active.fields.filter((f) => f.pk);
        if (!keys.length) throw Error('PK required');
        const i = Number(prompt('Row (1…n)', '1')) - 1,
          c = prompt('Column', last.columns[0]);
        if (!last.columns.includes(c) || !last.values[i]) return;
        const x = prompt(c, last.values[i][last.columns.indexOf(c)]);
        if (x !== null)
          change(
            'UPDATE ' +
              quote(active.name) +
              ' SET ' +
              quote(c) +
              '=' +
              sqlLiteral(x) +
              ' WHERE ' +
              keys
                .map((f) => quote(f.name) + ' IS ' + sqlLiteral(last.values[i][last.columns.indexOf(f.name)]))
                .join(' AND ') +
              ';',
          );
      },
      reverse: () => {
        if (
          schema.length &&
          confirm(
            t(
              'Infer ER from live SQLite tables? Check cardinalities.',
              'Generare ER? Verifica le cardinalità.',
              '从已建表推断 ER？请复核基数。',
            ),
          )
        )
          return create(t('Imported database', 'Database importato', '导入的数据库'), {
            data: { er: { model: toER(schema) } },
          });
      },
      ra: () => change(ra().sql),
      steps: async () => {
        const r = ra(),
          o = await engine({ mode: 'steps', sql: r.steps });
        $('#results').innerHTML = o.result
          .map((x, i) => '<h3>' + esc(r.labels[i]) + '</h3>' + pre(r.steps[i]) + table(x.columns, x.values))
          .join('');
      },
      catalog: () => {
        if (!schema.length) return;
        const s = schema[Number(prompt(schema.map((x, i) => i + ': ' + x.name).join('\n'), '0'))];
        if (s)
          WS.raModel({
            kind: 'relation',
            id: uid('ra'),
            name: s.name,
            cols: s.fields.map((f) => f.name).join(', '),
            children: [],
          });
      },
      tree: () => {
        const m = v('code')
          .trim()
          .match(/^select\s+(?:distinct\s+)?([\w, *]+?)\s+from\s+(\w+)(?:\s+where\s+([^;]+))?;?$/i);
        if (!m) throw Error('SELECT a,b FROM T WHERE …');
        let n = {
          kind: 'relation',
          id: uid('ra'),
          name: m[2],
          cols:
            schema
              .find((s) => s.name === m[2])
              ?.fields.map((f) => f.name)
              .join(', ') || '',
          children: [],
        };
        if (m[3]) n = { kind: 'select', id: uid('ra'), pred: m[3], children: [n] };
        if (m[1] !== '*') n = { kind: 'project', id: uid('ra'), cols: m[1], children: [n] };
        WS.raModel(n);
      },
      latex: () => {
        const render = (n) =>
          n.kind === 'relation'
            ? '\\mathrm{' + n.name + '}'
            : n.children.length === 1
              ? '\\' +
                { select: 'sigma', project: 'pi', rename: 'rho', group: 'gamma' }[n.kind] +
                '_{' +
                (n.pred || n.cols || n.map || n.groupBy || '') +
                '}(' +
                render(n.children[0]) +
                ')'
              : n.children.map(render).join(
                  ' \\' +
                    {
                      join: 'bowtie',
                      product: 'times',
                      union: 'cup',
                      intersect: 'cap',
                      diff: 'setminus',
                      division: 'div',
                    }[n.kind] +
                    ' ',
                );
        dl('tree.tex', '$' + render(get('ra').model.root) + '$');
      },
      compare: async () => {
        const result = (await engine({ mode: 'steps', sql: [ra().sql, v('code')] })).result.map((r) =>
          r.values.map((x) => JSON.stringify(x)).sort(),
        );
        $('#results').textContent =
          JSON.stringify(result[0]) === JSON.stringify(result[1])
            ? t('Equal on current data', 'Uguali sui dati attuali', '当前数据结果相同')
            : '≠';
      },
      optimize: () => {
        const n = get('ra')?.model?.root;
        if (!n) return;
        let count = 0;
        function fold(x) {
          x.children.forEach(fold);
          while (x.kind === 'select' && x.children[0].kind === 'select') {
            x.pred = '(' + x.pred + ') AND (' + x.children[0].pred + ')';
            x.children = x.children[0].children;
            count++;
          }
        }
        fold(n);
        $('#results').innerHTML = pre(count + ' × σ\n' + algebra(n).sql);
      },
    });
    render(await engine({}));
  };
  WS.raModel = async (root) => {
    if (
      get('ra') &&
      !confirm(
        t(
          'Replace designQT draft after saving a version?',
          'Sostituire la bozza dopo il salvataggio?',
          '保存版本后替换关系代数草稿？',
        ),
      )
    )
      return;
    await snapshot('designQT');
    if (save('ra', { model: { name: 'SQLite', version: 1, root } })) {
      go('ra');
      location.reload();
    }
  };
  function normal(attrs, source) {
    const uniq = (s) => [...new Set(s)].sort().join('');
    const R = uniq(attrs.toUpperCase().replace(/[,\s]/g, ''));
    if (!/^[A-Z]{1,10}$/.test(R)) throw Error('1–10 attributes · A … Z');
    const subset = (a, b) => [...a].every((x) => b.includes(x)),
      minus = (a, b) => [...a].filter((x) => !b.includes(x)).join(''),
      inter = (a, b) => minus(a, minus(a, b));
    const subsets = (s) =>
      Array.from({ length: 2 ** s.length }, (_, i) => [...s].filter((_, j) => i & (1 << j)).join('')).sort(
        (a, b) => a.length - b.length,
      );
    const f = [],
      mv = [];
    for (const raw of source
      .toUpperCase()
      .split(/[;\n]+/)
      .filter((s) => s.trim())) {
      const m = raw.replace(/[\s,]/g, '').match(/^([A-Z]*)(->>|↠|->|→)([A-Z]+)$/);
      if (!m || !subset(m[1] + m[3], R)) throw Error(raw);
      if (['↠', '->>'].includes(m[2])) mv.push([uniq(m[1]), uniq(m[3])]);
      else for (const y of uniq(m[3])) if (!m[1].includes(y)) f.push([uniq(m[1]), y]);
    }
    const closure = (x, F = f) => {
      let old;
      do {
        old = x;
        for (const [a, b] of F) if (subset(a, x)) x = uniq(x + b);
      } while (old !== x);
      return x;
    };
    const all = subsets(R),
      supers = all.filter((x) => closure(x) === R),
      keys = supers.filter((x) => ![...x].some((c) => closure(minus(x, c)) === R)),
      prime = uniq(keys.join(''));
    let cover = f.map((x) => x.slice());
    for (const rule of cover)
      for (const c of rule[0])
        if (closure(minus(rule[0], c), cover).includes(rule[1])) rule[0] = minus(rule[0], c);
    cover = cover.filter((r, i) => cover.findIndex((x) => String(r) === String(x)) === i);
    for (const rule of [...cover])
      if (
        closure(
          rule[0],
          cover.filter((x) => x !== rule),
        ).includes(rule[1])
      )
        cover.splice(cover.indexOf(rule), 1);
    const bad = all.filter((x) => closure(x) !== R && minus(closure(x), x)),
      third = bad.filter((x) => minus(closure(x), x + prime)),
      second = third.filter((x) => keys.some((k) => subset(x, k)));
    const mBad = mv.filter(([a, b]) => minus(b, a) && minus(R, a + b) && closure(a) !== R);
    const form = second.length ? '1NF' : third.length ? '2NF' : bad.length ? '3NF' : 'BCNF';
    const synthesis = Array.from(new Set(cover.map((x) => x[0]))).map((a) =>
      uniq(
        a +
          cover
            .filter((x) => x[0] === a)
            .map((x) => x[1])
            .join(''),
      ),
    );
    if (!synthesis.some((s) => keys.some((k) => subset(k, s)))) synthesis.push(keys[0]);
    const nf3 = [...new Set(synthesis)].filter((x) => !synthesis.some((y) => x !== y && subset(x, y)));
    const steps = [];
    function split(s) {
      for (const a of subsets(s)) {
        const b = inter(closure(a), s),
          rest = minus(s, b);
        if (b !== a && rest) {
          const right = uniq(a + rest);
          steps.push(s + ' → ' + b + ' + ' + right + '  (' + a + ' → ' + minus(b, a) + ')');
          return [...split(b), ...split(right)];
        }
      }
      return [s];
    }
    const bcnf = split(R);
    function lossless(rs) {
      if (!rs.length || rs.length > 16 || rs.some((s) => !subset(s, R)) || uniq(rs.join('')) !== R)
        return false;
      const rows = rs.map((s, i) => [...R].map((c) => (s.includes(c) ? c : c + '_' + i)));
      let changed;
      do {
        changed = false;
        for (const [a, b] of f)
          for (const x of rows)
            for (const y of rows) {
              const j = R.indexOf(b);
              if (x[j] === y[j] || ![...a].every((c) => x[R.indexOf(c)] === y[R.indexOf(c)])) continue;
              const keep = x[j] === b ? x[j] : y[j],
                drop = x[j] === b ? y[j] : x[j];
              for (const z of rows) if (z[j] === drop) z[j] = keep;
              changed = true;
            }
      } while (changed);
      return rows.some((row) => row.join('') === R);
    }
    function preserved(relations) {
      return f.every(([a, b]) => {
        let z = a,
          old;
        do {
          old = z;
          for (const r of relations) z = uniq(z + inter(closure(inter(z, r)), r));
        } while (old !== z);
        return z.includes(b);
      });
    }
    return {
      R,
      form,
      keys,
      supers,
      cover,
      closure,
      nf3,
      bcnf,
      steps,
      preserved,
      lossless,
      violations: (second.length ? second : third.length ? third : bad).map(
        (a) => a + ' → ' + minus(closure(a), a),
      ),
      mBad,
    };
  }
  WS.normal = normal;
  pages.normalize = ({ main, $, v, actions: a }) => {
    const d =
      get('nf') ||
      (!DDB.sqlUnlocked()
        ? { attrs: '', rules: '', x: '' }
        : { attrs: 'ABCDE', rules: 'A -> B\nB -> C\nCD -> E', x: 'AD' });
    main.innerHTML =
      '<div class="ws-split">' +
      card(
        'R (A … Z)',
        input('attrs', d.attrs) +
          '<p>' +
          t('Functional dependency', 'Dipendenza funzionale', '函数依赖') +
          ' A -> B · ' +
          t('Multivalued dependency', 'Dipendenza multivalore', '多值依赖') +
          ' A ->> C</p>' +
          area('rules', d.rules, 8) +
          row(input('x', d.x, 'X⁺'), button('calc', t('Solve', 'Risolvi', '计算'), 'primary')) +
          row(
            input('decomposition', '', 'AB,BC,ACD'),
            button('check', t('Check split', 'Verifica', '检查分解')),
          ) +
          '<div id="split"></div><p>' +
          t(
            'Assumes atomic values. One letter per attribute, up to 10.',
            'Valori atomici. Una lettera per attributo, massimo 10.',
            '假定取值原子化，每个属性一个字母，最多 10 个。',
          ) +
          '</p>',
      ) +
      '<div id="answer"></div></div>';
    a.check = () => {
      const r = normal(v('attrs'), v('rules')),
        rs = v('decomposition').toUpperCase().replace(/\s/g, '').split(',');
      $('#split').textContent =
        t('Lossless', 'Senza perdita', '无损') +
        ' ' +
        (r.lossless(rs) ? '✓' : '×') +
        ' · ' +
        t('Preserved', 'Dipendenze', '依赖保持') +
        ' ' +
        (r.preserved(rs) ? '✓' : '×');
    };
    a.calc = () => {
      const values = { attrs: v('attrs'), rules: v('rules'), x: v('x') },
        r = normal(values.attrs, values.rules);
      save('nf', values);
      const dec = (name, rs) =>
        card(
          name,
          pre(rs.map((x) => 'R(' + x + ')').join('   ')) +
            t(
              'Lossless · dependency preservation',
              'Senza perdita · conservazione dipendenze',
              '无损连接 · 依赖保持',
            ) +
            ' ' +
            (r.preserved(rs) ? '✓' : '×'),
        );
      $('#answer').innerHTML =
        card(
          r.form + ' · ' + v('x') + '⁺ = ' + r.closure(v('x').toUpperCase()),
          pre(r.violations.slice(0, 8).join('\n') || '✓') +
            t('Candidate keys', 'Chiavi candidate', '候选键') +
            pre(r.keys.map((x) => x || '∅').join(', ')) +
            '<details><summary>' +
            t('Superkeys', 'Superchiavi', '超键') +
            ' · ' +
            r.supers.length +
            '</summary>' +
            pre(r.supers.join(', ')) +
            '</details>',
        ) +
        card(
          t('Minimal cover', 'Copertura minimale', '最小覆盖'),
          pre(r.cover.map((x) => x.join(' → ')).join('\n')),
        ) +
        dec('3NF', r.nf3) +
        dec('BCNF', r.bcnf) +
        pre(r.steps.join('\n')) +
        card(
          '4NF · ' + t('Explicit MVD checks only', 'Solo MVD esplicite', '仅检查显式多值依赖'),
          pre(r.mBad.map((x) => x.join(' ↠ ')).join('\n') || '—'),
        );
    };
    if (DDB.sqlUnlocked()) a.calc();
  };
  function fields(docs, depth = 0) {
    if (depth > 10) return [];
    const type = (v) => (Array.isArray(v) ? 'array' : v === null ? 'mixed' : typeof v);
    return [...new Set(docs.flatMap((o) => Object.keys(o)))].map((name) => {
      const vals = docs.filter((x) => Object.hasOwn(x, name)).map((x) => x[name]),
        types = [...new Set(vals.map(type))],
        kind = types.length === 1 ? types[0] : 'mixed';
      const f = {
        id: uid('fld'),
        name,
        type: kind,
        required: vals.length === docs.length,
        unique: name === '_id',
      };
      if (kind === 'object') f.children = fields(vals, depth + 1);
      if (kind === 'array') {
        const items = vals.flat();
        f.itemType =
          items.length && items.every((x) => type(x) === type(items[0])) ? type(items[0]) : 'mixed';
        if (f.itemType === 'object') f.children = fields(items, depth + 1);
      }
      return f;
    });
  }
  function clean(o) {
    return JSON.parse(JSON.stringify(o, (k, v) => (k === 'id' ? undefined : v)));
  }
  pages.documents = ({ main, $, v, actions: a }) => {
    const d =
      get('documents') ||
      (!DDB.sqlUnlocked()
        ? { docs: '', pipe: '', name: '' }
        : {
            docs: '[{"name":"Ada","age":22},{"name":"Luca","age":18,"email":"l@example.org"}]',
            pipe: '[{"$match":{"age":{"$gte":20}}}]',
            name: 'Student',
          });
    main.innerHTML =
      '<div class="ws-split">' +
      card(
        'JSON',
        input('collection', d.name) +
          area('docs', d.docs, 11) +
          row(
            button('load', t('Import JSON', 'Importa JSON', '导入 JSON')),
            button('infer', t('Create noER model', 'Crea modello noER', '创建 noER 模型')),
            button('check', t('Validate', 'Valida', '验证')),
            button('compareDesign', t('Compare storage options', 'Confronta strategie', '比较存储方式')),
            button('diff', t('Compare schemas', 'Confronta schemi', '比较结构')),
          ),
      ) +
      card(
        'MongoDB · Pipeline',
        area('pipe', d.pipe, 9) +
          row(
            ...['$match', '$project', '$group', '$sort', '$limit'].map((k, i) => button('stage:' + i, k)),
            button('run', t('Run pipeline', 'Esegui pipeline', '运行管道'), 'primary'),
          ) +
          '<p>' +
          t(
            'Local simulation · embed for joint reads, reference independently updated documents.',
            'Simulazione locale · incorpora per letture congiunte, usa riferimenti per modifiche indipendenti.',
            '本地模拟。经常一起读取可嵌入，独立更新的文档适合引用。',
          ) +
          '</p>',
      ) +
      '</div><div id="result"></div>';
    const read = () => {
      const docs = JSON.parse(v('docs')),
        arr = Array.isArray(docs) ? docs : [docs];
      if (!arr.length || arr.some((x) => !x || typeof x !== 'object' || Array.isArray(x)))
        throw Error('JSON object[]');
      WS.check(arr);
      return arr;
    };
    const store = () => save('documents', { docs: v('docs'), pipe: v('pipe'), name: v('collection') });
    main.oninput = store;
    a.compareDesign = () => {
      const doc = read()[0],
        key = Object.keys(doc).find((k) => doc[k] && typeof doc[k] === 'object');
      const nested = key ? doc[key] : doc,
        name = key || v('collection') || 'item';
      const rec = Array.isArray(nested) ? nested : [nested];
      const refs = rec.map((o, i) => o?._id ?? 'id-' + (i + 1));
      const parent = key ? { ...doc } : {};
      $('#result').innerHTML =
        '<div class="ws-split">' +
        card(
          t('Embed · one read', 'Incorporamento · una lettura', '嵌入 · 一次读取'),
          pre(JSON.stringify({ ...parent, [name]: nested }, null, 2)),
        ) +
        card(
          t(
            'Reference · independent updates',
            'Riferimento · aggiornamenti indipendenti',
            '引用 · 可独立更新',
          ),
          pre(JSON.stringify({ ...parent, [name]: Array.isArray(nested) ? refs : refs[0] }, null, 2)) +
            pre(
              JSON.stringify(
                rec.map((item, i) => ({ _id: refs[i], value: item })),
                null,
                2,
              ),
            ),
        ) +
        '</div>';
    };
    const currentFields = () =>
      get('noer')?.model?.collections.find((x) => x.name === v('collection'))?.fields || [];
    const output = (x) => ($('#result').innerHTML = pre(JSON.stringify(x, null, 2)));
    Object.assign(a, {
      load: () =>
        pick('.json', async (f) => {
          $('#docs').value = await f.text();
          store();
        }),
      run: async () => {
        const pipe = JSON.parse(v('pipe'));
        output((await extras()).query(read(), Array.isArray(pipe) ? pipe : [{ $match: pipe }]));
      },
      stage: (i) => {
        const p = JSON.parse(v('pipe'));
        p.push(
          [
            { $match: {} },
            { $project: { name: 1 } },
            { $group: { _id: null, count: { $sum: 1 } } },
            { $sort: { name: 1 } },
            { $limit: 10 },
          ][i],
        );
        $('#pipe').value = JSON.stringify(p, null, 2);
        store();
      },
      infer: async () => {
        const c = { id: uid('col'), name: v('collection'), x: 90, y: 100, fields: fields(read()) };
        const o = await pack();
        o.data.noer = { model: { name: c.name, version: 1, collections: [c] } };
        return create(c.name, o, 'noer');
      },
      diff: () => ($('#result').innerHTML = pre(diff(clean(currentFields()), clean(fields(read()))))),
      check: () => {
        const fs = currentFields();
        if (!fs.length) throw Error('noER · ' + v('collection'));
        const errors = [];
        const validate = (o, fs, path) => {
          for (const f of fs) {
            const x = o[f.name];
            if (x == null) {
              if (f.required) errors.push(path + '.' + f.name + ' required');
              continue;
            }
            if (
              !['mixed', 'ref', 'objectId', 'date'].includes(f.type) &&
              f.type !== (Array.isArray(x) ? 'array' : typeof x)
            )
              errors.push(path + '.' + f.name + ' → ' + f.type);
            if (f.type === 'object' && typeof x === 'object')
              validate(x, f.children || [], path + '.' + f.name);
          }
        };
        read().forEach((o, i) => validate(o, fs, i));
        output(errors.length ? errors : ['✓']);
      },
    });
  };
  function diagram(m) {
    if (!m) return '';
    const nodes = m.entities.concat(m.relationships),
      byId = new Map(nodes.map((n) => [n.id, n]));
    if (!nodes.length) return '';
    const x = Math.min(...nodes.map((n) => +n.x)),
      y = Math.min(...nodes.map((n) => +n.y));
    const width = Math.max(...nodes.map((n) => +n.x)) - x + 230,
      height = Math.max(...nodes.map((n) => +n.y + (n.attributes?.length || 0) * 16)) - y + 160;
    const style = json('style', 'chen');
    const shapes = nodes
      .map((n) => {
        const rel = !!n.participants,
          box = style !== 'chen';
        const lines = box ? n.attributes.map((a) => (a.key ? 'PK ' : '') + a.name) : [];
        return (
          '<g data-ref="' +
          esc(n.id) +
          '" transform="translate(' +
          Number(n.x) +
          ' ' +
          Number(n.y) +
          ')">' +
          (rel && !box
            ? '<polygon points="0,32 85,0 170,32 85,64" fill="#ffe4d5" stroke="#ad5236"/>'
            : '<rect width="170" height="' +
              (48 + lines.length * 16) +
              '" fill="' +
              (rel ? '#ffe4d5' : '#e2e8ff') +
              '" stroke="#3854a7" rx="6"/>') +
          '<text x="85" y="28" text-anchor="middle" font-weight="bold">' +
          esc(n.name) +
          '</text>' +
          lines.map((l, i) => '<text x="9" y="' + (46 + i * 16) + '">' + esc(l) + '</text>').join('') +
          '</g>'
        );
      })
      .join('');
    const links = m.relationships
      .flatMap((r) =>
        r.participants.map((p) => {
          const n = byId.get(p.entityId);
          if (!n) return '';
          const x = +r.x + 85,
            y = +r.y + 28,
            u = +n.x + 85,
            w = +n.y + 28;
          return (
            '<path d="M' +
            x +
            ' ' +
            y +
            ' L' +
            u +
            ' ' +
            w +
            '" stroke="#777"/><text x="' +
            (x + u) / 2 +
            '" y="' +
            ((y + w) / 2 - 5) +
            '">' +
            esc(
              style === 'uml'
                ? p.min + '..' + (p.max === 'N' ? '*' : p.max)
                : style === 'crow'
                  ? (p.min ? '|' : '○') + (p.max === 'N' ? '⋔' : '|')
                  : '(' + p.min + ',' + p.max + ')',
            ) +
            '</text>'
          );
        }),
      )
      .join('');
    return (
      '<svg viewBox="' +
      [x - 30, y - 30, width, height].join(' ') +
      '" xmlns="http://www.w3.org/2000/svg" font-size="12">' +
      links +
      shapes +
      '</svg>'
    );
  }
  function isaVariant(m, mode) {
    const o = structuredClone(m);
    if (!mode || mode === 'class') return o;
    const involved = new Set(o.isas.flatMap((i) => [i.parentId, ...i.childIds]));
    if (
      o.isas.some((i) => i.childIds.some((id) => o.isas.some((j) => j.parentId === id))) ||
      o.relationships.some((r) => r.participants.some((p) => involved.has(p.entityId))) ||
      o.entities.some((e) => e.fks?.length)
    )
      throw Error(
        t(
          'Alternative strategies require isolated, single-level ISA.',
          'Servono ISA isolate di un livello.',
          '其他策略仅适用于独立的单层 ISA。',
        ),
      );
    for (const i of o.isas) {
      const par = o.entities.find((e) => e.id === i.parentId),
        kids = o.entities.filter((e) => i.childIds.includes(e.id));
      if (i.exclusivity !== 'e' || (mode === 'child' && i.totality !== 't'))
        throw Error(
          'ISA · ' +
            t(
              'Requires disjoint subtypes, total for subtype-only',
              'Sottotipi disgiunti, totali per solo figli',
              '需互斥子类，仅保留子类还要求完全覆盖',
            ),
        );
      if (mode === 'single') {
        par.attributes.push({ id: uid('a'), name: '_kind', type: 'TEXT', nocard: true, children: [] });
        for (const kid of kids)
          for (const a of kid.attributes)
            par.attributes.push({ ...a, name: kid.name + '_' + a.name, nocard: false, key: false });
        o.entities = o.entities.filter((e) => !kids.includes(e));
      } else {
        for (const kid of kids)
          kid.attributes = [
            ...structuredClone(par.attributes),
            ...kid.attributes.map((a) => ({ ...a, key: false })),
          ];
        o.entities = o.entities.filter((e) => e !== par);
      }
    }
    o.isas = [];
    return o;
  }
  pages.bridge = ({ main, $, v, actions: a }) => {
    if (!get('er')?.model?.entities?.length) {
      main.innerHTML = card(
        'designER',
        '<a href="#/tools/er">' +
          t('Create or load an ER model first', 'Crea o carica un modello ER', '请先创建或打开一个 ER 模型') +
          '</a>',
      );
      return;
    }
    const model = modelER();
    const options = (xs) =>
      xs.map(([k, label]) => '<option value="' + k + '">' + esc(label) + '</option>').join('');
    main.innerHTML =
      row(
        '<select id="style">' +
          options([
            ['chen', 'Chen / ER'],
            ['crow', 'Crow’s Foot · ' + t('preview', 'anteprima', '预览')],
            ['uml', 'UML · ' + t('preview', 'anteprima', '预览')],
          ]) +
          '</select>',
        '<select id="strategy">' +
          options([
            ['class', 'ISA · ' + t('Table per class', 'Tabella per classe', '每类一表')],
            ['single', t('Single table', 'Tabella unica', '父子合表')],
            ['child', t('Subtypes only', 'Solo figli', '仅子类')],
          ]) +
          '</select>',
        button('sql', t('Open', 'Apri', '打开') + ' SQL Lab', 'primary'),
        button('noer', t('Open', 'Apri', '打开') + ' noER'),
        button('jump', t('Open', 'Apri', '打开') + ' translatER'),
      ) + '<div id="preview"></div><div id="conversion"></div>';
    const render = () => {
      set('style', v('style'));
      const m = isaVariant(model, v('strategy')),
        schema = ERSCHEMA.build(m);
      $('#preview').innerHTML = card(t('Structure overview', 'Struttura', '结构概览'), diagram(m));
      $('#conversion').innerHTML =
        card(
          '01 / ' + t('Entities and keys', 'Entità e chiavi', '实体与键'),
          m.entities
            .map((e) =>
              row(
                '<b>' + esc(e.name) + '</b>',
                esc(
                  e.attributes
                    .map(
                      (x) => x.name + (x.key ? ' [PK]' : x.multi ? ' [N]' : x.children.length ? ' (…)' : ''),
                    )
                    .join(', '),
                ),
              ),
            )
            .join(''),
        ) +
        card(
          '02 / ' + t('Relationships and cardinality', 'Associazioni e cardinalità', '联系与基数'),
          m.relationships
            .map((r) =>
              row(
                '<b>' + esc(r.name) + '</b>',
                esc(
                  r.participants
                    .map(
                      (p) =>
                        (m.entities.find((e) => e.id === p.entityId)?.name || '?') +
                        ' (' +
                        p.min +
                        ',' +
                        p.max +
                        ')',
                    )
                    .join(' ↔ '),
                ),
              ),
            )
            .join('') + pre(schema.notes.map(translate).join('\n')),
        ) +
        card(
          '03 / ' + t('Tables and foreign keys', 'Tabelle e chiavi esterne', '表与外键'),
          schema.tables
            .map(
              (s) =>
                '<details data-source="' +
                esc(s.entityId || s.relId || '') +
                '"><summary>' +
                esc(s.name) +
                '</summary>' +
                table(
                  [
                    t('Column', 'Colonna', '列'),
                    t('Type', 'Tipo', '类型'),
                    'PK',
                    'FK',
                    t('Source', 'Origine', '来源'),
                  ],
                  s.columns.map((c) => [
                    c.name,
                    c.type,
                    c.pk ? '✓' : '',
                    c.fk ? c.fk.table + '.' + c.fk.column : '',
                    m.relationships.find((r) => r.id === c.fk?.group?.split(':')[1])?.name ||
                      translate(c.note || ''),
                  ]),
                ) +
                '</details>',
            )
            .join('') + pre(ddl(m)),
        ) +
        card(
          t('Changes since translatER', 'Differenze da translatER', '与 translatER 的差异'),
          pre(diff((get('translater')?.sql || '').split('\n'), ddl(m).split('\n'))),
        );
      main.querySelectorAll('#conversion details[data-source]').forEach((el, i) => {
        el.querySelectorAll('tbody tr').forEach((tr, j) => {
          const ref = schema.tables[i]?.columns[j]?.fk?.group?.split(':')[1];
          if (!ref || !m.relationships.some((r) => r.id === ref)) return;
          tr.dataset.source = ref;
          tr.tabIndex = 0;
          tr.onfocus = () => tr.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
          tr.onclick = () => {
            tr.focus();
            $('#preview').scrollIntoView({ block: 'center' });
          };
          tr.onkeydown = (e) => {
            if (e.key === 'Enter') tr.click();
          };
        });
      });
    };
    main.onmouseover = (e) => {
      const id = e.target.closest('[data-source]')?.dataset.source;
      for (const node of main.querySelectorAll('[data-ref]'))
        node.style.filter = node.dataset.ref === id ? 'drop-shadow(0 0 6px var(--accent))' : '';
    };
    $('#style').value = json('style', 'chen');
    $('#style').onchange = $('#strategy').onchange = () => {
      try {
        render();
      } catch (e) {
        $('#conversion').innerHTML = pre(e.message);
      }
    };
    a.sql = () => {
      const old = get('sql') || { history: [] };
      if (old.code && !confirm(t('Replace SQL text?', 'Sostituire il testo SQL?', '替换 SQL 文本？'))) return;
      save('sql', { ...old, code: ddl(isaVariant(model, v('strategy'))) });
      go('sql');
    };
    a.jump = () => {
      if (
        get('translater')?.tables?.length &&
        !confirm(t('Reload ER source?', 'Ricaricare modello ER?', '重新载入 ER 来源？'))
      )
        return;
      window.DDB_TR_HANDOFF = model;
      window.dispatchEvent(new CustomEvent('ddb:translater-load', { detail: { model } }));
      go('translater');
    };
    a.noer = async () => {
      const schema = ERSCHEMA.build(isaVariant(model, v('strategy'))),
        o = await pack(),
        ids = new Map(schema.tables.map((t) => [t.name, uid('col')]));
      o.data.noer = {
        model: {
          name: model.name,
          version: 1,
          collections: schema.tables.map((s, i) => ({
            id: ids.get(s.name),
            name: s.name,
            x: 80 + (i % 3) * 340,
            y: 90 + Math.floor(i / 3) * 320,
            fields: s.columns.map((c) => ({
              id: uid('fld'),
              name: c.name,
              key: !!c.pk,
              required: !!(c.pk || c.nn),
              unique: !!c.uniq,
              type: c.fk ? 'ref' : /int|real|numeric|decimal/i.test(c.type) ? 'number' : 'string',
              ref: ids.get(c.fk?.table) || '',
            })),
          })),
        },
      };
      await create(model.name + ' · noER', o, 'noer');
    };
    render();
  };
  pages.learn = ({ main, $, v, actions: a }) => {
    const topics = [
      ['Student', 'Course', 'N:N', 'Grade'],
      ['Reader', 'Book', 'N:N', 'LoanDate'],
      ['Doctor', 'Patient', 'N:N', 'VisitDate'],
      ['Customer', 'Order', 'N:1', 'OrderDate'],
      ['Hotel', 'Room', 'N:1', 'RoomNumber'],
      ['Branch', 'Account', 'N:1', 'Balance'],
      ['Airport', 'Flight', 'N:1', 'Departure'],
      ['Person', 'Student', 'ISA', 'StudentNumber'],
    ];
    const o = get('study') || { attempts: [] };
    const progress = () =>
      card(
        t('Attempts', 'Tentativi', '练习记录'),
        pre(
          o.attempts
            .map(
              (x) =>
                x.when +
                ' · ' +
                x.topic +
                ' · ' +
                x.score +
                '/' +
                (x.max || 4) +
                ' ' +
                (x.errors || []).join(', '),
            )
            .join('\n'),
        ),
      );
    main.innerHTML =
      row(
        '<select id="exercise">' +
          topics
            .map(([x, y], i) => '<option value="' + i + '">' + (i + 1) + ' · ' + x + ' / ' + y + '</option>')
            .join('') +
          '</select>',
        button('start', t('Practice', 'Esercitati', '练习'), 'primary'),
        button('exam', t('15 min exam', 'Esame 15 min', '15 分钟考试')),
        button('grade', t('Evaluate', 'Valuta', '评分')),
        '<strong id="clock"></strong>',
      ) +
      card(t('Assignment', 'Consegna', '任务'), '<div id="task"></div>') +
      '<div id="feedback"></div><div id="progress">' +
      progress() +
      '</div>';
    $('#exercise').value = o.index || 0;
    function task() {
      const [x, y, c, field] = topics[+v('exercise')];
      $('#task').innerHTML =
        '<h3>' +
        x +
        ' ↔ ' +
        y +
        ' · ' +
        c +
        '</h3><p>' +
        t(
          'Use the two names above. Set identifiers and add the field below. Return here for structural checks.',
          'Usa i nomi indicati. Definisci le chiavi e aggiungi il campo sotto. Torna qui per la verifica.',
          '使用以上实体名，设置标识符并添加以下字段，完成后返回这里检查结构。',
        ) +
        '</p>' +
        pre(
          (c === 'ISA'
            ? y + ' ISA ' + x
            : c === 'N:N'
              ? x + ' (0,N) ↔ (0,N) ' + y
              : x + ' (0,N) ↔ (1,1) ' + y) +
            '\n' +
            (c === 'N:N' ? t('Relationship', 'Associazione', '联系') : y) +
            ' · ' +
            field,
        );
      $('#feedback').replaceChildren();
    }
    task();
    $('#exercise').onchange = task;
    const start = (exam) => {
      o.index = +v('exercise');
      o.until = exam ? Date.now() + 900000 : 0;
      save('study', o);
      document.documentElement.classList.toggle('ws-exam', exam);
      go('er');
    };
    a.start = () => start(false);
    a.exam = () => start(true);
    a.grade = () => {
      const m = modelER(),
        [x, y, c, field] = topics[+v('exercise')],
        isa = c === 'ISA',
        es = [x, y].map((n) => m.entities.find((e) => e.name.toLowerCase() === n.toLowerCase()));
      const rels = m.relationships.filter(
        (r) =>
          r.participants.length === 2 && es.every((e) => r.participants.some((p) => p.entityId === e?.id)),
      );
      const isaMatch = m.isas.some((i) => i.parentId === es[0]?.id && i.childIds.includes(es[1]?.id));
      const ok = [
        es.every(Boolean),
        es.every(
          (e, i) =>
            e &&
            ((isa && i === 1 && isaMatch) ||
              e.attributes.some((x) => x.key || x.children?.some((c) => c.key))),
        ),
        isa ? isaMatch : rels.length > 0,
        isa
          ? isaMatch && !ERSCHEMA.checks(m).some((q) => q.level === 'err' && q.target?.ntype === 'isa')
          : rels.some((r) =>
              es.every((e, i) => {
                const p = r.participants.find((p) => p.entityId === e.id);
                return p.max === c.split(':')[i] && (p.max === 'N' || p.min === 1);
              }),
            ),
        (c === 'N:N' ? rels : [es[1]]).some((n) =>
          n?.attributes.some(
            (x) =>
              x.name.trim().toLowerCase() === field.toLowerCase() ||
              x.children?.some((child) => child.name.trim().toLowerCase() === field.toLowerCase()),
          ),
        ),
      ];
      const labels = [
          t('Entities', 'Entità', '实体') + ' · ' + [x, y].join(', '),
          t('Primary key on each entity', 'Chiave primaria per ogni entità', '各实体的主键'),
          isa ? 'ISA' : t('Relationship', 'Relazione', '联系'),
          isa ? t('Hierarchy', 'Gerarchia', '继承层级') : t('Cardinality', 'Cardinalità', '基数') + ' ' + c,
          t('Attribute', 'Attributo', '属性') + ' ' + field,
        ],
        score = ok.filter(Boolean).length;
      o.index = +v('exercise');
      o.attempts.unshift({
        when: new Date().toLocaleString(),
        topic: x + ' / ' + y,
        score,
        max: ok.length,
        errors: labels.filter((_, i) => !ok[i]),
      });
      o.until = 0;
      save('study', o);
      document.documentElement.classList.remove('ws-exam');
      $('#feedback').innerHTML = card(
        score + '/' + ok.length,
        pre(ok.map((x, i) => (x ? '✓ ' : '✗ ') + labels[i]).join('\n')) +
          esc(
            c === 'N:N'
              ? x + '(id), ' + y + '(id), R(' + x + 'Id, ' + y + 'Id, ' + field + ')'
              : isa
                ? x + '(id), ' + y + '(' + x + 'Id PK/FK, ' + field + ')'
                : x + '(id), ' + y + '(id, ' + x + 'Id, ' + field + ')',
          ),
      );
      $('#progress').innerHTML = progress();
    };
    if (o.until) $('#clock').textContent = Math.max(0, Math.ceil((o.until - Date.now()) / 60000)) + ' min';
  };
  pages.report = ({ main, $, v, actions: a }) => {
    const d = get('report') || {},
      m = get('er')?.model;
    const rt = (...labels) => labels[Number(v('outlang'))] || t(...labels);
    main.innerHTML =
      row(
        input('student', d.student, t('Student / ID', 'Studente / ID', '姓名 / 学号')),
        '<select id="outlang"><option value="0">EN</option><option value="1">IT</option><option value="2">中文</option></select>',
        '<select id="paper"><option>A4</option><option>A3</option></select><select id="orientation"><option value="portrait">' +
          t('Portrait', 'Verticale', '纵向') +
          '</option><option value="landscape">' +
          t('Landscape', 'Orizzontale', '横向') +
          '</option></select>',
        button('print', 'PDF / ' + t('Print', 'Stampa', '打印'), 'primary'),
        button('word', t('Save HTML', 'Salva HTML', '保存 HTML')),
      ) +
      area('requirements', d.requirements || '', 3) +
      '<article id="paperBody"></article>';
    const render = () => {
      const fields = { student: v('student'), requirements: v('requirements'), language: v('outlang') };
      const stage = $('#paperBody');
      const schema = DDB.sqlUnlocked() && m && ERSCHEMA.build(m);
      stage.innerHTML =
        '<h1>' +
        esc(current().name) +
        '</h1><p>' +
        esc(fields.student) +
        '</p>' +
        pre(fields.requirements) +
        (m
          ? '<h2>01 / designER</h2>' +
            (WS.reportSvg && WS.reportSvg.signature === JSON.stringify(m)
              ? '<img alt="designER" style="max-width:100%" src="' + esc(WS.reportSvg.src) + '">'
              : diagram(m)) +
            m.entities
              .map(
                (e) =>
                  '<h3>' +
                  esc(e.name) +
                  '</h3>' +
                  table(
                    [
                      rt('Attribute', 'Attributo', '属性'),
                      rt('Type', 'Tipo', '类型'),
                      'PK',
                      rt('Cardinality', 'Cardinalità', '基数'),
                    ],
                    e.attributes
                      .flatMap((x) => [x, ...x.children])
                      .map((c) => [
                        c.name,
                        c.type,
                        c.key ? '✓' : '',
                        c.nocard ? '1,1' : (c.min || 0) + ',' + (c.multi ? 'N' : '1'),
                      ]),
                  ),
              )
              .join('') +
            (schema
              ? '<h2>02 / ' +
                rt('Schema', 'Schema', '关系模式') +
                '</h2>' +
                pre(
                  schema.tables
                    .map((x) => x.name + '(' + x.columns.map((c) => c.name).join(', ') + ')')
                    .join('\n'),
                ) +
                '<h2>03 / SQL</h2>' +
                pre(get('translater')?.sql || ddl(m))
              : '') +
            '<h2>' +
            (schema ? '04' : '02') +
            ' / ' +
            rt('Checks', 'Controlli', '检查') +
            '</h2>' +
            pre(
              ERSCHEMA.checks(m)
                .map((x) => translate(x.msg || x.text || x.message))
                .join('\n') || '✓',
            )
          : '') +
        pre(get('sql')?.code || '');
      return fields;
    };
    $('#outlang').value =
      d.language || { en: '0', it: '1', zh: '2' }[document.documentElement.lang.slice(0, 2)] || '0';
    main.oninput = () => save('report', render());
    render();
    a.print = () => {
      const style = document.createElement('style');
      style.textContent = '@page{size:' + v('paper') + ' ' + v('orientation') + '; margin:14mm}';
      document.head.append(style);
      window.print();
      style.remove();
    };
    a.word = () =>
      dl(current().name + '.html', '<!DOCTYPE html><meta charset="utf-8">' + $('#paperBody').innerHTML);
  };
  pages.preferences = ({ main, $, v, actions: a }) => {
    const p = json('prefs', {});
    main.innerHTML =
      card(
        t('Display', 'Aspetto', '显示'),
        [
          ['auto', t('Follow system', 'Segui sistema', '跟随系统')],
          ['dark', t('Dark mode', 'Modalità scura', '深色模式')],
          ['contrast', t('High contrast', 'Contrasto alto', '高对比度')],
          ['compact', t('Compact', 'Compatto', '紧凑模式')],
          ['grid', t('Grid & snap', 'Griglia e aggancio', '网格吸附')],
          ['dual', t('Bilingual hints', 'Suggerimenti bilingui', '双语提示')],
        ]
          .map(
            ([k, l]) =>
              '<label class="ws-toggle"><input type="checkbox" data-pref="' +
              k +
              '" ' +
              (p[k] ? 'checked' : '') +
              '>' +
              l +
              '</label>',
          )
          .join('') +
          row(
            '<input id="font" type="range" min="12" max="21" value="' +
              (p.font || 14) +
              '"><input type="color" id="bg" value="' +
              esc(p.bg || '#fafafc') +
              '">',
            button('focus', t('Focus · Esc', 'Focus · Esc', '专注 · Esc')),
            button('full', t('Fullscreen', 'Schermo intero', '全屏')),
          ),
      ) +
      card(t('Identity', 'Profilo', '身份'), input('nickname', json('nickname', ''))) +
      fold(
        t('Keyboard shortcuts', 'Scorciatoie da tastiera', '键盘快捷键') + ' · ⌘ / Ctrl',
        pre(
          'K · ' +
            t('Command palette', 'Comandi', '命令面板') +
            '\nF · ' +
            t('Find', 'Cerca', '查找') +
            '\nC / V · ' +
            t('Copy / paste', 'Copia / incolla', '复制粘贴') +
            '\nShift + 1 · ' +
            t('Fit diagram', 'Mostra tutto', '适应整图') +
            '\nShift + 2 · ' +
            t('Selection', 'Selezione', '选中范围') +
            '\nEsc · ' +
            t('Exit', 'Esci', '退出'),
        ),
      );
    main.insertAdjacentHTML(
      'beforeend',
      fold(t('Glossary', 'Glossario', '术语表'), table(['EN', 'IT', '中文'], WS.words)),
    );
    const shortcuts = json('shortcuts', {});
    main.insertAdjacentHTML(
      'beforeend',
      fold(
        t('Custom shortcuts', 'Scorciatoie personalizzate', '自定义快捷键') + ' · Ctrl + Alt',
        Object.entries(modules)
          .filter(([key]) => !blocked(key))
          .map(([k, f]) =>
            row(
              '<label for="shortcut-' + k + '">' + esc(f()) + '</label>',
              '<input maxlength="1" id="shortcut-' +
                k +
                '" data-shortcut="' +
                k +
                '" value="' +
                esc(shortcuts[k] || '') +
                '">',
            ),
          )
          .join(''),
      ),
    );
    main.oninput = (e) => {
      if (e.target.dataset.shortcut) {
        const choice = e.target.value.toLowerCase();
        if (
          choice &&
          Object.entries(shortcuts).some(([key, val]) => key !== e.target.dataset.shortcut && val === choice)
        ) {
          e.target.value = shortcuts[e.target.dataset.shortcut] || '';
          toast(t('Shortcut already in use', 'Scorciatoia già in uso', '快捷键已被占用'));
          return;
        }
        shortcuts[e.target.dataset.shortcut] = choice;
        set('shortcuts', shortcuts);
        return;
      }
      if (e.target.dataset.pref) p[e.target.dataset.pref] = e.target.checked;
      if(e.target.dataset.pref==='dark'){
        p.auto=false;
        main.querySelector('[data-pref=auto]').checked=false;
      }
      if(e.target.id==='bg')p.bg=v('bg');
      p.font = +v('font');
      set('nickname', v('nickname'));
      set('prefs', p);
      prefs();
    };
    a.focus = () => {
      document.documentElement.classList.add('ws-focus');
      go('er');
    };
    a.full = () => document.documentElement.requestFullscreen();
  };
})();
