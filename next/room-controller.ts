import {moveCursor,forgetCursor} from './peer-motion'
import {sameSnapshot as same} from '../tools/collab/snapshot'
import {CollabAuditLedger,requestHostImportApproval,type AuditTranslate,type CollabAuditJson,type HostImportDecision,type HostImportProposal,type RegionOwnership} from '../tools/collab/audit'
import {peerColor,type App,type Workspace,type Binding,type Model,type Room,type Cursor,type Runtime} from './room-types'
declare const window:Runtime, DDB:App, WS:Workspace
type AuditedRoom = Room & {
  auditSummary?:(t?:AuditTranslate)=>{markdown:string,json:CollabAuditJson}
  claimRegion?:(tool:string,targetId:string,ttlMs?:number)=>{ok:boolean,owner:RegionOwnership}
  releaseRegion?:(tool:string,targetId:string)=>boolean
  regionOwner?:(tool:string,targetId:string)=>RegionOwnership|null
  setImportApprover?:(fn:((proposal:HostImportProposal)=>boolean|Promise<boolean>)|null)=>void
  requireHostImportApproval?:(enabled:boolean)=>void
  requestImportApproval?:(proposal:HostImportProposal)=>Promise<HostImportDecision>
}
export function createRoom(){
  const tools:Record<string,string> = { er: 'designER', translater: 'translatER', noer: 'noER', ra: 'designQT' };
  const editors = new Map<string,Binding>(),
    personal = new Map<string,unknown>(),
    buffers = new Map<string,Model|null>(),
    timers = new Map<string,number>();
  let session:AuditedRoom|null = null,
    guest = false,
    applying = false,
    source:Model|null = null,
    readSource:(()=>Model)|undefined,
    entry:HTMLButtonElement|null = null,
    entryObserver:MutationObserver|undefined,
    hostImportGate = false,
    importApprover:((proposal:HostImportProposal)=>boolean|Promise<boolean>)|null = null;
  const clone = structuredClone;
  function materializeSource(){
    if(readSource){
      source=readSource()
      readSource=undefined
    }
    return source
  }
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
      if (k === 'translater') adapter.source?.(materializeSource());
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
    const hadTranslater = k === 'translater' && buffers.has('translater');
    buffers.set(k, value === null ? null : clone(value));
    if (session && !guest && !editors.has(k) && !same(initial(k), value)) {
      const old = DDB.draft.load(k) || {};
      if (k === 'translater') DDB.draft.save(k, { tables: value?.tables||[], model: materializeSource(), sql: '' });
      else if (value) DDB.draft.save(k, { ...old, model: value });
      else DDB.draft.clear(k);
    }
    if (editors.has(k)) sync(k);
    if (k === 'translater' && !hadTranslater) for (const key of bars.keys()) refresh(key);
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
  let localRegionPeer:string|undefined
  function begin(s:Room, isGuest:boolean, er:()=>Model, clearER?:()=>void) {
    resetER=clearER;
    localRegionPeer=undefined
    session = s as AuditedRoom;
    if(importApprover)session.setImportApprover?.(importApprover);
    if(hostImportGate)session.requireHostImportApproval?.(true);
    guest = isGuest;
    source = null;
    readSource = isGuest ? undefined : er;
    for (const [k, a] of editors) {
      if (!personal.has(k)) personal.set(k, a.snapshot());
      a.last = undefined;
      sync(k);
    }
    document.documentElement.classList.add('in-room');
    for (const k of bars.keys()) refresh(k);
  }
  function end() {
    localRegionPeer=undefined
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
      readSource=undefined;
    }
    for (const k of bars.keys()) refresh(k);
  }
  const bars = new Map<string,{nav:HTMLElement,btn:HTMLButtonElement}>();
  function refresh(k:string) {
    const bar = bars.get(k);
    if (!bar) return;
    const hide = !session || !buffers.has('translater');
    if (bar.nav.hidden !== hide) bar.nav.hidden = hide;
    if (k === 'er') return;
    const text = entry?.textContent || 'P2P';
    const title = entry?.title || 'P2P';
    const syncState = entry?.dataset.sync || '';
    const disabled = !!session && !buffers.has('translater');
    if (bar.btn.textContent !== text) bar.btn.textContent = text;
    if (bar.btn.title !== title) bar.btn.title = title;
    if (bar.btn.dataset.sync !== syncState) bar.btn.dataset.sync = syncState;
    if (bar.btn.disabled !== disabled) bar.btn.disabled = disabled;
  }
  function decorate(k:string, root:HTMLElement) {
    if (!tools[k]) return;
    const bar = root.querySelector('.tool-bar');
    if (!bar) return;
    const nav=root.querySelector<HTMLElement>('.room-switch')!
    if (k === 'translater') {
      root.addEventListener('keydown', (e) => {
        if (!session || DDB.util.inField(e) || !(e.ctrlKey || e.metaKey)) return;
        const key = e.key.toLowerCase();
        if (!['z', 'y'].includes(key)) return;
        e.preventDefault();
        session.history(k)[key === 'y' || e.shiftKey ? 'redo' : 'undo']();
      });
      nav.addEventListener('click',e=>{
        const op=(e.target as HTMLElement).closest<HTMLElement>('[data-history]')?.dataset.history
        if(op==='undo'||op==='redo')session?.history(k)[op]()
      })
    }
    let btn = bar.querySelector<HTMLButtonElement>('[data-act=live]')!;
    if (k === 'er') {
      entry = btn;
      entryObserver?.disconnect();
      entryObserver = new MutationObserver(() => {
        if (bars.size <= 1) return;
        for (const [key, item] of bars.entries()) {
          if (!item.btn.isConnected) { bars.delete(key); continue; }
          if (key !== 'er') refresh(key);
        }
      });
      entryObserver.observe(entry, { childList: true, attributes: true, attributeFilter: ['title'] });
      if (pending) {
        const previous = pending;
        pending = false;
        setTimeout(() => {
          entry?.click();
          location.hash = '#/tools/' + previous;
        }, 0);
      }
    } else {
      btn = bar.querySelector<HTMLButtonElement>('[data-room]')!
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
    auditSummary(t:AuditTranslate = WS.t) {
      if (session?.auditSummary) return session.auditSummary(t);
      const empty = new CollabAuditLedger();
      return { markdown: empty.formatAuditMarkdown(t), json: empty.exportAuditJson() };
    },
    claimRegion(tool:string, targetId:string, ttlMs?:number):{ok:boolean,owner:RegionOwnership|null} {
      if (session?.claimRegion){
        const result=session.claimRegion(tool,targetId,ttlMs)
        if(result.ok)localRegionPeer=result.owner.ownerPeerId
        return result
      }
      return { ok: true, owner: null };
    },
    releaseRegion(tool:string, targetId:string):boolean {
      return session?.releaseRegion?.(tool, targetId) ?? false;
    },
    regionStatus(tool:string,targetId:string){
      const owner=session?.regionOwner?.(tool,targetId)
      return owner&&owner.expiresAt>Date.now()?{mine:owner.ownerPeerId===localRegionPeer,name:owner.ownerName}:null
    },
    regionOwner(tool:string, targetId:string):RegionOwnership|null {
      return session?.regionOwner?.(tool, targetId) ?? null;
    },
    setImportApprover(fn:((proposal:HostImportProposal)=>boolean|Promise<boolean>)|null) {
      importApprover = fn;
      session?.setImportApprover?.(fn);
    },
    requireHostImportApproval(enabled:boolean) {
      hostImportGate = !!enabled;
      session?.requireHostImportApproval?.(hostImportGate);
    },
    requestImportApproval(proposal:HostImportProposal):Promise<HostImportDecision> {
      if (session?.requestImportApproval) return session.requestImportApproval(proposal);
      return requestHostImportApproval(proposal, importApprover);
    },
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
    updateToken(){
      const current=session,wasGuest=guest
      return ()=>session===current&&guest===wasGuest&&(!current||
        (!current.storage.failed&&!current.storage.pending&&!pendingViews(current)&&current.phase!=='RESTORING'))
    },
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
    source(m:Model, read?:()=>Model) {
      if (!session) return;
      const adapter=editors.get('translater')
      if(read && !adapter){
        // Use the reader of a committed revision, never the live canvas.
        source=null
        readSource=read
      }else{
        if(same(m,materializeSource()))return
        source=clone(m)
        readSource=undefined
        adapter?.source?.(source)
      }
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
      for (const k of bars.keys()) if (k !== 'er') refresh(k);
    },
  };
}
