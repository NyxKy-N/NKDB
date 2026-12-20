import { OFFER, ACCEPT, STATE_V2, REPAIR, partitions } from './partitions.ts';
import {Lifecycle} from './lifecycle.ts';
import {sameSnapshot} from './snapshot.ts';
import { checkpoint, frames, assembly, network, relayAddress } from './transport.js';
import * as Y from 'yjs';
import mqtt from 'mqtt';

// Retain the indices visible in a parked editor while remote transactions arrive.
// Positions are UTF-16 offsets. Never delete characters inserted by a remote user.
const shadows = new WeakMap();
function watchText(text) {
  if (shadows.has(text)) return;
  shadows.set(text, null);
  text.observe(trackText);
}
function trackText(event, tx) {
  if (tx.local) return;
  const text=event.target;
  const prev = shadows.get(text);
  const delta = event.delta;
  const before = text.length + delta.reduce((n, d) => n + (d.delete || 0) - (d.insert?.length || 0), 0);
  const indices = prev || Array.from({ length: before }, (_, i) => i);
  let at = 0;
  for (const d of delta) {
    at += d.retain || 0;
    if (d.insert) {
      for (let i = 0; i < indices.length; i++) if (indices[i] >= at) indices[i] += d.insert.length;
      at += d.insert.length;
    } else if (d.delete) {
      for (let i = 0; i < indices.length; i++)
        if (indices[i] >= at) indices[i] = indices[i] < at + d.delete ? -1 : indices[i] - d.delete;
    }
  }
  shadows.set(text, indices);

}
function editText(text, old, next) {
  let a = 0,
    b = 0;
  while (a < old.length && old[a] === next[a]) a++;
  while (b < Math.min(old.length, next.length) - a && old[old.length - b - 1] === next[next.length - b - 1])
    b++;
  if (a && /[\uD800-\uDBFF]/.test(old[a - 1])) a--;
  if (b && /[\uDC00-\uDFFF]/.test(old[old.length - b])) b--;
  const indices = shadows.get(text);
  const added = next.slice(a, next.length - b);
  if (!indices) {
    if (old.length - a - b > 0) text.delete(a, old.length - a - b);
    if (added) text.insert(a, added);
    return;
  }
  const removed = indices.splice(a, old.length - a - b);
  let count = 0;
  for (let i = removed.length - 1; i >= 0; i--) {
    if (removed[i] < 0) continue;
    const end = removed[i] + 1;
    while (i > 0 && removed[i - 1] === removed[i] - 1 && removed[i - 1] >= 0) i--;
    const length = end - removed[i];
    text.delete(removed[i], length);
    count += length;
  }
  for (let i = a; i < indices.length; i++) if (indices[i] >= 0) indices[i] -= count;
  const pos = indices.slice(a).find((x) => x >= 0) ?? text.length;
  if (added) text.insert(pos, added);
  shadows.set(text, [
    ...indices.slice(0, a),
    ...Array.from({ length: added.length }, (_, i) => pos + i),
    ...indices.slice(a).map((x) => (x < 0 ? x : x + added.length)),
  ]);
}
const textFields = new Set(['name', 'role', 'cols', 'pred', 'map', 'cond', 'groupBy', 'aggs', 'description']);
// Lists are maps keyed by persistent ER ids. Only touch fields changed locally
// since the last render, even when remote edits arrived during a drag or IME.
function patch(map, before, after, restoringOrder=false) {
  for (const field of Object.keys(before)) if (!Object.hasOwn(after, field)) map.delete(field);
  for (const [field, value] of Object.entries(after)) {
    const old = before[field];
    if (!restoringOrder && Array.isArray(value) && value === old) continue;
    if (field === '_uniqueGroups' && Array.isArray(value)) {
      let groups = map.get(field);
      if (!groups) map.set(field, (groups = new Y.Map()));
      const prev = new Set((old || []).map((g) => JSON.stringify(g)));
      for (const group of value) {
        const id = JSON.stringify(group);
        if (!prev.delete(id)) groups.set(id, true);
      }
      for (const id of prev) groups.delete(id);
      continue;
    }
    if (field === '_fk' && value && typeof value === 'object') {
      let fk = map.get(field);
      if (!(fk instanceof Y.Map)) map.set(field, (fk = new Y.Map()));
      patch(fk, old || {}, value, restoringOrder);
      continue;
    }
    if (!Array.isArray(value)) {
      if (value === old) continue;
      if (textFields.has(field) && typeof value === 'string') {
        let text = map.get(field);
        if (!(text instanceof Y.Text)) {
          text = new Y.Text(value);
          map.set(field, text);
          watchText(text);
        } else editText(text, old || '', value);
      } else map.set(field, value);
      continue;
    }
    let list = map.get(field);
    // Normalization can materialize optional empty lists absent in older rooms.
    // Preserve remote deletions of populated lists, but allow a first insertion.
    if (!list && old && (old.length || !value.length)) continue;
    if (!list) map.set(field, (list = new Y.Map()));
    const key = (item) => (typeof item === 'string' ? item : item.id);
    const prev = new Map((old || []).map((x) => [key(x), x]));
    value.forEach((item, index) => {
      const id = key(item);
      let row = list.get(id);
      if (!row && !prev.has(id)) {
        list.set(id, (row = new Y.Map()));
        row.set('_order', index);
      }
      // A restore is an explicit ordered snapshot. Do not renumber ordinary
      // edits: simultaneous inserts on other peers must remain independent.
      if (row && restoringOrder && row.get('_order')!==index) row.set('_order',index);
      if (row && field !== 'childIds' && (restoringOrder || !sameSnapshot(prev.get(id),item)))
        patch(row, prev.get(id) || {}, item, restoringOrder);
      prev.delete(id);
    });
    for (const id of prev.keys()) list.delete(id);
  }
}

// The editor may normalize or mutate an entire received model. Keep the
// validated Yjs row private and detach only plain data before every handoff.
// Invalidate all ancestors, including nested text, undo and remote deletes.
function partitionReader(doc,metrics,normalizesInput=false) {
  const rows = new WeakMap();
  doc.on('afterTransaction', tx => {
    for (const type of tx.changedParentTypes.keys()) rows.delete(type);
  });
  // A normalizing editor reads nested values and constructs its own tree.
  // Never expose mutable cache data, even when malformed input places an
  // unexpected nested value in a scalar field.
  function freeze(value) {
    if (!value || typeof value!=='object') return;
    if (Array.isArray(value)) {
      for (const child of value) freeze(child);
    } else {
      for (const key in value) freeze(value[key]);
    }
    Object.freeze(value);
  }
  function detach(value) {
    if (!value || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(detach);
    const copy = Object.create(null);
    for (const field in value) copy[field] = detach(value[field]);
    return copy;
  }
  return (row) => {
    let value = rows.get(row);
    if (!value) {
      value = read(row, 1, true);
      if (normalizesInput) freeze(value);
      rows.set(row, value);
      metrics.partitionReads++;
    } else metrics.partitionHits++;
    // Dangling reference cleanup below replaces the affected row on
    // the fresh outer list, never a property of the frozen cache.
    return normalizesInput ? value : detach(value);
  };
}
const listFields = new Set([
  'attributes','participants','entities','relationships','isas','collections',
  'tables','fields','nodes','childIds','children','attrs','fks','annotations','locked','_uniqueGroups'
]);
const typeFields = new Set(['type','max','min','totality','exclusivity']);
function read(map, depth = 0, reset = true, readRow) {
  if (depth > 40) throw Error('Invalid nesting');
  const result = Object.create(null);
  for (const [field, value] of map) {
    if (field === '_order') continue;
    if (field in Object.prototype || field === 'prototype') throw Error('Invalid field');
    if (value instanceof Y.Text) {
      if (!textFields.has(field) || value.length > 65536) throw Error('Invalid text');
      watchText(value);
      if (reset) shadows.set(value, null);
      result[field] = value.toString();
    } else if (value instanceof Y.Map) {
      if (field === '_uniqueGroups') {
        result[field] = [...value.keys()].sort().map((key) => {
          const group = JSON.parse(key);
          if (!Array.isArray(group) || !group.every((x) => typeof x === 'string'))
            throw Error('Invalid constraint');
          return group;
        });
        continue;
      }
      if (field === '_fk') {
        result[field] = read(value, depth + 1, reset);
        continue;
      }
      if (!value.size) { result[field]=[]; continue; }
      if (value.size > 50000) throw Error('List too long');
      // Retain deterministic tie-breaking for concurrent inserts, but avoid
      // repeated Y.Map lookups and sorting already-ordered large collections.
      const entries = [];
      let sorted = true, last;
      for (const [id,row] of value) {
        const order = row.get('_order') ?? 0;
        if (!Number.isFinite(order)) throw Error('Invalid row order');
        if (last && (order < last[2] || (order === last[2] && id < last[0]))) sorted = false;
        entries.push(last = [id,row,order]);
      }
      if (!sorted) entries.sort((a,b)=>a[2]-b[2] || (a[0]<b[0]?-1:1));
      result[field] = entries.map(([id, row]) => {
        if (!/^[\w.:-]{1,160}$/.test(id) || id in Object.prototype) throw Error('Invalid id');
        if (field === 'childIds') return id;
        if (row.get('id') !== id) throw Error('Row reference mismatch');
        return readRow ? readRow(row) : read(row, depth + 1, reset);
      });
    } else {
      if (listFields.has(field)) throw Error('Invalid list');
      if (typeof value === 'number' && !Number.isFinite(value)) throw Error('Invalid number');
      if (typeof value === 'string' && value.length > 65536) throw Error('Too long');
      if (value !== null && !['string', 'number', 'boolean'].includes(typeof value))
        throw Error('Invalid field');
      if (
        (field==='id'||field.endsWith('Id')) &&
        value &&
        (!/^[\w.:-]{1,160}$/.test(value) || value in Object.prototype)
      )
        throw Error('Invalid reference');
      if (typeFields.has(field) && /[<>"'&]/.test(value))
        throw Error('Invalid type');
      result[field] = value;
    }
  }
  return result;
}

// Update the private baseline once, including sparse user edits. Share
// unchanged rows only with the previous private baseline (never the view).
function snapshotEditor(view,previous) {
  const snapshot={annotations:[],locked:[],...view};
  let changed=Object.keys(snapshot).length!==Object.keys(previous).length;
  for (const key of Object.keys(snapshot)) {
    const current=snapshot[key], prior=previous[key];
    if (Array.isArray(current) && Array.isArray(prior)) {
      let next;
      for (let i=0;i<current.length;i++) {
        if (sameSnapshot(current[i],prior[i])) continue;
        next ??= prior.slice(0,current.length);
        next[i]=JSON.parse(JSON.stringify(current[i]));
      }
      snapshot[key]=next || (prior.length===current.length ? prior : prior.slice(0,current.length));
    } else if (current && typeof current==='object') snapshot[key]=JSON.parse(JSON.stringify(current));
    if (snapshot[key]!==prior || !Object.hasOwn(previous,key)) changed=true;
  }
  return changed ? snapshot : previous;
}

window.deepMQTT = mqtt;
const random = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('');
const enc = new TextEncoder();

const HELLO = 1,
  SYNC = 2,
  EDIT = 3,
  LEAVE = 4,
  PRESENT = 5;
const pack = (kind, bytes = []) => {
  const out = new Uint8Array(bytes.length + 1);
  out[0] = kind;
  out.set(bytes, 1);
  return out;
};

window.startCollab = async function (ui, invite) {
  const life=new Lifecycle();
  const host = !invite;
  if (invite && !/^[a-f0-9]{32}\.[a-f0-9]{32}$/.test(invite)) throw Error('Invalid invitation');
  const [room, secret] = invite ? invite.split('.') : [random(), random()];
  const me = random();
  const started=performance.now();
  const metrics={firstPeerMs:null,initialSyncMs:null,sentBytes:0,receivedBytes:0,remoteEdits:0,editorPaints:0,completeBursts:0,joinRetries:0,seedReuses:0,compactSeeds:0,partitionSeeds:0,partitionRepairs:0,partitionReads:0,partitionHits:0};
  // TURN discovery is optional. Do not hold the encrypted relay behind a
  // credential endpoint that may be slow or unreachable on this network.
  const rtcConfig=window.Peer && window.RTCPeerConnection ? network() : null;
  let net;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
  const incoming = assembly();
  const partition = partitions(send, incoming.missing);
  let cached, cacheTimer, recoveryTimer;
  function mergeCache() {
    if (!cached || stopped) return;
    const bytes = cached;
    cached = null;
    Y.applyUpdate(doc, bytes, 'disk');
  }
  const doc = new Y.Doc();
  const model = doc.getMap('er');
  const readRow = partitionReader(doc, metrics, ui.normalizesInput===true);
  // The host allocates shared list identities before concurrent first inserts.
  const readEditor = () => ({ annotations: [], locked: [], ...ui.get() });
  let base = host ? readEditor() : {};
  // Initialize the host in one CRDT transaction. Per-field transactions were
  // quadratic in accumulated bookkeeping on very large normalized models.
  if (host) doc.transact(() => patch(model, {}, base), 'seed');
  // Independent shared records prevent a table edit from replacing a collection or query.
  const channels = new Map();
  const histories = new Map();
  function flatten(k, value) {
    if (!value) return {};
    if (k === 'noer')
      return {
        ...value,
        collections: value.collections.map((c) => ({
          ...c,
          fields: (c.fields || []).map((f) => ({ ...f, children: f.children || [] })),
        })),
      };
    if (k !== 'ra') return value;
    const nodes = [];
    function visit(n) {
      if (!n) return '';
      const { children = [], x, y, bx, by, w, h, ...row } = n;
      nodes.push(row);
      row.left = visit(children[0]);
      row.right = visit(children[1]);
      return row.id;
    }
    return { ...value, root: visit(value.root), nodes };
  }
  function toolValue(k, reset = false) {
    const value = read(channels.get(k), 0, reset);
    if (
      k === 'translater' &&
      (!Array.isArray(value.tables) || value.tables.some((t) => !Array.isArray(t.attrs)))
    )
      throw Error('Invalid table');
    if (k === 'translater') {
      const priority = (a) => (a.pk ? 0 : a.fk ? 1 : 2);
      for (const row of value.tables)
        row.attrs.sort((a, b) => priority(a) - priority(b) || (a._ord ?? 0) - (b._ord ?? 0));
    }
    if (k === 'ra') {
      const nodes = new Map((value.nodes || []).map((row) => [row.id, row]));
      function expand(id, depth = 0) {
        if (!nodes.has(id) || depth > 48) return null;
        const { left, right, ...row } = nodes.get(id);
        nodes.delete(id);
        if (typeof row.kind !== 'string' || row.kind in Object.prototype) throw Error('Invalid operation');
        row.children = [left, right].filter(Boolean).map(
          (child) =>
            expand(child, depth + 1) || {
              id: 'slot-' + row.id + '-' + (child === left ? 0 : 1),
              kind: 'slot',
              children: [],
            },
        );
        return row;
      }
      value.root = expand(value.root) || { id: 'slot0', kind: 'slot', children: [] };
      delete value.nodes;
    }
    if (k === 'noer') {
      if (!Array.isArray(value.collections) || value.collections.some((c) => !Array.isArray(c.fields)))
        throw Error('Invalid collection');
      const ids = new Set(value.collections.map((c) => c.id));
      function clean(f) {
        if (f.ref && !ids.has(f.ref)) f.ref = '';
        f.children?.forEach(clean);
      }
      value.collections.forEach((c) => c.fields?.forEach(clean));
    }
    return value;
  }
  function writeTool(k, prev, next) {
    const map = channels.get(k);
    doc.transact(() => patch(map, flatten(k, prev), flatten(k, next)), 'tool');
    return toolValue(k);
  }
  // Never run editor lifecycle callbacks while Yjs is still dispatching
  // observers. A restore may change every tool in the same transaction.
  const changedTools = new Set();
  const retriesByTool = new Map();
  let delivering = false;
  function deliverTool(k) {
    if (stopped || !ready) return;
    const previous = retriesByTool.get(k);
    clearTimeout(previous?.timer);
    try {
      ui.receive(k, toolValue(k));
      retriesByTool.delete(k);
    } catch {
      const attempt = (previous?.attempt || 0) + 1;
      if (attempt === 1) ui.networkError?.();
      // Re-read the latest committed version, never replay a stale snapshot.
      const timer = setTimeout(() => deliverTool(k), Math.min(3000, 25 * 2 ** Math.min(attempt, 7)));
      retriesByTool.set(k, { attempt, timer });
    }
  }
  function deliverTools() {
    delivering = false;
    if (stopped) return;
    const keys = [...changedTools];
    changedTools.clear();
    for (const k of keys) deliverTool(k);
  }
  function scheduleTool(k) {
    changedTools.add(k);
    if (!delivering) {
      delivering = true;
      queueMicrotask(deliverTools);
    }
  }
  for (const k of ['translater', 'noer', 'ra']) {
    const map = doc.getMap('workspace-' + k);
    channels.set(k, map);
    if (host)
      writeTool(
        k,
        null,
        ui.initial(k) ||
          (k === 'ra'
            ? { version: 1, name: 'Untitled expression', root: { id: 'slot0', kind: 'slot', children: [] } }
            : k === 'noer'
              ? { version: 1, name: 'Untitled', collections: [] }
              : { tables: [] }),
      );
    histories.set(k, new Y.UndoManager(map, { trackedOrigins: new Set(['tool']) }));
    map.observeDeep((_, tx) => {
      if (tx.origin === 'tool' || !ready || stopped) return;
      scheduleTool(k);
    });
  }
  let erChanged = false;
  model.observeDeep(() => {
    erChanged = true;
  });
  const undo = new Y.UndoManager(model, { trackedOrigins: new Set(['local']) });
  const peers = new Map(),
    direct = new Map();
  let stopped = false,
    rendering = false,
    ready = host,
    pending,
    peer,
    relay,
    directory,
    lookup;
  const members = new Map(),
    dialing = new Map(),
    departed = new Set();
  const valid = (id) => /^[a-f0-9]{32}$/.test(id) && id !== me;
  // Logical arrival order avoids relying on the clocks of different devices.
  // Concurrent arrivals break ties by id. Rejoining always gets a new id.
  let rank = host ? 1 : 0,
    highestRank = rank,
    seq = 0,
    leader = null;
  const decoder = new TextDecoder();
  const topic = 'deepdb/v6/' + room + '/';
  const address = topic + me;
  const link = new URL('./', location.protocol === 'file:' ? 'https://deepdbweb.vercel.app/' : location.href);
  link.hash = '/tools/er?join=' + room + '.' + secret;

  const nick = () => String(window.WS.json('nickname', '') || me.slice(0, 5)).slice(0, 28);
  const names = new Map(),
    latency = new Map();
  const viewerKeys = new Map();
  let snapshotTimer,
    vaultTimer,
    vaultDirty = false,
    saving = false;
  async function shareView(all = false) {
    if (!relay?.connected) throw Error('Relay offline');
    const code = random();
    const key = await crypto.subtle.importKey('raw', enc.encode(code), 'AES-GCM', false, ['encrypt']);
    viewerKeys.set(code, { key, all });
    const url = new URL('assets/watch.html', link);
    url.hash = code;
    return url.href;
  }
  async function publishView() {
    if (!viewerKeys.size || stopped || !relay?.connected) return;
    const svg = ui.preview();
    let preview;
    for (const [code, { key, all }] of viewerKeys) {
      const body = enc.encode(
        all
          ? (preview ??= JSON.stringify({
              svg,
              translater: toolValue('translater'),
              noer: toolValue('noer'),
              ra: toolValue('ra'),
            }))
          : svg,
      );
      if (body.length > 8000000) {
        ui.networkError?.();
        return;
      }
      const topic = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(code)))).join(
        '-',
      );
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, body);
      const packet = new Uint8Array(12 + data.byteLength);
      packet.set(iv);
      packet.set(new Uint8Array(data), 12);
      if (!stopped && viewerKeys.has(code)) relay.publish('deepdb/watch/' + topic, packet);
    }
  }
  // Optional private-server backup. Only the room capability can decrypt it.
  const vaultToken = sessionStorage.getItem('ddb:vault');
  const vaultPath = '/api/projects/room_v6_' + room;
  let vaultVersion = host ? '*' : null;
  async function persist() {
    if (!vaultToken || pending || !ready || !vaultDirty || saving || leader !== me || stopped) return;
    saving = true;
    vaultDirty = false;
    try {
      if (!vaultVersion) {
        await recover();
        if (!vaultVersion || pending || stopped) {
          vaultDirty = true;
          return;
        }
      }
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const cipher = new Uint8Array(
        await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, Y.encodeStateAsUpdate(doc)),
      );
      let bin = '';
      for (let i = 0; i < cipher.length; i += 16000)
        bin += String.fromCharCode(...cipher.slice(i, i + 16000));
      const res = await fetch(vaultPath, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + vaultToken,
          'Content-Type': 'application/json',
          [vaultVersion === '*' ? 'If-None-Match' : 'If-Match']: vaultVersion,
        },
        redirect: 'error',
        body: JSON.stringify({ iv: Array.from(iv), data: btoa(bin) }),
      });
      if (res.status === 412) vaultVersion = null;
      if (!res.ok) throw Error('HTTP ' + res.status);
      vaultVersion = res.headers.get('etag');
      ui.vault(true);
    } catch {
      vaultDirty = true;
      ui.vault(false);
    } finally {
      saving = false;
    }
  }
  async function recover() {
    if (!vaultToken || stopped) return;
    try {
      const res = await fetch(vaultPath, {
        headers: { Authorization: 'Bearer ' + vaultToken },
        redirect: 'error',
      });
      if (res.status === 404) {
        vaultVersion = '*';
        return;
      }
      if (!res.ok) {
        ui.vault(false);
        return;
      }
      const data = await res.json();
      const bytes = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: new Uint8Array(data.iv) },
        key,
        Uint8Array.from(atob(data.data), (c) => c.charCodeAt(0)),
      );
      if (!stopped) {
        Y.applyUpdate(doc, new Uint8Array(bytes), 'vault');
        vaultVersion = res.headers.get('etag') || '*';
      }
    } catch {
      ui.vault(false);
    }
  }
  // A room revision contains only the four models. Never embed the log in itself.
  const log = doc.getMap('versions-v1');
  const events = [], admins = new Set();
  function currentModels(reset=false) {
    return Object.fromEntries([['er',read(model,0,reset)],...[...channels].map(([k,map])=>[k,read(map,0,reset)])]);
  }
  function versions(){
    return [...log.entries()].filter(([id,v])=>valid(id) && Number.isSafeInteger(v?.at) &&
      typeof v.raw==='string' && typeof v.author==='string' && typeof v.label==='string')
      .map(([id,{at,author,label}])=>({id,at,author,label})).sort((a,b)=>b.at-a.at || a.id.localeCompare(b.id));
  }
  function capture(label='') {
    const raw=JSON.stringify(currentModels()), size=enc.encode(raw).length;
    if(size>2400000 || Y.encodeStateAsUpdate(doc).length+size>7500000) return false;
    doc.transact(()=>{
      let used=size;
      const history=versions();
      const at=Math.max(Date.now(),(history[0]?.at||0)+1);
      history.forEach(({id},i)=>{
        used+=enc.encode(log.get(id).raw).length;
        if(i>=9 || used>3000000) log.delete(id);
      });
      log.set(random(),{raw,at,author:nick(),label:String(label || '').slice(0,80)});
    },'version');
    return true;
  }
  function versionData(id){
    const raw=log.get(id)?.raw;
    if(typeof raw!=='string' || raw.length>2400000) throw Error('Invalid version');
    const data=JSON.parse(raw);
    window.WS.check(data);
    if(!Array.isArray(data.er?.entities) || !Array.isArray(data.er.relationships) ||
       !Array.isArray(data.translater?.tables) || !Array.isArray(data.noer?.collections) ||
       !Array.isArray(data.ra?.nodes)) throw Error('Invalid version');
    return data;
  }
  function restoreVersion(id) {
    return life.run(id, async()=>{
      if(outgoingSave)await outgoingSave.promise;
      life.assertActive();
      return applyVersion(id);
    });
  }
  async function applyVersion(id) {
    if(leader!==me || stopped || !ready || ui.busy() || renderFailures || retriesByTool.size) throw Error('Host unavailable');
    const target=versionData(id);
    const scratch=new Y.Doc();
    try {
      for(const k of ['er',...channels.keys()]) {
        const test=scratch.getMap(k);
        patch(test,{},target[k]);
        if(!sameSnapshot(read(test),target[k]))throw Error('Invalid snapshot roundtrip');
      }
    } finally { scratch.destroy(); }
    update();
    if(!capture('↶')) throw Error('Room history full');
    const guarded=mutation;
    if(!await save() || leader!==me || stopped || ui.busy() || renderFailures || retriesByTool.size)throw Error('Recovery point unavailable');
    update();
    if(mutation!==guarded || doc.store.pendingStructs || doc.store.pendingDs)throw Error('Concurrent edits');
    life.assertActive();
    const before=currentModels(true);
    doc.transact(()=>{
      for(const [k,map] of [['er',model],...channels]) patch(map,before[k],target[k],true);
    },'restore');
    if(!sameSnapshot(currentModels(),target))throw Error('Restore verification failed');
    deliverTools();
    render();
    flush();
    // The transaction has committed. Persist it independently of transient view errors.
    return save();
  }
  for(const [tool,map] of [['designER',model],...channels]) {
    map.observeDeep((changes,tx)=>{
      if(!ready || stopped || tx.origin==='disk' || tx.origin==='vault') return;
      const origin=tx.origin, author=valid(origin) ? names.get(origin) || origin.slice(0,5) : nick();
      const change=changes.find(e=>e.path.length>1) || changes[0];
      const fields=[...change.keysChanged || []];
      const path=change.path;
      const node=map.get(path[0])?.get?.(path[1] || fields[0]);
      const what=[({translater:'translatER',noer:'noER',ra:'designQT'})[tool]||tool, String(node?.get?.('name') || path[1] || ''), (path.length%2 ? path.at(-1) : fields[0] || path.at(-1))].filter(Boolean).join(' · ').slice(0,120);
      const at=Date.now();
      if(events[0]?.author===author && events[0].what===what && at-events[0].at<1200) events[0].at=at;
      else events.unshift({at,author,what});
      events.length=Math.min(100,events.length);
    });
  }
  function grant(id,enabled){
    if(leader!==me || !members.has(id))return;
    if(enabled) admins.add(id); else admins.delete(id);
    broadcast(pack(17,enc.encode(JSON.stringify([...admins]))));
  }
  // A preferred host is ephemeral. After they leave, normal succession resumes.
  let nominee = null;
  function transfer(id) {
    if (leader !== me || !members.has(id)) return;
    broadcast(pack(9, enc.encode(id)));
    nominee = id;
    status();
  }
  function remove(id) {
    if(leader!==me && admins.has(me) && id!==leader && !admins.has(id)){
      send(leader,pack(18,enc.encode(id)));
      return;
    }
    if (leader !== me || !members.has(id)) return;
    broadcast(pack(10, enc.encode(id)));
    departed.add(id);
    setTimeout(() => forget(id), 250);
  }
  // Include deletions: equal state vectors alone cannot confirm a delete.
  // Local transaction counter for restore barriers. A 32-bit wire stamp
  // is a reconciliation hint and cannot prove that nothing changed.
  let mutation=0;
  let stamp, announceTimer, cachedVector, rosterTimer, repairTimer;
  let lastMutation = -Infinity;
  const deferredChecks = new Set();
  function checkRevision(id) {
    const member = members.get(id);
    if (!member || member.stamp === revision()) return;
    // The advertised revision trails edits by 300 ms. A heartbeat in
    // this window used to turn every edit burst into N*(N-1) HELLOs.
    if (performance.now() - lastMutation >= 450) return hello(id);
    deferredChecks.add(id);
    repairTimer ??= setTimeout(() => {
      repairTimer = undefined;
      if (stopped) return;
      for (const peer of deferredChecks) {
        const current = members.get(peer);
        if (current && current.stamp !== revision()) hello(peer);
      }
      deferredChecks.clear();
    }, 450);
  }
  // The advertised revision follows the edit stream. If a receiver missed
  // a QoS 0 edit it should request a delta before the 2.5 s heartbeat.
  // Choose only one source, after the other announcements have had time
  // to arrive. Agreement never replaces the periodic vector exchange.
  let auditTimer;
  function auditRevision(){
    if(auditTimer || stopped || !ready)return;
    auditTimer=setTimeout(()=>{
      auditTimer=undefined;
      if(stopped || !ready)return;
      const own=revision(), groups=new Map();
      let agreement=1;
      for(const [id,m] of members){
        if(!Number.isSafeInteger(m.stamp))continue;
        if(m.stamp===own){agreement++;continue}
        const group=groups.get(m.stamp);
        if(group)group.count++;
        else groups.set(m.stamp,{count:1,id});
      }
      let source;
      for(const other of groups.values())
        if(other.count>=agreement&&(!source||source.count<other.count))source=other;
      if(source)hello(source.id);
    },160);
  }
  // A burst of joining peers shares the same immutable vector until the next edit.
  const stateVector = () => cachedVector ??= Y.encodeStateVector(doc);
  function revision() {
    if (stamp !== undefined) return stamp;
    const vectors = [...Y.decodeStateVector(stateVector())].sort(([a], [b]) => a - b);
    const deleted = [...Y.createDeleteSetFromStructStore(doc.store).clients].sort(([a], [b]) => a - b);
    let hash = 2166136261;
    for (const c of JSON.stringify([vectors, deleted])) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
    return (stamp = hash >>> 0);
  }
  function status() {
    if (stopped) return;
    let oldest = rank,
      chosen = ready ? me : null;
    for (const [id, member] of members) {
      if (member.rank < oldest || (member.rank === oldest && id < chosen)) {
        oldest = member.rank;
        chosen = id;
      }
    }
    const priorLeader=leader;
    leader = nominee && (nominee === me || members.has(nominee)) ? nominee : chosen;
    if(priorLeader!==leader) admins.clear();
    const syncing=!!pending || !!batchTimer || [...members.values()].some((m) => m.stamp !== revision());
    life.network(navigator.onLine,!!(direct.size||relay?.connected),ready,syncing);
    ui.status(
      ready,
      members.size,
      direct.size,
      !!relay?.connected,
      leader === me,
      turns.size,
      syncing,
    );
  }
  let typing = false, renderFailures = 0;
  function update(isTyping = false) {
    if (!ready || rendering || stopped || renderFailures) return false;
    // During camera motion and remote renders compare the borrowed view first.
    // Only the detached snapshot below may become the next CRDT baseline.
    let next;
    if (ui.normalizesInput===true && ui.peek && needsPartitions()) {
      next=snapshotEditor(ui.peek(),base);
      if (next===base) return false;
    } else {
      if(ui.peek && sameSnapshot(base,{annotations:[],locked:[],...ui.peek()}))return false;
      next=readEditor();
      if (!ui.peek && sameSnapshot(base,next)) return false;
    }
    if (!isTyping || !typing) undo.stopCapturing();
    typing = isTyping;
    doc.transact(() => patch(model, base, next), 'local');
    // A structural command can synchronously normalize references in a
    // second transaction. Merge both before encryption and before the
    // browser paints. Keep the 4 ms batch for typing and gestures.
    if (!isTyping && batch.length && (base.entities?.length !== next.entities?.length ||
        base.relationships?.length !== next.relationships?.length ||
        base.isas?.length !== next.isas?.length)) {
      queueMicrotask(()=>{if(!stopped&&batch.length)flush()});
    }
    const removed = base.entities?.length > next.entities?.length;
    base = next;
    if (removed && !pending) pending = setTimeout(render, 16);
    return true;
  }
  // Bound paint coalescing from the first update; finish early when all
  // known writers contributed. Do not accelerate retries or initial sync.
  const writers=new Set();
  let coalescing=false;
  function queuePaint(origin) {
    if (!pending) {
      coalescing=ready && members.size>=5 && valid(origin);
      // The initial document is already complete after assembly. There
      // is no local gesture to coalesce until the editor is unlocked.
      pending=setTimeout(render,!ready ? 0 : document.hidden || members.size>=5 ? 16 : 8);
    }
    if (!coalescing || !members.has(origin)) return;
    writers.add(origin);
    if(writers.size<members.size)return;
    for(const id of members.keys())if(!writers.has(id))return;
    coalescing=false;
    metrics.completeBursts++;
    clearTimeout(pending);
    pending=setTimeout(render,0);
  }
  function render() {
    writers.clear();
    coalescing=false;
    clearTimeout(pending);
    pending = null;
    if (stopped) return;
    if (ui.busy()) {
      pending = setTimeout(render, 32);
      return;
    }
    update();
    rendering = true;
    let validated = false;
    try {
      const first = !ready;
      const value = read(model, 0, true, needsPartitions() ? readRow : undefined);
      if (!Array.isArray(value.entities) || !Array.isArray(value.relationships)) throw Error('Invalid model');
      const ids = new Map(value.entities.map((e) => [e.id, e]));
      const validParticipant=p=>!p.entityId || ids.has(p.entityId);
      for (const [index,r] of value.relationships.entries())
        if (r.participants && !r.participants.every(validParticipant))
          value.relationships[index]={...r,participants:r.participants.filter(validParticipant)};
      const targets=new Map();
      function hasAttribute(id,attr){
        // Composite keys can point to any nested leaf in an older model.
        // Index only referenced entities and never change their field lists.
        let fields=targets.get(id);
        if(!fields){
          fields=new Set();
          const pending=[ids.get(id).attributes||[]];
          while(pending.length){
            for(const field of pending.pop()){
              fields.add(field.id);
              if(field.children?.length)pending.push(field.children);
            }
          }
          targets.set(id,fields);
        }
        return fields.has(attr);
      }
      const validKey=f=>!f.refEntityId || (ids.has(f.refEntityId) &&
        (!f.refAttrId || hasAttribute(f.refEntityId,f.refAttrId)));
      for (const [index,e] of value.entities.entries())
        if (e.fks?.length && !e.fks.every(validKey))
          value.entities[index]={...e,fks:e.fks.filter(validKey)};
      for (const [index,i] of (value.isas || []).entries()) {
        const parentId=ids.has(i.parentId) ? i.parentId : null;
        value.isas[index]={...i,parentId,childIds:i.childIds.filter(id=>ids.has(id))};
      }
      validated = true;
      ui.set(value, first);
      metrics.editorPaints++;
      // A regular remote delta alters very few rows. Keep independent
      // baseline rows whose value already matches the normalized view.
      base = !first && ui.normalizesInput===true && ui.peek && needsPartitions()
        ? snapshotEditor(ui.peek(), base)
        : readEditor();
      if (first) {
        for (const k of channels.keys()) ui.receive(k, toolValue(k));
        // A checkpoint can open before discovery on a slow network. Its owner
        // must never outrank the live room simply because no reply arrived yet.
        rank = highestRank ? ++highestRank : (highestRank = 1000000);
        doc.off('afterTransaction', initialChange);
        doc.on('update', changed);
        ready = true;
        metrics.initialSyncMs=Math.round(performance.now()-started);
        queueMicrotask(mergeCache);
        if (deferredChecks.size) {
          for (const id of deferredChecks) if (!departed.has(id)) hello(id);
          deferredChecks.clear();
        }
        announce();
      }
      renderFailures = 0;
      if (dirty && !localTimer) save();
      status();
    } catch (e) {
      life.note('PAINT_FAILED');
      if (!ready && (!validated || renderFailures >= 4)) {
        ui.fail();
        return;
      }
      // A transient paint failure must not end the session or put a
      // partially rendered model back into the authoritative document.
      renderFailures++;
      if (renderFailures === 1) ui.networkError?.();
      clearTimeout(pending);
      pending = setTimeout(render, Math.min(3000, 25 * 2 ** Math.min(renderFailures, 7)));
    } finally {
      rendering = false;
    }
  }

  // The fragment secret never goes to the broker. Bind ciphertext to both
  // endpoints and the room. Periodic state vectors repair missed packets.
  const turns = new Set(),
    retries = new Map(),
    leases = new Map();
  let held = '',
    pulse,
    leaseSeq = 0;
  function lease(id) {
    if (id && (Array.isArray(id) ? id.some(occupied) : occupied(id))) return false;
    clearInterval(pulse);
    held = id;
    const publish = () => {
      const packet=pack(12, enc.encode(JSON.stringify([held, ++leaseSeq])));
      if(relayFanout())send('room',packet);
      else broadcast(packet);
    };
    publish();
    if (id) pulse = setInterval(publish, 750);
    return true;
  }
  function occupied(id) {
    for (const [owner, v] of leases)
      if (
        v.until > Date.now() &&
        v.ids.includes(id) &&
        (!(Array.isArray(held) ? held.includes(id) : held === id) || owner < me)
      )
        return true;
    return false;
  }
  // Share immutable frames across recipients, encrypt separately.
  const prepared = new WeakMap();
  async function send(to, bytes) {
    try {
      if (bytes.length <= 4096) return await transmit(to, bytes);
      let pendingFrames = prepared.get(bytes);
      if (!pendingFrames) {
        pendingFrames = frames(bytes);
        prepared.set(bytes, pendingFrames);
        pendingFrames.catch(() => prepared.delete(bytes));
      }
      const parts = await pendingFrames;
      if (bytes[0]===STATE_V2) partition.remember(to,parts);
      // A room seed is self-indexed. Pipeline a small window over the relay
      // while retaining sequential delivery and backpressure on a data channel.
      const windowSize=bytes[0]===STATE_V2 && !direct.get(to)?.open ? 4 : 1;
      for(let pos=0;pos<parts.length;pos+=windowSize){
        if(stopped||departed.has(to))return;
        if(windowSize===1)await transmit(to,parts[pos]);
        else await Promise.all(parts.slice(pos,pos+windowSize).map(frame=>transmit(to,frame)));
      }
    } catch {
      if (!stopped) ui.networkError?.();
    }
  }
  let lastCursor, lastCursorAt=0, cursorFrame=0, cursorTimer=0, latestCursor;
  // Collapse bursts per sender before touching the DOM. Document updates
  // and drag leases are processed immediately, even in a background tab.
  const cursorInbox=new Map();
  const outgoingCursors=new Map();
  // At most one encryption in flight per peer. Replace queued positions,
  // never edit messages, while a connection is busy.
  // Share one encrypted publication when all recipients use the relay.
  // Keep individual delivery for mixed rooms to avoid duplicating traffic.
  function relayFanout(){
    return peers.size>=2 && direct.size===0 && relay?.connected;
  }
  async function sendCursor(id,packet){
    if(outgoingCursors.has(id)){outgoingCursors.set(id,packet);return}
    try{
      while(packet&&!stopped&&(id==='room'?relayFanout():peers.has(id))){
        outgoingCursors.set(id,null)
        await send(id,packet)
        packet=outgoingCursors.get(id)
      }
    }finally{outgoingCursors.delete(id)}
  }
  let incomingFrame=0;
  function paintCursors(){
    incomingFrame=0;
    for(const [id,p] of cursorInbox)if(!stopped&&members.has(id))ui.cursor(id,p);
    cursorInbox.clear();
  }
  function publishCursor(){
    cursorFrame=0;
    if(stopped||!ready||!peers.size)return;
    const text=JSON.stringify(latestCursor),now=performance.now();
    if(text===lastCursor && now-lastCursorAt<500)return;
    // Limit fan-out on high refresh displays, retaining the final sample.
    const wait=(peers.size>=5?50:1000/30)-(now-lastCursorAt);
    if(lastCursorAt&&wait>0){
      cursorTimer=setTimeout(()=>{cursorTimer=0;publishCursor()},Math.ceil(wait));
      return;
    }
    lastCursor=text;
    lastCursorAt=now;
    const packet=pack(6,enc.encode(text));
    if(relayFanout())sendCursor('room',packet);
    else for(const id of peers.keys())sendCursor(id,packet);
  }
  async function transmit(to, bytes) {
    const conn = direct.get(to);
    if (!conn?.open && !relay?.connected) return;
    // Presence is transient. Do not spend encryption work on a saturated link.
    if (bytes[0]===6 && conn?.open && conn.dataChannel?.bufferedAmount>262144) return;
    const target = topic + to + '/' + me;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: enc.encode(target) },
      key,
      bytes,
    );
    const packet = new Uint8Array(12 + cipher.byteLength);
    packet.set(iv);
    packet.set(new Uint8Array(cipher), 12);
    if (conn?.open) {
      try {
        const channel = conn.dataChannel;
        if (channel?.bufferedAmount > 262144) {
          if (bytes[0] === 6) return;
          for (let i = 0; i < 100 && channel.bufferedAmount > 131072; i++)
            await new Promise((resolve) => setTimeout(resolve, 12));
          if (channel.bufferedAmount > 524288) throw Error('Congestion');
        }
        conn.send(packet);
        metrics.sentBytes+=packet.byteLength;
        return;
      } catch {
        direct.delete(to);
      }
    }
    if (relay?.connected){
      relay.publish(target, packet);
      metrics.sentBytes+=packet.byteLength;
    }
  }
  // Direct neighbours exchange changes even when the creator has gone.
  // Yjs drops duplicate updates, including those received through a bridge.
  function broadcast(bytes, except) {
    for (const id of peers.keys()) if (id !== except) send(id, bytes);
  }
  let batch = [],
    batchTimer,
    localTimer,
    dirty = false,
    writing = null,
    savedAt = 0,
    saveFailed = false;
  function save() {
    if (!ready) return Promise.resolve(false);
    if (writing) return writing;
    if (!dirty) return Promise.resolve(true);
    writing = (async () => {
      try {
        do {
          dirty = false;
          await checkpoint(room, key, Y.encodeStateAsUpdate(doc));
          savedAt = Date.now();
          saveFailed = false;
        } while (dirty);
        return true;
      } catch {
        dirty = true;
        life.note('CHECKPOINT_FAILED');
        saveFailed = true;
        ui.networkError?.();
        return false;
      }
    })().finally(() => { writing = null; });
    return writing;
  }
  function backgroundSave() {
    if (document.hidden && !stopped) {
      flush();
      save();
    }
  }
  function flush() {
    clearTimeout(batchTimer);
    batchTimer = null;
    if (!batch.length) return;
    const bytes = pack(EDIT, batch.length === 1 ? batch[0] : Y.mergeUpdates(batch));
    batch = [];
    // In a direct mesh a room publication would duplicate every edit.
    // Fan out once via the broker only when at least two peers need it.
    if (relayFanout() || (peers.size >= 4 && peers.size-direct.size>=2 && relay?.connected)) {
      send('room', bytes);
      for (const id of direct.keys()) send(id, bytes);
    } else broadcast(bytes);
  }
  // An unseeded replica has no local edits to distribute. Observe its
  // initial transaction without requesting an expensive second v1 encoding
  // of the entire v2 document. Normal delta forwarding starts at first paint.
  function initialChange(tx) {
    if (tx.changed.size || tx.deleteSet.clients.size) changed(null, tx.origin);
  }
  if (host) doc.on('update', changed);
  else doc.on('afterTransaction', initialChange);
  function changed(bytes, origin) {
    if (stopped) return;
    ++mutation;
    stamp = cachedVector = seed = largeSeed = undefined;
    lastMutation = performance.now();
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      announce();
      status();
    }, 300);
    vaultDirty = true;
    clearTimeout(vaultTimer);
    vaultTimer = setTimeout(persist, 650);
    dirty = true;
    localTimer ??= setTimeout(() => {
      localTimer = null;
      save();
    }, 300);
    if (bytes && valid(origin) && direct.size && relay?.connected) {
      let packet;
      for (const id of peers.keys())
        if (id !== origin && direct.has(id) !== direct.has(origin)) send(id, packet ??= pack(EDIT, bytes));
    }
    if (bytes && !valid(origin) && origin !== 'vault' && origin !== 'disk') {
      batch.push(bytes);
      batchTimer ??= setTimeout(flush, 4);
    }
    const refreshER = erChanged;
    erChanged = false;
    if(origin!=='local' && refreshER){
      if(valid(origin))metrics.remoteEdits++;
      queuePaint(origin);
    }
  }
  const hello = (id) => send(id, pack(HELLO, stateVector()));
  const presence = (id, order, serial) =>
    pack(
      PRESENT,
      enc.encode(
        JSON.stringify([
          id,
          order,
          serial,
          id === me ? nick() : names.get(id),
          id === me ? document.body.dataset.route : members.get(id)?.tool,
          id === me ? revision() : members.get(id)?.stamp,
        ]),
      ),
    );
  function announce() {
    if (!ready || stopped) return;
    // The full presence includes the current revision. Do not follow an
    // initial sync or heartbeat with the same pending revision announcement.
    clearTimeout(announceTimer);
    clearTimeout(rosterTimer);
    rosterTimer = undefined;
    const message = presence(me, rank, ++seq);
    send('room', message);
    for (const id of direct.keys()) send(id, message);
  }
  function forget(id) {
    partition.release(id);
    inFlight.delete(id);
    admins.delete(id);
    inboundSaves.delete(id);
    cursorInbox.delete(id);
    ui.cursor(id, null);
    leases.delete(id);
    turns.delete(id);
    retries.delete(id);
    names.delete(id);
    latency.delete(id);
    if (nominee === id) nominee = null;
    members.delete(id);
    peers.delete(id);
    direct.get(id)?.close();
    direct.delete(id);
    status();
  }
  // A manual save is a barrier. Peers confirm only after their encrypted
  // IndexedDB transaction commits. Exchange missing Yjs structs on mismatch.
  const inboundSaves = new Map();
  let outgoingSave;
  function saveTogether(label, restored=false) {
    if (life.restoring || !ready || stopped) return Promise.reject(Error('Room unavailable'));
    // A view whose last render failed must never become the new baseline.
    if (!restored) update();
    if (outgoingSave) {
      if (outgoingSave.stamp === revision() && !restored) return outgoingSave.promise;
      return outgoingSave.promise.then(() => saveTogether(label, restored));
    }
    flush();
    if (!restored && !capture(label)) ui.historyFull?.();
    flush();
    const nonce = random(), waiting = new Set(members.keys()), total = waiting.size + 1;
    let resolve, reject, timer, retry;
    const promise = new Promise((ok, no) => { resolve = ok; reject = no; });
    const job = outgoingSave = { nonce, stamp: revision(), total, waiting, promise, local: false, finish, cancel };
    function cancel(){
      if(outgoingSave!==job)return;
      clearTimeout(timer);clearTimeout(retry);outgoingSave=null;reject(Error("Room save interrupted"));
    }
    function finish(timeout = false) {
      if (outgoingSave !== job || !job.local || (!timeout && waiting.size)) return;
      clearTimeout(timer);clearTimeout(retry);
      outgoingSave = null;
      resolve({ saved: total - waiting.size, total });
    }
    const request = pack(13, enc.encode(nonce + ':' + revision()));
    function requestMissing(delay){
      if(stopped||outgoingSave!==job||!waiting.size)return;
      for(const id of waiting)send(id,request);
      if(delay<=3000)retry=setTimeout(()=>requestMissing(delay*2),delay);
    }
    requestMissing(750);
    dirty = true;
    save().then(ok => {
      if(outgoingSave!==job)return;
      if(!ok)return cancel();
      job.local = true;
      timer = setTimeout(() => finish(true), 6000);
      finish();
    });
    return promise;
  }
  function saveMessage(id, kind, body) {
    if (!ready || !members.has(id) || body.length < 32) return;
    const nonce = decoder.decode(body.subarray(0, 32));
    if (!valid(nonce)) return;
    const payload = body.subarray(32);
    const reply = (type, bytes = new Uint8Array()) => {
      const out = new Uint8Array(32 + bytes.length);
      out.set(body.subarray(0, 32));
      out.set(bytes, 32);
      send(id, pack(type, out));
    };
    if (kind === 14 || kind === 16) {
      const job = outgoingSave;
      if (job?.nonce !== nonce || !job.waiting.has(id)) return;
      if (kind === 14) {
        if (payload.length <= 64000) reply(15, Y.encodeStateAsUpdate(doc, payload));
      } else {
        job.waiting.delete(id);
        job.finish();
      }
      return;
    }
    // A delayed packet for the previous save cannot replace a newer barrier.
    let requests=inboundSaves.get(id);
    if(!requests)inboundSaves.set(id,requests=new Map());
    const now=Date.now();
    for(const [key,entry] of requests)if(now-entry.at>15000)requests.delete(key);
    let entry=requests.get(nonce);
    if(kind===13){
      if(payload.length>11)return;
      if(entry){
        if(entry.committed)reply(16);
        else if(!entry.writing)reply(14,stateVector());
        return;
      }
      if(requests.size>=64)requests.delete(requests.keys().next().value);
      requests.set(nonce,entry={at:now,writing:false,committed:false});
      if(decoder.decode(payload)!==':'+revision()){
        reply(14,stateVector());
        return;
      }
    }else{
      if(!entry||entry.writing||entry.committed||now-entry.at>6000)return;
      Y.applyUpdate(doc,payload,id);
    }
    entry.writing=true;
    dirty=true;
    save().then(ok=>{
      if(stopped||inboundSaves.get(id)!==requests||requests.get(nonce)!==entry)return;
      const committed=ok&&!doc.store.pendingStructs&&!doc.store.pendingDs;
      entry.writing=false;
      if(committed){
        entry.committed=true;
        reply(16);
      }else requests.delete(nonce);
      ui.saved?.(names.get(id) || id.slice(0, 5), committed);
    });
  }
  // Guests joining together ask for the same document. Reuse the
  // encoded snapshot and its compressed frames only while the revision
  // and election metadata still match. Encryption remains per recipient.
  let seed, seedTimer, largeSeed, largeTimer;
  const inFlight = new Map();
  function needsPartitions(){
    const n=(model.get('entities')?.size||0)+(model.get('relationships')?.size||0);
    return n>=128 || [...channels.values()].some(map=>
      (map.get('collections')?.size || map.get('tables')?.size || map.get('nodes')?.size || 0)>=128);
  }
  async function sendPartitions(id){
    if (!ready || stopped || departed.has(id)) return;
    if (inFlight.get(id)?.until > performance.now()) return;
    if(!largeSeed || largeSeed.rank!==rank || largeSeed.highestRank!==highestRank || largeSeed.nominee!==nominee) {
      const delta=Y.encodeStateAsUpdateV2(doc);
      largeSeed={packet:seedHeader(STATE_V2,delta),rank,highestRank,nominee};
      clearTimeout(largeTimer);
      largeTimer=setTimeout(()=>{largeSeed=undefined},3500);
    }else metrics.seedReuses++;
    const token={until:performance.now()+1200};
    inFlight.set(id,token);
    try {
      metrics.partitionSeeds++;
      await send(id,largeSeed.packet);
    }finally{
      if(inFlight.get(id)===token)inFlight.delete(id);
    }
  }
  function seedHeader(kind,delta){
    const packet = new Uint8Array(41 + delta.length);
    packet[0] = kind;
    const header = new DataView(packet.buffer, 1);
    header.setUint32(0, rank);
    header.setUint32(4, highestRank);
    if (nominee) packet.set(enc.encode(nominee), 9);
    packet.set(delta, 41);
    return packet;
  }
  function seedPacket(vector, first) {
    const empty = vector.length === 1 && vector[0] === 0;
    if (empty && seed && seed.rank === rank && seed.highestRank === highestRank && seed.nominee === nominee) {
      metrics.seedReuses++;
      return seed.packet;
    }
    const delta = Y.encodeStateAsUpdate(doc, vector);
    if (delta.length <= 2 && !first) return;
    const packet = seedHeader(SYNC,delta);
    if (empty) {
      seed = {packet, rank, highestRank, nominee};
      clearTimeout(seedTimer);
      seedTimer = setTimeout(() => {seed = undefined}, 1500);
    }
    return packet;
  }
  // A run of new subscribers usually shares one small document. Compress
  // that immutable packet once and still address each guest separately.
  // Leave the first arrival and every retry on the regular wire path.
  async function sendSeed(id, packet, first) {
    if (!first || packet!==seed?.packet || packet.length<=512 || packet.length>4096 ||
        !relayFanout() || !globalThis.CompressionStream) return send(id,packet);
    const cached=seed;
    const compact=await (cached.compact ??= frames(packet,512)
      .then(([frame])=>frame.length<packet.length ? frame : packet,()=>packet));
    if(stopped || departed.has(id))return;
    if(compact!==packet)metrics.compactSeeds++;
    return send(id,compact);
  }
  function receive(id, packet, roomMessage=false) {
    if (!peers.has(id) && peers.size >= 64) return;
    if (stopped || departed.has(id) || !packet.length || packet.length > 8000000) return;
    const kind = packet[0],
      body = packet.subarray(1);
    if (kind === OFFER) {
      if(!roomMessage && !body.length && !ready){
        fragmentSeen=performance.now();
        partition.request(id);
      }
      return;
    }
    if (kind === ACCEPT) {
      if(!roomMessage && !body.length && partition.accept(id))
        sendPartitions(id).catch(()=>ui.networkError?.());
      return;
    }
    if (kind === REPAIR) {
      if(roomMessage)return;
      const parts=partition.replay(id,body);
      if(parts){
        metrics.partitionRepairs+=parts.length;
        void (async()=>{
          for(const frame of parts){
            if(stopped||departed.has(id))return;
            await transmit(id,frame);
          }
        })().catch(()=>ui.networkError?.());
      }
      return;
    }
    if (kind === 17) {
      if(id!==leader || body.length>2500) return;
      const list=JSON.parse(decoder.decode(body));
      if(Array.isArray(list) && list.length<=64 && list.every(x=>typeof x==='string' && (x===me || valid(x)))){
        admins.clear();
        list.forEach(x=>admins.add(x));
      }
      return;
    }
    if(kind===18){
      const target=decoder.decode(body);
      if(leader===me && admins.has(id) && target!==me && !admins.has(target)) remove(target);
      return;
    }
    if (kind >= 13 && kind <= 16) return saveMessage(id, kind, body);
    if (kind === 12) {
      if (body.length > 12000 || !members.has(id)) return;
      const [target, serial] = JSON.parse(decoder.decode(body));
      const ids = Array.isArray(target) ? target : [target];
      if (
        ids.length <= 256 &&
        ids.every((t) => typeof t === 'string' && /^[\w.:-]{0,160}$/.test(t)) &&
        Number.isSafeInteger(serial) &&
        serial > (leases.get(id)?.serial || 0)
      ) {
        leases.set(id, { ids, serial, until: Date.now() + 2400 });
        if (held && (Array.isArray(held) ? held.some(occupied) : occupied(held))) {
          ui.yieldDrag?.(held);
          lease('');
        }
      }
      return;
    }
    if(kind===STATE_V2){
      if(roomMessage || !partition.expecting(id))return;
    }else if (![1, 2, 3, 4, 5, 6, 7, 8, 9, 10].includes(kind) || (kind >= 4 && body.length > 2048)) return;
    if (kind === 9 || kind === 10) {
      if (id !== leader) return;
      const target = decoder.decode(body);
      if (kind === 9) {
        if (target === me || members.has(target)) nominee = target;
        status();
      } else if (target === me) ui.removed();
      else if (valid(target)) {
        departed.add(target);
        forget(target);
      }
      return;
    }
    if (kind === 6) {
      if (!members.has(id)) return;
      const p = JSON.parse(decoder.decode(body)),
        v = p.view;
      if (!v || ![p.x, p.y, v.x, v.y, v.s].every(Number.isFinite) || v.s < 0.1 || v.s > 5) return;
      if(!incomingFrame)incomingFrame=requestAnimationFrame(paintCursors);
      cursorInbox.set(id, {
        // Receiver-only motion hints: avoid sender clock skew and extra bytes.
        receivedAt: performance.now(), rtt: latency.get(id),
        x: p.x,
        y: p.y,
        view: { x: v.x, y: v.y, s: v.s },
        name: names.get(id) || id.slice(0, 5),
        tool: ['noer', 'translater', 'ra'].includes(p.tool) ? p.tool : 'er',
        selected: typeof p.selected === 'string' ? p.selected.slice(0, 160) : '',
        editing: !!p.editing,
      });
      return;
    }
    if (kind === 7) {
      send(id, pack(8, body));
      return;
    }
    if (kind === 8) {
      const ms = Date.now() - Number(decoder.decode(body));
      if (Number.isFinite(ms) && ms >= 0 && ms < 120000) latency.set(id, ms);
      return;
    }
    if (kind === LEAVE) {
      const leaving = decoder.decode(body);
      if (leaving !== id || !valid(leaving) || departed.has(leaving)) return;
      departed.add(leaving);
      forget(leaving);

      return;
    }
    const first = !peers.has(id);
    peers.set(id, Date.now());
    if (kind === PRESENT) {
      const [who, order, serial, name, tool, remoteStamp] = JSON.parse(decoder.decode(body));
      if (
        !valid(who) ||
        departed.has(who) ||
        !Number.isSafeInteger(order) ||
        order < 1 ||
        order > 10000000 ||
        (!members.has(who) && members.size >= 64) ||
        !Number.isSafeInteger(serial) ||
        serial <= (members.get(who)?.serial || 0)
      )
        return;
      highestRank = Math.max(highestRank, order);
      if (typeof name === 'string') names.set(who, name.slice(0, 28));
      // A seed may arrive before the first presence. Its provisional
      // rank is enough for election, but must not suppress a direct dial.
      const previous = members.get(who);
      const fresh = !previous?.serial;
      if (previous?.tool && previous.tool !== tool) {
        const queued = cursorInbox.get(who);
        if (queued && queued.tool !== tool) cursorInbox.delete(who);
        ui.cursor(who,null);
      }
      members.set(who, {
        rank: order,
        stamp: Number.isSafeInteger(remoteStamp) ? remoteStamp : null,
        serial,
        seen: Date.now(),
        tool: ['er', 'ra', 'noer', 'translater'].includes(tool) ? tool : null,
      });
      // Forward presence once across mixed WebRTC/relay networks.
      for (const other of peers.keys()) {
        if (other !== id && other !== who && (!relay?.connected || direct.has(id) !== direct.has(other)))
          send(other, packet);
      }
      if (fresh) {
        if (ready && remoteStamp !== revision()) checkRevision(who);
        dial(who);
      }else if(ready && remoteStamp!==revision()) auditRevision();
    } else if (kind === HELLO) {
      // Late subscribers missed earlier non-retained presence packets.
      // Publish once per burst instead of waiting for the 2.5 s heartbeat.
      if (ready && first && roomMessage && body.length === 1 && body[0] === 0 &&
          relay?.connected && leader !== me)
        rosterTimer ??= setTimeout(announce, 40);
      // Only the elected host responds to an empty room-wide vector.
      // Targeted HELLO remains available when the leader is unreachable.
      if (ready && !(roomMessage && body.length === 1 && relay?.connected && leader !== me && members.size >= 1)) {
        // The seed header already carries the leader rank. Share a single
        // full presence per short join burst without delaying the seed.
        if (first && roomMessage && body.length===1 && relayFanout())
          rosterTimer ??= setTimeout(announce,12);
        else if (first || body.length === 1) send(id, presence(me, rank, ++seq));
        const legacy=()=>{
          if(stopped||departed.has(id))return;
          const response = seedPacket(body,first);
          if (response) sendSeed(id,response,first);
        };
        // Negotiate only the first empty-vector sync. Nonempty vectors
        // continue to exchange the exact v1 Yjs delta, including deletes.
        if(body.length===1 && !body[0] && needsPartitions())partition.offer(id,legacy);
        else legacy();
      }
      // A room-wide empty vector is a new guest asking for its seed.
      // Other unseeded guests have nothing to offer each other. Keep the
      // targeted fallback for direct links and peers with a nonempty vector.
      if (first && !ready && !(roomMessage && body.length === 1)) hello(id);
    } else if (kind === SYNC || kind === STATE_V2 || kind === EDIT) {
      if (!ready && kind === EDIT) {
        // Avoid racing a full replacement against a large seed in transit.
        // Reconcile edits against the actual vector as soon as it lands.
        if (pending || performance.now()-fragmentSeen<640) deferredChecks.add(id);
        else hello(id);
        return;
      }
      if (kind === SYNC || kind === STATE_V2) {
        const header = new DataView(body.buffer, body.byteOffset);
        const order = header.getUint32(0);
        if (!order || order > 10000000 || header.getUint32(4) > 10000000 || body.length < 42) return;
        highestRank = Math.max(highestRank, header.getUint32(4));
        if (!members.has(id)) members.set(id, { rank: order, serial: 0, seen: Date.now() });
        const choice = decoder.decode(body.subarray(8, 40));
        if (!ready && valid(choice)) nominee = choice;
        if(kind===STATE_V2) {
          Y.applyUpdateV2(doc,body.subarray(40),id);
          partition.release(id);
        } else Y.applyUpdate(doc, body.subarray(40), id);
      } else Y.applyUpdate(doc, body, id);
    }
    // A paint timer already marks the room as syncing. Computing a
    // complete deletion set and vector on each edit in a burst is costly.
    if(kind===EDIT && pending && life.phase==='SYNCING')return;
    status();
  }
  function attach(conn, id) {
    conn.on('open', () => {
      dialing.delete(id);
      if (!peers.has(id) && peers.size >= 64) return;
      if (stopped || departed.has(id) || direct.has(id)) return conn.close();
      direct.set(id, conn);
      retries.delete(id);
      const pc = conn.peerConnection;
      if (pc) {
        pc.addEventListener('iceconnectionstatechange', () => {
          if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'disconnected') {
            try {
              pc.restartIce();
            } catch {}
            setTimeout(() => {
              if (direct.get(id) === conn && ['disconnected', 'failed'].includes(pc.iceConnectionState)) {
                conn.close();
                dialing.delete(id);
                dial(id);
              }
            }, 3500);
          }
        });
        pc.getStats()
          .then((stats) => {
            stats.forEach((r) => {
              if (
                r.type === 'candidate-pair' &&
                r.nominated &&
                [r.localCandidateId, r.remoteCandidateId].some((c) => stats.get(c)?.candidateType === 'relay')
              )
                turns.add(id);
            });
          })
          .catch(() => {});
      }
      if (ready) send(id, presence(me, rank, ++seq));
      for (const [other, m] of members) {
        if (other !== id) send(id, presence(other, m.rank, m.serial));
      }
      hello(id);
      status();
    });
    conn.on('data', (data) => {
      if (direct.get(id) === conn) decode(address + '/' + id, new Uint8Array(data));
    });
    const close = () => {
      if (direct.get(id) === conn) {
        direct.delete(id);
        turns.delete(id);
      }
      status();
    };
    conn.on('close', close);
    conn.on('error', close);
  }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(room + secret)));
  const prefix =
    'ddb6-' + Array.from(hash.slice(0, 16), (n) => n.toString(16).padStart(2, '0')).join('') + '-';
  // A dropped first offer would otherwise wait for two 2.5s maintenance
  // ticks. Hedge discovery and the initial dial only once per join. The
  // original ICE negotiation stays alive on slow networks.
  let lookupWatch, dialWatch, triedLookup = false, triedDial = false;
  const waitingForPeer = () => !stopped && !ready && !direct.size && !peers.size && peer?.open;
  function dial(id, bootstrap = false) {
    if (
      stopped ||
      !peer?.open ||
      !valid(id) ||
      direct.has(id) ||
      departed.has(id) ||
      (!bootstrap && (me > id || (relay?.connected && members.size > 5 && direct.size >= 4))) ||
      Date.now() < dialing.get(id)
    )
      return;
    const attempt = retries.get(id) || 0;
    retries.set(id, attempt + 1);
    dialing.set(id, Date.now() + Math.min(45000, 4500 * 2 ** attempt) + Math.random() * 800);
    attach(peer.connect(prefix + id, { reliable: true }), id);
    if (bootstrap && !triedDial && waitingForPeer()) {
      triedDial = true;
      dialWatch = setTimeout(() => {
        if (!waitingForPeer() || retries.get(id) !== 1) return;
        dialing.delete(id);
        dial(id, true);
      }, 1200);
    }
  }
  // A well-known PeerJS address only redirects newcomers. Reclaim it after
  // a departure. No model or secret lives at this address.
  function discover() {
    if (!peer?.open || stopped) return;
    if (ready && !directory && (leader === me || !direct.size)) {
      const alias = (directory = new Peer(prefix + 'entry', net.peer));
      alias.on('connection', (conn) => {
        conn.on('error', () => {});
        conn.on('open', () => conn.send(me));
      });
      const release = () => {
        if (directory !== alias) return;
        directory = null;
        alias.destroy();
      };
      alias.on('error', release);
      alias.on('disconnected', release);
    }
    if ((!ready || (!direct.size && !directory?.open && !relay?.connected)) && !lookup) {
      const conn = (lookup = peer.connect(prefix + 'entry', { reliable: true }));
      if (!triedLookup && waitingForPeer()) {
        triedLookup = true;
        lookupWatch = setTimeout(() => {
          if (!waitingForPeer() || triedDial) return;
          if (lookup === conn) lookup = null;
          discover();
        }, 950);
      }
      conn.on('data', (id) => {
        if (valid(id)) {
          clearTimeout(lookupWatch);
          dial(id, true);
        }
        conn.close();
      });
      conn.on('error', () => {
        if (lookup === conn) lookup = null;
      });
      setTimeout(() => {
        conn.close();
        if (lookup === conn) lookup = null;
      }, 4200);
    }
  }
  function startPeer() {
    try {
      peer = new Peer(prefix + me, net.peer);
      peer.on('open', discover);
      peer.on('error', () => {});
      peer.on('connection', (conn) => {
        const id = conn.peer.slice(prefix.length);
        if (!conn.peer.startsWith(prefix) || !valid(id)) return conn.close();
        attach(conn, id);
      });
    } catch {
      peer = null;
    }
  }
  rtcConfig?.then(config=>{
    if(stopped)return;
    net=config;
    startPeer();
  }).catch(()=>{if(!stopped)ui.networkError?.()});
  relay = mqtt.connect(relayAddress(), {
    reconnectPeriod: 2500,
    connectTimeout: 7000,
    resubscribe: false,
    queueQoSZero: false,
    keepalive: 10,
  });
  let brokerSeen = Date.now(), joinTimer, fragmentSeen=-Infinity, rawRequested=false;
  // A missed QoS0 discovery or response used to stall until the next
  // heartbeat. Prefer a known member when just the seed was lost. Keep
  // the ordinary heartbeat as the fallback and avoid racing a large seed.
  function retryJoin(stream, delay=320) {
    clearTimeout(joinTimer);
    if (stopped || ready || delay>1280) return;
    joinTimer=setTimeout(()=>{
      if(stopped || ready || pending || relay.stream!==stream || !relay.connected)return;
      // A negotiated seed can take longer to encode than discovery itself.
      // Keep short retries for a lost HELLO, but do not reset a live stream.
      if(performance.now()-fragmentSeen>=Math.max(1200,delay)) {
        let target='room', oldest=Infinity;
        for(const [id,m] of members)if(m.rank<oldest){target=id;oldest=m.rank}
        metrics.joinRetries++;
        hello(target);
      }
      retryJoin(stream,delay*2);
    },delay);
  }
  function offline() {
    // A suspended WebSocket can still report OPEN while all writes are lost.
    relay.stream?.destroy();
    status();
  }
  relay.on('error', () => {});
  relay.on('offline', status);
  relay.on('close', status);
  relay.on('reconnect', () => {
    relay.options.reconnectPeriod = Math.min(30000, relay.options.reconnectPeriod * 2 + Math.random() * 500);
  });
  relay.on('connect', () => {
    brokerSeen = Date.now();
    if(stopped)return;
    const stream=relay.stream;
    const topics=[address + '/+', topic + 'room/+'];
    // Room echoes keep the heartbeat healthy even when the private
    // inbox is denied. Initial SYNC requires both subscriptions.
    function retry(){
      if(stopped || stream!==relay.stream)return;
      life.note('SUBSCRIBE_FAILED');
      offline();
    }
    const timer=setTimeout(retry,4000);
    relay.once('close',()=>clearTimeout(timer));
    relay.subscribe(topics, (error,granted) => {
      clearTimeout(timer);
      if(stopped || stream!==relay.stream || !relay.connected)return;
      if(error || !topics.every(t=>granted?.some(g=>g.topic===t && [0,1,2].includes(g.qos))))return retry();
      life.note('SUBSCRIBED');
      relay.options.reconnectPeriod = 1500;
      announce();
      hello('room');
      retryJoin(stream);
    });
    status();
  });
  relay.on('message', decode);
  async function decode(path, data) {
    const id = path.split('/').pop();
    if (id === me && path === topic + 'room/' + me) brokerSeen = Date.now();
    if (!valid(id) || data.length > 8000100) return;
    try {
      const bytes = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: data.subarray(0, 12), additionalData: enc.encode(path) },
        key,
        data.subarray(12),
      );
      if(stopped)return;
      metrics.receivedBytes+=data.byteLength;
      metrics.firstPeerMs??=Math.round(performance.now()-started);
      const frame=new Uint8Array(bytes);
      if(!ready && frame[0]===11) {
        fragmentSeen=performance.now();
        // An older WebView may lack gzip streams. Retry a compact seed
        // once, directly, without waiting for the fragment watchdog.
        // Never discard the first fragment of a multipart transfer.
        if(frame[1]===1 && !globalThis.DecompressionStream && !rawRequested && !partition.expecting(id) &&
           frame.length>=14 && new DataView(frame.buffer,frame.byteOffset).getUint32(6)===frame.length-14){
          rawRequested=true;
          metrics.joinRetries++;
          hello(id);
          return;
        }
      }
      const packet = await incoming.add(id, frame);
      if(frame[0]===11 && frame.length>=14 && partition.expecting(id)){
        const header=new DataView(frame.buffer,frame.byteOffset,frame.length);
        const tail=header.getUint32(10)+frame.length-14===header.getUint32(6);
        partition.progress(id,header.getUint32(2),!!packet,tail);
      }
      if (packet) receive(id, packet,path===topic+'room/'+id);
    } catch {
      /* Ignore unauthenticated public broker traffic. */
    }
  }
  // Rotate short-lived relay credentials for new WebRTC connections.
  const refreshIce =
    rtcConfig && window.deepDBNetwork?.credentials &&
    setInterval(
      async () => {
        const fresh = await network();
        if (stopped || fresh.peer.config.iceServers.length < 2) return;
        net.peer.config.iceServers = fresh.peer.config.iceServers;
        for (const c of direct.values()) {
          try {
            const pc = c.peerConnection;
            pc.setConfiguration({ ...pc.getConfiguration(), iceServers: net.peer.config.iceServers });
          } catch {}
        }
      },
      45 * 60 * 1000,
    );
  let ticks = 0;
  function tick() {
    incoming.prune();
    ticks++;
    if (stopped) return;
    const cutoff = Date.now() - 10500;
    for (const [id, m] of members) {
      if (m.seen < cutoff) forget(id);
      else dial(id);
    }
    for (const [id, last] of peers) {
      if (last < cutoff) {
        peers.delete(id);
        direct.get(id)?.close();
      } else {
        // Peers still awaiting a seed have no advertised revision. A
        // synchronised client need not request their empty state each tick.
        if (!ready) {
          if (!pending && performance.now()-fragmentSeen>=1200) hello(id);
        } else if (ticks % 24 === 0) hello(id);
        else checkRevision(id);
        if (ticks % 4 === 0) send(id, pack(7, enc.encode(String(Date.now()))));
      }
    }
    if (relay?.connected && Date.now() - brokerSeen > 15000 && relay.stream) {
      brokerSeen = Date.now();
      relay.stream.destroy();
    }
    if (saveFailed && dirty && !writing) save();
    if (!ready && !pending && performance.now()-fragmentSeen>=1200) hello('room');
    announce();
    persist();
    if (peer?.disconnected && !peer.destroyed)
      try {
        peer.reconnect();
      } catch {}
    if (peer?.destroyed && window.Peer) startPeer();
    status();
    discover();
  }
  const interval = setInterval(tick, 2500);
  snapshotTimer = setInterval(() => publishView().catch(() => {}), 1150);
  if (vaultToken) {
    vaultDirty = ready;
    if (!host) recoveryTimer=setTimeout(recover, 3000);
  }

  if (host) {
    dirty = true;
    save();
  } else
    checkpoint(room, key)
      .then((data) => {
        if (!data || stopped) return;
        cached = data;
        if (ready) mergeCache();
        else cacheTimer = setTimeout(mergeCache, 4800);
      })
      .catch(() => ui.networkError?.());
  function resume() {
    dialing.clear();
    retries.clear();
    for (const c of direct.values())
      try {
        c.peerConnection?.restartIce();
      } catch {}
    if (!relay.connected) {
      if (relay.options) relay.options.reconnectPeriod = 1000;
      relay.reconnect?.();
    }
    tick();
    for (const id of peers.keys()) hello(id);
  }
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', backgroundSave);
  window.addEventListener('offline', offline);
  window.addEventListener('online', resume);
  window.addEventListener('pageshow', tick);
  status();
  return {
    lease,
    occupied,
    link: link.href,
    saveTogether, versions, versionData, restoreVersion, grant,
    get acknowledgements(){
      const job = outgoingSave;
      if(job)return {total:job.total,saved:job.total-job.waiting.size-(job.local?0:1)};
    },
    get viewsPending(){return !!(renderFailures||pending||retriesByTool.size||changedTools.size||rendering)},
    get phase(){return life.phase},
    diagnostics:()=>({...life.diagnostics(),metrics:{...metrics}}),
    currentER:()=>{life.assertActive();return read(model,0,false)},
    events:()=>events.slice(),
    get admin(){return admins.has(me);},
    get storage() { return { savedAt, pending: !!writing || dirty, failed: saveFailed }; },
    async checkpoint() {
      if (!ready || stopped) throw Error('Room unavailable');
      update();
      flush();
      if (!(await save())) throw Error('Room checkpoint failed');
    },
    announce,
    history: (k) => histories.get(k),
    applied(k) {
      toolValue(k, true);
    },
    toolEdit(k, prev, next) {
      if (ready && !stopped && !retriesByTool.has(k)) return writeTool(k, prev, next);
    },
    initTools() {
      if (ready) for (const k of channels.keys()) deliverTool(k);
    },
    update,
    undo,
    shareView,
    transfer,
    remove,
    get host() {
      return leader === me;
    },
    revoke() {
      viewerKeys.clear();
    },
    cursor(p) {
      if (!ready || stopped || !peers.size) return;
      latestCursor=p;
      if(!cursorFrame&&!cursorTimer)cursorFrame=requestAnimationFrame(publishCursor);
    },
    roster() {
      return [...members.keys()].map((id) => ({
        tool: members.get(id).tool,
        id,
        name: names.get(id) || id.slice(0, 5),
        leader: id === leader, admin:admins.has(id),
        ms: latency.get(id),
        direct: direct.has(id),
        turn: turns.has(id),
      }));
    },
    ping() {
      broadcast(pack(7, enc.encode(String(Date.now()))));
    },
    stop() {
      if (stopped) return;
      flush();
      save();
      persist();
      stopped = true;
      life.close();
      outgoingSave?.cancel();
      if(cursorFrame)cancelAnimationFrame(cursorFrame);
      if(cursorTimer)clearTimeout(cursorTimer);
      if(incomingFrame)cancelAnimationFrame(incomingFrame);
      cursorInbox.clear();
      outgoingCursors.clear();
      latestCursor=null;
      for (const id of members.keys()) ui.cursor(id, null);
      viewerKeys.clear();
      clearInterval(snapshotTimer);
      clearInterval(refreshIce);
      clearTimeout(vaultTimer);
      window.removeEventListener('online', resume);
      window.removeEventListener('offline', offline);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', backgroundSave);
      clearInterval(pulse);
      clearTimeout(localTimer);
      clearTimeout(cacheTimer);
      clearTimeout(recoveryTimer);
      clearTimeout(announceTimer);
      clearTimeout(rosterTimer);
      clearTimeout(repairTimer);
      clearTimeout(auditTimer);
      clearTimeout(joinTimer);
      clearTimeout(seedTimer);
      clearTimeout(largeTimer);
      partition.clear();
      inFlight.clear();
      largeSeed=seed=undefined;
      deferredChecks.clear();
      window.removeEventListener('pageshow', tick);
      clearInterval(interval);
      clearTimeout(pending);
      for (const retry of retriesByTool.values()) clearTimeout(retry.timer);
      retriesByTool.clear();
      changedTools.clear();
      const leave = pack(LEAVE, enc.encode(me));
      broadcast(leave);
      send('room', leave);
      clearTimeout(lookupWatch);
      clearTimeout(dialWatch);
      directory?.destroy();
      setTimeout(() => {
        peer?.destroy();
        relay.end(true);
        doc.destroy();
      }, 350);
    },
  };
};
