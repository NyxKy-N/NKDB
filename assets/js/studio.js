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
      .map((r) => '<tr>' + r.map((v) => '<td>' + esc(v === null ? 'NULL' : v) + '</td>').join('') + '</tr>')
      .join('') +
    '</tbody></table></div><small>' +
    values.length +
    ' ' +
    t('rows', 'righe', '行') +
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
      'Open a workspace or create one for your four tools.',
      'Apri un workspace o creane uno per i quattro strumenti.',
      '打开或新建工作区，在四个工具之间切换。',
    ],
    report: [
      'Preview the project and use Print to save a PDF.',
      'Controlla il progetto e usa Stampa per salvare un PDF.',
      '预览项目报告，通过打印保存 PDF。',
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
        '<div class="ws-shell"><aside><a class="ws-logo" href="#/tools/projects">NKDB <small>' + DEEPDB_VERSION + '</small></a>' +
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
          t(...tips[k]),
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
  const erImport = () => '<div class="ws-er-import"><div><strong>' +
    t('Report from an ER diagram', 'Relazione da un diagramma ER', '用 ER 图生成报告') +
    '</strong><p>' + t('Choose .er, ER JSON or .nkdb. The report opens in a new project.',
      'Scegli un file .er, JSON ER o .nkdb. La relazione si apre in un nuovo progetto.',
      '选择 .er、ER JSON 或 .nkdb 文件，报告将在独立项目中打开。') +
    '</p></div>' + button('erReport',t('Import ER diagram','Importa diagramma ER','导入 ER 图')) + '</div>';
  async function reportFrom(file, parsed) {
    if (file.size > 32 * 1024 * 1024) throw Error(t('Maximum 32 MB','Massimo 32 MB','文件上限为 32 MB'));
    if (!window.DDB_ER_IMPORT) await load('assets/js/er.js');
    let model;
    try {
      const raw = parsed || JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
      WS.check(raw);
      model = DDB_ER_IMPORT(raw);
    } catch {
      throw Error(t('Select a valid ER model with at least one node.', 'Scegli un modello ER valido con almeno un nodo.', '请选择至少包含一个节点的有效 ER 模型。'));
    }
    const name = file.name.replace(/\.[^.]+$/, '') || model.name;
    return create(name, {data:{er:{model}}}, 'report');
  }
  const pickER = () => pick('.er,.json,.nkdb,.deepdb', file => reportFrom(file));
  pages.projects = async ({ main, $, v, actions: a, draw }) => {
    const dockerDAV = false; // Docker capability
    const sessionKey=pid=>'nkdb:private:'+pid;
    let draft;
    try { draft=JSON.parse(sessionStorage.getItem(sessionKey(id))); }
    catch { sessionStorage.removeItem(sessionKey(id)); }
    const endpoint='/api/projects/';
    const versions = new Map();
    async function clean(pid,selected){
      if(!confirm(t('Delete local versions only? Pending uploads are kept.','Eliminare solo le versioni locali? Gli invii in attesa restano.','仅删除本地版本？待上传版本将保留。')+' · '+selected.length))return;
      const n=await WS.cleanLocal(pid,selected);
      toast(t('Deleted locally','Eliminate in locale','已从本地删除')+' · '+n+' / '+selected.length);
      draw();
    }
    const tabs=()=>WS.tabs();
    const tabBar=()=>window.nkProjects?'<nav class="ws-tabs"></nav>':'<nav class="ws-tabs">'+tabs().map(p=>'<span class="'+(p.id===id?'ws-tab-active':'')+'">'+
      button('open:'+p.id,p.name)+(p.id===id?'':button('untab:'+p.id,'×'))+'</span>').join('')+'</nav>';
    const active = current();
    const invalidProject = () => t('Invalid NKDB project file.', 'File di progetto NKDB non valido.', '无效的 NKDB 项目文件。');
    const validate = o => {
      if (o?.format !== 'deepDB/2' || typeof o.name !== 'string' || !o.name.trim() ||
          !o.data || typeof o.data !== 'object' || Array.isArray(o.data)) throw Error(invalidProject());
    };
    const importOne = async (f) => {
      if(f.size>64*1024*1024)throw Error(invalidProject());
      const text = await f.text();
      let o;
      try { o = JSON.parse(text); } catch { throw Error(invalidProject()); }
      if(o?.format==='nkdb/backup-1'){
        await NKStorage.restore(await NKStorage.unpack(o));draw();return;
      }
      if(o?.format==='nkdb/locked-1')throw Error(t('Use Settings · Storage and recovery to enter the password.','Inserisci la password in Impostazioni · Archiviazione e ripristino.','请在设置的存储与恢复中输入密码。'));
      if (o?.format === 'deepDB/batch' && Array.isArray(o.projects)) {
        o.projects.forEach(validate);
        for (const [i,x] of o.projects.entries())await NKStorage.migrate(x,i);
        draw();
        return;
      }
      if (o?.format !== 'deepDB/2' && (o?.model || o?.entities || o?.itemsArray || o?.erDesign)) return reportFrom(f, o);
      validate(o);
      const pid=await NKStorage.migrate(o,0);
      open(pid);
    };
    main.innerHTML =
      row(
        button('resume', t('Continue', 'Continua', '继续编辑'), 'primary'),
        button('new', '＋ ' + t('New project', 'Nuovo progetto', '新建项目')),
        button('import', t('Import', 'Importa', '导入')),
        fold(t('Export', 'Esporta', '导出'), row(
          button('export', t('Export project', 'Esporta progetto', '导出项目')),
          button('batch', t('Export all', 'Esporta tutto', '全部导出')))),
        button('snap', t('Save version', 'Salva versione', '保存版本')),
        window.deepdbDesktop ? '' : button('install',t('Install / Offline','Installa / Offline','安装与离线')),
      ) +
      tabBar()+erImport() + row(
        input('query', '', t('Search name or folder', 'Cerca nome o cartella', '搜索名称或文件夹')),
        '<select id="card-view" aria-label="'+t('Project view','Vista progetti','项目视图')+'"><option value="cards">'+t('Cards','Schede','卡片')+'</option><option value="list">'+t('List','Elenco','列表')+'</option></select>',
        '<select id="sort"><option value="recent">' +
          t('Recent', 'Recenti', '最近') +
          '</option><option>A–Z</option><option>★</option><option value="trash">' +
          t('Trash', 'Cestino', '回收站') +
          '</option></select>',
        button('showtrash',t('Trash','Cestino','回收站')),
      ) +
      '<div id="trash-info"></div><div class="ws-cards"></div>' +
      fold(
        t('Private server', 'Server privato', '私人服务器'),
        '<p>'+t(
          'One workspace contains ER, relational, NoSQL and algebra data. Connect opens a separate local workspace. Only this workspace syncs.',
          'Un workspace contiene ER, schema relazionale, NoSQL e algebra. Collega apre uno spazio locale separato. Si sincronizza solo questo workspace, non l’intero sito.',
          '每个工作区包含 ER、关系模式、NoSQL 和代数。连接会打开独立的本地工作区。仅同步当前工作区，不会同步整个站点。')+'</p>'+
        '<div class="ws-private">'+
          '<label>Endpoint'+input('server',endpoint,endpoint)+'</label>'+
          '<label>Token<input type="password" id="token" autocomplete="off" spellcheck="false"></label>'+
          '<label>Workspace'+input('room','','office')+'</label></div>'+
        (dockerDAV?row(button('davList',t('List workspaces','Elenca workspace','列出工作区')),
          '<select hidden id="davFiles" aria-label="Workspace"></select>'):'')+
        row(button('pull',t('Connect','Collega','连接'),'primary'),
          button('push',t('Upload workspace','Carica workspace','上传工作区')),
          button('unlink',t('Disconnect','Scollega','断开连接')))+
        '<small id="server-status" role="status"></small>',
      );
    const render = () => {
      versions.clear();
      const mode = v('sort');
      $('#trash-info').textContent=mode==='trash'?t('Restore any time. Permanent deletion is available after 30 days. Cloud files are kept.','Ripristino sempre disponibile. Eliminazione definitiva dopo 30 giorni. I file cloud restano intatti.','随时可恢复，满 30 天后可手动彻底删除。云端文件不会删除。'):'';
      $('#sort option[value="trash"]').textContent=t('Trash','Cestino','回收站')+' ('+list().filter(p=>p.deleted).length+')';
      const items = list()
        .filter(
          (p) =>
            !!p.deleted === (mode === 'trash') &&
            (mode !== '★' || p.star) &&
            [p.name, p.folder,p.tags,p.description].join(' ').toLowerCase().includes(v('query').toLowerCase()),
        )
        .sort((x, y) => Number(!!y.pinned)-Number(!!x.pinned)||(mode === 'A–Z' ? x.name.localeCompare(y.name) : y.updated - x.updated));
      if(window.nkProjects){
        window.nkProjects.tabs($('.ws-tabs'),tabs(),id);
        window.nkProjects.cards($('.ws-cards'),items,id,t,modules.report());
        return;
      }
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
              (p.pinned?'● ':'')+esc(p.name) +
              '</h2>' + (p.tags?'<small>'+esc(p.tags)+'</small>':'')+(p.description?'<p>'+esc(p.description)+'</p>':'')+
              row(
                p.deleted
                  ? b('trash', t('Restore', 'Ripristina', '恢复'))
                  : b('open', t('Open', 'Apri', '打开')) + b('report', modules.report()),
                p.deleted ? (p.deletedAt ? new Date(p.deletedAt).toLocaleDateString()+(Date.now()-p.deletedAt>=30*86400000 && p.id!==id ? b('purge',t('Delete forever','Elimina definitivamente','永久删除')):''):'') : fold(
                  t('Manage', 'Gestisci', '管理'),
                  row(
                    b('tab', t('New tab', 'Nuova scheda', '新标签页')),
                    b('pin',p.pinned?t('Unpin','Rimuovi fissaggio','取消置顶'):t('Pin','Fissa','置顶')),
                    b('details',t('Tags and description','Tag e descrizione','标签与描述')),
                    b('star', p.star ? '★' : '☆'),
                    b('rename', t('Edit', 'Modifica', '编辑')),
                    b('duplicate', t('Duplicate', 'Duplica', '复制')),
                    p.id !== id && !p.deleted ? b('trash', t('Trash', 'Cestino', '移入回收站')) : '',
                  ),
                ),
              ) +
              (p.deleted ? '' : '<details class="ws-versions" data-project="' + esc(p.id) + '"><summary>' +
                t('Save history','Cronologia salvataggi','保存历史') + '</summary><div></div></details>') +
              '</article>'
            );
          })
          .join('') || '<p>—</p>';
    };
    main.addEventListener('toggle', async e => {
      const box = e.target;
      if (!box.matches('.ws-versions')) return;
      const pid = box.dataset.project, body = box.lastElementChild;
      if (!box.open) { versions.delete(pid); body.replaceChildren(); return; }
      body.textContent = '…';
      try {
        const history = await file(pid + '/history') || [];
        if (!box.open || !box.isConnected) return;
        versions.set(pid, {history,body});
        const manual = [], automatic = [];
        history.forEach(({label, at, author, manual:saved, recovery}, i) => {
          const key = i + ':' + pid;
          const target = recovery || (saved ?? (label !== 'Auto')) ? manual : automatic;
          target.push('<section><b>' + esc(label) + '</b><small>' + esc(author) + ' · ' +
            esc(new Date(at).toLocaleString()) + '</small>' + row(
              button('graph:' + key,t('ER changes','Modifiche ER','图形对比')),
              button('diff:' + key,t('Compare','Confronta','对比')),
              button('restore:' + key,t('Restore','Ripristina','恢复')),
              button('removeVersion:' + key,t('Delete locally','Elimina in locale','删除本地版本'))) +
              '<div data-diff="' + i + '"></div></section>');
        });
        const logicalSize=new Blob([JSON.stringify(history)]).size;
        body.innerHTML = '<small>'+history.length+' / 30 · '+t('History in export','Cronologia esportata','导出时历史大小')+' '+(logicalSize/1048576).toFixed(2)+' MiB</small><strong>' + t('Manual saves','Salvataggi manuali','手动保存') + '</strong>' +
          (manual.join('') || '<p>' + t('No saves yet','Nessun salvataggio','暂无手动版本') + '</p>') +
          (automatic.length ? fold(t('Automatic','Automatici','自动保存'),automatic.join('')) : '');
        if(automatic.length)body.insertAdjacentHTML('beforeend',button('trimVersions:'+pid,t('Clear local autosaves','Elimina salvataggi automatici locali','清理本地自动版本')));
        if(pid===id)NKStorage.remoteHistory(body,history);
      } catch(err) { body.textContent = '—'; fail(err); }
    }, true);
    NKStorage.cloud(main);
    const view=$('#card-view');
    const applyView=()=>$('.ws-cards').classList.toggle('ws-list',view.value==='list');
    view.value=json('projectView','cards')==='list'?'list':'cards';
    applyView();
    view.onchange=()=>{set('projectView',view.value);applyView();};
    $('#sort').onchange = $('#query').oninput = render;
    render();
    main.ondragover = (e) => e.preventDefault();
    main.ondrop = (e) => {
      e.preventDefault();
      if (e.dataTransfer.files[0]) importOne(e.dataTransfer.files[0]).catch(fail);
    };
    const find = (pid) => list().find((p) => p.id === pid);
    const panel=$('#token').closest('details');
    const fields=['server','token','room'];
    const status=$('#server-status');
    let linked=!!draft?.uid, request;
    function remember(){
      if(linked)return;
      sessionStorage.setItem(sessionKey(id),JSON.stringify({
        server:v('server'),token:v('token'),room:v('room'),linked
      }));
    }
    function controls(){
      for(const field of fields)$('#'+field).readOnly=linked||!!request;
      for(const key of ['push','pull','davList']){
        const btn=panel.querySelector('[data-do="'+key+'"]');
        if(btn)btn.disabled=!!request||(linked&&key!=='push');
      }
      if($('#davFiles'))$('#davFiles').disabled=linked||!!request;
      panel.querySelector('[data-do="push"]').textContent=linked?t('Sync now','Sincronizza ora','立即同步'):t('Create on server','Crea sul server','在服务器创建');
      status.textContent=linked
        ?NKStorage.privateMessage()||t('Checking server…','Verifica del server…','正在检查服务器…')
        :t('Connect to an existing workspace or create a new one. Changes sync automatically in this tab.','Collega un workspace esistente o creane uno sul server. Le modifiche si sincronizzano in questa scheda.','连接已有工作区或在服务器创建新工作区。当前标签页会自动双向同步。');
    }
    for(const field of fields){
      const el=$('#'+field);
      if(draft)el.value=draft[field]??'';
      el.oninput=el.onchange=()=>{
        if(field!=='room'&&$('#davFiles'))$('#davFiles').hidden=true;
        remember();
      };
    }
    if(draft)panel.open=true;
    controls();
    if($('#davFiles'))$('#davFiles').onchange=()=>{
      if(v('davFiles')){$('#room').value=v('davFiles');remember();}
    };
    function unlink(){
      request?.abort();
      const stopped=NKStorage.disconnectPrivate();
      linked=false;
      $('#server').value=endpoint;
      $('#token').value=$('#room').value='';
      if($('#davFiles')){$('#davFiles').hidden=true;$('#davFiles').replaceChildren();}
      controls();
      return stopped;
    }
    const server = async action => {
      if(request)return;
      const listing=action==='list',push=action==='push';
      if(linked)return push?NKStorage.syncPrivate():undefined;
      if(push&&!NKStorage.canPublish())throw Error(t('Stop cloud sync first.','Ferma prima la sincronizzazione cloud.','请先停止云端同步。'));
      const name=v('room').trim();
      const url=new URL(v('server').trim()||endpoint,location.href);
      if(url.username||url.password||url.search||url.hash||!['https:','http:'].includes(url.protocol))
        throw Error(t('Check the endpoint.','Controlla l’indirizzo del server.','请检查服务器地址。'));
      url.pathname=url.pathname.replace(/\/+$/,'')+'/';
      const internal=url.origin===location.origin&&url.pathname===endpoint;
      if(listing&&!internal)throw Error('Use /api/projects/');
      if(!internal&&url.protocol!=='https:'&&!['127.0.0.1','localhost','[::1]'].includes(url.hostname))
        throw Error(t('Use HTTPS for remote servers.', 'Usa HTTPS per i server remoti.', '远程服务器必须使用 HTTPS。'));
      if(!v('token').trim())throw Error(t('Enter the access token.', 'Inserisci il token di accesso.', '请输入访问令牌。'));
      if(!listing){
        if(!/^[\w-]{1,120}$/.test(name))throw Error(t('Workspace · Use 1–120 letters A–Z, digits, _ or -.', 'Workspace · Usa da 1 a 120 lettere A–Z, numeri, _ o -.', '工作区名称限 1–120 个英文字母、数字、下划线或连字符。'));
        url.pathname+=name;
      }
      remember();
      const ctl=request=new AbortController();
      controls();
      const timeout=setTimeout(()=>ctl.abort(),45000);
      status.textContent=t('Connecting…','Connessione…','正在连接…');
      try{
        const auth='Bearer '+v('token').trim();
        const form={server:v('server'),token:v('token'),room:name};
        const unsupported=t('Update the private server to enable safe sync.','Aggiorna il server privato per la sincronizzazione sicura.','请升级私人服务器以启用安全同步。');
        const exists=t('Workspace exists. Use Connect.','Workspace già presente. Usa Collega.','工作区已存在，请使用连接。');
        let snapshot;
        if(push){
          const check=await fetch(url,{headers:{Authorization:auth},redirect:'error',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:ctl.signal});
          await check.body?.cancel();
          if(check.ok)throw Error(exists);
          if(check.status!==404)throw Error('HTTP '+check.status);
          if(check.headers.get('X-NKDB-Sync')!=='1')throw Error(unsupported);
          dispatchEvent(new Event('nkdb:flush'));
          snapshot=await WS.syncSnapshot();
        }
        const res=await fetch(url,{
          headers:{Authorization:auth,...(push?{'Content-Type':'application/json','If-None-Match':'*'}:{})},
          method:push?'POST':'GET',body:push?JSON.stringify(snapshot):undefined,
          redirect:'error',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:ctl.signal
        });
        if(push&&res.status===412)throw Error(exists);
        if(res.status===401||res.status===403)throw Error(t('Access denied. Check the token.','Accesso negato. Verifica il token.','访问被拒绝，请检查令牌。'));
        if(!push&&res.status===404)throw Error(t('Workspace not found. Check the name and endpoint.','Workspace non trovato. Controlla nome e indirizzo.','找不到工作区，请检查名称和地址。'));
        if(!res.ok)throw Error('HTTP '+res.status);
        if(!panel.isConnected||ctl.signal.aborted)return;
        const tag=res.headers.get('etag');
        if(!listing&&(res.headers.get('X-NKDB-Sync')!=='1'||!/^"[^"]+"$/.test(tag||'')))throw Error(unsupported);
        if(push){
          await NKStorage.connectPrivate(id,form,url.href,tag,snapshot);
          linked=true;
          toast(t('Workspace uploaded.','Workspace caricato.','工作区已上传。'));return;
        }
        if(Number(res.headers.get('content-length'))>33554432)throw Error(invalidProject());
        const o=await res.json();
        if(!main.isConnected||!panel.isConnected||ctl.signal.aborted)return;
        if(listing){
          const select=$('#davFiles');
          select.replaceChildren(new Option(t('Choose a workspace','Scegli un workspace','选择工作区'),''));
          for(const filename of o)if(/^[\w-]{1,120}\.json$/.test(filename))select.add(new Option(filename,filename.slice(0,-5)));
          select.hidden=select.length===1;
          if(select.hidden)toast(t('No workspaces','Nessun workspace','没有工作区'));
          return;
        }
        validate(o);
        if(Object.entries(o.data).some(([k,x])=>!WS.kinds.includes(k)||!x||typeof x!=='object'))throw Error(invalidProject());
        if(o.data.er && (!Array.isArray(o.data.er.model?.entities)||!Array.isArray(o.data.er.model?.relationships)))
          throw Error(invalidProject());
        const pid=await create(name,o,null);
        if(ctl.signal.aborted||!panel.isConnected)return;
        await NKStorage.connectPrivate(pid,form,url.href,tag,o);
        await unlink();
        await open(pid);
      }catch(error){
        if(!ctl.signal.aborted)throw error;
        if(sessionStorage.getItem(sessionKey(id)))throw Error(t('Server timeout','Tempo di connessione scaduto','连接超时'));
      }finally{clearTimeout(timeout);request=null;controls();}
    };
    Object.assign(a, {
      push:()=>server('push'),
      pull:()=>server('pull'),
      davList:()=>server('list'),
      unlink,
      resume: () => go('er'),
      new: async () => create(await WS.ask(t('Project name', 'Nome progetto', '项目名'))),
      open: (pid) => (pid === id ? go('er') : open(pid)),
      pin:pid=>{meta({pinned:!find(pid).pinned},pid);render()},
      details:async pid=>{
        const item=find(pid),tags=await WS.ask(t('Tags','Tag','标签'),item.tags||'');
        if(tags===null)return;
        const description=await WS.ask(t('Description','Descrizione','描述'),item.description||'');
        if(description!==null){meta({tags,description},pid);render()}
      },
      star: (pid) => {
        meta({ star: !find(pid).star }, pid);
        render();
      },
      showtrash: ()=>{$('#sort').value='trash';$('#query').value='';render();},
      purge: async pid=>{
        if(confirm(t('Delete this project and all its local versions forever?','Eliminare il progetto e tutte le versioni locali?','永久删除此项目及所有本地版本？')+' '+find(pid).name)){
          await WS.purge(pid);render();
        }
      },
      trash: async (pid) => {
        const deleted=!find(pid).deleted;
        if(deleted){
          WS.set('dav-active-'+pid,false);
          sessionStorage.removeItem(sessionKey(pid));
          await WS.file(pid+'/private-base',null);
          await WS.file(pid+'/dav-v2',null);
        }
        meta({deleted,deletedAt:deleted?Date.now():null},pid);
        if(!deleted)$('#sort').value='recent';
        render();
      },
      rename: async (pid) => {
        const p = find(pid),
          name = await WS.ask(t('Name', 'Nome', '名称'), p.name);
        if (!name) return;
        meta({ name, folder: await WS.ask(t('Folder', 'Cartella', '文件夹'), p.folder || '') ?? p.folder }, pid);
        draw();
      },
      install: WS.install,
      untab:pid=>{set('tabs',tabs().map(p=>p.id).filter(k=>k!==pid)); WS.header();draw();},
      tab: (pid) => {
        set('tabs',[...new Set([...tabs().map(p=>p.id),pid])]);
        WS.header();
        if(window.nkProjects)window.nkProjects.tabs($('.ws-tabs'),tabs(),id);
        else $('.ws-tabs').outerHTML=tabBar();
        if(window.deepdbDesktop) return open(pid);
        const url = new URL(location.href);
        url.searchParams.set('project', pid);
        url.hash = '/tools/er';
        window.open(url.href, '_blank', 'noopener');
      },
      batch: async () =>
        dl('workspace.nkdb', {
          format: 'deepDB/batch',
          projects: await Promise.all(
            list()
              .filter((p) => !p.deleted)
              .map((p) => WS.readProject(p.id)),
          ),
        }),
      duplicate: async (pid) => create(find(pid).name + ' (2)', await WS.readProject(pid)),
      erReport: pickER,
      report: pid => pid === id ? go('report') : open(pid, 'report'),
      import: () => pick('.er,.nkdb,.deepdb,.json', importOne),
      export: async () => dl(active.name + '.nkdb', await pack()),
      snap: async () => {
        const label = t('Version name', 'Nome versione', '版本名');
        const name = window.deepdbDesktop ? await DDB.ui.prompt({ title:label, label, value:new Date().toLocaleString() }) : prompt(label);
        if (name) {
          if (DDB.room.active) await DDB.room.saveTogether(name);
          else {
            await snapshot(name);
            toast(t('Version saved','Versione salvata','已保存版本'));
          }
          await draw();
        }
      },
      removeVersion: (i,pid)=>clean(pid,[versions.get(pid).history[i]]),
      trimVersions: pid=>clean(pid,versions.get(pid).history.filter(v=>!v.recovery && !(v.manual??v.label!=='Auto'))),
      restore: async (i,pid) => {
        const {obj,label} = versions.get(pid).history[i];
        if (!confirm(t('Replace this project? A recovery point will be kept.',
          'Sostituire il progetto? Verrà conservato un punto di ripristino.',
          '替换此项目？系统会先保留恢复点。') + '\n' + find(pid).name + ' · ' + label)) return;
        await WS.replaceVersion(pid,obj);
        if (pid === id) return open(pid);
        toast(t('Project restored','Progetto ripristinato','项目已恢复'));
        draw();
      },
      graph: async (i,pid) => {
        const version = versions.get(pid).history[i];
        WS.compareER(version.obj.data.er?.model,(await WS.readProject(pid)).data.er?.model,version.label);
      },
      diff: async (i,pid) => {
        const {history,body} = versions.get(pid);
        const box = body.querySelector('[data-diff="' + i + '"]');
        if (box.childElementCount) return box.replaceChildren();
        const old = history[i].obj, now = await WS.readProject(pid);
        const changes = diff(old.data,now.data);
        box.innerHTML = '<small>' + t('− Saved / + Current','− Salvato / + Attuale','− 历史版本 / + 当前项目') +
          '</small>' + pre(changes.slice(0,30000) + (changes.length > 30000 ? '…' : '') +
            ((old.database || '') !== now.database ? '\n' + t('Database changed','Database modificato','数据库有变更') : ''));
      },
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
  pages.report = ({ main, $, v, actions: a }) => {
    a.erReport = pickER;
    const d = get('report') || {},
      m = get('er')?.model;
    const names = new Map((m?.entities || []).map(e => [e.id,e.name]));
    const rt = (...labels) => labels[Number(v('outlang'))] || t(...labels);
    main.ondragover = event => event.preventDefault();
    main.ondrop = event => {
      event.preventDefault();
      const f = event.dataTransfer.files[0];
      if (f) reportFrom(f).catch(fail);
    };
    main.innerHTML = erImport() +
      row(
        input('cover', d.cover || '',t('Report title','Titolo relazione','报告标题')),
        input('school',d.school || '',t('School / Class','Scuola / Classe','学校 / 班级')),
        input('student', d.student, t('Student / ID', 'Studente / ID', '姓名 / 学号')),
        '<select id="outlang"><option value="0">EN</option><option value="1">IT</option><option value="2">中文</option></select>',
        '<select id="paper"><option>A4</option><option>A3</option></select><select id="orientation"><option value="portrait">' +
          t('Portrait', 'Verticale', '纵向') +
          '</option><option value="landscape">' +
          t('Landscape', 'Orizzontale', '横向') +
          '</option></select>',
        button('print', 'PDF / ' + t('Print', 'Stampa', '打印'), 'primary'),
        button('docx','Word (.docx)'),
        button('word', t('Save HTML', 'Salva HTML', '保存 HTML')),
      ) +
      area('requirements', d.requirements || '', 3) +
      '<article id="paperBody"></article>';
    const render = () => {
      const fields = { cover:v('cover'),school:v('school'),student: v('student'), requirements: v('requirements'), language: v('outlang'),
        paper:v('paper'), orientation:v('orientation') };
      const stage = $('#paperBody');
      const schema = DDB.sqlUnlocked() && m && ERSCHEMA.build(m);
      stage.innerHTML =
        '<h1>' +
        esc(fields.cover || current().name) +
        '</h1><p>' + esc(fields.school) + '</p><p>' +
        esc(fields.student) +
        '</p>' +
        pre(fields.requirements) +
        (m
          ? '<h2>01 / designER</h2><p>' +
            rt('Entities','Entità','实体') + ' · ' + m.entities.length + ' &nbsp; ' +
            rt('Relationships','Associazioni','关系') + ' · ' + m.relationships.length + '</p>' +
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
            (m.relationships?.length ? '<h2>' + rt('Relationships','Associazioni','关系') + '</h2>' +
              table([rt('Name','Nome','名称'),rt('Entity','Entità','实体'),rt('Role','Ruolo','角色'),rt('Cardinality','Cardinalità','基数')],
                m.relationships.flatMap(r => (r.participants.length ? r.participants : [{}]).map(p =>
                  [r.name, names.get(p.entityId) || '—', p.role || '—', p.min == null ? '—' : '('+p.min+', '+p.max+')']))) : '') +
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
      if (!m?.entities?.length && !m?.relationships?.length) {
        const empty = document.createElement('p');
        empty.textContent = t('Import an ER diagram or add entities in designER to populate this report.',
          'Importa un diagramma ER o aggiungi entità in designER per compilare la relazione.',
          '导入 ER 图或在 designER 中添加实体，即可生成报告。');
        stage.append(empty);
      }
      const headings=Array.from(stage.querySelectorAll('h2'));
      if(headings.length){
        const toc=document.createElement('nav'), caption=document.createElement('strong');
        caption.textContent=rt('Contents','Indice','目录');toc.append(caption);
        headings.forEach((h,i)=>{
          h.id='paper-section-'+i;
          const link=document.createElement('a');
          link.href='#'+h.id;link.textContent=h.textContent;
          link.onclick=e=>{e.preventDefault();h.scrollIntoView({block:'start'});};
          toc.append(link);
        });
        headings[0].before(toc);
      }
      return fields;
    };
    $('#outlang').value =
      d.language || { en: '0', it: '1', zh: '2' }[document.documentElement.lang.slice(0, 2)] || '0';
    if (d.paper === 'A3') $('#paper').value = d.paper;
    if (d.orientation === 'landscape') $('#orientation').value = d.orientation;
    main.oninput = () => save('report', render());
    render();
    a.docx = async () => {
      const copy=$('#paperBody').cloneNode(true);
      const name=(v('cover').trim() || current().name).replace(/[\\/:*?"<>|]/g,'-');
      await load('assets/vendor/word.js');
      const blob=await NKWord(copy,v('paper'),v('orientation')==='landscape');
      DDB.io.download(name+'.docx',blob,'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    };
    a.print = () => {
      const style = document.createElement('style');
      style.textContent = '@page{size:' + v('paper') + ' ' + v('orientation') + '; margin:14mm; @bottom-center {content:counter(page) " / " counter(pages)}}';
      document.head.append(style);
      window.print();
      style.remove();
    };
    a.word = () =>
      dl(current().name + '.html', '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
        esc(current().name) + '</title><style>nav a{display:block}body{max-width:960px;margin:4% auto;padding:16px;font:16px/1.5 system-ui;color:#222}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccc;padding:8px;text-align:left}pre{white-space:pre-wrap}svg,img{max-width:100%}svg{width:100%}h2,h3{break-after:avoid}tr{break-inside:avoid}</style>' + $('#paperBody').innerHTML);
  };
  WS.mountPreferences = (main) => {
    const v = name => main.querySelector('#' + name).value;
    const a = {};
    main.onclick = event => {
      const key = event.target.closest('[data-do]')?.dataset.do;
      if (key && Object.hasOwn(a,key)) a[key]();
    };
    const p = json('prefs', {});
    const guide=[
      [t('Start a workspace','Crea un workspace','创建工作区'),
       t('In Projects choose New project. Switch among designER, translatER, noER and designQT to work on the same workspace.',
         'In Progetti scegli Nuovo progetto. Passa da designER a translatER, noER o designQT per lavorare nello stesso workspace.',
         '在项目页新建项目。切换 designER、translatER、noER 和 designQT 时，数据属于同一个工作区。')],
      [t('Save and restore','Salva e ripristina','保存与恢复'),
       t('Edits are saved locally. Choose Save version in Projects to name a checkpoint. Open the project history to compare or restore it.',
         'Le modifiche si salvano in locale. In Progetti scegli Salva versione e assegna un nome. Apri la cronologia per confrontare o ripristinare una versione.',
         '修改会自动保存在本机。在项目页保存命名版本，展开历史记录即可比较或恢复。')],
      [t('Connect to a private server','Collega un server privato','连接私人服务器'),
       t('In Projects open Private server. Enter the endpoint, NKDB token and remote workspace name. Connect downloads a separate copy. Create on server publishes a new workspace. Changes sync automatically while open. Disconnect clears this tab’s credentials for the workspace and keeps both copies.',
         'In Progetti apri Server privato. Inserisci indirizzo, token NKDB e nome del workspace remoto. Collega scarica una copia separata. Crea sul server pubblica un nuovo workspace. Le modifiche si sincronizzano automaticamente mentre è aperto. Scollega cancella le credenziali del workspace nella scheda e conserva entrambe le copie.',
         '在项目页打开私人服务器，输入地址、NKDB 令牌和远端工作区名称。连接会下载独立副本，在服务器创建后，打开的工作区会自动双向同步。断开后清除此标签页中该工作区的凭据，保留两份数据。')],
      [t('Automatic sync or live editing','Sincronizzazione o collaborazione','自动同步与协作'),
       t('For automatic WebDAV sync use Add cloud. For simultaneous editing open P2P in designER and share the invitation only with participants.',
         'Per sincronizzare automaticamente con WebDAV usa Aggiungi cloud. Per modificare insieme apri P2P in designER e condividi il link solo con i partecipanti.',
         '如需 WebDAV 自动同步，请使用添加云盘。多人实时编辑请在 designER 中打开 P2P，仅向参与者发送邀请链接。')]
    ];
    main.innerHTML =
      fold(t('How to use','Guida all’uso','使用指南'),
        '<ol class="ws-guide">'+guide.map(([title,text])=>'<li><strong>'+esc(title)+'</strong><p>'+esc(text)+'</p></li>').join('')+'</ol>')+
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
            '<label for="font">' + t('Text size','Dimensione testo','文字大小') + '</label><input id="font" type="range" min="12" max="21" value="' +
              (Number(p.font) || 14) +
              '"><label for="bg">' + t('Canvas','Tela','画布底色') + '</label><input type="color" id="bg" value="' +
              esc(p.bg || '#fafafc') +
              '">',
            button('focus', t('Focus · Esc', 'Focus · Esc', '专注 · Esc')),
            button('full', t('Fullscreen', 'Schermo intero', '全屏')),
          ),
      ) +
      card(t('Identity', 'Profilo', '身份'), '<label for="nickname">' + t('Nickname','Nome utente','昵称') + '</label>' + input('nickname', json('nickname', ''))) +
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
    const shortcuts = Object.fromEntries(Object.entries(json('shortcuts', {})).filter(([k])=>Object.hasOwn(modules,k)));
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
    NKStorage.settings(main);
    const heading=(title,before)=>{
      const h=document.createElement('h2');
      h.className='ws-prefs-group';h.textContent=title;before.before(h);
    };
    heading(t('Controls and terms','Comandi e termini','操作与术语'),main.querySelector('article:last-of-type + details'));
    heading(t('Data and privacy','Dati e privacy','数据与隐私'),main.querySelector('.nk-section'));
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
      if (e.target.dataset.pref === 'auto' && p.auto) {
        p.dark = matchMedia('(prefers-color-scheme: dark)').matches;
        main.querySelector('[data-pref=dark]').checked = p.dark;
      }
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
      main.closest('.modal').querySelector('[data-close]').click();
      if (!['er','ra','noer','translater'].includes(document.body.dataset.route)) go('er');
    };
    a.full = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(fail);
  };
})();
