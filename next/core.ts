import {loadRoomTransport} from './room-transport'
import {createHistory} from './editor-history'
import {store,draft} from './model-store'
declare const __EXAM__:boolean
type Animated=HTMLElement&{_switchAnim?:Animation|null,_popAnim?:Animation|null}
type Motion={open?:number,close?:number,shift?:number,scale?:number}
type Dialog={
  origin?:Element|null,title?:string,body?:string,wide?:boolean,label?:string,message?:string,placeholder?:string,value?:string,
  okLabel?:string,cancelLabel?:string,danger?:boolean,hint?:string,onDismiss?:()=>void,onMount?:(el:HTMLElement,close:()=>void)=>void,
  actions?:{label:string,danger?:boolean,primary?:boolean,onClick:(close:()=>void,back:HTMLElement)=>void}[]
}
declare const window:Window & typeof globalThis & {
  nkWorkspace?:{dialog:(el:HTMLElement,o:Dialog)=>HTMLElement,dismiss:(el:HTMLElement)=>void},
  showSaveFilePicker?:(options:{suggestedName:string,types:{description:string,accept:Record<string,string[]>}[]})=>Promise<FileSystemFileHandle>
}
function closeLabel(){
  const lang=document.documentElement.lang.split('-')[0]
  return lang==='it'?'Chiudi':lang==='zh'?'关闭':'Close'
}
let seq = 0;
const KEYS = {
  prefix: 'designerdb:v1:',
  accent: 'designerdb:v1:accent',
  panels: 'designerdb:v1:panels',
  lbw: 'designerdb:v1:lbw',
  lang: 'designerdb:v1:lang'
};

const util = {
  uid(prefix?:string) {
    seq += 1;
    return (prefix || 'n') + '_' + Date.now().toString(36) + '_' + seq.toString(36) + Array.from(crypto.getRandomValues(new Uint32Array(2)),n=>n.toString(36)).join('');
  },
  esc(s:unknown) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  },
  clone<T>(o:T):T { return o == null ? o : JSON.parse(JSON.stringify(o)); },
  clamp(v:number, a:number, b:number) { return Math.max(a, Math.min(b, v)); },

  pad2(n:number) { return n < 10 ? '0' + n : '' + n; },
  fmtTime(ts:number) {
    if (!ts) return '';
    const d = new Date(ts);
    return d.getFullYear() + '-' + util.pad2(d.getMonth() + 1) + '-' + util.pad2(d.getDate()) +
      ' ' + util.pad2(d.getHours()) + ':' + util.pad2(d.getMinutes());
  },
  fmtAgo(ts:number) {
    const diff = Date.now() - ts;
    if (diff < 60e3) return '刚刚';
    if (diff < 3600e3) return Math.floor(diff / 60e3) + ' 分钟前';
    if (diff < 86400e3) return Math.floor(diff / 3600e3) + ' 小时前';
    return util.fmtTime(ts).slice(0, 10);
  },
  /** 标识符安全化：去空格、非法字符替换为下划线 */
  ident(s:unknown) {
    let v = String(s == null ? '' : s).trim().replace(/[^\p{L}\p{N}_]+/gu, '_').replace(/^_+|_+$/g, '');
    if (!v) v = 'unnamed';
    if (/^\d/.test(v)) v = 'x_' + v;
    return v;
  },
  lowerFirst(s:string) {
    if (!s) return s;
    const str = String(s);
    if (str === str.toUpperCase()) return str.toLowerCase();
    return str
      .replace(/^(\p{Lu}+)(?=\p{Lu}\p{Ll})/u, function (m) { return m.toLowerCase(); })
      .replace(/^(\p{Lu}+)(?=[_\d-]|$)/u, function (m) { return m.toLowerCase(); })
      .replace(/^\p{Lu}/u, function (m) { return m.toLowerCase(); });
  },
  uniqueName(base:string, taken:string[]) {
    const used = new Set((taken || []).map(function (x) { return String(x).toLowerCase(); }));
    if (!used.has(String(base).toLowerCase())) return base;
    let i = 2;
    while (used.has((base + i).toLowerCase())) i += 1;
    return base + i;
  },
  closest(el:EventTarget|null, sel:string) {
    while (el instanceof Node && el !== document) {
      if (el instanceof Element && el.matches(sel)) return el;
      el = el.parentNode;
    }
    return null;
  },
  /** 支持键盘输入判断，避免在输入框里触发快捷键 */
  inField(e:Event) {
    const t = e.target;
    if (!(t instanceof HTMLElement)) return false;
    const tag = (t.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable;
  }
};

/* ---------------- ui ---------------- */
const toastHost = function () { return document.getElementById('toastHost'); };

/* 记住最近一次按下的按钮：所有弹窗默认从它里面长出来 */
let lastTrigger:WeakRef<Element>|undefined;
let triggerTime=0;
function rememberTrigger(e:Event) {
  const button=e.target instanceof Element?e.target.closest('button,a,[role="button"]'):null
  if(!button)return
  if(typeof WeakRef==='undefined')return
  lastTrigger=new WeakRef(button)
  triggerTime=performance.now()
}
document.addEventListener('pointerdown',rememberTrigger,true)
// Keyboard or programmatic activation does not have a preceding pointerdown.
document.addEventListener('click',e=>{if(!e.detail)rememberTrigger(e)},true)
function dialogOrigin(){
  const active=document.activeElement
  const recent=lastTrigger?.deref()
  // A keyboard focus change after a click supersedes the old pointer origin.
  if(active instanceof HTMLElement&&active.matches('button,a,[role=button],summary,input,select'))return active
  return recent?.isConnected&&performance.now()-triggerTime<1200?recent:null
}

type DialogFrame={back:HTMLElement,close:()=>void}
const dialogs:DialogFrame[]=[]
function closeDialogs(){
  for(const entry of dialogs.slice().reverse())entry.close()
}
window.addEventListener('hashchange',()=>{if(dialogs.length)closeDialogs()})
const ui = {
  popFrom,switchPanel,
  toast(msg:string, type?:string, ms?:number) {
    const host = toastHost();
    if (!host) return;
    const existing=Array.from(host.children).find(el=>el.classList.contains('toast--'+(type||'info'))&&el.querySelector('span')?.textContent===msg)
    if(existing){existing.dispatchEvent(new Event('nk:renew'));return}
    const el = document.createElement('div');
    el.className = 'toast toast--' + (type || 'info');
    el.innerHTML = '<span>' + util.esc(msg) + '</span><button type="button" class="x" aria-label="'+closeLabel()+'" >✕</button>';
    host.appendChild(el);
    window.nkMotion?.enter(el,'toast')
    let timer=0,remaining=ms||2600,started=0,hold=false,swipe:number|undefined
    function dismiss(){
      if(!el.isConnected)return
      clearTimeout(timer)
      const other=Array.from(el.parentElement!.children).filter((n):n is HTMLElement=>n!==el&&n instanceof HTMLElement)
      const tops=other.map(n=>n.getBoundingClientRect().top)
      window.nkMotion?.cancel(el)
      window.nkMotion?.exit(el)
      el.remove()
      other.forEach((n,i)=>window.nkMotion?.move(n,0,tops[i]-n.getBoundingClientRect().top))
    }
    function resume(){
      hold=false
      clearTimeout(timer)
      started=performance.now()
      timer=window.setTimeout(dismiss,remaining)
    }
    function pause(){
      if(!hold)remaining=Math.max(0,remaining-performance.now()+started)
      hold=true
      clearTimeout(timer)
    }
    el.addEventListener('nk:renew',()=>{remaining=ms||2600;if(!hold)resume()})
    el.addEventListener('mouseenter',pause)
    el.addEventListener('mouseleave',resume)
    el.addEventListener('focusin',pause)
    el.addEventListener('focusout',resume)
    el.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'){swipe=e.clientX;el.setPointerCapture(e.pointerId)}})
    el.addEventListener('pointerup',e=>{if(swipe!==undefined&&Math.abs(e.clientX-swipe)>45)dismiss();swipe=undefined})
    el.addEventListener('pointercancel',()=>{swipe=undefined})
    el.querySelector('.x')!.addEventListener('click',dismiss)
    resume()
  },

  confirm(opts?:Dialog) {
    const o = opts || {};
    return new Promise<boolean>(function (resolve) {
      let settled = false;
      const done = function (v:boolean) { if (!settled) { settled = true; resolve(v); } };
      ui.modal({
        origin: o.origin || dialogOrigin(),
        title: o.title || '请确认',
        body: '<p style="font-size:13.5px;color:var(--ink-2)">' + util.esc(o.message || '') + '</p>',
        actions: [
          { label: o.cancelLabel || '取消', onClick: function (close) { done(false); close(); } },
          { label: o.okLabel || '确定', primary: o.danger ? false : true, danger: o.danger, onClick: function (close) { done(true); close(); } }
        ],
        onDismiss: function () { done(false); }
      });
    });
  },

  prompt(opts?:Dialog) {
    const o = opts || {};
    return new Promise<string|null>(function (resolve) {
      let settled = false;
      const done = function (v:string|null) { if (!settled) { settled = true; resolve(v); } };
      const m = ui.modal({
        origin: o.origin || dialogOrigin(),
        title: o.title || '请输入',
        body: '<label class="field"><span>' + util.esc(o.label || '名称') + '</span>' +
          '<input type="text" id="uiPromptInput" value="' + util.esc(o.value || '') + '" placeholder="' + util.esc(o.placeholder || '') + '"></label>' +
          (o.hint ? '<div class="hint">' + util.esc(o.hint) + '</div>' : ''),
        actions: [
          { label: '取消', onClick: function (close) { done(null); close(); } },
          { label: o.okLabel || '确定', primary: true, onClick: function (close) {
            const input = m.querySelector<HTMLInputElement>('#uiPromptInput');
            const v = input ? input.value.trim() : '';
            if (!v) { input && input.focus(); return; }
            done(v); close();
          } }
        ],
        onDismiss: function () { done(null); }
      });
      const input = m.querySelector<HTMLInputElement>('#uiPromptInput');
      if (input) { input.focus(); input.select(); input.addEventListener('keydown', function (e) { if (!e.isComposing && e.keyCode!==229 && e.key === 'Enter') { e.preventDefault(); m.querySelector<HTMLButtonElement>('.modal-foot .btn--primary')?.click(); } }); }
    });
  },

  modal(opts?:Dialog):HTMLElement {
    const o = opts || {};
    const root = document.getElementById('modalHost')!;
    const trigger = o.origin || dialogOrigin();
    const top=dialogs.at(-1)
    const parent=top&&trigger&&top.back.contains(trigger)?top:undefined
    if(!parent)closeDialogs()
    const host=parent?document.createElement('div'):root
    if(parent){
      host.style.display='contents'
      root.append(host)
    }
    const vue=window.nkWorkspace;
    if(!vue)host.replaceChildren();
    let back:HTMLElement;
    if(vue)back=vue.dialog(host,o);
    else {
    back = document.createElement('div');
    back.className = 'modal-backdrop';
    const actions = (o.actions || []).map(function (a, i) {
      return '<button class="btn ' + (a.primary ? 'btn--primary' : '') + (a.danger ? 'btn--danger' : '') + '" data-act="' + i + '">' + util.esc(a.label) + '</button>';
    }).join('');
    back.innerHTML =
      '<div class="modal' + (o.wide ? ' modal--wide' : '') + '" role="dialog" aria-modal="true" aria-labelledby="nk-dialog-title">' +
        '<div class="modal-head"><h3 id="nk-dialog-title">' + util.esc(o.title || '') + '</h3><button class="icon-btn" data-close aria-label="'+closeLabel()+'" >✕</button></div>' +
        '<div class="modal-body">' + (o.body || '') + '</div>' +
        (actions ? '<div class="modal-foot">' + actions + '</div>' : '') +
      '</div>';
    host.appendChild(back);
    }

    /* 从触发元素附近轻量弧线入场，关闭时干净收拢淡出 */
    let originRect:DOMRect|null = null;
    if (trigger && trigger.getBoundingClientRect) originRect = trigger.getBoundingClientRect();

    const panel = back.querySelector<HTMLElement>('.modal')!;
    if(parent){
      parent.back.inert=true
      const title=panel.querySelector<HTMLElement>('.modal-head h3')
      if(title){
        title.id='nk-dialog-title-'+dialogs.length
        panel.setAttribute('aria-labelledby',title.id)
      }
    }
    let closed = false;

    function close(){
      if(closed)return
      closed=true
      const index=dialogs.findIndex(entry=>entry.back===back)
      if(index>=0){
        for(const child of dialogs.slice(index+1).reverse())child.close()
        dialogs.splice(index,1)
      }
      if(parent)parent.back.inert=false
      document.removeEventListener('keydown',onKey)
      const destination=trigger?.isConnected?trigger.getBoundingClientRect():null
      window.nkMotion?.exit(panel,destination)
      window.nkMotion?.cancel(panel)
      if(back.parentNode===host){
        if(vue)vue.dismiss(host)
        else back.remove()
      }
      if(parent)host.remove()
      if(trigger instanceof HTMLElement&&trigger.isConnected)trigger.focus({preventScroll:true})
      o.onDismiss?.()
      document.dispatchEvent(new CustomEvent('ddb:modal-close'))
    }
    dialogs.push({back,close})
    function onKey(e:KeyboardEvent){
      if(dialogs.at(-1)?.back!==back||e.isComposing||e.keyCode===229||e.defaultPrevented)return
      if(e.key==='Escape'){e.preventDefault();close();return}
      if(e.key!=='Tab')return
      const els=Array.from(panel.querySelectorAll<HTMLElement>('button:enabled,input:enabled,textarea:enabled,select:enabled,a[href],summary,[contenteditable="true"],[tabindex="0"]')).filter(el=>
        el.tabIndex!==-1 || el.isContentEditable && !el.hasAttribute('tabindex')
      ).filter(el=>!el.closest('[inert]') && el.getClientRects().length && getComputedStyle(el).visibility==='visible')
      if(!els.length)return
      const index=els.indexOf(document.activeElement as HTMLElement)
      if(index===-1||(e.shiftKey?index===0:index===els.length-1)){
        e.preventDefault()
        els[e.shiftKey?els.length-1:0].focus()
      }
    }
    let y:number|undefined
    panel.addEventListener('pointerdown',e=>{
      if(e.pointerType==='touch'&&(e.target as Element).closest('.modal-head')&&innerWidth<=640)y=e.clientY
    })
    panel.addEventListener('pointerup',e=>{if(y!==undefined&&e.clientY-y>70)close();y=undefined})
    panel.addEventListener('pointercancel',()=>{y=undefined})
    document.addEventListener('keydown', onKey);
    back.addEventListener('mousedown', function (e) { if (e.target === back) close(); });
    const closeBtn = back.querySelector('[data-close]');
    if (closeBtn) closeBtn.addEventListener('click', close);
    (o.actions || []).forEach(function (a, i) {
      const btn = back.querySelector('[data-act="' + i + '"]');
      if (btn) btn.addEventListener('click', function () { a.onClick(close, back); });
    });
    window.nkMotion?.enter(panel,'dialog',originRect)
    if(closeBtn instanceof HTMLElement)closeBtn.focus({preventScroll:true})
    if (o.onMount) o.onMount(panel, close);
    return panel;
  }
};

/* m13662+: asymmetric anchor-origin pop animation shared by secondary menus */
const POP_OPEN_EASE = 'cubic-bezier(.22,1,.36,1)';
const POP_CLOSE_EASE = 'cubic-bezier(.4,0,1,1)';
function popFrom(el:Animated, anchor:Element|{x:number,y:number}|null, mode:string, done?:()=>void, opts?:Motion) {
  if (!el) { if (done) done(); return; }
  var o = opts || {};
  if (el._popAnim) { try { el._popAnim.cancel(); } catch (e) {} el._popAnim = null; }
  if (document.documentElement.getAttribute('data-motion') === 'off' || !el.animate || (window.nkMotion&&!window.nkMotion.enabled('dialog'))) {
    el.style.transformOrigin = ''; el.style.transform = ''; el.style.opacity = '';
    if (done) done();
    return;
  }
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var rect = el.getBoundingClientRect();
  var ax = rect.left + rect.width / 2;
  var ay = rect.top + rect.height / 2;
  if (anchor) {
    if (anchor instanceof Element) {
      var ar = anchor.getBoundingClientRect();
      if (ar.width || ar.height) { ax = ar.left + ar.width / 2; ay = ar.top + ar.height / 2; }
    } else if (typeof anchor.x === 'number') { ax = anchor.x; ay = anchor.y; }
  }
  var ox = rect.width ? Math.max(0, Math.min(100, ((ax - rect.left) / rect.width) * 100)) : 50;
  var oy = rect.height ? Math.max(0, Math.min(100, ((ay - rect.top) / rect.height) * 100)) : 0;
  var rawDx = ax - (rect.left + rect.width * ox / 100);
  var rawDy = ay - (rect.top + rect.height * oy / 100);
  var shift = typeof o.shift === 'number' ? o.shift : 0.28;
  var dx = util.clamp(rawDx * shift, -18, 18);
  var dy = util.clamp(rawDy * shift, -18, 18);
  var scale = typeof o.scale === 'number' ? Math.max(0.84, o.scale) : 0.92;
  var dur = reduce ? 90 : (mode === 'open' ? (o.open || 200) : (o.close || 145));
  if(window.nkMotion)dur=window.nkMotion.ms(dur)
  var easing = mode === 'open' ? POP_OPEN_EASE : POP_CLOSE_EASE;
  el.style.transformOrigin = ox + '% ' + oy + '%';
  var start = reduce ? 'translate(0,0) scale(1)' : ('translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px) scale(' + scale + ')');
  var frames = mode === 'open'
    ? [{ opacity: 0, transform: start }, { opacity: 1, transform: 'translate(0,0) scale(1)' }]
    : [{ opacity: 1, transform: 'translate(0,0) scale(1)' }, { opacity: 0, transform: start }];
  let anim:Animation;
  try { anim = el.animate(frames, { duration: dur, easing: easing, fill: 'both' }); }
  catch (err) { if (done) done(); return; }
  el._popAnim = anim;
  var settled = false;
  var finish = function () {
    if (settled) return;
    settled = true;
    try { anim.cancel(); } catch (e) {}
    if (el._popAnim === anim) el._popAnim = null;
    el.style.transformOrigin = ''; el.style.transform = ''; el.style.opacity = '';
    if (done) done();
  };
  if (anim.finished && anim.finished.then) anim.finished.then(finish, finish);
  else setTimeout(finish, dur + 20);
};

function switchPanel(panels:Animated[], activeEl:Animated|null) {
  (panels || []).forEach(function (el) {
    if (!el) return;
    if (el._switchAnim) { try { el._switchAnim.cancel(); } catch (e) {} el._switchAnim = null; }
    el.classList.toggle('hidden', el !== activeEl);
  });
  if (!activeEl || !activeEl.animate) return;
  if(window.nkMotion){window.nkMotion.enter(activeEl,'panel');return}
  if (document.documentElement.getAttribute('data-motion') === 'off') return;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var anim = activeEl.animate(
    reduce
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)' }],
    { duration: reduce ? 100 : 180, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' }
  );
  activeEl._switchAnim = anim;
  if (anim.finished && anim.finished.then) {
    anim.finished.then(function () { if (activeEl._switchAnim === anim) activeEl._switchAnim = null; }, function () {});
  }
};

/* ---------------- io ---------------- */
const io = {
  download(filename:string, text:BlobPart, mime?:string) {
    const type = (mime || 'text/plain') + ';charset=utf-8';
    const blob = new Blob([text], { type: type });
    const ext = (String(filename).split('.').pop() || 'txt').toLowerCase();
    const save = function () {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 300);
    };

    if (window.showSaveFilePicker) {
      try {
        window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: ext.toUpperCase() + ' file', accept: (function () { const m:Record<string,string[]> = {}; m[(mime || 'text/plain')] = ['.' + ext]; return m; })() }]
        }).then(function (handle) {
          return handle.createWritable().then(function (w) {
            return w.write(blob).then(function () { return w.close(); });
          });
        }).catch(function (err) {
          if (err && err.name === 'AbortError') return;
          save();
        });
        return;
      } catch (e) { /* fall through to the classic download */ }
    }
    save();
  },
  pickFile(accept?:string) {
    return new Promise<{name:string,text:string}|null>(function (resolve) {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept || '.json,application/json';
      input.style.display = 'none';
      document.body.appendChild(input);
      input.addEventListener('change', function () {
        const f = input.files && input.files[0];
        if (!f) { input.remove(); resolve(null); return; }
        const reader = new FileReader();
        reader.onload = function () { input.remove(); resolve({ name: f.name, text: String(reader.result || '') }); };
        reader.onerror = function () { input.remove(); resolve(null); };
        reader.readAsText(f, 'utf-8');
      });
      input.addEventListener('cancel',()=>{input.remove();resolve(null)},{once:true});
      input.click();
    });
  },
  async copy(text:string) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* 退回到 textarea 方案 */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }
};

/* ---------------- history ---------------- */
function registerTool(id:string, def:Record<string,unknown>) {
  if (!id) return null;
  const prev = tools[id] || {};
  tools[id] = Object.assign({ id: id, title: '' }, prev, def || {});
  return tools[id];
}

/* ---------------- 代码块复制（全局委托） ---------------- */
document.addEventListener('click', function (e) {
  if(!(e.target instanceof Element))return;
  const btn = e.target.closest('[data-copy]');
  if (!btn) return;
  const wrap = btn.closest('.code-wrap');
  const pre = wrap ? wrap.querySelector('pre.code, pre') : null;
  if (!pre) return;
  io.copy(pre.textContent||'').then(function (ok) { ui.toast(ok ? '已复制到剪贴板' : '复制失败，请手动选择', ok ? 'ok' : 'err'); });
});

const SQL_UNLOCK_KEY = 'designerdb:v1:devsql';
function sqlUnlocked() {
  try {
    return document.documentElement.getAttribute('data-sql-unlock') === '1' ||
      sessionStorage.getItem(SQL_UNLOCK_KEY) === '1';
  } catch (e) {
    return document.documentElement.getAttribute('data-sql-unlock') === '1';
  }
}
function setSqlUnlocked(on:boolean) {
  const val = !!on;
  document.documentElement.setAttribute('data-sql-unlock', val ? '1' : '0');
  try { sessionStorage.setItem(SQL_UNLOCK_KEY, val ? '1' : '0'); } catch (e) {}
  try { window.dispatchEvent(new CustomEvent('ddb:sql-unlock', { detail: { unlocked: val } })); } catch (e) {}
  return val;
}
if (!__EXAM__ && sqlUnlocked()) document.documentElement.setAttribute('data-sql-unlock', '1');

const tools:Record<string,Record<string,unknown>>={}
const runtime={
  util: util,
  ui: ui,
  store: store,
  draft: draft,
  io: io,

  keys: KEYS,
  ...(__EXAM__?{}:{sqlUnlocked,setSqlUnlocked}),
  createHistory: createHistory,
  registerTool: registerTool,
  collabScripts:{} as Record<string,Promise<void>>,
  tools
};
Object.assign(window,{DDB:runtime})
export type Core=typeof runtime

// The invitation needs two large local libraries. Evaluate asynchronously
// alongside the dictionary, retaining the exact promise used by live.ts.
// Neither room data nor connections are opened before acceptance.
if('NKDB_NEXT' in window && window.NKDB_NEXT &&
    /^#\/tools\/er\?join=[a-f0-9]{32}\.[a-f0-9]{32}$/.test(location.hash)){
  void loadRoomTransport(runtime.collabScripts).catch(()=>{})
}
