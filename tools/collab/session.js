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

const HELLO = 1, SYNC = 2, EDIT = 3, END = 4;
const pack = (kind, bytes = []) => {
  const out = new Uint8Array(bytes.length + 1);
  out[0] = kind;
  out.set(bytes, 1);
  return out;
};

window.startCollab = async function (ui, invite) {
  const host = !invite;
  const [room, secret] = invite ? invite.split('.') : [random(), random()];
  const me = host ? 'host' : random();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), 'AES-GCM', false, ['encrypt','decrypt']);
  const doc = new Y.Doc();
  const model = doc.getMap('er');
  let base = host ? ui.get() : {};
  if (host) patch(model, {}, base);
  const undo = new Y.UndoManager(model, {trackedOrigins: new Set(['local'])});
  const peers = new Map(), direct = new Map();
  let stopped = false, rendering = false, ready = host, pending, peer, relay, connecting = false;
  const topic = 'deepdb/v2/' + room + '/';
  const address = topic + me;
  const link = new URL('./', location.protocol === 'file:' ? 'https://deepdbweb.vercel.app/' : location.href);
  link.hash = '/tools/er?join=' + room + '.' + secret;

  function status() {
    if (!stopped) ui.status(ready, peers.size, direct.size, !!relay?.connected);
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
    if (stopped) return;
    if (ui.busy()) { pending = setTimeout(render, 70); return; }
    update();
    rendering = true;
    try {
      const first = !ready;
      ui.set(read(model), first);
      base = ui.get();
      ready = true;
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
  function broadcast(bytes, except) {
    if (!host) return send('host', bytes);
    for (const id of peers.keys()) if (id !== except) send(id, bytes);
  }
  doc.on('update', (bytes, origin) => {
    if (stopped) return;
    if (host || origin === 'local' || origin === undo) broadcast(pack(EDIT, bytes), origin);
    if (origin !== 'local') {
      clearTimeout(pending);
      pending = setTimeout(render, 16);
    }
  });
  const hello = id => send(id, pack(HELLO, Y.encodeStateVector(doc)));
  function receive(id, packet) {
    if (stopped || !packet.length || packet.length > 8000000) return;
    const kind = packet[0], body = packet.subarray(1);
    if (kind === END) {
      peers.delete(id);
      if (!host) ui.ended();
      status();
      return;
    }
    const first = !peers.has(id);
    peers.set(id, Date.now());
    if (kind === HELLO) {
      const delta = Y.encodeStateAsUpdate(doc, body);
      if (delta.length > 2 || !ready || first) send(id, pack(SYNC, delta));
      if (host) hello(id);
    } else if (kind === SYNC || kind === EDIT) {
      Y.applyUpdate(doc, body, id);
    }
    status();
  }
  function attach(conn, id) {
    conn.on('open', () => {
      if (stopped) return conn.close();
      direct.set(id, conn);
      connecting = false;
      hello(id);
      status();
    });
    conn.on('data', data => {
      if (direct.get(id) === conn) decode(address + '/' + id, new Uint8Array(data));
    });
    const close = () => {
      connecting = false;
      if (direct.get(id) === conn) direct.delete(id);
      status();
    };
    conn.on('close', close);
    conn.on('error', close);
  }
  // The signaling server sees only a digest, never the invitation secret.
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(room + secret)));
  const prefix = 'ddb-' + Array.from(hash.slice(0,16), n => n.toString(16).padStart(2,'0')).join('') + '-';
  function dial() {
    if (stopped) return;
    if (host || !peer?.open || connecting || direct.has('host')) return;
    connecting = true;
    attach(peer.connect(prefix + 'host', {reliable:true}), 'host');
  }
  if (window.Peer && window.RTCPeerConnection) {
    try {
      peer = new Peer(prefix + me, {secure:true});
      peer.on('open', dial);
      peer.on('error', () => { connecting = false; });
      peer.on('connection', conn => {
        const id = conn.peer.slice(prefix.length);
        if (!host || !conn.peer.startsWith(prefix) || !/^[a-f0-9]{32}$/.test(id)) return conn.close();
        attach(conn, id);
      });
    } catch { peer = null; }
  }
  relay = mqtt.connect('wss://broker.hivemq.com:8884/mqtt', {
    reconnectPeriod: 2500, connectTimeout: 7000, queueQoSZero:false, keepalive:25
  });
  relay.on('error', () => {});
  relay.on('connect', () => {
    relay.subscribe(address + '/+', () => { if (!host) hello('host'); });
    status();
  });
  relay.on('message', decode);
  async function decode(path, data) {
    const id = path.slice(address.length + 1);
    if ((host ? !/^[a-f0-9]{32}$/.test(id) : id !== 'host') || data.length > 8000100) return;
    try {
      const bytes = await crypto.subtle.decrypt({name:'AES-GCM', iv:data.subarray(0,12), additionalData:enc.encode(path)}, key, data.subarray(12));
      receive(id, new Uint8Array(bytes));
    } catch { /* Ignore unauthenticated public broker traffic. */ }
  }
  const interval = setInterval(() => {
    if (stopped) return;
    for (const [id, last] of peers) if (Date.now() - last > 15000) {
      peers.delete(id);
      direct.get(id)?.close();
    }
    if (!host) { hello('host'); dial(); }
    if (peer?.disconnected && !peer.destroyed) peer.reconnect();
    status();
  }, 3000);
  status();
  return {
    link: host ? link.href : null, update, undo,
    stop() {
      stopped = true;
      clearInterval(interval);
      clearTimeout(pending);
      broadcast(pack(END));
      setTimeout(() => { peer?.destroy(); relay.end(true); doc.destroy(); }, 250);
    }
  };
};
