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
    if (!list) map.set(field, list = new Y.Map());
    const key = item => typeof item === 'string' ? item : item.id;
    const prev = new Map((old || []).map(x => [key(x), x]));
    value.forEach((item, index) => {
      const id = key(item);
      let row = list.get(id);
      if (!row && !prev.has(id)) {
        list.set(id, row = new Y.Map());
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
      entries.sort(([a,x],[b,y]) => x.get('_order') - y.get('_order') || (a < b ? -1 : 1));
      result[field] = entries.map(([id, row]) => {
        if (!/^[\w.:-]{1,160}$/.test(id) || id in Object.prototype) throw Error('Invalid id');
        return field === 'childIds' ? id : read(row, depth + 1);
      });
    } else {
      if (value !== null && !['string','number','boolean'].includes(typeof value)) throw Error('Invalid field');
      if (/^(id|.*Id)$/.test(field) && value && (!/^[\w.:-]{1,160}$/.test(value) || value in Object.prototype)) throw Error('Invalid reference');
      if (['type','max','min','totality','exclusivity'].includes(field) && /[<>"'&]/.test(value)) throw Error('Invalid type');
      result[field] = value;
    }
  }
  return result;
}

const random = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2,'0')).join('');
const enc = new TextEncoder();

const HELLO = 1, SYNC = 2, EDIT = 3, LEAVE = 4, PRESENT = 5;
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
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), 'AES-GCM', false, ['encrypt','decrypt']);
  const doc = new Y.Doc();
  const model = doc.getMap('er');
  let base = host ? ui.get() : {};
  if (host) patch(model, {}, base);
  const undo = new Y.UndoManager(model, {trackedOrigins: new Set(['local'])});
  const peers = new Map(), direct = new Map();
  let stopped = false, rendering = false, ready = host, pending, peer, relay, directory, lookup;
  const members = new Map(), dialing = new Map(), departed = new Set();
  const valid = id => /^[a-f0-9]{32}$/.test(id) && id !== me;
  // Logical arrival order avoids relying on the clocks of different devices.
  // Concurrent arrivals break ties by id. Rejoining always gets a new id.
  let rank = host ? 1 : 0, highestRank = rank, seq = 0, leader = null;
  const decoder = new TextDecoder();
  const topic = 'deepdb/v3/' + room + '/';
  const address = topic + me;
  const link = new URL('./', location.protocol === 'file:' ? 'https://deepdbweb.vercel.app/' : location.href);
  link.hash = '/tools/er?join=' + room + '.' + secret;

  function status() {
    if (stopped) return;
    let oldest = rank, chosen = ready ? me : null;
    for (const [id, member] of members) {
      if (member.rank < oldest || (member.rank === oldest && id < chosen)) {
        oldest = member.rank;
        chosen = id;
      }
    }
    leader = chosen;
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
    if (ui.busy()) { pending = setTimeout(render, 70); return; }
    update();
    rendering = true;
    try {
      const first = !ready;
      ui.set(read(model), first);
      base = ui.get();
      if (first) {
        rank = ++highestRank;
        ready = true;
        announce();
      }
      status();
    } catch (e) {
      console.warn('Invalid remote model', e);
      ui.fail();
    } finally { rendering = false; }
  }

  // The fragment secret never goes to the broker. Bind ciphertext to both
  // endpoints and the room. Periodic state vectors repair missed packets.
  async function send(to, bytes) {
    const conn = direct.get(to);
    if (!conn?.open && !relay?.connected) return;
    const target = topic + to + '/' + me;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:enc.encode(target)}, key, bytes);
    const packet = new Uint8Array(12 + cipher.byteLength);
    packet.set(iv);
    packet.set(new Uint8Array(cipher), 12);
    if (conn?.open) {
      try { conn.send(packet); return; } catch { direct.delete(to); }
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
    broadcast(pack(EDIT, bytes), origin);
    if (origin !== 'local' && !pending) pending = setTimeout(() => {
      pending = null;
      render();
    }, 16);
  });
  const hello = id => send(id, pack(HELLO, Y.encodeStateVector(doc)));
  const presence = (id, order, serial) =>
    pack(PRESENT, enc.encode(JSON.stringify([id, order, serial])));
  function announce() {
    if (!ready || stopped) return;
    const message = presence(me, rank, ++seq);
    send('room', message);
    for (const id of direct.keys()) send(id, message);
  }
  function forget(id) {
    members.delete(id);
    peers.delete(id);
    direct.get(id)?.close();
    direct.delete(id);
    status();
  }
  function receive(id, packet) {
    if (stopped || departed.has(id) || !packet.length || packet.length > 8000000) return;
    const kind = packet[0], body = packet.subarray(1);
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
      const [who, order, serial] = JSON.parse(decoder.decode(body));
      if (!valid(who) || departed.has(who) || !Number.isSafeInteger(order) || order < 1 ||
          !Number.isSafeInteger(serial) || serial <= (members.get(who)?.serial || 0)) return;
      highestRank = Math.max(highestRank, order);
      const fresh = !members.has(who);
      members.set(who, {rank: order, serial, seen: Date.now()});
      // Forward presence once across mixed WebRTC/relay networks.
      for (const other of peers.keys()) {
        if (other !== id && other !== who && (direct.has(id) || direct.has(other))) send(other, packet);
      }
      if (fresh) { hello(who); dial(who); }
    } else if (kind === HELLO) {
      if (ready) {
        if (first || body.length === 1) send(id, presence(me, rank, ++seq));
        const delta = Y.encodeStateAsUpdate(doc, body);
        if (delta.length > 2 || first) {
          const data = new Uint8Array(8 + delta.length);
          const header = new DataView(data.buffer);
          header.setUint32(0, rank);
          header.setUint32(4, highestRank);
          data.set(delta, 8);
          send(id, pack(SYNC, data));
        }
      }
      if (first) hello(id);
    } else if (kind === SYNC || kind === EDIT) {
      if (!ready && kind === EDIT) { hello(id); return; }
      if (kind === SYNC) {
        const header = new DataView(body.buffer, body.byteOffset);
        const order = header.getUint32(0);
        highestRank = Math.max(highestRank, header.getUint32(4));
        if (!members.has(id)) members.set(id, {rank: order, serial: 0, seen: Date.now()});
        Y.applyUpdate(doc, body.subarray(8), id);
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
    conn.on('data', data => {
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
  const prefix = 'ddb3-' + Array.from(hash.slice(0,16), n => n.toString(16).padStart(2,'0')).join('') + '-';
  function dial(id, bootstrap = false) {
    if (stopped || !peer?.open || !valid(id) || direct.has(id) || departed.has(id) ||
        (!bootstrap && me > id) || Date.now() < dialing.get(id)) return;
    dialing.set(id, Date.now() + 10000);
    attach(peer.connect(prefix + id, {reliable:true}), id);
  }
  // A well-known PeerJS address only redirects newcomers. Reclaim it after
  // a departure. No model or secret lives at this address.
  function discover() {
    if (!peer?.open || stopped) return;
    if (ready && !directory && (leader === me || !direct.size)) {
      const alias = directory = new Peer(prefix + 'entry', {secure:true});
      alias.on('connection', conn => {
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
      const conn = lookup = peer.connect(prefix + 'entry', {reliable:true});
      conn.on('data', id => { if (valid(id)) dial(id, true); conn.close(); });
      conn.on('error', () => {});
      setTimeout(() => { conn.close(); if (lookup === conn) lookup = null; }, 2500);
    }
  }
  if (window.Peer && window.RTCPeerConnection) {
    try {
      peer = new Peer(prefix + me, {secure:true});
      peer.on('open', discover);
      peer.on('error', () => {});
      peer.on('connection', conn => {
        const id = conn.peer.slice(prefix.length);
        if (!conn.peer.startsWith(prefix) || !valid(id)) return conn.close();
        attach(conn, id);
      });
    } catch { peer = null; }
  }
  relay = mqtt.connect('wss://broker.hivemq.com:8884/mqtt', {
    reconnectPeriod: 2500, connectTimeout: 7000, queueQoSZero:false, keepalive:25
  });
  relay.on('error', () => {});
  relay.on('connect', () => {
    relay.subscribe([address + '/+', topic + 'room/+'], () => { announce(); hello('room'); });
    status();
  });
  relay.on('message', decode);
  async function decode(path, data) {
    const id = path.split('/').pop();
    if (!valid(id) || data.length > 8000100) return;
    try {
      const bytes = await crypto.subtle.decrypt({name:'AES-GCM', iv:data.subarray(0,12), additionalData:enc.encode(path)}, key, data.subarray(12));
      receive(id, new Uint8Array(bytes));
    } catch { /* Ignore unauthenticated public broker traffic. */ }
  }
  function tick() {
    if (stopped) return;
    const cutoff = Date.now() - 10500;
    for (const [id, m] of members) {
      if (m.seen < cutoff) forget(id);
      else dial(id);
    }
    for (const [id, last] of peers) {
      if (last < cutoff) { peers.delete(id); direct.get(id)?.close(); }
      else hello(id);
    }
    if (!ready) hello('room');
    announce();
    if (peer?.disconnected && !peer.destroyed) peer.reconnect();
    status();
    discover();
  }
  const interval = setInterval(tick, 2500);
  window.addEventListener('online', tick);
  window.addEventListener('pageshow', tick);
  status();
  return {
    link: link.href, update, undo,
    stop() {
      if (stopped) return;
      stopped = true;
      window.removeEventListener('online', tick);
      window.removeEventListener('pageshow', tick);
      clearInterval(interval);
      clearTimeout(pending);
      const leave = pack(LEAVE, enc.encode(me));
      broadcast(leave);
      send('room', leave);
      directory?.destroy();
      setTimeout(() => { peer?.destroy(); relay.end(true); doc.destroy(); }, 350);
    }
  };
};
