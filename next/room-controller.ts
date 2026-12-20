import {moveCursor,forgetCursor} from './peer-motion'
import {sameSnapshot as same} from '../tools/collab/snapshot'
import {peerColor,type App,type Workspace,type Binding,type Model,type Room,type Cursor,type Runtime} from './room-types'
declare const window:Runtime, DDB:App, WS:Workspace
declare const __EXAM__:boolean
export function createRoom(){
  const tools:Record<string,string> = { er: 'designER', translater: 'translatER', noer: 'noER', ra: 'designQT' };
  const editors = new Map<string,Binding>(),
    personal = new Map<string,unknown>(),
    buffers = new Map<string,Model|null>(),
    timers = new Map<string,number>();
  let session:Room|null = null,
    guest = false,
    applying = false,
    source:Model|null = null,
    entry:HTMLButtonElement|null = null;
  const clone = structuredClone;
  function initial(k:string):Model|null {
    if (session && guest && buffers.has(k)) return clone(buffers.get(k)!);
    if (editors.has(k)) return editors.get(k)!.read();
    const draft = DDB.draft.load(k);
    return k === 'translater'
      ? { tables: draft?.tables || [{ id: 'first', name: '', attrs: [] }] }
      : draft?.model || null;
  }
  const viewErrors = new Map<string,number>();
  function sync(k:string) {
    const adapter = editors.get(k),
      value = buffers.get(k)!;
    if (!adapter || !session || !buffers.has(k)) return;
    clearTimeout(timers.get(k));
    timers.delete(k);
    if (adapter.composing || adapter.busy() || (adapter.until||0) > Date.now()) {
      timers.set(
        k,
        setTimeout(() => sync(k), 60),
      );
      return;
    }
    applying = true;
    try {
      if (!same(adapter.last, value)) {
        const el = document.activeElement;
        const active=el instanceof HTMLInputElement && adapter.root.contains(el)?el:null;
        const attr = ['data-bind', 'data-table-name'].find(
          (k) => active?.hasAttribute(k),
        );
        const start = attr ? active!.selectionStart : null;
        const oldLength = attr ? active!.value.length : 0;
        adapter.write(clone(value));
        if (attr) {
          const input = Array.from(adapter.root.querySelectorAll<HTMLInputElement>('input[' + attr + ']')).find(
            (x) => x.getAttribute(attr) === active!.getAttribute(attr),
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
      if (k === 'translater') adapter.source?.(source);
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
  function receive(k:string, value:Model|null) {
    WS.check(value);
    buffers.set(k, clone(value));
    if (session && !guest && !editors.has(k) && !same(initial(k), value)) {
      const old = DDB.draft.load(k) || {};
      if (k === 'translater') DDB.draft.save(k, { tables: value?.tables||[], model: source, sql: '' });
      else if (value) DDB.draft.save(k, { ...old, model: value });
      else DDB.draft.clear(k);
    }
    sync(k);
    if (k === 'translater') for (const key of bars.keys()) refresh(key);
  }
  function change(k:string) {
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
    following:string|null = null;
  const pointers = new Map<string,HTMLSpanElement>();
  const lastView = new Map<string,Cursor>();
  function pointer(id:string, p:Cursor|null) {
    const old = pointers.get(id);

    const a = p && editors.get(p.tool);
    if (!a || !p || p.tool !== document.body.dataset.route || document.documentElement.classList.contains('hide-peers')) {
      if(old)forgetCursor(old);
      pointers.delete(id);
      lastView.delete(id);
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
    lastView.set(id,p);
    const el = old || document.createElement('span');
    if (!old) {
      el.className = 'peer-pointer';
      el.style.inset = '0 auto auto 0';
      el.dataset.i18nSkip = '';
      el.style.background = peerColor(id);
      document.body.append(el);
      pointers.set(id, el);
    }
    const label = '➤ ' + p.name + (p.editing ? ' ✎' : '');
    if (el.textContent !== label) el.textContent = label;
    const x=Math.max(0,Math.min(innerWidth-100,rect.left+rect.width*p.x));
    const y=Math.max(0,Math.min(innerHeight-32,rect.top+rect.height*p.y));
    moveCursor(el,'translate3d('+x+'px,'+y+'px,0)',p,()=>pointer(id,null));
  }
  function attach(k:string, a:Binding) {
    a.root.addEventListener('pointermove', (e) => {
      if (!session || Date.now() - lastPointer < 40) return;
      lastPointer = Date.now();
      const el = (e.target as Element).closest<HTMLElement>('[data-node],.noer-node,[data-table]') || a.root;
      const r = el.getBoundingClientRect();
      if(!r.width||!r.height)return;
      session.cursor({
        tool: k,
        x: (e.clientX - r.left) / r.width,
        y: (e.clientY - r.top) / r.height,
        view: a.view?.() || { x: 0, y: 0, s: 1 },
        selected: el.dataset.node || el.dataset.col || el.dataset.table || '',
        editing: a.root.contains(document.activeElement) && document.activeElement!.matches('input,textarea'),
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
  let resetER:(()=>void)|undefined;
  function clearCursors(){
    resetER?.();
    for (const id of pointers.keys()) pointer(id,null);
  }
  function begin(s:Room, isGuest:boolean, er:Model, clearER?:()=>void) {
    resetER=clearER;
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
    clearCursors();
    resetER=undefined;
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
  const bars = new Map<string,{nav:HTMLElement,btn:HTMLButtonElement}>();
  function refresh(k:string) {
    const bar = bars.get(k);
    if (!bar) return;
    bar.nav.hidden = !session || !buffers.has('translater');
    if (k === 'er') return;
    bar.btn.textContent = entry?.textContent || 'P2P';
    bar.btn.title = entry?.title || 'P2P';
    bar.btn.dataset.sync = entry?.dataset.sync || '';
    bar.btn.disabled = !!session && !buffers.has('translater');
  }
  function decorate(k:string, root:HTMLElement) {
    if (!tools[k]) return;
    const bar = root.querySelector('.tool-bar');
    if (!bar) return;
    const nav = document.createElement('nav');
    nav.className = 'room-switch';
    nav.dataset.i18nSkip = '';
    nav.setAttribute('aria-label', WS.t('Shared tools', 'Strumenti condivisi', '共享工具'));
    if(window.nkTools)window.nkTools.room(nav,tools,k);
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
        b.onclick = () => session?.history(k)[op==='undo'?'undo':'redo']();
        nav.append(b);
      }
    }
    bar.after(nav);
    nav.addEventListener('click', (e) => e.stopPropagation());
    if (k === 'ra') {
      const ops = root.querySelector('.ra-ops');
      const empty = root.querySelector<HTMLElement>('#raHint span');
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
          ops.querySelector('[data-kind="' + key + '"]' )?.before(label);
        }
      }
    }
    if (k === 'translater') {
      const tools = root.querySelector<HTMLElement>('.tr-head-actions')!;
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
        ...(__EXAM__?[]:[['download-sql','SQL']]),
        ['download-md', 'Markdown'],
      ]) {
        const el = tools.querySelector<HTMLElement>('[data-tr="' + cmd + '"]')!;
        el.textContent = label;
        el.dataset.i18nSkip = '';
        pop.append(el);
      }
      menu.append(title, pop);
      tools.append(menu);
      tools.querySelector('[data-tr=copy]')?.remove();
      const tip = document.createElement('p');
      tip.className = 'tr-guide';
      tip.dataset.i18nSkip = '';
      tip.textContent = WS.t(
        'Name a table, then enter columns separated by commas. Press Enter to add them.',
        'Dai un nome alla tabella, poi inserisci le colonne separate da virgole e premi Invio.',
        '先填写表名，再用逗号分隔列名，按回车添加。',
      );
      tools.closest('.tr-pane-head')?.after(tip);
      if(!__EXAM__){
      const done = root.querySelector<HTMLElement>('[data-tr=done]')!;
      done.dataset.i18nSkip = '';
      done.textContent = WS.t('Check schema', 'Verifica schema', '检查模式');
      }
      const sourcePane = root.querySelector('.tr-src')!;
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
    let btn = bar.querySelector<HTMLButtonElement>('[data-act=live]')!;
    if (k === 'er') {
      entry = btn;
      new MutationObserver(() => {
        for (const key of Object.keys(tools)) if (key !== 'er') refresh(key);
      }).observe(entry, { childList: true, attributes: true, attributeFilter: ['title'] });
      if (pending) {
        const previous = pending;
        pending = false;
        setTimeout(() => {
          entry?.click();
          location.hash = '#/tools/' + previous;
        }, 0);
      }
    } else {
      btn = document.createElement('button');
      btn.className = 'btn btn--sm';
      btn.dataset.room = '';
      btn.dataset.i18nSkip = '';
      bar.querySelector('.tool-title')?.after(btn);
      btn.onclick = (e) => {
        e.stopPropagation();
        if (entry) entry?.click();
        else {
          pending = k;
          location.hash = '#/tools/er';
        }
      };
    }
    bars.set(k, { btn, nav });
    refresh(k);
  }
  // A CRDT commit may precede the corresponding redraw by an IME session
  // or a failed adapter write. Never copy those stale drafts into history.
  function pendingViews(room:Room){
    return room.viewsPending || timers.size>0 || viewErrors.size>0
      || Array.from(editors.values()).some(a=>a.composing)
  }
  async function awaitViews(room:Room){
    const deadline=performance.now()+4000
    while(pendingViews(room)){
      if(room!==session || performance.now()>=deadline)throw Error('Editors not ready')
      await new Promise(resolve=>setTimeout(resolve,30))
    }
    if(room!==session)throw Error('Room changed')
  }
  async function localVersion(room:Room,label:string) {
    if(room!==session||guest)return false
    if(pendingViews(room))await awaitViews(room)
    if(room!==session||guest)throw Error('Room changed')
    return !!await WS.manualSave(label)
  }
  type Result={saved:number,total:number}
  // The protocol intentionally shares a promise for repeated save commands
  // at the same revision. Share the local version and notification as well.
  const barriers=new WeakMap<Promise<Result>,Promise<Result|undefined>>()
  async function confirm(room:Room,barrier:Promise<Result>,label:string){
    try{
      const history=guest ? true : localVersion(room,label)
      const [{saved,total},ok]=await Promise.all([barrier,history])
      if(room!==session)return
      if(!ok)throw Error('Checkpoint failed')
      const count = saved + '/' + total
      DDB.ui.toast(WS.t('Confirmed saves: ', 'Salvataggi confermati: ', '已确认保存：') + count,
        saved === total ? 'ok' : 'warn')
      return {saved,total}
    }catch{
      if(room===session)DDB.ui.toast(WS.t('Room save failed', 'Salvataggio stanza fallito', '房间保存失败'), 'err')
    }
  }
  let pending:string|false = false;
  function route(k:string) {
    clearCursors();
    session?.announce();
    if (session && tools[k] && !location.hash.includes('?join=')) {
      history.replaceState(null, '', location.hash + '?join=' + session.link.split('?join=')[1]);
    }
  }
  return {
    pointer,clearCursors,
    follow(id:string) {
      following = following === id ? null : id;
      const p=lastView.get(id);
      if(following&&p)pointer(id,p);
    },
    get phase(){return session ? session.phase : 'IDLE'},
    diagnostics:()=>session ? session.diagnostics() : {phase:'IDLE',events:[]},
    currentER() {
      if(!session)throw Error('No active room');
      return session.currentER();
    },
    history: (k:string) => session?.history(k),
    lease: (id:string) => session?.lease(id) ?? true,
    yieldDrag(id:string) {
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
    localVersion,
    async saveTogether(label?:string,restored=false) {
      const room=session;
      if (!room) return;
      try {
        if(room.phase==='RESTORING')throw Error('Restore in progress');
        if(!restored)for (const k of editors.keys()) change(k);
        if(pendingViews(room))await awaitViews(room);
        if(room!==session)return;
        const barrier=room.saveTogether(label,restored);
        const duplicate=barriers.get(barrier);
        if(duplicate)return duplicate;
        const result=confirm(room,barrier,label || WS.t('Shared save','Salva per tutti','全员保存'));
        barriers.set(barrier,result);
        return result;
      } catch {
        if(room===session)DDB.ui.toast(WS.t('Room save failed', 'Salvataggio stanza fallito', '房间保存失败'), 'err');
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
    source(m:Model) {
      if (!session || same(m, source)) return;
      source = clone(m);
      editors.get('translater')?.source?.(source);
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
}
