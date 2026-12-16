/* Lightweight workspace state, loaded before the router. */
(() => {
  'use strict';
  const t = (en, it, zh) => ({ it, zh })[document.documentElement.lang.slice(0, 2)] || en;
  const key = 'deepdb:2:',
    json = (k, d) => {
      try {
        return JSON.parse(localStorage.getItem(key + k)) ?? d;
      } catch {
        return d;
      }
    };
  const set = (k, v) => localStorage.setItem(key + k, JSON.stringify(v));
  const requested = new URLSearchParams(location.search).get('project');
  const id =
    (requested && json('projects', []).some((p) => p.id === requested) && requested) ||
    sessionStorage.getItem(key + 'project') ||
    json('current', 'local');
  sessionStorage.setItem(key + 'project', id);
  const list = () =>
    json('projects', [
      { id: 'local', name: t('My workspace', 'Il mio spazio', '我的工作区'), updated: Date.now() },
    ]);
  const current = () => list().find((p) => p.id === id) || { id, name: 'deepDB' };
  function meta(data, pid = id) {
    const all = list(),
      i = all.findIndex((p) => p.id === pid);
    if (i < 0) all.push({ id: pid, ...data });
    else Object.assign(all[i], data);
    set('projects', all);
  }
  const kinds = [
    'er',
    'translater',
    'noer',
    'ra',
    'sql',
    'nf',
    'documents',
    'study',
    'notes',
    'layout',
    'report',
  ];
  const original = DDB.draft.key;
  DDB.draft.key = (k) => original(k) + (id === 'local' ? '' : ':' + id);
  let connection;
  function db() {
    return (connection ||= new Promise((resolve, reject) => {
      const q = indexedDB.open('deepDB-studio', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('files');
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
    }));
  }
  async function file(k, value) {
    const d = await db();
    return new Promise((ok, no) => {
      const tx = d.transaction('files', value === undefined ? 'readonly' : 'readwrite'),
        s = tx.objectStore('files');
      const q = value === undefined ? s.get(k) : value === null ? s.delete(k) : s.put(value, k);
      tx.oncomplete = () => ok(q.result);
      tx.onabort = () => no(tx.error);
    });
  }
  const get = (k) => DDB.draft.load(k);
  async function readProject(pid) {
    if (pid === id) return pack();
    const data = {};
    for (const k of kinds) {
      const rec = JSON.parse(
        localStorage.getItem(original(k) + (pid === 'local' ? '' : ':' + pid)) || 'null',
      );
      if (rec?.data) data[k] = rec.data;
    }
    const bytes = await file(pid + '/db');
    return {
      format: 'deepDB/2',
      name: list().find((p) => p.id === pid)?.name,
      data,
      database: bytes ? base64(bytes) : '',
      history: (await file(pid + '/history')) || [],
    };
  }
  const data = () => Object.fromEntries(kinds.map((k) => [k, get(k)]).filter((x) => x[1]));
  function base64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 16000) s += String.fromCharCode(...bytes.slice(i, i + 16000));
    return btoa(s);
  }
  async function pack() {
    const bytes = await file(id + '/db');
    return {
      format: 'deepDB/2',
      name: current().name,
      created: new Date().toISOString(),
      data: data(),
      database: bytes ? base64(bytes) : '',
      history: (await file(id + '/history')) || [],
    };
  }
  async function snapshot(label) {
    if (!label && Date.now() - (snapshot.last || 0) < 60000) return;
    snapshot.last = Date.now();
    const obj = await pack(),
      history = obj.history;
    delete obj.history;
    if (!label && history.length && Date.now() - history[0].at < 60000) return;
    history.unshift({ at: Date.now(), label: label || 'Auto', author: json('nickname', 'Local'), obj });
    await file(id + '/history', history.slice(0, 30));
  }
  let timer,
    changed = false;
  const save = DDB.draft.save;
  DDB.draft.save = function (k, v) {
    const ok = save(k, v);
    if (!ok) {
      DDB.ui.toast(
        t(
          'Draft not saved. Export a copy.',
          'Bozza non salvata. Esporta una copia.',
          '草稿未保存，请导出副本。',
        ),
        'err',
      );
      return false;
    }
    alertStatus(t('Saved', 'Salvato', '已保存') + ' ' + new Date().toLocaleTimeString());
    changed = true;
    const nodes = v?.model?.entities;
    try {
      meta({ updated: Date.now(), ...(nodes ? { preview: nodes.slice(0, 8).map((n) => n.name) } : {}) });
    } catch {}
    clearTimeout(timer);
    timer = setTimeout(() => snapshot().catch(() => {}), 2200);
    return true;
  };
  setInterval(() => {
    if (changed) {
      changed = false;
      snapshot().catch(() => {});
    }
  }, 60000);
  function open(pid, route = 'er') {
    if (
      document.querySelector('[data-act=live][data-host]') &&
      !confirm(t('Leave collaboration?', 'Uscire dalla collaborazione?', '离开协作房间？'))
    )
      return;
    sessionStorage.setItem(key + 'project', pid);
    set('current', pid);
    const u = new URL(location.href);
    u.searchParams.set('project', pid);
    u.hash = '/tools/' + route;
    if (u.href === location.href) location.reload();
    else location.replace(u.href);
  }
  function check(o, depth = 0) {
    if (depth > 100) throw Error('Too deep');
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (['__proto__', 'prototype', 'constructor'].includes(k)) throw Error('Invalid key');
      if (/^(id|\w+Id)$/.test(k) && v && (!/^[\w.:-]{1,160}$/.test(v) || v in Object.prototype))
        throw Error('Invalid ID');
      check(v, depth + 1);
    }
  }
  async function create(name, obj = {}, route = 'er') {
    if (!name?.trim()) return;
    check(obj);
    const pid = DDB.util.uid('project'),
      written = [];
    try {
      for (const k of kinds)
        if (obj.data?.[k]) {
          const target = original(k) + ':' + pid;
          localStorage.setItem(target, JSON.stringify({ kind: k, data: obj.data[k], savedAt: Date.now() }));
          written.push(target);
        }
      if (obj.database)
        await file(
          pid + '/db',
          Uint8Array.from(atob(obj.database), (c) => c.charCodeAt(0)),
        );
      if (Array.isArray(obj.history)) await file(pid + '/history', obj.history.slice(0, 30));
      meta(
        {
          name: name.trim(),
          updated: Date.now(),
          preview: obj.data?.er?.model?.entities?.slice(0, 8).map((e) => e.name),
        },
        pid,
      );
    } catch (e) {
      written.forEach((k) => localStorage.removeItem(k));
      throw e;
    }
    if (route) open(pid, route);
    return pid;
  }
  function alertStatus(text) {
    const link = document.querySelector('#wsGo');
    if (link) link.title = current().name + ' · ' + text + ' · Ctrl+K';
  }
  const modules = {
    projects: () => t('Projects', 'Progetti', '项目中心'),
    sql: () => 'SQL Lab',
    normalize: () => 'NormalizER',
    bridge: () => t('Model lab', 'Modelli', '模型转换'),
    documents: () => t('Document lab', 'Documenti', '文档实验室'),
    learn: () => t('Practice', 'Esercizi', '练习与考试'),
    report: () => t('Report', 'Relazione', '作业报告'),
    preferences: () => t('Preferences', 'Preferenze', '偏好设置'),
  };
  const loads = {};
  function load(src) {
    return (loads[src] ||= new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = ok;
      s.onerror = () => {
        delete loads[src];
        no(Error(src));
      };
      document.head.append(s);
    }));
  }
  async function extras() {
    await load('assets/vendor/extras.js');
    return window.StudioExtras;
  }
  function prefs() {
    const p = json('prefs', {});
    if (p.auto) p.dark = matchMedia('(prefers-color-scheme: dark)').matches;
    for (const k of ['dark', 'compact', 'contrast', 'grid', 'focus', 'dual'])
      document.documentElement.classList.toggle('ws-' + k, !!p[k]);
    document.documentElement.style.setProperty('--ws-font', (p.font || 14) + 'px');
    const custom=!p.dark&&!p.contrast&&/^#[a-f0-9]{6}$/i.test(p.bg)&&!['#f8f6f0','#fafafc'].includes(p.bg);
    document.documentElement.style.setProperty('--ws-bg',custom?p.bg:'var(--canvas)');
    DDB_BOOT.theme(p);
  }
  function palette() {
    const d = document.createElement('dialog');
    d.className = 'ws-dialog';
    d.dataset.i18nSkip = '';
    d.innerHTML = '<input autofocus><div></div>';
    const q = d.firstChild;
    q.placeholder = t('Find a tool…', 'Cerca strumento…', '搜索工具…');
    const all = {
      er: () => 'designER',
      translater: () => 'translatER',
      noer: () => 'noER',
      ra: () => 'designQT',
      ...modules,
    };
    q.oninput = () => {
      d.lastChild.replaceChildren();
      for (const [k, f] of Object.entries(all))
        if ((k !== 'bridge' || DDB.sqlUnlocked()) && f().toLowerCase().includes(q.value.toLowerCase())) {
          const a = document.createElement('a');
          a.textContent = f();
          a.href = '#/tools/' + k;
          a.onclick = () => d.close();
          d.lastChild.append(a);
        }
    };
    q.onkeydown = (e) => {
      if (e.key === 'Enter') d.querySelector('a')?.click();
    };
    q.oninput();
    d.onclose = () => d.remove();
    document.body.append(d);
    d.showModal();
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        palette();
      }
      if (e.key === 'Escape') document.documentElement.classList.remove('ws-focus');
    },
    true,
  );
  function header() {
    const link = document.querySelector('#wsGo');
    if (link) {
      link.textContent = '▦ ' + modules.projects();
      link.title = current().name + ' · Ctrl+K';
    }
  }
  addEventListener('ddb:lang', header);
  new MutationObserver(header).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang'],
  });
  prefs();
  header();
  window.WS = {
    t,
    id,
    list,
    readProject,
    meta,
    current,
    create,
    open,
    file,
    pack,
    data,
    get,
    save: (k, v) => DDB.draft.save(k, v),
    snapshot,
    json,
    set,
    modules,
    extras,
    load,
    prefs,
    palette,
    check,
  };
  const clock = document.createElement('a');
  clock.id = 'wsTimer';
  clock.href = '#/tools/learn';
  clock.hidden = true;
  document.querySelector('.app-header').append(clock);
  function examClock() {
    const o = get('study'),
      until = o?.until || 0;
    clock.hidden = !until;
    document.documentElement.classList.toggle('ws-exam', !!until);
    if (!until) return;
    const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    clock.textContent = '⏱ ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
    if (!left) {
      o.until = 0;
      DDB.draft.save('study', o);
      location.hash = '#/tools/learn';
      DDB.ui.toast(t('Time is up', 'Tempo scaduto', '时间到'));
    }
  }
  setInterval(examClock, 1000);
  examClock();
  const words = [
    ['Entity', 'Entità', '实体'],
    ['Relationship', 'Associazione', '联系'],
    ['Attribute', 'Attributo', '属性'],
    ['Subattribute', 'Sottoattributo', '子属性'],
    ['Cardinality', 'Cardinalità', '基数'],
    ['Primary key', 'Chiave primaria', '主键'],
    ['Foreign key', 'Chiave esterna', '外键'],
    ['Candidate key', 'Chiave candidata', '候选键'],
    ['Generalization', 'Generalizzazione', '泛化'],
    ['Functional dependency', 'Dipendenza funzionale', '函数依赖'],
  ];
  document.addEventListener('pointerover', (e) => {
    if (!document.documentElement.classList.contains('ws-dual')) return;
    const el = e.target.closest('button,label,.insp-title,.field>span');
    if (!el || el.title || el.textContent.length > 80) return;
    const text = el.textContent.toLowerCase(),
      word = words.find((w) => w.some((k) => text.includes(k.toLowerCase())));
    if (word) el.title = word.join(' · ');
  });
  WS.words = words;
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', prefs);
  window.addEventListener(
    'keydown',
    (e) => {
      if (DDB.util.inField(e) || (!e.ctrlKey && !e.metaKey) || !e.altKey) return;
      const shortcuts = json('shortcuts', {});
      for (const [k, v] of Object.entries(shortcuts))
        if (v && e.key.toLowerCase() === v) {
          e.preventDefault();
          e.stopImmediatePropagation();
          location.hash = '#/tools/' + k;
          return;
        }
    },
    true,
  );
  if (
    location.protocol === 'https:' ||
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1'
  )
    navigator.serviceWorker?.register('./sw.js').catch(() => {});
})();
