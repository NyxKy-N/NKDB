/* Lightweight workspace state, loaded before the router. */
(() => {
  'use strict';
  const disk=window.nkDisk;
  const localStorage=disk?.storage||window.localStorage;
  function durable(keys,ok,no,result){
    if(!disk)return ok(result);
    disk.flush(keys).then(()=>ok(result),no);
  }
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
  async function purge(pid){
    const expired=()=>list().some(p=>p.id===pid && p.deleted && p.deletedAt && Date.now()-p.deletedAt>=30*86400000);
    if(pid===id||!expired())throw Error('Protected project');
    const d=disk?.db||await db();
    await new Promise((ok,no)=>{
      const tx=d.transaction('files','readwrite');
      tx.oncomplete=()=>durable([pid+'/db',pid+'/history'],ok,no);
      tx.onabort=()=>no(tx.error||Error('Project changed'));
      if(!expired())return tx.abort();
      for(const k of ['db','history','dav-v2','private-base'])tx.objectStore('files').delete(pid+'/'+k);
      const keys=kinds.map(k=>original(k)+(pid==='local'?'':':'+pid));
      const prev=keys.map(k=>localStorage.getItem(k));
      const projects=list();
      tx.onabort=()=>{
        keys.forEach((k,i)=>{if(prev[i]!=null)localStorage.setItem(k,prev[i]);});
        set('projects',projects);no(tx.error);
      };
      set('projects',projects.filter(p=>p.id!==pid));
      keys.forEach(k=>localStorage.removeItem(k));
      localStorage.removeItem(key+'dav-active-'+pid);
    });
    if(disk)await Promise.all(['dav-v2','private-base'].map(k=>file(pid+'/'+k,null)));
  }
  const requested = new URLSearchParams(location.search).get('project');
  const available=json('projects',[{id:'local'}]).filter(p=>!p.deleted);
  const id=[requested,sessionStorage.getItem(key+'project'),json('current','local')]
    .find(candidate=>available.some(p=>p.id===candidate)) || available[0]?.id || 'local';
  sessionStorage.setItem(key + 'project', id);
  const list = () =>
    json('projects', [
      { id: 'local', name: t('My workspace', 'Il mio spazio', '我的工作区'), updated: Date.now() },
    ]);
  const current = () => list().find((p) => p.id === id) || { id, name: 'NKDB' };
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
      q.onsuccess = () => {
        q.result.onversionchange = () => { q.result.close(); connection = null; };
        resolve(q.result);
      };
      q.onerror = () => { connection = null; reject(q.error); };
    }));
  }
  // IndexedDB structured clone preserves shared object references. Keep one
  // copy of each database across checkpoints, expand only at the API boundary.
  function compactHistory(rows) {
    const pool = new Map();
    return rows.map(row => {
      const db = row?.obj?.database;
      if (!db || typeof db !== 'string') return row;
      if (!pool.has(db)) pool.set(db, {value:db});
      return {...row, obj:{...row.obj, database:pool.get(db)}};
    });
  }
  function expandHistory(rows) {
    if (!Array.isArray(rows)) return rows;
    for (const row of rows) {
      const db = row?.obj?.database;
      if (typeof db?.value === 'string') row.obj.database = db.value;
    }
    return rows;
  }
  // Sync bookkeeping stays in IndexedDB and never travels in exported projects.
  function publicHistory(rows) {
    if(!Array.isArray(rows))return rows;
    return rows.map(({outgoing,...entry})=>entry);
  }
  async function historyTx(pid, change) {
    const d=disk?.db||await db();
    return new Promise((resolve,reject)=>{
      const tx=d.transaction('files','readwrite'), store=tx.objectStore('files');
      const key=pid+'/history', req=store.get(key);
      let result,error,wrote=false;
      req.onsuccess=()=>{
        try {
          const rows=expandHistory(req.result||[]);
          const update=change(rows);
          result=update.result;
          if(update.write){wrote=true;store.put(compactHistory(rows),key);}
        }catch(e){error=e;tx.abort();}
      };
      tx.oncomplete=()=>wrote?durable([key],resolve,reject,result):resolve(result);
      tx.onabort=()=>reject(error||tx.error);
    });
  }
  function cleanLocal(pid,selected) {
    return historyTx(pid,rows=>{
      // Never delete a replacement that happens to occupy an old list position.
      const keys=new Set(selected.map(v=>JSON.stringify(v)));
      let count=0;
      for(let i=rows.length-1;i>=0;i--){
        if(!rows[i].outgoing && keys.delete(JSON.stringify(rows[i]))){
          rows.splice(i,1);count++;
        }
      }
      return {write:!!count,result:count};
    });
  }
  async function file(k, value) {
    const history = typeof k==='string' && k.endsWith('/history');
    if (history && Array.isArray(value)) value = compactHistory(publicHistory(value));
    const nativeFile=disk && (history||k.endsWith('/db'));
    const d = nativeFile?disk.db:await db();
    return new Promise((ok, no) => {
      const tx = d.transaction('files', value === undefined ? 'readonly' : 'readwrite'),
        s = tx.objectStore('files');
      const q = value === undefined ? s.get(k) : value === null ? s.delete(k) : s.put(value, k);
      tx.oncomplete = () => nativeFile && value!==undefined ? durable([k],ok,no,q.result) : ok(history && value === undefined ? publicHistory(expandHistory(q.result)) : q.result);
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
  const data = () => Object.fromEntries(kinds.map((k) => [k, readDraft(k)]).filter((x) => x[1]));
  function base64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 16000) s += String.fromCharCode(...bytes.slice(i, i + 16000));
    return btoa(s);
  }
  async function pack({includeHistory=true} = {}) {
    const bytes = await file(id + '/db');
    return {
      format: 'deepDB/2',
      name: current().name,
      created: new Date().toISOString(),
      data: data(),
      database: bytes ? base64(bytes) : '',
      ...(includeHistory ? {history: (await file(id + '/history')) || []} : {}),
    };
  }
  function retain(history) {
    // Keep a recovery slot even with many explicit saves.
    while (history.length > 30) {
      let i = history.length - 1;
      while (i > 0 && (history[i].recovery || (history[i].manual ?? history[i].label !== 'Auto'))) i--;
      if (!i && history[0].manual === false && !history[0].recovery) return history.slice(1);
      if(!i)i=history.length-1;
      while(i>0 && history[i].outgoing)i--;
      if(!i){
        if(!history[0].manual && !history[0].recovery)return history.slice(1);
        throw Error('Pending history is full');
      }
      history.splice(i,1);
    }
    return history;
  }
  async function manualSave(label) {
    try { await snapshot(label, true); return true; }
    catch {
      unconfirmed.set('checkpoint', Symbol());
      DDB.ui.toast(t('Version not saved. Export a copy.', 'Versione non salvata. Esporta una copia.', '历史版本写入失败，请导出副本。'), 'err');
    }
  }
  let replacing=false;
  async function replaceVersion(pid, obj, expected, valid) {
    if (DDB.room?.active || DDB.room?.guest) throw Error(t('Leave the room before restoring.', 'Esci dalla stanza prima del ripristino.', '恢复前请先退出协作。'));
    if (!list().some(p => p.id === pid && !p.deleted) || obj?.format !== 'deepDB/2' ||
        !obj.data || Array.isArray(obj.data) || typeof obj.data !== 'object' ||
        Object.entries(obj.data).some(([k,v]) => !kinds.includes(k) || !v || typeof v !== 'object'))
      throw Error(t('Invalid version','Versione non valida','无效版本'));
    check(obj);
    flush();
    if (failed.size) throw Error(t('Draft write failed','Bozza non salvata','草稿写入失败'));
    const bytes = obj.database ? Uint8Array.from(atob(obj.database), c => c.charCodeAt(0)) : null;
    const d = disk?.db||await db();
    const prefix = pid === 'local' ? '' : ':' + pid;
    const keys = kinds.map(k => original(k) + prefix);
    const at = Date.now();
    const next = kinds.map(k => obj.data[k] ? JSON.stringify({kind:k,data:obj.data[k],savedAt:at}) : null);
    const put = (k,v) => v == null ? localStorage.removeItem(k) : localStorage.setItem(k,v);
    await new Promise((resolve,reject) => {
      const tx = d.transaction('files','readwrite'), store = tx.objectStore('files');
      const history = store.get(pid + '/history'), database = store.get(pid + '/db');
      const writes = [];
      let error;
      database.onsuccess = () => {
        try {
          const old = keys.map(k => localStorage.getItem(k));
          const data = {};
          old.forEach((v,i) => { if (v) data[kinds[i]] = JSON.parse(v).data; });
          const project = list().find(p => p.id === pid && !p.deleted);
          const before = {format:'deepDB/2', name:project.name, data, created:new Date().toISOString(),
            database:database.result ? base64(database.result) : ''};
          if(expected && (!valid() || DDB.room.active || DDB.room.guest || failed.size ||
            before.database!==expected.database || JSON.stringify(data)!==JSON.stringify(expected.data)))
            throw Object.assign(Error('Draft changed'),{status:412});
          // Never let an old editor's pagehide handler re-save its stale model.
          if(pid===id && expected && !['projects','home'].includes(document.body.dataset.route)) replacing=true;
          const rollback = {at, manual:false, recovery:true, label:t('Before restore','Prima del ripristino','恢复前'),
            author:json('nickname','Local'), obj:before};
          store.put(compactHistory(retain([rollback,...expandHistory(history.result || [])])),pid + '/history');
          if (bytes) store.put(bytes,pid + '/db'); else store.delete(pid + '/db');
          keys.forEach((k,i) => {
            if (old[i] === next[i]) return;
            put(k,next[i]);
            writes.push([k,old[i],next[i]]);
          });
          const previous = localStorage.getItem(key+'projects');
          meta({updated:at, preview:obj.data.er?.model?.entities?.slice(0,8).map(e => e.name) || []},pid);
          writes.push([key+'projects',previous,localStorage.getItem(key+'projects')]);
        } catch(e) { error=e; tx.abort(); }
      };
      tx.onabort = () => {
        replacing=false;
        try {
          for (const [k,v,written] of writes.reverse()) if (localStorage.getItem(k) === written) put(k,v);
        } finally { reject(error || tx.error); }
      };
      tx.oncomplete = ()=>durable([pid+'/db',pid+'/history'],resolve,reject);
    });
    if (pid === id) {
      clearTimeout(timer);
      changed = false;
      unconfirmed.clear();
      baseline.clear();
      if(!expected)dispatchEvent(new Event('nkdb:changed'));
    }
  }
  async function snapshot(label, manual = !!label) {
    if (label) flush();
    const pending = label ? new Map(unconfirmed) : null;
    if (label && failed.size) throw Error(t('Draft write failed', 'Salvataggio bozza fallito', '草稿写入失败'));
    if (failed.size) return;
    const minutes = json('backupMinutes',1);
    const interval = ([1,5,15].includes(minutes) ? minutes : 1)*60000;
    if (!label && Date.now() - (snapshot.last || 0) < interval) {
      clearTimeout(timer);
      timer = setTimeout(() => snapshot().catch(() => {}),interval+20 - (Date.now() - snapshot.last));
      return;
    }
    const savedData = data();
    const outgoing=(!label||manual) && window.NKStorage?.queueVersion();
    let committed = false;
    const bytes = await file(id + '/db');
    const obj = { format:'deepDB/2', name:current().name, created:new Date().toISOString(),
      data:savedData, database:bytes ? base64(bytes) : '' };
    // A single read/write transaction serializes concurrent snapshot inserts.
    const d = disk?.db||await db();
    await new Promise((resolve,reject) => {
      const tx = d.transaction('files','readwrite');
      const store = tx.objectStore('files');
      const key = id + '/history';
      const read = store.get(key);
      read.onsuccess = () => {
        const history = expandHistory(read.result || []);
        if (!label && history.length) {
          // A periodic flush, pan or zoom alone must not create another
          // cloud object. Manual labels and recovery checkpoints stay distinct.
          const prev=history[0]?.obj;
          if(prev?.data && prev.name===obj.name && (prev.database||'')===obj.database &&
             kinds.every(k=>content(prev.data[k])===content(savedData[k])))return;
          const wait = interval - (Date.now() - history[0].at);
          if (wait > 0 && wait <= interval) {
            clearTimeout(timer);
            timer = setTimeout(() => snapshot().catch(() => {}),wait+20);
            return;
          }
        }
        committed = true;
        const row={at:Date.now(),manual,label:label || 'Auto',author:json('nickname','Local'),obj};
        if(outgoing)row.outgoing=outgoing;
        history.unshift(row);
        try{
          const trimmed=retain(history);
          committed=trimmed[0]===row;
          if(committed)store.put(compactHistory(trimmed),key);
        }catch{tx.abort();}
      };
      tx.oncomplete = ()=>durable(committed?[key]:[],resolve,reject);
      tx.onabort = () => reject(tx.error);
    });
    if (!committed) return;
    snapshot.last = Date.now();
    if(window.nkStore)await window.nkStore(id,obj);
    if(outgoing)dispatchEvent(new Event('nkdb:version'));
    if (pending) for (const [k, revision] of pending) {
      if (unconfirmed.get(k) === revision) unconfirmed.delete(k);
    }
  }
  // Keep the draft last seen by this editor separate from background reads
  // made by the project list, exports and snapshots.
  const baseline = new Map(), forks = new Map();
  const readDraft = DDB.draft.load;
  function stored(k) {
    try { return localStorage.getItem(DDB.draft.key(k)); } catch { return null; }
  }
  DDB.draft.load = function(k) {
    const value = readDraft(k);
    if (!baseline.has(k)) baseline.set(k,stored(k));
    return value;
  };
  function conflict(k,value) {
    const raw = stored(k);
    if (!baseline.has(k) || baseline.get(k) === raw) return false;
    const next = JSON.stringify(value);
    if (next === JSON.stringify(JSON.parse(raw)?.data ?? null)) { baseline.set(k,raw); return false; }
    // A stale tab that only changed its zoom must not replace a newer model.
    const base = JSON.parse(baseline.get(k))?.data ?? null;
    if (next === JSON.stringify(base) || (value?.model && k !== 'translater' &&
        JSON.stringify(base?.model) === JSON.stringify(value.model))) return true;
    if (value === null) {
      DDB.ui.toast(t('Draft changed in another tab. Reload before deleting.', 'Bozza modificata in un’altra scheda. Ricarica prima di eliminare.', '其他标签页已更改草稿，请刷新后再删除。'),'warn');
      return true;
    }
    const previous = forks.get(k);
    if (previous?.content === next) return true;
    const pid = previous?.id || DDB.util.uid('project');
    const target = original(k) + ':' + pid;
    const prior = localStorage.getItem(target);
    if (previous && previous.raw !== prior) forks.delete(k);
    const copy = forks.has(k) || !previous ? pid : DDB.util.uid('project');
    const saved = JSON.stringify({kind:k,data:value,savedAt:Date.now()});
    const label = t('Recovered edits','Modifiche recuperate','恢复的编辑');
    localStorage.setItem(original(k) + ':' + copy,saved);
    meta({name:current().name+' · '+label+' ('+k+')',updated:Date.now()},copy);
    if (!forks.has(k)) DDB.ui.toast(t(
      'Another tab changed this draft. Your edits are in Projects under Recovered edits. Reload before continuing.',
      'Un’altra scheda ha modificato la bozza. Trovi le tue modifiche in Progetti, sotto Modifiche recuperate. Ricarica prima di continuare.',
      '其他标签页已修改草稿。本页编辑已在项目中另存为“恢复的编辑”，请刷新后继续。'),'warn');
    forks.set(k,{id:copy,content:next,raw:saved});
    return true;
  }
  window.addEventListener('storage', e => {
    if (e.key === key + 'prefs') prefs();
    if (e.key === key + 'tabs') header();
    if (e.key === key + 'projects') {
      header();
      const page = document.querySelector('body[data-route="projects"] .view-tool');
      if (page && !page.contains(document.activeElement)) page.dispatchEvent(new Event('ws:refresh'));
    }
  });
  // Local drafts survive closing. A named save is a separate user checkpoint.
  const unconfirmed = new Map(), failed = new Set(), initialModels = new Map();
  const flush = () => window.dispatchEvent(new Event('nkdb:flush'));
  const content = v => JSON.stringify(v?.model || v?.tables ? {model:v.model, tables:v.tables} : v);
  function record(k, value, ok, initial) {
    if (!ok) { failed.add(k); return; }
    failed.delete(k);
    const start = initialModels.get(k);
    initialModels.delete(k);
    if (initial || (start && (!value || start === content(value)))) return;
    const previous = JSON.parse(baseline.get(k) || 'null')?.data ?? null;
    if (content(previous) !== content(value)) unconfirmed.set(k, Symbol());
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  window.addEventListener('beforeunload', e => {
    flush();
    if (!unconfirmed.size && !failed.size && !DDB.room?.saveFailed) return;
    e.preventDefault();
    e.returnValue = true;
  });
  const namedSave = DDB.store.save;
  DDB.store.save = function(k, ...args) {
    flush();
    const ok = namedSave.call(this,k,...args);
    if (ok) {
      // The save dialog can rename the model after the last debounced draft.
      const draft = DDB.room?.guest ? null : readDraft(k);
      if (!DDB.room?.guest && (!draft || content(draft) !== content({model:args[1]}))) {
        if (!DDB.draft.save(k, {...draft, model:args[1]})) return false;
      }
      // A named local copy is synchronous. The checkpoint remains a separate
      // operation, and manualSave re-arms the close warning on failure.
      if (!DDB.room?.guest) unconfirmed.delete(k);
      if (DDB.room?.active) DDB.room.saveTogether(args[0]);
      else manualSave(args[0]);
    }
    return ok;
  };
  const clear = DDB.draft.clear;
  DDB.draft.clear = function(k) {
    try {
      if (conflict(k,null)) return false;
      const ok = clear(k);
      record(k, null, ok);
      if (ok) { baseline.set(k,null); dispatchEvent(new Event('nkdb:changed')); }
      return ok;
    } catch { return false; }
  };
  let timer,
    changed = false;
  const save = DDB.draft.save;
  DDB.draft.save = function (k, v, initial = false) {
    if(replacing)return false;
    let ok = false;
    try {
      if (conflict(k,v)) return false;
      ok = save(k,v);
      record(k, v, ok, initial);
      if (ok) baseline.set(k,stored(k));
    } catch { ok = false; }
    if (!ok) {
      failed.add(k);
      dispatchEvent(new Event('nkdb:write-failed'));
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
    alertStatus(t('Draft saved locally', 'Bozza salvata in locale', '草稿已保存在本机') + ' ' + new Date().toLocaleTimeString());
    dispatchEvent(new Event('nkdb:changed'));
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
  async function open(pid, route = 'er') {
    if (
      document.querySelector('[data-act=live][data-host]') &&
      !confirm(t('Leave collaboration?', 'Uscire dalla collaborazione?', '离开协作房间？'))
    )
      return;
    flush();
    if (unconfirmed.size || failed.size) {
      try {
        await snapshot(t('Before switching projects', 'Prima di cambiare progetto', '切换项目前'), false);
        if (unconfirmed.size || failed.size) return;
      } catch {
        DDB.ui.toast(t('Save failed. Export before switching.', 'Salvataggio fallito. Esporta prima di cambiare progetto.', '保存失败，请先导出再切换项目。'), 'err');
        return;
      }
    }
    sessionStorage.setItem(key + 'project', pid);
    set('current', pid);
    if(json('tabs',[]).length)set('tabs',[...new Set([...tabs().map(p=>p.id),pid])].slice(-12));
    if(disk)await disk.flush();
    const u = new URL(location.href);
    u.searchParams.set('project', pid);
    u.hash = '/tools/' + route;
    if (u.href === location.href) location.reload();
    else location.replace(u.href);
  }
  function check(o, depth = 0) {
    if (depth > 100) throw Error(t('Project nesting is too deep.','Troppi livelli nel progetto.','项目嵌套过深。'));
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (['__proto__', 'prototype', 'constructor'].includes(k)) throw Error(t('Invalid project field.','Campo del progetto non valido.','项目字段无效。'));
      if (/^(id|\w+Id)$/.test(k) && v && (!/^[\w.:-]{1,160}$/.test(v) || v in Object.prototype))
        throw Error(t('Invalid element ID.','ID elemento non valido.','元素标识无效。'));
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
      await Promise.allSettled([file(pid+'/history',null),file(pid+'/db',null)]);
      throw e;
    }
    if(disk)await disk.flush();
    if (route) await open(pid, route);
    return pid;
  }
  function alertStatus(text) {
    const link = document.querySelector('#wsGo');
    if (link) link.title = current().name + ' · ' + text + ' · Ctrl+K';
  }
  const modules = {
    projects: () => t('Projects', 'Progetti', '项目中心'),
    report: () => t('Report', 'Relazione', '作业报告'),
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
  function compareER(before, after, title) {
    const dlg = document.createElement('dialog');
    dlg.className = 'ws-dialog ws-compare';
    dlg.dataset.i18nSkip = '';
    const esc = x => DDB.util.esc(String(x ?? ''));
    const index = m => new Map([...(m?.entities || []), ...(m?.relationships || [])].map(n => [n.id,n]));
    const prev = index(before), now = index(after), union = new Map([...prev,...now]);
    const labels = [t('Added','Aggiunti','新增'),t('Removed','Rimossi','删除'),t('Changed','Modificati','修改')];
    const colors = ['#13764d','#ba3449','#6840bd','#626779'];
    const entries = [], shapes = [], lines = [];
    const points = new Map();
    const attrs = n => (n?.attributes || n?.children || []).flatMap(a => [a.name,...attrs(a)]);
    const coord = v => Number.isFinite(+v) ? +v : 0;
    let left=Infinity, top=Infinity, right=-Infinity, bottom=-Infinity;
    for (const [id,n] of union) {
      const old = prev.get(id), next = now.get(id);
      const state = !old ? 0 : !next ? 1 : JSON.stringify(old)!==JSON.stringify(next) ? 2 : 3;
      const mark = ['+','−','Δ',''][state], color = colors[state];
      const x = coord(n.x)+85, y = coord(n.y)+32;
      points.set(id,{x,y,color});
      left=Math.min(left,x); top=Math.min(top,y); right=Math.max(right,x); bottom=Math.max(bottom,y);
      if(old && next && (old.x!==next.x || old.y!==next.y)){
        const ox=coord(old.x)+85,oy=coord(old.y)+32;
        left=Math.min(left,ox);top=Math.min(top,oy);right=Math.max(right,ox);bottom=Math.max(bottom,oy);
        lines.push('<circle cx="'+ox+'" cy="'+oy+'" r="7" stroke="'+color+'" fill="none"/><line x1="'+ox+'" y1="'+oy+'" x2="'+x+'" y2="'+y+'" stroke="'+color+'" stroke-dasharray="6 4" stroke-width="2"/>');
        entries.push('<li>'+t('Moved','Spostato','移动')+' · '+esc(n.name)+' ('+(ox-85)+', '+(oy-32)+') → ('+(x-85)+', '+(y-32)+')</li>');
      }
      const label = mark+' '+String(n.name || id);
      const shape = n.participants ? '<polygon points="-98,0 0,-42 98,0 0,42"/>' : '<rect x="-89" y="-30" width="178" height="60" rx="9"/>';
      shapes.push('<g transform="translate('+x+' '+y+')" stroke="'+color+'" stroke-width="3" fill="var(--panel,#fff)"><title>'+esc(label)+'</title>'+shape+
        '<text text-anchor="middle" y="5" stroke="none" fill="currentColor" font-size="14">'+esc(label.slice(0,19))+'</text></g>');
      if (state < 3) {
        const describe = row => row ? [row.name,...attrs(row)].join(' · ') : '';
        entries.push('<li><b style="border-left:5px solid '+color+'">'+esc(mark+' '+labels[state])+'</b> '+esc([describe(old),describe(next)].filter(Boolean).join(' → '))+'</li>');
      }
    }
    for (const [id,n] of union) {
      const a=points.get(id);
      for (const p of n.participants || []) {
        const b=points.get(p.entityId);
        if (b) lines.push('<line x1="'+a.x+'" y1="'+a.y+'" x2="'+b.x+'" y2="'+b.y+'" stroke="'+a.color+'" stroke-width="2"/>');
      }
    }
    dlg.innerHTML='<header><b>'+esc(title)+'</b><button class="btn">'+t('Close','Chiudi','关闭')+'</button></header>'+
      (points.size ? '<div class="ws-graph"><svg role="img" viewBox="'+[left-118,top-65,right-left+236,bottom-top+130].join(' ')+'" style="width:'+Math.max(480,right-left+236)+'px">'+lines.join('')+shapes.join('')+'</svg></div>' : '')+
      (entries.length ? '<ul>'+entries.join('')+'</ul>' : '<p>'+t('No ER changes','Nessuna modifica ER','ER 图无变化')+'</p>');
    dlg.querySelector('button').onclick=()=>dlg.close();
    dlg.onclose=()=>dlg.remove();
    document.body.append(dlg);
    dlg.showModal();
  }
  let installer;
  addEventListener('beforeinstallprompt',e=>{installer=e;});
  addEventListener('appinstalled',()=>{installer=null;});
  async function install(){
    if(installer){const prompt=installer; installer=null; await prompt.prompt(); return;}
    const cached=!!(await navigator.serviceWorker?.getRegistration())?.active;
    alert((cached ? t('Offline worker active.','Servizio offline attivo.','离线服务已启动。') :
      t('Offline mode needs HTTPS or localhost.','Modalità offline con HTTPS o localhost.','离线功能需要 HTTPS 或 localhost。'))+
      '\n'+t('Use Install app in the browser menu. On iOS use Share → Add to Home Screen.',
        'Usa Installa app nel browser. Su iOS usa Condividi → Aggiungi alla schermata Home.',
        '在浏览器菜单中安装应用。iOS 请点分享 → 添加到主屏幕。'));
  }
  async function ask(label,value='',secret=false){
    if(!window.deepdbDesktop && !secret)return prompt(label,value);
    const dialog=document.createElement('dialog');
    dialog.className='ws-dialog';
    dialog.dataset.i18nSkip='';
    const form=document.createElement('form');
    form.method='dialog';
    const title=document.createElement('label'),field=document.createElement('input');
    title.textContent=label;
    field.autofocus=true;
    field.value=value;
    field.type=secret?'password':'text';
    field.autocomplete=secret?'new-password':'off';
    title.append(field);
    form.append(title);
    for(const [key,text] of [['ok',t('Confirm','Conferma','确认')],['cancel',t('Cancel','Annulla','取消')]]){
      const b=document.createElement('button');
      b.value=key;
      b.textContent=text;
      form.append(b);
    }
    dialog.append(form);
    document.body.append(dialog);
    return new Promise(resolve=>{
      dialog.onclose=()=>{resolve(dialog.returnValue==='ok'?field.value:null);dialog.remove();};
      dialog.showModal();
      field.select();
    });
  }
  function palette() {
    if (document.querySelector('.ws-dialog[open]')) return;
    const d = document.createElement('dialog');
    d.className = 'ws-dialog';
    d.dataset.i18nSkip = '';
    d.innerHTML = '<input autofocus><div></div>';
    const q = d.firstChild;
    q.placeholder = t('Tools, projects, entities, attributes…','Strumenti, progetti, entità, attributi…','搜索工具、项目、实体、属性…');
    q.setAttribute('aria-label',q.placeholder);
    const all = {
      er: () => 'designER',
      translater: () => 'translatER',
      noer: () => 'noER',
      ra: () => 'designQT',
      ...modules,
    };
    flush();
    const model = DDB.room.active ? DDB.room.currentER() : get('er')?.model;
    const entries = Object.entries(all).map(([k,f])=>[f(),()=>{location.hash='#/tools/'+k;}]);
    entries.push([t('Save version','Salva versione','保存版本'),async()=>{
      if(DDB.room.active)await DDB.room.saveTogether();
      else {await snapshot(new Date().toLocaleString()); DDB.ui.toast(t('Saved','Salvato','已保存'),'ok');}
    }]);
    for(const p of list()) if(!p.deleted) entries.push(['▦ '+p.name,()=>open(p.id)]);
    for(const kind of ['entity','relationship']) for(const node of model?.[kind==='entity'?'entities':'relationships'] || []){
      const add=(name,attr)=>entries.push([(kind==='entity'?'▭ ':'◇ ')+name,()=>{
        WS.focusResult={kind,id:node.id,attr};
        if(document.body.dataset.route==='er') dispatchEvent(new Event('nkdb:focus'));
        else location.hash='#/tools/er';
      }]);
      add(node.name);
      for(const a of node.attributes||[]){
        add(node.name+' / '+a.name,a.id);
        for(const c of a.children||[])add(node.name+' / '+a.name+' / '+c.name,c.id);
      }
    }
    let pos=0;
    function highlight(){
      Array.from(d.lastChild.children).forEach((a,i)=>a.classList.toggle('ws-match',i===pos));
      d.lastChild.children[pos]?.scrollIntoView({block:'nearest'});
    }
    q.oninput = () => {
      pos=0;
      d.lastChild.replaceChildren();
      for (const [label,run] of entries) {
        if (!label.toLowerCase().includes(q.value.toLowerCase().trim())) continue;
        const a=document.createElement('a');
        a.href='#'; a.textContent=label;
        a.onclick=async e=>{e.preventDefault();d.close();try{await run();}catch(e){DDB.ui.toast(e.message,'err');}};
        d.lastChild.append(a);
        if(d.lastChild.childElementCount===60)break;
      }
      highlight();
    };
    q.onkeydown = e => {
      const n=d.lastChild.childElementCount;
      if(!n)return;
      if(e.key==='Enter')d.lastChild.children[pos].click();
      if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();pos=(pos+(e.key==='ArrowDown'?1:-1)+n)%n;highlight();}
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
  function tabs(){
    const saved=json('tabs',[]);
    return list().filter(p=>!p.deleted && (p.id===id || saved.includes(p.id)));
  }
  function header() {
    const link = document.querySelector('#wsGo');
    if (link) {
      link.textContent = '▦ ' + modules.projects();
      link.title = current().name + ' · Ctrl+K';
      let picker=document.getElementById('ws-tab-switch');
      if(!picker){
        picker=document.createElement('select');
        picker.id='ws-tab-switch';
        picker.dataset.i18nSkip='';
        picker.onchange=()=>{const dest=picker.value;picker.value=id;open(dest);};
        link.after(picker);
      }
      picker.setAttribute('aria-label',t('Project tabs','Schede progetto','项目标签'));
      const items=tabs();
      picker.hidden=items.length<2;
      picker.replaceChildren(...items.map(p=>new Option(p.name,p.id,false,p.id===id)));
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
    beginModel(k, model) { initialModels.set(k, content({model})); },
    t,
    id,
    list, tabs, purge,
    kinds:Object.freeze([...kinds]),
    readProject,
    meta,
    current,
    create,
    open,
    file,
    pack, base64, cleanLocal,
    nextVersion:uid=>historyTx(id,rows=>({result:rows.slice().reverse().find(v=>v.outgoing?.uid===uid)})),
    releaseVersions:uid=>historyTx(id,rows=>{
      let write=false;
      for(const row of rows)if(uid && row.outgoing?.uid===uid){delete row.outgoing;write=true;}
      return {write};
    }),
    ackVersion:versionId=>historyTx(id,rows=>{
      const row=rows.find(v=>v.outgoing?.id===versionId);
      if(row)delete row.outgoing;
      return {write:!!row};
    }),
    get writeFailed() { return failed.size > 0; },
    async syncSnapshot() {
      flush();
      const ensure = () => {
        if (failed.size || DDB.room?.saveFailed) throw Object.assign(Error('Draft write failed'),{draftFailed:true});
      };
      ensure();
      const snapshot = await pack({includeHistory:false});
      ensure();
      return snapshot;
    },
    data,
    get,
    save: (k, v) => DDB.draft.save(k, v),
    snapshot, manualSave, replaceVersion,
    async saveForUpdate() {
      flush();
      const room = DDB.room;
      if (room.active) await room.checkpoint();
      // Guests must never replace their personal workspace with shared data.
      if (!room.guest) {
        await snapshot(t('Before site update', 'Prima dell’aggiornamento', '网站更新前'), false);
        if (unconfirmed.size || failed.size) throw Error('New edits while saving');
      } else if (!room.active) throw Error('Still joining');
    },
    json,
    set,
    modules,
    extras,
    load,
    prefs,
    palette, compareER, install, header, ask,
    check,
  };
  if(window.deepdbDesktop?.platform==='darwin') addEventListener('nkdb:menu',async e=>{
    try {
      if(e.detail==='projects') location.hash='#/tools/projects';
      if(e.detail==='save'){
        if(DDB.room.active)await DDB.room.saveTogether();
        else {await snapshot(new Date().toLocaleString()); DDB.ui.toast(t('Saved','Salvato','已保存'),'ok');}
      }
      if(e.detail==='export'){
        flush();
        DDB.io.download(current().name+'.nkdb',JSON.stringify(await pack()),'application/json');
      }
    } catch(err){ DDB.ui.toast(err.message,'err'); }
  });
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
        if (Object.hasOwn(modules,k) && v && e.key.toLowerCase() === v) {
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
