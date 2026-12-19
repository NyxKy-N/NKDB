const peerColor = (id) => 'hsl(' + (parseInt(id.slice(0, 6), 16) % 360) + ' 65% 36%)';
document.documentElement.classList.toggle('hide-peers', sessionStorage.getItem('ddb-hide-peers') === '1');
const sharedReturn = location.hash.match(
  /^#\/tools\/(translater|noer|ra)\?join=([a-f0-9]{32}\.[a-f0-9]{32})$/,
);
if (sharedReturn) history.replaceState(null, '', '#/tools/er?join=' + sharedReturn[2]);
// The ER editor owns the connection even when its DOM is parked by the router.
window.DDB.room = (() => {
  const tools = { er: 'designER', translater: 'translatER', noer: 'noER', ra: 'designQT' };
  const editors = new Map(),
    personal = new Map(),
    buffers = new Map(),
    timers = new Map();
  let session = null,
    guest = false,
    applying = false,
    source = null,
    entry = null;
  const clone = structuredClone;
  const same = (a, b) => window.nkSameSnapshot ? window.nkSameSnapshot(a,b) : JSON.stringify(a) === JSON.stringify(b);
  function initial(k) {
    if (session && guest && buffers.has(k)) return clone(buffers.get(k));
    if (editors.has(k)) return editors.get(k).read();
    const draft = DDB.draft.load(k);
    return k === 'translater'
      ? { tables: draft?.tables || [{ id: 'first', name: '', attrs: [] }] }
      : draft?.model || null;
  }
  const viewErrors = new Map();
  function sync(k) {
    const adapter = editors.get(k),
      value = buffers.get(k);
    if (!adapter || !session || !buffers.has(k)) return;
    clearTimeout(timers.get(k));
    timers.delete(k);
    if (adapter.composing || adapter.busy() || adapter.until > Date.now()) {
      timers.set(
        k,
        setTimeout(() => sync(k), 60),
      );
      return;
    }
    applying = true;
    try {
      if (!same(adapter.last, value)) {
        const active = document.activeElement;
        const attr = ['data-bind', 'data-table-name'].find(
          (k) => adapter.root.contains(active) && active.hasAttribute(k),
        );
        const start = attr && active.selectionStart;
        const oldLength = attr ? active.value.length : 0;
        adapter.write(clone(value));
        if (attr) {
          const input = Array.from(adapter.root.querySelectorAll('input[' + attr + ']')).find(
            (x) => x.getAttribute(attr) === active.getAttribute(attr),
          );
          if (input && start != null && input.selectionStart != null) {
            input.focus({ preventScroll: true });
            const offset = Math.max(0, start + input.value.length - oldLength);
            input.setSelectionRange(offset, offset);
          }
        }
        adapter.last = clone(value);
        session.applied(k);
      }
      if (k === 'translater') adapter.source(source);
      viewErrors.delete(k);
    } catch {
      // A delayed IME/drag refresh runs outside the Yjs observer. Keep the
      // latest buffer and retry only while this editor still owns its view.
      const attempt=(viewErrors.get(k)||0)+1;
      viewErrors.set(k,attempt);
      if(attempt===3) DDB.ui.toast(WS.t('Retrying view update','Nuovo tentativo di aggiornamento','正在重试更新视图'),'warn');
      timers.set(k,setTimeout(()=>{if(editors.get(k)===adapter)sync(k)},Math.min(3000,40*2**Math.min(attempt,7))));
    } finally {
      applying = false;
    }
  }
  function receive(k, value) {
    WS.check(value);
    buffers.set(k, clone(value));
    if (session && !guest && !editors.has(k) && !same(initial(k), value)) {
      const old = DDB.draft.load(k) || {};
      if (k === 'translater') DDB.draft.save(k, { tables: value.tables, model: source, sql: '' });
      else if (value) DDB.draft.save(k, { ...old, model: value });
      else DDB.draft.clear(k);
    }
    sync(k);
    if (k === 'translater') for (const key of bars.keys()) refresh(key);
  }
  function change(k) {
    const a = editors.get(k);
    if (!a || applying || !session || !buffers.has(k) || viewErrors.has(k)) return;
    const next = a.read();
    if (same(a.local, next)) return;
    const prev = a.local;
    // All three room adapters return detached snapshots. Share this immutable baseline.
    a.local = a.last = next;
    const merged = session.toolEdit(k, prev, next);
    if (merged !== undefined) {
      buffers.set(k, merged);
      if (!same(next, merged)) sync(k);
      else session.applied(k);
    }
  }
  let lastPointer = 0,
    following = null;
  const pointers = new Map();
  function pointer(id, p) {
    const old = pointers.get(id);
    if (old) clearTimeout(old.expiry);
    const a = p && editors.get(p.tool);
    if (!a || p.tool !== document.body.dataset.route || document.documentElement.classList.contains('hide-peers')) {
      old?.remove();
      pointers.delete(id);
      return;
    }
    const target =
      p.selected &&
      a.root.querySelector(
        '[data-node="' +
          CSS.escape(p.selected) +
          '"],.noer-node[data-col="' +
          CSS.escape(p.selected) +
          '"],[data-table="' +
          CSS.escape(p.selected) +
          '"]',
      );
    if (following === id) {
      if (a.follow) a.follow(p.view);
      else if (target) target.scrollIntoView({ block: 'nearest' });
    }
    const rect = (target || a.root).getBoundingClientRect();
    const el = old || document.createElement('span');
    if (!old) {
      el.className = 'peer-pointer';
      el.dataset.i18nSkip = '';
      el.style.background = peerColor(id);
      document.body.append(el);
      pointers.set(id, el);
    }
    const label = '➤ ' + p.name + (p.editing ? ' ✎' : '');
    if (el.textContent !== label) el.textContent = label;
    el.style.left = Math.min(innerWidth - 100, rect.left + rect.width * p.x) + 'px';
    el.style.top = Math.min(innerHeight - 32, rect.top + rect.height * p.y) + 'px';
    el.expiry = setTimeout(() => {
      if (pointers.get(id) === el) pointer(id, null);
    }, 3500);
  }
  function attach(k, a) {
    a.root.addEventListener('pointermove', (e) => {
      if (!session || Date.now() - lastPointer < 40) return;
      lastPointer = Date.now();
      const el = e.target.closest('[data-node],.noer-node,[data-table]') || a.root;
      const r = el.getBoundingClientRect();
      session.cursor({
        tool: k,
        x: (e.clientX - r.left) / r.width,
        y: (e.clientY - r.top) / r.height,
        view: a.view?.() || { x: 0, y: 0, s: 1 },
        selected: el.dataset.node || el.dataset.col || el.dataset.table || '',
        editing: a.root.contains(document.activeElement) && document.activeElement.matches('input,textarea'),
      });
    });
    a.root.addEventListener('pointerdown', () => (following = null));

    a.local = a.read();
    a.root.addEventListener('compositionstart', () => (a.composing = true));
    a.root.addEventListener('compositionend', () => (a.composing = false));
    a.root.addEventListener(
      'input',
      () => {
        a.until = Date.now() + 220;
      },
      true,
    );
    const apply = a.write;
    a.write = (v) => {
      apply(v);
      a.local = a.read();
    };
    viewErrors.delete(k);
    editors.set(k, a);
    if (session) {
      personal.set(k, a.snapshot());
      sync(k);
    }
  }
  function begin(s, isGuest, er) {
    session = s;
    guest = isGuest;
    source = er;
    for (const [k, a] of editors) {
      if (!personal.has(k)) personal.set(k, a.snapshot());
      a.last = undefined;
      sync(k);
    }
    document.documentElement.classList.add('in-room');
    for (const k of Object.keys(tools)) refresh(k);
  }
  function end() {
    session = null;
    following = null;
    for (const id of pointers.keys()) pointer(id, null);
    document.documentElement.classList.remove('in-room');
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    viewErrors.clear();
    buffers.clear();
    applying = true;
    try {
      for (const [k, a] of editors) {
        if (guest && personal.has(k)) a.restore(personal.get(k));
        a.local = a.read();
        a.last = undefined;
      }
    } finally {
      applying = false;
      personal.clear();
      guest = false;
      source = null;
    }
    for (const k of Object.keys(tools)) refresh(k);
  }
  const bars = new Map();
  function refresh(k) {
    const bar = bars.get(k);
    if (!bar) return;
    bar.nav.hidden = !session || !buffers.has('translater');
    if (k === 'er') return;
    bar.btn.textContent = entry?.textContent || 'P2P';
    bar.btn.title = entry?.title || 'P2P';
    bar.btn.dataset.sync = entry?.dataset.sync || '';
    bar.btn.disabled = !!session && !buffers.has('translater');
  }
  function decorate(k, root) {
    if (!tools[k]) return;
    const bar = root.querySelector('.tool-bar');
    if (!bar) return;
    const nav = document.createElement('nav');
    nav.className = 'room-switch';
    nav.dataset.i18nSkip = '';
    nav.setAttribute('aria-label', WS.t('Shared tools', 'Strumenti condivisi', '共享工具'));
    if(window.nkTools)nkTools.room(nav,tools,k);
    else for (const [key, name] of Object.entries(tools)) {
      const link = document.createElement('a');
      link.href = '#/tools/' + key;
      link.textContent = name;
      if (k === key) link.setAttribute('aria-current', 'page');
      nav.append(link);
    }
    if (k === 'translater') {
      root.addEventListener('keydown', (e) => {
        if (!session || DDB.util.inField(e) || !(e.ctrlKey || e.metaKey)) return;
        const key = e.key.toLowerCase();
        if (!['z', 'y'].includes(key)) return;
        e.preventDefault();
        session.history(k)[key === 'y' || e.shiftKey ? 'redo' : 'undo']();
      });
      for (const [op, label] of [
        ['undo', WS.t('Undo', 'Annulla', '撤销')],
        ['redo', WS.t('Redo', 'Ripeti', '重做')],
      ]) {
        const b = document.createElement('button');
        b.textContent = label;
        b.onclick = () => session?.history(k)[op]();
        nav.append(b);
      }
    }
    bar.after(nav);
    nav.addEventListener('click', (e) => e.stopPropagation());
    if (k === 'ra') {
      const ops = root.querySelector('.ra-ops');
      const empty = root.querySelector('#raHint span');
      if (empty) {
        empty.dataset.i18nSkip = '';
        empty.textContent = WS.t(
          'Choose Relation to add your first table.',
          'Scegli Relazione per aggiungere la prima tabella.',
          '点击“关系”添加第一张表。',
        );
      }
      if (ops) {
        for (const [key, text] of [
          ['relation', WS.t('Start here', 'Inizia qui', '起点')],
          ['select', WS.t('Filter and shape', 'Filtra e trasforma', '筛选与变换')],
          ['join', WS.t('Combine relations', 'Combina relazioni', '合并关系')],
        ]) {
          const label = document.createElement('strong');
          label.textContent = text;
          label.dataset.i18nSkip = '';
          ops.querySelector('[data-kind="' + key + '"]').before(label);
        }
      }
    }
    if (k === 'translater') {
      const tools = root.querySelector('.tr-head-actions');
      const menu = document.createElement('details');
      menu.className = 'dd-file-menu tr-exports';
      const title = document.createElement('summary');
      title.className = 'btn btn--sm';
      title.textContent = WS.t('Export', 'Esporta', '导出');
      title.dataset.i18nSkip = '';
      const pop = document.createElement('div');
      pop.className = 'dd-file-pop';
      for (const [cmd, label] of [
        ['download', WS.t('Text file', 'File di testo', '文本文件')],
        ['download-sql', 'SQL'],
        ['download-md', 'Markdown'],
      ]) {
        const el = tools.querySelector('[data-tr="' + cmd + '"]');
        el.textContent = label;
        el.dataset.i18nSkip = '';
        pop.append(el);
      }
      menu.append(title, pop);
      tools.append(menu);
      tools.querySelector('[data-tr=copy]').remove();
      const tip = document.createElement('p');
      tip.className = 'tr-guide';
      tip.dataset.i18nSkip = '';
      tip.textContent = WS.t(
        'Name a table, then enter columns separated by commas. Press Enter to add them.',
        'Dai un nome alla tabella, poi inserisci le colonne separate da virgole e premi Invio.',
        '先填写表名，再用逗号分隔列名，按回车添加。',
      );
      tools.closest('.tr-pane-head').after(tip);
      const done = root.querySelector('[data-tr=done]');
      done.dataset.i18nSkip = '';
      done.textContent = WS.t('Check schema', 'Verifica schema', '检查模式');
      const sourcePane = root.querySelector('.tr-src');
      const toggle = document.createElement('button');
      toggle.className = 'btn btn--sm source-toggle';
      toggle.dataset.i18nSkip = '';
      toggle.textContent = WS.t('Source ER', 'Schema ER', '查看 ER 图');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.onclick = () =>
        toggle.setAttribute('aria-expanded', String(sourcePane.classList.toggle('show-source')));
      tools.prepend(toggle);
    }
    if (k === 'noer') {
      const section = root.querySelector('.tool-left [data-act=ref-mode]');
      if (section) {
        const tip = document.createElement('p');
        tip.className = 'hint';
        tip.dataset.i18nSkip = '';
        tip.textContent = WS.t(
          'Add a collection, then add fields inside it. To link two collections, select the source first.',
          'Crea una collezione e aggiungi i campi. Per collegarne due, seleziona prima la sorgente.',
          '先新增集合，再在集合内添加字段。建立引用时先选来源，再选目标。',
        );
        section.after(tip);
      }
    }
    let btn = bar.querySelector('[data-act=live]');
    if (k === 'er') {
      entry = btn;
      new MutationObserver(() => {
        for (const key of Object.keys(tools)) if (key !== 'er') refresh(key);
      }).observe(entry, { childList: true, attributes: true, attributeFilter: ['title'] });
      if (pending) {
        const previous = pending;
        pending = false;
        setTimeout(() => {
          entry.click();
          location.hash = '#/tools/' + previous;
        }, 0);
      }
    } else {
      btn = document.createElement('button');
      btn.className = 'btn btn--sm';
      btn.dataset.room = '';
      btn.dataset.i18nSkip = '';
      bar.querySelector('.tool-title').after(btn);
      btn.onclick = (e) => {
        e.stopPropagation();
        if (entry) entry.click();
        else {
          pending = k;
          location.hash = '#/tools/er';
        }
      };
    }
    bars.set(k, { btn, nav });
    refresh(k);
  }
  let pending = false;
  function route(k) {
    for (const id of pointers.keys()) pointer(id, null);
    session?.announce();
    if (session && tools[k] && !location.hash.includes('?join=')) {
      history.replaceState(null, '', location.hash + '?join=' + session.link.split('?join=')[1]);
    }
  }
  return {
    pointer,
    follow(id) {
      following = following === id ? null : id;
    },
    get phase(){return session ? session.phase : 'IDLE'},
    diagnostics:()=>session ? session.diagnostics() : {phase:'IDLE',events:[]},
    currentER() {
      if(!session)throw Error('No active room');
      return session.currentER();
    },
    history: (k) => session?.history(k),
    lease: (id) => session?.lease(id) ?? true,
    yieldDrag(id) {
      for (const a of editors.values()) a.cancelDrag?.(id);
    },
    initial,
    receive,
    change,
    attach,
    begin,
    end,
    decorate,
    route,
    async saveTogether(label,restored=false) {
      if (!session) return;
      try {
        if(session.phase==="RESTORING")throw Error("Restore in progress");
        if(!restored)for (const k of editors.keys()) change(k);
        const room=session;
        if(restored){
          // The CRDT checkpoint is durable before all editor adapters have
          // necessarily redrawn. Never flush a stale adapter into local history.
          const deadline=performance.now()+4000;
          while(room.viewsPending||timers.size||viewErrors.size){
            if(room!==session||performance.now()>=deadline)throw Error('Editors not ready');
            await new Promise(resolve=>setTimeout(resolve,30));
          }
          if(room!==session)throw Error('Room changed');
        }
        const result = room.saveTogether(label,restored);
        const history = !guest && WS.manualSave(label || WS.t('Shared save','Salva per tutti','全员保存'));
        const { saved, total } = await result;
        if (!guest && !await history) throw Error("Checkpoint failed");
        const count = saved + '/' + total;
        DDB.ui.toast(WS.t('Confirmed saves: ', 'Salvataggi confermati: ', '已确认保存：') + count,
          saved === total ? 'ok' : 'warn');
        return { saved, total };
      } catch {
        DDB.ui.toast(WS.t('Room save failed', 'Salvataggio stanza fallito', '房间保存失败'), 'err');
      }
    },
    get saveFailed() { return !!session?.storage.failed; },
    async checkpoint() {
      if (!session) return;
      for (const k of editors.keys()) change(k);
      await session.checkpoint();
    },
    get guest() {
      return guest;
    },
    get active() {
      return !!session;
    },
    source(m) {
      if (!session || same(m, source)) return;
      source = clone(m);
      editors.get('translater')?.source(source);
      const nav = bars.get('translater')?.nav;
      if (nav && !nav.querySelector('.source-change')) {
        const msg = document.createElement('button');
        msg.className = 'source-change';
        msg.textContent = WS.t(
          'ER updated · review tables',
          'ER aggiornato · controlla le tabelle',
          'ER 已更新，请核对表结构',
        );
        msg.onclick = () => msg.remove();
        nav.append(msg);
      }
    },
    ready() {
      for (const k of Object.keys(tools)) if (k !== 'er') refresh(k);
    },
  };
})();
window.DDB.liveShare = function (button, editor) {
  const invitation = () => location.hash.match(/^#\/tools\/er\?join=([a-f0-9]{32}\.[a-f0-9]{32})$/)?.[1];
  let invite = invitation(),
    previous = null;
  let suffix = guestId();
  function guestId() {
    return invite ? '_' + crypto.getRandomValues(new Uint16Array(1))[0].toString(36) : '';
  }
  const t = (zh, en, it) => ({ zh, it })[document.documentElement.lang.slice(0, 2)] || en;
  let active,
    generation = 0,
    joining = false,
    guest = !!invite,
    timeout,
    panel;
  // Only transient events belong here. Saved revisions come from the room itself.
  const presence = [];
  function recordPresence(what,author=''){
    presence.unshift({at:Date.now(),author,what});
    if(presence.length>100)presence.pop();
  }
  const scripts = (window.DDB.collabScripts ||= {});
  function load(name) {
    return (scripts[name] ||= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.onload = resolve;
      script.onerror = () => {
        delete scripts[name];
        reject(Error(name));
      };
      script.src = 'assets/js/' + name + '.js';
      document.head.appendChild(script);
    }));
  }
  function stop() {
    generation++;
    joining = false;
    clearTimeout(timeout);
    panel?.remove();
    active?.stop();
    DDB.room.end();
    active = null;
    button.textContent = 'P2P';
    delete button.dataset.host;
    delete button.dataset.sync;
    if (invite && location.hash.endsWith('?join=' + invite))
      window.history.replaceState(null, '', location.hash.split('?')[0]);
    button.title = t('多人协作', 'Collaborate', 'Collabora');
    if (guest) {
      guest = false;
      editor.restore();
    }
    editor.toolbar();
  }
  function show() {
    if (!active) return;
    panel?.remove();
    panel = document.createElement('dialog');
    panel.className = 'collab-panel';
    panel.dataset.i18nSkip = '';
    const title = document.createElement('h3');
    title.id = 'room-heading';
    panel.setAttribute('aria-labelledby', title.id);
    title.textContent = t('邀请协作', 'Invite editors', 'Invita a collaborare');
    const note = document.createElement('p');
    note.textContent = t(
      '持链接者均可编辑。房主离开后自动交接，所有人离开后房间关闭。',
      'Anyone with the link can edit. Hosting transfers automatically until everyone leaves.',
      'Chi ha il link può modificare. Il ruolo di host passa automaticamente finché rimane qualcuno.',
    );
    const input = document.createElement('input');
    input.setAttribute('aria-label', WS.t('Collaboration link', 'Link di collaborazione', '协作链接'));
    input.readOnly = true;
    input.value = active.link;
    input.onclick = () => input.select();
    const actions = document.createElement('div');
    function action(label, fn) {
      const b = document.createElement('button');
      b.className = 'btn btn--sm';
      b.textContent = label;
      b.onclick = fn;
      actions.append(b);
      return b;
    }
    const copy = action(t('复制链接', 'Copy link', 'Copia link'), async () => {
      input.select();
      try {
        await navigator.clipboard.writeText(input.value);
        copy.textContent = t('已复制', 'Copied', 'Copiato');
      } catch {
        document.execCommand('copy');
      }
    });
    action(t('离开协作', 'Leave room', 'Esci'), () => {
      previous = invite;
      stop();
    });
    const saveRoom = action(t('全员保存', 'Save for everyone', 'Salva per tutti'), async () => {
      saveRoom.disabled = true;
      const result = await DDB.room.saveTogether();
      saveRoom.disabled = false;
      if (result) saveRoom.textContent = t('全员保存', 'Save for everyone', 'Salva per tutti') + ' · ' + result.saved + '/' + result.total;
    });
    saveRoom.dataset.roomSave = '';
    const roster = document.createElement('section'),
      diagnostic = document.createElement('p');
    function list() {
      if (!active || !roster.isConnected) return;
      const storage = active.storage;
      const saved = storage.failed ? t('本机保存失败', 'Local save failed', 'Salvataggio locale fallito')
        : storage.pending || !storage.savedAt ? t('等待保存', 'Saving…', 'Salvataggio…')
        : t('本机已保存', 'Saved locally', 'Salvato in locale') + ' ' + new Date(storage.savedAt).toLocaleTimeString();
      const members=active.roster();
      const high=members.filter(m=>Number.isFinite(m.ms)&&m.ms>300).length;
      const lag=high?t('高延迟成员','High latency','Latenza elevata')+' (>300 ms) · '+high:'';
      diagnostic.textContent = [button.title, saved, lag, button.dataset.vault].filter(Boolean).join(' · ');
      roster.replaceChildren();
      for (const member of members) {
        const b = document.createElement('button');
        b.className = 'btn btn--sm';
        b.textContent =
          (member.leader ? '★ ' : '') +
          member.name +
          ' · ' +
          ({ er: 'designER', noer: 'noER', ra: 'designQT', translater: 'translatER' }[member.tool] ||
            WS.t('Away', 'Assente', '离开编辑器')) +
          ' · ' +
          (member.turn ? 'TURN' : member.direct ? 'RTC' : 'Relay') +
          ' · ' +
          (member.ms ?? '…') +
          ' ms · ' +
          WS.t('Follow', 'Segui', '跟随');
        const avatar = document.createElement('span');
        avatar.className = 'peer-avatar';
        avatar.textContent = Array.from(member.name)[0]?.toUpperCase() || '•';
        avatar.style.background = peerColor(member.id);
        b.prepend(avatar);
        b.onclick = () => {
          const dest = member.tool || 'er';
          if (document.body.dataset.route !== dest) location.hash = '#/tools/' + dest;
          if (dest === 'er') editor.follow(member.id);
          else DDB.room.follow(member.id);
          panel.close();
        };
        roster.append(b);
        if (member.admin) b.append(' · Admin');
        if (active.host || (active.admin && !member.leader && !member.admin)) {
          const hand = document.createElement('button'),
            remove = document.createElement('button');
          hand.textContent = WS.t('Make host', 'Rendi host', '转让房主');
          hand.title = WS.t('Transfer hosting', 'Trasferisci ruolo', '转让房主');
          hand.onclick = () => {
            active.transfer(member.id);
            panel.close();
          };
          remove.textContent = WS.t('Disconnect', 'Disconnetti', '断开');
          remove.title = WS.t('Disconnect', 'Disconnetti', '断开连接');
          remove.onclick = () => {
            if (
              confirm(
                WS.t(
                  'Disconnect this session? Start a new room to invalidate access to future edits.',
                  'Disconnettere? Crea una nuova stanza per escludere accessi futuri.',
                  '断开此会话？如需阻止旧链接查看后续更改，请更换房间。',
                ),
              )
            )
              active.remove(member.id);
          };
          const role=document.createElement('button');
          role.dataset.role=member.admin?'edit':'admin';
          role.textContent=member.admin ? WS.t('Make editor','Rendi editor','改为编辑者') : WS.t('Make admin','Rendi admin','设为管理员');
          role.title=WS.t('Admins may disconnect editors until host transfer','Gli admin possono disconnettere editor fino al cambio host','管理员可以断开编辑者，换房主时重置');
          role.onclick=()=>{active.grant(member.id,!member.admin);list();};
          for (const el of active.host ? [role, hand, remove] : [remove]) {
            el.className = 'btn btn--sm';
            roster.append(el);
          }
        }
        roster.append(document.createElement('br'));
      }
    }
    action(WS.t('Read-only link', 'Link sola lettura', '只读链接'), async () => {
      try {
        input.value = await active.shareView();
        input.select();
        note.textContent = WS.t(
          'Read only · while this page stays open',
          'Sola lettura · mantieni aperta questa pagina',
          '只读观看 · 请保持本页在线',
        );
      } catch (e) {
        alert(e.message);
      }
    });
    action(
      WS.t('Preview all four tools', 'Anteprima di tutti gli strumenti', '只读预览四个工具'),
      async () => {
        try {
          input.value = await active.shareView(true);
          input.select();
          note.textContent = WS.t(
            'Read only · all tools',
            'Sola lettura · tutti gli strumenti',
            '只读 · 全部工具',
          );
        } catch {
          note.textContent = WS.t('Relay unavailable', 'Relay non disponibile', '中继不可用');
        }
      },
    );
    action(WS.t('Revoke viewers', 'Revoca spettatori', '撤销只读链接'), () => {
      active.revoke();
      input.value = active.link;
      note.textContent = WS.t('Editors only', 'Solo editor', '编辑链接');
    });
    action('QR', async () => {
      const src = await (await WS.extras()).QRCode.toDataURL(input.value, { width: 200 });
      const img = new Image();
      img.src = src;
      panel.querySelector('img')?.remove();
      panel.append(img);
    });
    action(WS.t('Private server', 'Server privato', '私人服务器'), async () => {
      const token = await WS.ask(
        WS.t(
          'Backup future rooms to this private server. Enter token or clear to disable.',
          'Backup delle prossime stanze. Token o vuoto per disattivare.',
          '将以后加入的房间备份到本站私人服务器。输入令牌，留空关闭。',
        ),'',true,
      );
      if (token === null) return;
      if (token) sessionStorage.setItem('ddb:vault', token);
      else sessionStorage.removeItem('ddb:vault');
    });
    if (active.host)
      action(WS.t('Rotate invitation', 'Nuovo invito', '更换邀请链接'), () => {
        if (
          !active?.host ||
          !confirm(
            WS.t(
              'Start a separate room with this model? Send the new link to trusted editors. Previous participants retain their old copy.',
              'Creare una nuova stanza? Condividi il nuovo link. La copia precedente rimane ai partecipanti.',
              '用当前模型创建新房间？请把新链接发给可信编辑者，旧房间只保留原副本。',
            ),
          )
        )
          return;
        panel.remove();
        active.stop();
        active = null;
        previous = null;
        start();
      });
    const hide = action('', () => {
      document.documentElement.classList.toggle('hide-peers');
      sessionStorage.setItem(
        'ddb-hide-peers',
        document.documentElement.classList.contains('hide-peers') ? '1' : '0',
      );
      label();
    });
    function label() {
      hide.textContent = document.documentElement.classList.contains('hide-peers')
        ? WS.t('Show cursors', 'Mostra cursori', '显示协作光标')
        : WS.t('Hide cursors', 'Nascondi cursori', '隐藏协作光标');
    }
    label();
    const more = document.createElement('details'),
      summary = document.createElement('summary');
    summary.textContent = WS.t(
      'Previews, QR and backups',
      'Anteprime, QR e backup',
      '只读预览、二维码与备份',
    );
    const extra = document.createElement('div');
    for (const node of Array.from(actions.children).slice(2)) extra.append(node);
    more.append(summary, extra);
    const members = document.createElement('h4');
    members.textContent = WS.t('Participants', 'Partecipanti', '在线成员');
    const shared = document.createElement('p');
    shared.textContent = 'designER · translatER · noER · designQT';
    shared.className = 'room-targets';
    const privacy = document.createElement('p');
    privacy.textContent = WS.t(
      'Other workspace pages stay local. Choose designER only or all four tools. Keep this page open.',
      'Le altre pagine restano locali. Scegli designER o tutti gli strumenti. Mantieni aperta questa pagina.',
      '其他页面保留在本地。可选择仅预览 designER 或全部四个工具。分享时请保持本页在线。',
    );
    more.append(privacy);
    const section = (key,label) => {
      const box = document.createElement('details'), head = document.createElement('summary');
      box.dataset.log=key;
      head.textContent=label;
      box.append(head,document.createElement('div'));
      box.ontoggle=()=>{if(box.open && active) logs();};
      return box;
    };
    const versions=section('versions',t('共享版本 · 四个工具','Shared versions · Four tools','Versioni condivise · Quattro strumenti'));
    const timeline=section('activity',t('本次会话动态','Session activity','Attività della sessione'));
    const filters=document.createElement('section');
    filters.className='ws-row';
    const category=document.createElement('select');
    category.setAttribute('aria-label',t('动态类型','Activity type','Tipo di attività'));
    for(const [key,text] of [['',t('全部动态','All activity','Tutte le attività')],['edit',t('编辑','Edits','Modifiche')],['member',t('成员','Members','Partecipanti')],['save',t('版本','Versions','Versioni')]]){
      category.add(new Option(text,key));
    }
    const search=document.createElement('input');
    search.type='search';
    search.placeholder=t('作者、工具或对象','Author, tool or object','Autore, strumento o oggetto');
    search.setAttribute('aria-label',search.placeholder);
    filters.append(category,search);
    timeline.insertBefore(filters,timeline.lastChild);
    category.onchange=search.oninput=()=>{if(active)logs()};
    function activity(){
      const query=search.value.toLowerCase().trim();
      const entries=[];
      if(!category.value||category.value==='edit')entries.push(...active.events());
      if(!category.value||category.value==='member')entries.push(...presence);
      if(!category.value||category.value==='save')for(const v of active.versions()){
        entries.push({at:v.at,author:v.author,what:v.label==='↶'?t('恢复前的版本','Before restore','Prima del ripristino'):
          t('共享版本','Shared version','Versione condivisa')+' · '+v.label});
      }
      return entries.filter(e=>!query||[e.author,e.what].some(s=>s?.toLowerCase().includes(query)))
        .sort((a,b)=>b.at-a.at).slice(0,100);
    }
    let restoringVersion=false;
    function logs(){
      for(const box of [versions,timeline]){
        if(!box.open) continue;
        const body=box.lastChild, history=box===versions;
        const rows=history ? active.versions() : activity();
        const key=JSON.stringify([active.host,history&&restoringVersion,rows]);
        if(body.key===key) continue;
        body.key=key;
        body.textContent=rows.length ? '' : history ? t('全员保存后在这里查看版本','Save for everyone to create a version','Salva per tutti per creare una versione') : '—';
        for(const entry of rows){
          const row=document.createElement('div');
          row.textContent=[new Date(entry.at).toLocaleString(),entry.author,entry.what || (entry.label==='↶' ? t('↶ 恢复前','↶ Before restore','↶ Prima del ripristino') : entry.label)].filter(Boolean).join(' · ');
          body.append(row);
          if(!history) continue;
          function control(key,label,fn){
            const b=document.createElement('button');
            b.className='btn btn--sm';
            b.dataset.versionAction=key;
            if(key==='restore')b.disabled=restoringVersion;
            b.textContent=label;
            b.onclick=async()=>{
              b.disabled=true;
              try {await fn();}
              catch { alert(t('操作失败，请检查版本和房主状态','Check the version and host status','Controlla versione e ruolo host')); }
              finally {b.disabled=false;}
            };
            row.append(' ',b);
          }
          control('compare',t('图形对比','Compare ER','Confronta ER'),()=>WS.compareER(active.versionData(entry.id).er,active.currentER(),entry.author));
          if(active.host) control('restore',t('恢复','Restore','Ripristina'),async()=>{
            if(restoringVersion)return;
            if(!confirm(t('为所有人恢复四个工具？将保留恢复点。','Restore all four tools for everyone? A recovery point will be kept.','Ripristinare i quattro strumenti per tutti? Verrà salvato un punto di recupero.')))return;
            const room=active;
            restoringVersion=true;
            for(const button of versions.querySelectorAll('[data-version-action=restore]'))button.disabled=true;
            try {
              if(!await room.restoreVersion(entry.id)||room!==active)throw Error();
              await DDB.room.saveTogether(t('恢复','Restore','Ripristino'),true);
            } finally {
              restoringVersion=false;
              if(active===room&&panel?.isConnected){versions.lastChild.key=null;logs()}
            }
          });
        }
      }
    }
    panel.append(title, shared, note, input, actions, versions, timeline, members, diagnostic, roster, more);

    const close = action(t('关闭', 'Close', 'Chiudi'), () => panel.close());
    panel.append(close);
    active.ping();
    list();
    const poll = setInterval(() => {
      if (!roster.isConnected || !panel.open) clearInterval(poll);
      else {list();logs();}
    }, 1200);
    document.body.append(panel);
    panel.showModal();
    input.select();
  }
  async function start(id) {
    presence.length=0;
    if (!crypto.subtle) {
      stop();
      return alert(
        t(
          '协作需要 HTTPS 或 localhost',
          'Use HTTPS or localhost to collaborate',
          'Usa HTTPS o localhost per collaborare',
        ),
      );
    }
    let previousCount = null,
      previousConnection, previousStatus;
    const token = ++generation;
    joining = true;
    button.textContent = 'P2P …';
    const fail = () => {
      if (token !== generation) return;
      stop();
      alert(
        t(
          '无法连接协作项目，请检查网络或邀请链接。',
          'Cannot join. Check your network and invitation.',
          'Connessione non riuscita. Verifica rete e invito.',
        ),
      );
    };
    timeout = setTimeout(fail, 25000);
    try {
      await Promise.all([load('peerjs.min').catch(() => {}), load('sync.min')]);
      if (token !== generation) return;
      const session = await window.startCollab(
        {
          ...editor,
          cursor(id, p) {
            if(token!==generation)return;
            DDB.room.pointer(id, p);
            if (!p || p.tool === 'er') editor.cursor(id, p);
            else editor.cursor(id, null);
          },
          yieldDrag(id) {
            if(token!==generation)return;
            editor.yieldDrag(id);
            DDB.room.yieldDrag(id);
          },
          historyFull() { DDB.ui.toast(WS.t('Project too large for shared history. Saving locally.', 'Progetto troppo grande per la cronologia condivisa. Salvataggio locale.', '项目超出共享历史上限，仍保存本机快照。'),'warn'); },
          networkError() {
            if(token!==generation)return;
            button.dataset.vault = WS.t(
              'Check sync or storage',
              'Controlla rete o archivio',
              '请检查同步或存储',
            );
          },

          initial: DDB.room.initial,
          receive: (...args)=>{if(token===generation)return DDB.room.receive(...args)},
          set(m, first) {
            if(token!==generation)return;
            editor.set(m, first);
            DDB.room.source(m);
          },
          fail,
          removed() {
            if (token === generation) {
              stop();
              alert(WS.t('Disconnected by host', 'Disconnesso dal proprietario', '房主已断开此会话'));
            }
          },
          vault(ok) {
            if(token!==generation)return;
            button.dataset.vault = ok ? 'Backup ✓' : 'Backup ×';
          },
          saved(name, ok) {
            if (token !== generation) return;
            DDB.ui.toast(name + ' · ' + (ok
              ? t('全员保存 · 本机已保存', 'Shared save · Saved locally', 'Salva per tutti · Salvato in locale')
              : t('本机保存未确认，请重试', 'Local save unconfirmed. Retry.', 'Salvataggio locale non confermato. Riprova.')),
              ok ? 'ok' : 'err', 5000);
            if (ok && !guest) WS.manualSave(WS.t('Shared save','Salva per tutti','全员保存') + ' · ' + name);
          },
          status(ready, count, direct, relay, isHost, turns, syncing) {
            if (token !== generation) return;
            if (ready) {
              clearTimeout(timeout);
              if (sharedReturn && id === sharedReturn[2] && !sharedReturn.used) {
                sharedReturn.used = true;
                setTimeout(() => {
                  if (token === generation) location.hash = '#/tools/' + sharedReturn[1];
                }, 0);
              }
            }
            // Presence and edit packets often carry identical visible
            // status. Avoid rewriting the toolbar for every member.
            const signature = [ready,count,direct,relay,isHost,turns,syncing,navigator.onLine,
              document.documentElement.lang].join('|');
            if (previousStatus === signature) return;
            previousStatus = signature;
            button.dataset.host = String(isHost);
            const text = !ready ? 'P2P …' : (isHost ? '★ ' : '● ') + 'P2P · ' + (count + 1);
            if (button.textContent !== text) button.textContent = text;
            const state = !navigator.onLine
              ? t('离线', 'Offline', 'Offline')
              : !ready
                ? t('连接中', 'Connecting', 'Connessione')
                : !direct && !relay
                  ? t('重连中', 'Reconnecting', 'Riconnessione')
                  : syncing
                    ? t('同步中', 'Syncing', 'Sincronizzazione')
                    : !count
                      ? t('等待成员', 'Waiting for peers', 'In attesa')
                      : t('已同步', 'Synced', 'Sincronizzato');
            if (ready && previousCount !== null && previousCount !== count) {
              const joined = count > previousCount;
              recordPresence((joined ? t('成员加入','Member joined','Partecipante entrato') : t('成员离开','Member left','Partecipante uscito'))+' · '+(count+1));
              DDB.ui.toast(
                (joined
                  ? t('成员加入', 'Member joined', 'Partecipante entrato')
                  : t('成员离开', 'Member left', 'Partecipante uscito')) +
                  ' · ' +
                  (count + 1),
              );
            }
            if (ready) previousCount = count;
            const connected = !!(direct || relay);
            if (ready && previousConnection === false && connected)
              DDB.ui.toast(t('连接已恢复', 'Reconnected', 'Riconnesso'));
            if (ready) previousConnection = connected;
            button.dataset.sync = state;
            button.dataset.i18nSkip = '';
            button.title =
              state +
              ' · ' +
              (turns ? 'TURN × ' + turns + ' · ' : '') +
              (isHost ? t('房主', 'Host', 'Host') : t('编辑者', 'Editor', 'Editor')) +
              ' · WebRTC × ' +
              (direct - turns) +
              (relay ? ' · ' + t('加密中继', 'Encrypted relay', 'Relay cifrato') : '');
            editor.toolbar();
          },
        },
        id,
      );
      if (token !== generation) return session.stop();
      active = session;
      DDB.room.begin(session, guest, editor.get());
      session.initTools();
      DDB.room.ready();
      joining = false;
      editor.toolbar();
      if (!id) {
        invite = session.link.split('?join=')[1];
        const currentTool = ['ra', 'noer', 'translater'].includes(document.body.dataset.route)
          ? document.body.dataset.route
          : 'er';
        window.history.replaceState(null, '', '#/tools/' + currentTool + '?join=' + invite);
        try {
          sessionStorage.setItem('ddb-owner-' + invite.split('.')[0], '1');
        } catch {}
        show();
      }
    } catch (e) {
      console.warn('Room connection failed');
      fail();
    }
  }
  async function toggle() {
    if (active) return show();
    if (joining) return stop();
    if (previous) {
      const room = previous;
      previous = null;
      if (
        confirm(
          t(
            '重新加入上次协作并同步最新改动？',
            'Rejoin the last room and sync changes?',
            'Rientrare nella stanza e sincronizzare le modifiche?',
          ),
        )
      ) {
        const original = location.hash;
        window.history.replaceState(null, '', '#/tools/er?join=' + room);
        join(true);
        if (/^#\/tools\/(ra|noer|translater)$/.test(original))
          window.history.replaceState(null, '', original + '?join=' + room);
        return;
      }
    }
    const question = t(
      '创建房间后，持链接者可编辑四个工具。使用 WebRTC 和加密公共中继。请输入显示名称，留空使用默认名称。',
      'Anyone with the link can edit all four tools via WebRTC and an encrypted public relay. Enter your display name or leave blank for the default.',
      'Chi ha il link può modificare i quattro strumenti tramite WebRTC e relay pubblico cifrato. Inserisci il nome visibile o lascia vuoto per il nome predefinito.'
    );
    const value = WS.json('nickname', '');
    const name = window.deepdbDesktop
      ? await DDB.ui.prompt({ title:t('创建房间','Create room','Crea stanza'),
          label:t('显示名称','Display name','Nome visibile'), hint:question, value:value || 'Host' })
      : prompt(question, value);
    if (name == null || active || joining) return;
    try { WS.set('nickname', name.trim().slice(0, 28)); } catch {}
    start();
  }
  async function join(resume) {
    const next = invitation();
    if (!next || ((active || joining) && next === invite)) return;
    if (active || joining) stop();
    invite = next;
    guest = true;
    suffix = guestId();
    editor.lock();
    let owner = false;
    try {
      owner = sessionStorage.getItem('ddb-owner-' + next.split('.')[0]) === '1';
    } catch {}
    if (resume !== true && !owner) {
      const question = t(
        '加入四个共享编辑器？仅打开可信链接。输入显示名称，留空使用默认名称。',
        'Join all four shared editors? Only open trusted links. Enter a display name or leave blank for the default.',
        'Entrare nei quattro editor condivisi? Apri solo link fidati. Nome visibile (facoltativo):'
      );
      const defaultName = WS.json('nickname', '');
      const nickname = window.deepdbDesktop
        ? await DDB.ui.prompt({ title: t('加入协作', 'Join room', 'Entra nella stanza'),
            label: t('显示名称', 'Display name', 'Nome visibile'), hint: question,
            value: defaultName || 'Guest-' + suffix.slice(1) })
        : prompt(question, defaultName);
      if (next !== invite) return;
      if (nickname === null) return stop();
      try { WS.set('nickname', nickname.trim().slice(0, 28)); } catch {}
    }
    start(invite);
  }
  return {
    toggle,
    join,
    stop,
    get active() {
      return !!active;
    },
    lease: (id) => active?.lease(id) ?? true,
    cursor: (p) => active?.cursor(p),
    get suffix() {
      return guest ? suffix : '';
    },
    get guest() {
      return guest;
    },
    get undo() {
      return active?.undo;
    },
    update(typing) {
      if(active && active.update(typing)!==false) DDB.room.source(editor.peek?.() ?? editor.get());
    },
  };
};
