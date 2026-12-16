import * as Y from 'yjs';
import mqtt from 'mqtt';

// Lists are maps keyed by persistent ER ids. Only touch fields changed locally
// since the last render, even when remote edits arrived during a drag or IME.
function patch(map, before, after) {
  for (const [field, value] of Object.entries(after)) {
    const old = before[field];
    if (!Array.isArray(value)) {
      if (value !== old) map.set(field, value);
      continue;
    }
    let list = map.get(field);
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
      if (row && field !== 'childIds') patch(row, prev.get(id) || {}, item);
      prev.delete(id);
    });
    for (const id of prev.keys()) list.delete(id);
  }
}

function read(map, depth = 0) {
  if (depth > 4) throw Error('Invalid nesting');
  const result = Object.create(null);
  for (const [field, value] of map) {
    if (field === '_order') continue;
    if (value instanceof Y.Map) {
      const entries = Array.from(value);
      entries.sort(([a, x], [b, y]) => x.get('_order') - y.get('_order') || (a < b ? -1 : 1));
      result[field] = entries.map(([id, row]) => {
        if (!/^[\w.:-]{1,160}$/.test(id) || id in Object.prototype) throw Error('Invalid id');
        return field === 'childIds' ? id : read(row, depth + 1);
      });
    } else {
      if (value !== null && !['string', 'number', 'boolean'].includes(typeof value))
        throw Error('Invalid field');
      if (
        /^(id|.*Id)$/.test(field) &&
        value &&
        (!/^[\w.:-]{1,160}$/.test(value) || value in Object.prototype)
      )
        throw Error('Invalid reference');
      if (['type', 'max', 'min', 'totality', 'exclusivity'].includes(field) && /[<>"'&]/.test(value))
        throw Error('Invalid type');
      result[field] = value;
    }
  }
  return result;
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
  const host = !invite;
  const [room, secret] = invite ? invite.split('.') : [random(), random()];
  const me = random();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
  const doc = new Y.Doc();
  const model = doc.getMap('er');
  let base = host ? ui.get() : {};
  if (host) patch(model, {}, base);
  // Independent shared records prevent a table edit from replacing a collection or query.
  const channels = new Map();
  function splitTool(k, value) {
    const records = new Map();
    if (!value) return records;
    const field = k === 'noer' ? 'collections' : k === 'translater' ? 'tables' : null;
    const meta = { ...value };
    if (field) {
      const nested = k === 'noer' ? 'fields' : 'attrs';
      delete meta[field];
      for (const [index, row] of value[field].entries()) {
        const { [nested]: children, ...head } = row;
        records.set('row:' + row.id, JSON.stringify([index, head]));
        for (const [at, item] of (children || []).entries())
          records.set('item:' + row.id + ':' + item.id, JSON.stringify([at, item, row.id]));
      }
    } else if (value.root) {
      // A node references its children by ID, so editing siblings is independent.
      function visit(n) {
        const row = { ...n, children: (n.children || []).map(visit) };
        records.set('node:' + n.id, JSON.stringify(row));
        return n.id;
      }
      meta.root = visit(value.root);
    }
    records.set('meta', JSON.stringify(meta));
    return records;
  }
  function toolValue(k) {
    const map = channels.get(k);
    if (!map.has('meta')) return null;
    const value = JSON.parse(map.get('meta'));
    if (k === 'ra') {
      const visited = new Set();
      function readNode(id, depth) {
        if (depth > 64 || visited.has(id) || !map.has('node:' + id)) return null;
        visited.add(id);
        const row = JSON.parse(map.get('node:' + id));
        row.children = row.children.map((child) => readNode(child, depth + 1));
        return row;
      }
      value.root = readNode(value.root, 0);
    } else {
      const rows = [],
        items = new Map();
      for (const [id, payload] of map) {
        if (id.startsWith('row:')) rows.push(JSON.parse(payload));
        if (id.startsWith('item:')) {
          const child = JSON.parse(payload);
          if (!items.has(child[2])) items.set(child[2], []);
          items.get(child[2]).push(child);
        }
      }
      const order = (a, b) => a[0] - b[0] || (a[1].id < b[1].id ? -1 : 1);
      value[k === 'noer' ? 'collections' : 'tables'] = rows.sort(order).map(([, row]) => {
        row[k === 'noer' ? 'fields' : 'attrs'] = (items.get(row.id) || [])
          .sort(order)
          .map(([, item]) => item);
        return row;
      });
    }
    return value;
  }
  function writeTool(k, prev, next) {
    const map = channels.get(k),
      old = splitTool(k, prev),
      entries = splitTool(k, next);
    doc.transact(() => {
      for (const [key, val] of entries)
        if (old.get(key) !== val || (!map.has('meta') && key === 'meta')) map.set(key, val);
      for (const key of old.keys()) if (!entries.has(key)) map.delete(key);
    }, 'tool');
    return toolValue(k);
  }
  for (const k of ['translater', 'noer', 'ra']) {
    const map = doc.getMap('workspace-' + k);
    channels.set(k, map);
    if (host) writeTool(k, null, ui.initial(k));
    map.observe((_, tx) => {
      if (tx.origin === 'tool' || !ready || stopped) return;
      try {
        ui.receive(k, toolValue(k));
      } catch (e) {
        ui.fail();
      }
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
  const topic = 'deepdb/v5/' + room + '/';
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
  async function shareView() {
    if (!relay?.connected) throw Error('Relay offline');
    const code = random();
    const key = await crypto.subtle.importKey('raw', enc.encode(code), 'AES-GCM', false, ['encrypt']);
    viewerKeys.set(code, key);
    const url = new URL('assets/watch.html', link);
    url.hash = code;
    return url.href;
  }
  async function publishView() {
    if (!viewerKeys.size || stopped || !relay?.connected) return;
    const body = enc.encode(ui.preview());
    for (const [code, key] of viewerKeys) {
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
  const vaultPath = '/api/projects/room_' + room;
  async function persist() {
    if (!vaultToken || !ready || !vaultDirty || saving || leader !== me || stopped) return;
    saving = true;
    vaultDirty = false;
    try {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const cipher = new Uint8Array(
        await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, Y.encodeStateAsUpdate(doc)),
      );
      let bin = '';
      for (let i = 0; i < cipher.length; i += 16000)
        bin += String.fromCharCode(...cipher.slice(i, i + 16000));
      const res = await fetch(vaultPath, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + vaultToken, 'Content-Type': 'application/json' },
        redirect: 'error',
        body: JSON.stringify({ iv: Array.from(iv), data: btoa(bin) }),
      });
      if (!res.ok) throw Error('HTTP ' + res.status);
      ui.vault(true);
    } catch {
      vaultDirty = true;
      ui.vault(false);
    } finally {
      saving = false;
    }
  }
  async function recover() {
    if (!vaultToken || ready || stopped) return;
    try {
      const res = await fetch(vaultPath, {
        headers: { Authorization: 'Bearer ' + vaultToken },
        redirect: 'error',
      });
      if (!res.ok) return;
      const data = await res.json();
      const bytes = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: new Uint8Array(data.iv) },
        key,
        Uint8Array.from(atob(data.data), (c) => c.charCodeAt(0)),
      );
      if (!ready && !stopped) Y.applyUpdate(doc, new Uint8Array(bytes), 'vault');
    } catch {
      ui.vault(false);
    }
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
    if (leader !== me || !members.has(id)) return;
    broadcast(pack(10, enc.encode(id)));
    departed.add(id);
    setTimeout(() => forget(id), 250);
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
    leader = nominee && (nominee === me || members.has(nominee)) ? nominee : chosen;
    ui.status(ready, members.size, direct.size, !!relay?.connected, leader === me);
  }
  let typing = false;
  function update(isTyping = false) {
    if (!ready || rendering || stopped) return;
    const next = ui.get();
    if (JSON.stringify(base) === JSON.stringify(next)) return;
    if (!isTyping || !typing) undo.stopCapturing();
    typing = isTyping;
    doc.transact(() => patch(model, base, next), 'local');
    base = next;
  }
  function render() {
    clearTimeout(pending);
    pending = null;
    if (stopped) return;
    if (ui.busy()) {
      pending = setTimeout(render, 70);
      return;
    }
    update();
    rendering = true;
    try {
      const first = !ready;
      ui.set(read(model), first);
      base = ui.get();
      if (first) {
        for (const k of channels.keys()) ui.receive(k, toolValue(k));
        rank = ++highestRank;
        ready = true;
        announce();
      }
      status();
    } catch (e) {
      console.warn('Invalid remote model', e);
      ui.fail();
    } finally {
      rendering = false;
    }
  }

  // The fragment secret never goes to the broker. Bind ciphertext to both
  // endpoints and the room. Periodic state vectors repair missed packets.
  async function send(to, bytes) {
    const conn = direct.get(to);
    if (!conn?.open && !relay?.connected) return;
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
        conn.send(packet);
        return;
      } catch {
        direct.delete(to);
      }
    }
    if (relay?.connected) relay.publish(target, packet);
  }
  // Direct neighbours exchange changes even when the creator has gone.
  // Yjs drops duplicate updates, including those received through a bridge.
  function broadcast(bytes, except) {
    for (const id of peers.keys()) if (id !== except) send(id, bytes);
  }
  doc.on('update', (bytes, origin) => {
    if (stopped) return;
    vaultDirty = true;
    clearTimeout(vaultTimer);
    vaultTimer = setTimeout(persist, 650);
    broadcast(pack(EDIT, bytes), origin);
    const refreshER = erChanged;
    erChanged = false;
    if (origin !== 'local' && refreshER && !pending)
      pending = setTimeout(() => {
        pending = null;
        render();
      }, 16);
  });
  const hello = (id) => send(id, pack(HELLO, Y.encodeStateVector(doc)));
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
        ]),
      ),
    );
  function announce() {
    if (!ready || stopped) return;
    const message = presence(me, rank, ++seq);
    send('room', message);
    for (const id of direct.keys()) send(id, message);
  }
  function forget(id) {
    ui.cursor(id, null);
    names.delete(id);
    latency.delete(id);
    if (nominee === id) nominee = null;
    members.delete(id);
    peers.delete(id);
    direct.get(id)?.close();
    direct.delete(id);
    status();
  }
  function receive(id, packet) {
    if (stopped || departed.has(id) || !packet.length || packet.length > 8000000) return;
    const kind = packet[0],
      body = packet.subarray(1);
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
      const p = JSON.parse(decoder.decode(body)),
        v = p.view;
      if (!v || ![p.x, p.y, v.x, v.y, v.s].every(Number.isFinite) || v.s < 0.1 || v.s > 5) return;
      ui.cursor(id, {
        x: p.x,
        y: p.y,
        view: { x: v.x, y: v.y, s: v.s },
        name: names.get(id) || id.slice(0, 5),
        selected: p.selected,
        editing: !!p.editing,
      });
      return;
    }
    if (kind === 7) {
      send(id, pack(8, body));
      return;
    }
    if (kind === 8) {
      latency.set(id, Date.now() - Number(decoder.decode(body)));
      return;
    }
    if (kind === LEAVE) {
      const leaving = decoder.decode(body);
      if (!valid(leaving) || departed.has(leaving)) return;
      departed.add(leaving);
      forget(leaving);
      broadcast(packet, id);
      return;
    }
    const first = !peers.has(id);
    peers.set(id, Date.now());
    if (kind === PRESENT) {
      const [who, order, serial, name, tool] = JSON.parse(decoder.decode(body));
      if (
        !valid(who) ||
        departed.has(who) ||
        !Number.isSafeInteger(order) ||
        order < 1 ||
        !Number.isSafeInteger(serial) ||
        serial <= (members.get(who)?.serial || 0)
      )
        return;
      highestRank = Math.max(highestRank, order);
      if (typeof name === 'string') names.set(who, name.slice(0, 28));
      const fresh = !members.has(who);
      members.set(who, {
        rank: order,
        serial,
        seen: Date.now(),
        tool: ['er', 'ra', 'noer', 'translater'].includes(tool) ? tool : null,
      });
      // Forward presence once across mixed WebRTC/relay networks.
      for (const other of peers.keys()) {
        if (other !== id && other !== who && (direct.has(id) || direct.has(other))) send(other, packet);
      }
      if (fresh) {
        hello(who);
        dial(who);
      }
    } else if (kind === HELLO) {
      if (ready) {
        if (first || body.length === 1) send(id, presence(me, rank, ++seq));
        const delta = Y.encodeStateAsUpdate(doc, body);
        if (delta.length > 2 || first) {
          const data = new Uint8Array(40 + delta.length);
          const header = new DataView(data.buffer);
          header.setUint32(0, rank);
          header.setUint32(4, highestRank);
          if (nominee) data.set(enc.encode(nominee), 8);
          data.set(delta, 40);
          send(id, pack(SYNC, data));
        }
      }
      if (first) hello(id);
    } else if (kind === SYNC || kind === EDIT) {
      if (!ready && kind === EDIT) {
        hello(id);
        return;
      }
      if (kind === SYNC) {
        const header = new DataView(body.buffer, body.byteOffset);
        const order = header.getUint32(0);
        highestRank = Math.max(highestRank, header.getUint32(4));
        if (!members.has(id)) members.set(id, { rank: order, serial: 0, seen: Date.now() });
        const choice = decoder.decode(body.subarray(8, 40));
        if (!ready && valid(choice)) nominee = choice;
        Y.applyUpdate(doc, body.subarray(40), id);
      } else Y.applyUpdate(doc, body, id);
    }
    status();
  }
  function attach(conn, id) {
    conn.on('open', () => {
      dialing.delete(id);
      if (stopped || departed.has(id) || direct.has(id)) return conn.close();
      direct.set(id, conn);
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
      if (direct.get(id) === conn) direct.delete(id);
      status();
    };
    conn.on('close', close);
    conn.on('error', close);
  }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(room + secret)));
  const prefix =
    'ddb4-' + Array.from(hash.slice(0, 16), (n) => n.toString(16).padStart(2, '0')).join('') + '-';
  function dial(id, bootstrap = false) {
    if (
      stopped ||
      !peer?.open ||
      !valid(id) ||
      direct.has(id) ||
      departed.has(id) ||
      (!bootstrap && me > id) ||
      Date.now() < dialing.get(id)
    )
      return;
    dialing.set(id, Date.now() + 10000);
    attach(peer.connect(prefix + id, { reliable: true }), id);
  }
  // A well-known PeerJS address only redirects newcomers. Reclaim it after
  // a departure. No model or secret lives at this address.
  function discover() {
    if (!peer?.open || stopped) return;
    if (ready && !directory && (leader === me || !direct.size)) {
      const alias = (directory = new Peer(prefix + 'entry', { secure: true }));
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
      conn.on('data', (id) => {
        if (valid(id)) dial(id, true);
        conn.close();
      });
      conn.on('error', () => {});
      setTimeout(() => {
        conn.close();
        if (lookup === conn) lookup = null;
      }, 2500);
    }
  }
  if (window.Peer && window.RTCPeerConnection) {
    try {
      peer = new Peer(prefix + me, { secure: true });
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
  relay = mqtt.connect('wss://broker.hivemq.com:8884/mqtt', {
    reconnectPeriod: 2500,
    connectTimeout: 7000,
    queueQoSZero: false,
    keepalive: 25,
  });
  relay.on('error', () => {});
  relay.on('connect', () => {
    relay.subscribe([address + '/+', topic + 'room/+'], () => {
      announce();
      hello('room');
    });
    status();
  });
  relay.on('message', decode);
  async function decode(path, data) {
    const id = path.split('/').pop();
    if (!valid(id) || data.length > 8000100) return;
    try {
      const bytes = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: data.subarray(0, 12), additionalData: enc.encode(path) },
        key,
        data.subarray(12),
      );
      receive(id, new Uint8Array(bytes));
    } catch {
      /* Ignore unauthenticated public broker traffic. */
    }
  }
  function tick() {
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
      } else hello(id);
    }
    if (!ready) hello('room');
    announce();
    persist();
    if (peer?.disconnected && !peer.destroyed) peer.reconnect();
    status();
    discover();
  }
  const interval = setInterval(tick, 2500);
  snapshotTimer = setInterval(() => publishView().catch(() => {}), 1150);
  if (vaultToken) {
    vaultDirty = ready;
    setTimeout(recover, 3000);
  }

  window.addEventListener('online', tick);
  window.addEventListener('pageshow', tick);
  status();
  return {
    link: link.href,
    announce,
    toolEdit(k, prev, next) {
      if (ready && !stopped) return writeTool(k, prev, next);
    },
    initTools() {
      if (ready) for (const k of channels.keys()) ui.receive(k, toolValue(k));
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
      if (ready && !stopped) broadcast(pack(6, enc.encode(JSON.stringify(p))));
    },
    roster() {
      return [...members.keys()].map((id) => ({
        tool: members.get(id).tool,
        id,
        name: names.get(id) || id.slice(0, 5),
        leader: id === leader,
        ms: latency.get(id),
        direct: direct.has(id),
      }));
    },
    ping() {
      broadcast(pack(7, enc.encode(String(Date.now()))));
    },
    stop() {
      if (stopped) return;
      persist();
      stopped = true;
      for (const id of members.keys()) ui.cursor(id, null);
      viewerKeys.clear();
      clearInterval(snapshotTimer);
      clearTimeout(vaultTimer);
      window.removeEventListener('online', tick);
      window.removeEventListener('pageshow', tick);
      clearInterval(interval);
      clearTimeout(pending);
      const leave = pack(LEAVE, enc.encode(me));
      broadcast(leave);
      send('room', leave);
      directory?.destroy();
      setTimeout(() => {
        peer?.destroy();
        relay.end(true);
        doc.destroy();
      }, 350);
    },
  };
};
