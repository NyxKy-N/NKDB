/* ================================================================
   core.js · 公共基础设施
   - util   工具函数
   - ui     toast / modal / confirm / prompt
   - store  localStorage 存档
   - io     导入导出 / 剪贴板
   - hist   快照式撤销重做
   - tools  工具注册表（由 er.js / noer.js / ra.js 填充）
   ================================================================ */
window.DDB = (function () {
  'use strict';

  /* ---------------- util ---------------- */
  let seq = 0;
  const KEYS = {
    prefix: 'designerdb:v1:',
    accent: 'designerdb:v1:accent',
    panels: 'designerdb:v1:panels',
    lbw: 'designerdb:v1:lbw',
    lang: 'designerdb:v1:lang'
  };

  const util = {
    uid(prefix) {
      seq += 1;
      return (prefix || 'n') + '_' + Date.now().toString(36) + '_' + seq.toString(36) + Array.from(crypto.getRandomValues(new Uint32Array(2)),n=>n.toString(36)).join('');
    },
    esc(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },
    clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); },
    clamp(v, a, b) { return Math.max(a, Math.min(b, v)); },

    pad2(n) { return n < 10 ? '0' + n : '' + n; },
    fmtTime(ts) {
      if (!ts) return '';
      const d = new Date(ts);
      return d.getFullYear() + '-' + util.pad2(d.getMonth() + 1) + '-' + util.pad2(d.getDate()) +
        ' ' + util.pad2(d.getHours()) + ':' + util.pad2(d.getMinutes());
    },
    fmtAgo(ts) {
      const diff = Date.now() - ts;
      if (diff < 60e3) return '刚刚';
      if (diff < 3600e3) return Math.floor(diff / 60e3) + ' 分钟前';
      if (diff < 86400e3) return Math.floor(diff / 3600e3) + ' 小时前';
      return util.fmtTime(ts).slice(0, 10);
    },
    /** 标识符安全化：去空格、非法字符替换为下划线 */
    ident(s) {
      let v = String(s == null ? '' : s).trim().replace(/[^\p{L}\p{N}_]+/gu, '_').replace(/^_+|_+$/g, '');
      if (!v) v = 'unnamed';
      if (/^\d/.test(v)) v = 'x_' + v;
      return v;
    },
    lowerFirst(s) {
      if (!s) return s;
      const str = String(s);
      if (str === str.toUpperCase()) return str.toLowerCase();
      return str
        .replace(/^(\p{Lu}+)(?=\p{Lu}\p{Ll})/u, function (m) { return m.toLowerCase(); })
        .replace(/^(\p{Lu}+)(?=[_\d-]|$)/u, function (m) { return m.toLowerCase(); })
        .replace(/^\p{Lu}/u, function (m) { return m.toLowerCase(); });
    },
    uniqueName(base, taken) {
      const used = new Set((taken || []).map(function (x) { return String(x).toLowerCase(); }));
      if (!used.has(String(base).toLowerCase())) return base;
      let i = 2;
      while (used.has((base + i).toLowerCase())) i += 1;
      return base + i;
    },
    closest(el, sel) {
      while (el && el !== document) {
        if (el.matches && el.matches(sel)) return el;
        el = el.parentNode;
      }
      return null;
    },
    /** 支持键盘输入判断，避免在输入框里触发快捷键 */
    inField(e) {
      const t = e.target;
      if (!t) return false;
      const tag = (t.tagName || '').toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable;
    }
  };

  /* ---------------- ui ---------------- */
  const toastHost = function () { return document.getElementById('toastHost'); };

  /* 记住最近一次按下的按钮：所有弹窗默认从它里面长出来 */
  let lastTrigger = null;
  let lastTriggerRect = null;
  document.addEventListener('pointerdown', function (e) {
    const t = e.target && e.target.closest ? e.target.closest('button, a, [role="button"]') : null;
    if (t) {
      lastTrigger = t;
      try { lastTriggerRect = t.getBoundingClientRect(); } catch (err) { lastTriggerRect = null; }
    }
  }, true);
  document.addEventListener('click', function (e) {
    const t = e.target && e.target.closest ? e.target.closest('button, a, [role="button"]') : null;
    if (!t) return;
    lastTrigger = t;
    try { lastTriggerRect = t.getBoundingClientRect(); } catch (err) { lastTriggerRect = null; }
  }, true);

  const ui = {
    toast(msg, type, ms) {
      const host = toastHost();
      if (!host) return;
      const el = document.createElement('div');
      el.className = 'toast toast--' + (type || 'info');
      el.innerHTML = '<span>' + util.esc(msg) + '</span><button type="button" class="x" aria-label="Close">✕</button>';
      host.appendChild(el);
      const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const noMotion = document.documentElement.getAttribute('data-motion') === 'off';
      if (!noMotion && el.animate) {
        el.animate(
          reduceMotion
            ? [{ opacity: 0 }, { opacity: 1 }]
            : [{ opacity: 0, transform: 'translateY(-10px) scale(0.96)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }],
          { duration: reduceMotion ? 110 : 220, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' }
        );
      }
      let gone = false;
      function dismiss() {
        if (gone) return;
        gone = true;
        if (noMotion || !el.animate) { el.remove(); return; }
        const anim = el.animate(
          reduceMotion
            ? [{ opacity: 1 }, { opacity: 0 }]
            : [{ opacity: 1, transform: 'translateY(0) scale(1)' }, { opacity: 0, transform: 'translateY(-6px) scale(0.97)' }],
          { duration: reduceMotion ? 100 : 160, easing: 'cubic-bezier(.4,0,1,1)', fill: 'both' }
        );
        anim.onfinish = function () { el.remove(); };
        setTimeout(function () { if (el.parentNode) el.remove(); }, 220);
      }
      el.querySelector('.x').addEventListener('click', dismiss);
      setTimeout(dismiss, ms || 2600);
    },

    confirm(opts) {
      const o = opts || {};
      return new Promise(function (resolve) {
        let settled = false;
        const done = function (v) { if (!settled) { settled = true; resolve(v); } };
        ui.modal({
          origin: o.origin || lastTrigger,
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

    prompt(opts) {
      const o = opts || {};
      return new Promise(function (resolve) {
        let settled = false;
        const done = function (v) { if (!settled) { settled = true; resolve(v); } };
        const m = ui.modal({
          origin: o.origin || lastTrigger,
          title: o.title || '请输入',
          body: '<label class="field"><span>' + util.esc(o.label || '名称') + '</span>' +
            '<input type="text" id="uiPromptInput" value="' + util.esc(o.value || '') + '" placeholder="' + util.esc(o.placeholder || '') + '"></label>' +
            (o.hint ? '<div class="hint">' + util.esc(o.hint) + '</div>' : ''),
          actions: [
            { label: '取消', onClick: function (close) { done(null); close(); } },
            { label: o.okLabel || '确定', primary: true, onClick: function (close) {
              const input = document.getElementById('uiPromptInput');
              const v = input ? input.value.trim() : '';
              if (!v) { input && input.focus(); return; }
              done(v); close();
            } }
          ],
          onDismiss: function () { done(null); }
        });
        const input = m.querySelector('#uiPromptInput');
        if (input) { input.focus(); input.select(); input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); m.querySelector('.modal-foot .btn--primary').click(); } }); }
      });
    },

    modal(opts) {
      const o = opts || {};
      const host = document.getElementById('modalHost');
      const vue=window.nkWorkspace;
      if(!vue)host.replaceChildren();
      const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const noMotion = document.documentElement.getAttribute('data-motion') === 'off';
      let back;
      if(vue)back=vue.dialog(host,o);
      else {
      back = document.createElement('div');
      back.className = 'modal-backdrop';
      const actions = (o.actions || []).map(function (a, i) {
        return '<button class="btn ' + (a.primary ? 'btn--primary' : '') + (a.danger ? 'btn--danger' : '') + '" data-act="' + i + '">' + util.esc(a.label) + '</button>';
      }).join('');
      back.innerHTML =
        '<div class="modal' + (o.wide ? ' modal--wide' : '') + '" role="dialog" aria-modal="true">' +
          '<div class="modal-head"><h3>' + util.esc(o.title || '') + '</h3><button class="icon-btn" data-close aria-label="关闭">✕</button></div>' +
          '<div class="modal-body">' + (o.body || '') + '</div>' +
          (actions ? '<div class="modal-foot">' + actions + '</div>' : '') +
        '</div>';
      host.appendChild(back);
      }

      /* 从触发元素附近轻量弧线入场，关闭时干净收拢淡出 */
      let originRect = null;
      const trigger = o.origin || lastTrigger;
      if (trigger && trigger.getBoundingClientRect) originRect = trigger.getBoundingClientRect();
      else if (!o.origin && lastTriggerRect) originRect = lastTriggerRect;
      const panel = back.querySelector('.modal');
      let closed = false;

      const OPEN_EASE = 'cubic-bezier(.22,1,.36,1)';
      const CLOSE_EASE = 'cubic-bezier(.4,0,1,1)';
      const OPEN_MS = 270;
      const CLOSE_MS = 190;
      function motionVectors() {
        if (!panel) return { dx: 0, dy: 0, sc: 0.92, cx: 0, cy: 0 };
        const r = panel.getBoundingClientRect();
        const px = r.left + r.width / 2, py = r.top + r.height / 2;
        const ox = originRect ? originRect.left + originRect.width / 2 : px;
        const oy = originRect ? originRect.top + originRect.height / 2 : py - 32;
        const dx = util.clamp(ox - px, -140, 140);
        const dy = util.clamp(oy - py, -110, 110);
        const len = Math.sqrt(dx * dx + dy * dy) || 1;
        const sc = originRect ? Math.max(0.84, Math.min(0.93, originRect.width / Math.max(120, r.width) + 0.6)) : 0.92;
        const bow = Math.min(26, Math.max(8, 0.14 * len));
        return { dx: dx, dy: dy, sc: sc, cx: dx * 0.45, cy: dy * 0.45 + bow };
      }
      function frameAt(t, v, dir) {
        const u = 1 - t;
        const x = u * u * v.dx + 2 * u * t * v.cx;
        const y = u * u * v.dy + 2 * u * t * v.cy;
        const k = t * t * (3 - 2 * t);
        const sc = dir > 0 ? v.sc + (1 - v.sc) * k : 1 - (1 - v.sc) * k;
        const op = dir > 0 ? Math.min(1, 0.25 + 0.75 * Math.min(1, t * 1.6)) : Math.max(0, 1 - k * 1.05);
        return { transform: 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) scale(' + sc.toFixed(3) + ')', opacity: op };
      }
      function buildFrames(v, dir) {
        const out = []; const n = 8;
        for (let i = 0; i <= n; i++) out.push(frameAt(i / n, v, dir));
        return out;
      }
      function animateIn() {
        if (!panel) return;
        if (noMotion || !panel.animate) return;
        const v = motionVectors();
        if (reduceMotion) {
          back.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'ease-out', fill: 'both' });
          panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'ease-out', fill: 'both' });
          return;
        }
        back.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out', fill: 'both' });
        panel.animate(buildFrames(v, 1), { duration: OPEN_MS, easing: OPEN_EASE, fill: 'both' });
      }
      let finished = false;
      function close() {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey);
        const finish = function () {
          if (finished) return;
          finished = true;
          // A newly opened dialog can replace this one during its exit animation.
          if(back.parentNode===host){
            if(vue)vue.dismiss(host);
            else back.remove();
          }
          if (o.onDismiss) o.onDismiss();
          document.dispatchEvent(new CustomEvent('ddb:modal-close'));
        };
        if (!panel || noMotion || !panel.animate) { finish(); return; }
        if (reduceMotion) {
          back.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, easing: 'ease-in', fill: 'both' });
          const rAnim = panel.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, easing: 'ease-in', fill: 'both' });
          rAnim.onfinish = finish;
          setTimeout(finish, 140);
          return;
        }
        const v = motionVectors();
        const closeStart = { transform: 'translate(0px,0px) scale(1)', opacity: 1 };
        const closeEnd = { transform: 'translate(' + (v.dx * 0.25).toFixed(1) + 'px,' + (v.dy * 0.25).toFixed(1) + 'px) scale(0.94)', opacity: 0 };
        back.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: 'ease-in', fill: 'both' });
        const anim = panel.animate([closeStart, closeEnd], { duration: CLOSE_MS, easing: CLOSE_EASE, fill: 'both' });
        anim.onfinish = finish;
        anim.oncancel = finish;
        setTimeout(finish, CLOSE_MS + 60);
      }
      function onKey(e) { if (e.key === 'Escape') close(); }
      document.addEventListener('keydown', onKey);
      back.addEventListener('mousedown', function (e) { if (e.target === back) close(); });
      const closeBtn = back.querySelector('[data-close]');
      if (closeBtn) closeBtn.addEventListener('click', close);
      (o.actions || []).forEach(function (a, i) {
        const btn = back.querySelector('[data-act="' + i + '"]');
        if (btn) btn.addEventListener('click', function () { a.onClick(close, back); });
      });
      const modalEl = back.querySelector('.modal');
      animateIn();
      if (o.onMount) o.onMount(modalEl, close);
      return modalEl;
    }
  };

  /* m13662+: asymmetric anchor-origin pop animation shared by secondary menus */
  const POP_OPEN_EASE = 'cubic-bezier(.22,1,.36,1)';
  const POP_CLOSE_EASE = 'cubic-bezier(.4,0,1,1)';
  ui.popFrom = function (el, anchor, mode, done, opts) {
    if (!el) { if (done) done(); return; }
    var o = opts || {};
    if (el._popAnim) { try { el._popAnim.cancel(); } catch (e) {} el._popAnim = null; }
    if (document.documentElement.getAttribute('data-motion') === 'off' || !el.animate) {
      el.style.transformOrigin = ''; el.style.transform = ''; el.style.opacity = '';
      if (done) done();
      return;
    }
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var rect = el.getBoundingClientRect();
    var ax = rect.left + rect.width / 2;
    var ay = rect.top + rect.height / 2;
    if (anchor) {
      if (typeof anchor.getBoundingClientRect === 'function') {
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
    var easing = mode === 'open' ? POP_OPEN_EASE : POP_CLOSE_EASE;
    el.style.transformOrigin = ox + '% ' + oy + '%';
    var start = reduce ? 'translate(0,0) scale(1)' : ('translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px) scale(' + scale + ')');
    var frames = mode === 'open'
      ? [{ opacity: 0, transform: start }, { opacity: 1, transform: 'translate(0,0) scale(1)' }]
      : [{ opacity: 1, transform: 'translate(0,0) scale(1)' }, { opacity: 0, transform: start }];
    var anim;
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

  ui.switchPanel = function (panels, activeEl) {
    (panels || []).forEach(function (el) {
      if (!el) return;
      if (el._switchAnim) { try { el._switchAnim.cancel(); } catch (e) {} el._switchAnim = null; }
      el.classList.toggle('hidden', el !== activeEl);
    });
    if (!activeEl || !activeEl.animate) return;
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

  /* ---------------- store ---------------- */
  const PREFIX = 'designerdb:v1:';
  const store = {
    key(kind, name) { return PREFIX + kind + ':' + name; },
    save(kind, name, model) {
      try {
        const rec = { kind: kind, name: name, model: model, savedAt: Date.now() };
        (window.nkDisk?.storage||localStorage).setItem(store.key(kind, name), JSON.stringify(rec));
        const idx = store.list(kind).filter(function (r) { return r.name !== name; });
        idx.push({ name: name, savedAt: rec.savedAt });
        (window.nkDisk?.storage||localStorage).setItem(PREFIX + 'index:' + kind, JSON.stringify(idx));
        return true;
      } catch (e) { return false; }
    },
    list(kind) {
      try {
        const raw = (window.nkDisk?.storage||localStorage).getItem(PREFIX + 'index:' + kind);
        const arr = raw ? JSON.parse(raw) : [];
        return (Array.isArray(arr) ? arr : []).sort(function (a, b) { return (b.savedAt || 0) - (a.savedAt || 0); });
      } catch (e) { return []; }
    },
    load(kind, name) {
      try {
        const raw = (window.nkDisk?.storage||localStorage).getItem(store.key(kind, name));
        return raw ? JSON.parse(raw) : null;
      } catch (e) { return null; }
    },
    remove(kind, name) {
      try {
        (window.nkDisk?.storage||localStorage).removeItem(store.key(kind, name));
        const idx = store.list(kind).filter(function (r) { return r.name !== name; });
        (window.nkDisk?.storage||localStorage).setItem(PREFIX + 'index:' + kind, JSON.stringify(idx));
        return true;
      } catch (e) { return false; }
    }
  };

  /* ---------------- draft：刷新后自动恢复 ---------------- */
  const draft = {
    key(kind) { return PREFIX + 'draft:' + kind; },
    save(kind, data) {
      try {
        (window.nkDisk?.storage||localStorage).setItem(draft.key(kind), JSON.stringify({ kind: kind, data: data, savedAt: Date.now() }));
        return true;
      } catch (e) { return false; }
    },
    load(kind) {
      try {
        const raw = (window.nkDisk?.storage||localStorage).getItem(draft.key(kind));
        if (!raw) return null;
        const rec = JSON.parse(raw);
        return rec && rec.data ? rec.data : null;
      } catch (e) { return null; }
    },
    clear(kind) {
      try { (window.nkDisk?.storage||localStorage).removeItem(draft.key(kind)); return true; } catch (e) { return false; }
    }
  };

  /* ---------------- io ---------------- */
  const io = {
    download(filename, text, mime) {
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
      /* Chrome / Edge: the save dialog writes the file directly, so Windows does not
         attach the "downloaded from the internet" mark that blocks opening it later. */
      if (window.showSaveFilePicker) {
        try {
          window.showSaveFilePicker({
            suggestedName: filename,
            types: [{ description: ext.toUpperCase() + ' file', accept: (function () { var m = {}; m[(mime || 'text/plain')] = ['.' + ext]; return m; })() }]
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
    pickFile(accept) {
      return new Promise(function (resolve) {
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
        input.click();
      });
    },
    async copy(text) {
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
  function registerTool(id, def) {
    const root = window.DDB;
    if (!root || !id) return null;
    const prev = (root.tools && root.tools[id]) || {};
    root.tools[id] = Object.assign({ id: id, title: '' }, prev, def || {});
    return root.tools[id];
  }

  function createHistory(opts) {
    const get = opts.get;
    const set = opts.set;
    const limit = opts.limit || 60;
    const onChange = opts.onChange || function () {};
    let past = [];
    let future = [];
    let current = util.clone(get());
    const h = {
      push() {
        past.push(current);
        if (past.length > limit) past.shift();
        future = [];
        current = util.clone(get());
        onChange();
      },
      undo() {
        if (!past.length) return false;
        future.push(util.clone(get()));
        current = past.pop();
        set(util.clone(current));
        onChange();
        return true;
      },
      redo() {
        if (!future.length) return false;
        past.push(util.clone(get()));
        current = future.pop();
        set(util.clone(current));
        onChange();
        return true;
      },
      reset() {
        past = []; future = []; current = util.clone(get());
        onChange();
      },
      canUndo() { return past.length > 0; },
      canRedo() { return future.length > 0; }
    };
    return h;
  }

  /* ---------------- 代码块复制（全局委托） ---------------- */
  document.addEventListener('click', function (e) {
    const btn = e.target.closest('[data-copy]');
    if (!btn) return;
    const wrap = btn.closest('.code-wrap');
    const pre = wrap ? wrap.querySelector('pre.code, pre') : null;
    if (!pre) return;
    io.copy(pre.textContent).then(function (ok) { ui.toast(ok ? '已复制到剪贴板' : '复制失败，请手动选择', ok ? 'ok' : 'err'); });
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
  function setSqlUnlocked(on) {
    const val = !!on;
    document.documentElement.setAttribute('data-sql-unlock', val ? '1' : '0');
    try { sessionStorage.setItem(SQL_UNLOCK_KEY, val ? '1' : '0'); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent('ddb:sql-unlock', { detail: { unlocked: val } })); } catch (e) {}
    return val;
  }
  if (sqlUnlocked()) document.documentElement.setAttribute('data-sql-unlock', '1');

  return {
    util: util,
    ui: ui,
    store: store,
    draft: draft,
    io: io,

    keys: KEYS,
    sqlUnlocked: sqlUnlocked,
    setSqlUnlocked: setSqlUnlocked,
    createHistory: createHistory,
    registerTool: registerTool,
    tools: {}
  };
})();


