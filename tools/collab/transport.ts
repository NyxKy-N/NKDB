import { Gunzip } from 'fflate';
type Bytes = Uint8Array<ArrayBuffer>
type Recovery = {iv:Bytes,data:ArrayBuffer,time:number}
type Transfer = {data:Bytes,until:number,seen:Set<number>,gzip:number}
type NetworkConfig = {
  signal?:{host:string,port?:number,path?:string}, stun?:string|string[], credentials?:string, relay?:string
}
declare global { interface Window { deepDBNetwork?: NetworkConfig } }
// A maintenance failure must never roll back a new checkpoint.
let nextSweep=0
function pruneExpired(db:IDBDatabase){
  const now=Date.now()
  if(now<nextSweep)return
  nextSweep=now+86400000
  try{
    const tx=db.transaction('snapshots','readwrite')
    const sweep=tx.objectStore('snapshots').openCursor()
    sweep.onsuccess=()=>{
      const cursor=sweep.result
      if(!cursor)return
      const time=cursor.value?.time
      if(Number.isFinite(time)&&now-time>30*86400000)cursor.delete()
      cursor.continue()
    }
  }catch{ /* Cleanup is optional when storage is closing. */ }
}
// Room keys are never stored. Each checkpoint is useful only with the invite.
export async function checkpoint(room:string, key:CryptoKey, bytes?:Bytes) {
  if (!globalThis.indexedDB) throw Error('Room storage unavailable');
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('deepdb-rooms-v6', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('snapshots');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const params = { name: 'AES-GCM', additionalData: new TextEncoder().encode(room) };
  try {
    if (bytes) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({ ...params, iv }, key, bytes);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('snapshots', 'readwrite');
        const store = tx.objectStore('snapshots');
        store.put({ iv, data, time: Date.now() }, room);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
      pruneExpired(db);
    } else {
      const item = await new Promise<Recovery | undefined>((resolve, reject) => {
        const req = db.transaction('snapshots').objectStore('snapshots').get(room);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      if (item && Date.now() - item.time < 30 * 86400000)
        return new Uint8Array(await crypto.subtle.decrypt({ ...params, iv: item.iv }, key, item.data));
    }
  } finally {
    db.close();
  }
}

const limit = 8000000,
  size = 12000;
async function gzip(bytes:Bytes, Stream:typeof CompressionStream|typeof DecompressionStream) {
  const stream = new Blob([bytes]).stream().pipeThrough(new Stream('gzip')).getReader();
  const chunks:Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const {done,value}=await stream.read();
      if(done)break;
      total += value.length;
      if (total > limit) {
        await stream.cancel();
        throw Error('Payload too large');
      }
      chunks.push(value);
    }
  } finally {stream.releaseLock()}
  return join(chunks,total);
}
// Large seeds and later updates are always eligible for compression. A
// repeated HELLO cannot force an older sender to emit uncompressed chunks.
// Feed short segments so the output limit is checked while inflating, not
// after allocating a buffer sized from the sender's gzip trailer.
function inflateBounded(bytes:Bytes) {
  const chunks:Uint8Array[] = [];
  let total = 0;
  const stream = new Gunzip((chunk) => {
    total += chunk.length;
    if (total > limit) throw Error('Payload too large');
    if (chunk.length) chunks.push(chunk);
  });
  for (let offset = 0; offset < bytes.length; offset += 1024) {
    stream.push(bytes.subarray(offset, offset + 1024), offset + 1024 >= bytes.length);
  }
  return join(chunks,total);
}
function join(chunks:Uint8Array[],total:number){
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}
export async function frames(bytes:Bytes, threshold=4096) {
  if (bytes.length > limit) throw Error('Payload too large');
  if (bytes.length <= threshold) return [bytes];
  let compressed = false;
  if (globalThis.CompressionStream) {
    const data = await gzip(bytes, CompressionStream);
    if (data.length < bytes.length) {
      compressed = true;
      bytes = data;
    }
  }
  const id = crypto.getRandomValues(new Uint32Array(1))[0],
    out = [];
  for (let i = 0; i < bytes.length; i += size) {
    const part = bytes.subarray(i, i + size);
    const frame = new Uint8Array(14 + part.length);
    const h = new DataView(frame.buffer);
    frame[0] = 11;
    frame[1] = +compressed;
    h.setUint32(2, id);
    h.setUint32(6, bytes.length);
    h.setUint32(10, i);
    frame.set(part, 14);
    out.push(frame);
  }
  return out;
}
// PeerJS owns the channel threshold. Share one waiter per channel, wake
// on drain or close and keep a bounded fallback for embedded WebViews.
const drains = new WeakMap<RTCDataChannel,Promise<void>>();
export function waitForDrain(channel:RTCDataChannel) {
  const prior=drains.get(channel);
  if(prior)return prior;
  const pending=new Promise<void>(resolve=>{
    const deadline=performance.now()+1200;
    let timer:ReturnType<typeof setTimeout>;
    function check(){
      clearTimeout(timer);
      if(channel.readyState==='open' && channel.bufferedAmount>131072 && performance.now()<deadline){
        timer=setTimeout(check,24);
        return;
      }
      channel.removeEventListener('bufferedamountlow',check);
      channel.removeEventListener('close',check);
      resolve();
    }
    channel.addEventListener('bufferedamountlow',check);
    channel.addEventListener('close',check);
    check();
  }).finally(()=>drains.delete(channel));
  drains.set(channel,pending);
  return pending;
}
export function assembly() {
  const pool = new Map<string, Transfer>();
  // A replay can arrive after the original completed. Do not allocate a
  // second partial document or schedule repairs for the now "missing" rest.
  const completed = new Map<string, number>();
  function prune() {
    for (const [key, until] of completed) if (until <= Date.now()) completed.delete(key);
    for (const [key, v] of pool) if (v.until < Date.now()) pool.delete(key);
  }
  return {
    prune,
    missing(sender:string, id:number) {
      const transfer = pool.get(sender + ':' + id);
      if (!transfer || transfer.until <= Date.now()) return;
      const indexes = [];
      for (let offset = 0; offset < transfer.data.length && indexes.length < 96; offset += size)
        if (!transfer.seen.has(offset)) indexes.push(offset / size);
      return indexes;
    },
    release(sender:string) {
      for(const key of pool.keys())if(key.startsWith(sender+':'))pool.delete(key);
    },
    async add(sender:string, frame:Bytes, progress?:(id:number,complete:boolean,tail:boolean)=>void) {
      if (frame[0] !== 11) return frame;
      if (frame.length < 15 || frame[1]>1) return;
      const h = new DataView(frame.buffer, frame.byteOffset, frame.length);
      const key = sender + ':' + h.getUint32(2),
        n = h.getUint32(6),
        offset = h.getUint32(10);
      if (n > limit || offset >= n || offset % size || frame.length !== 14 + Math.min(size, n - offset))
        return;
      if ((completed.get(key) ?? 0) > Date.now()) return;
      let v=pool.get(key);
      if (!v || v.until <= Date.now()) {
        if(v)pool.delete(key);
        prune();
        if (pool.size >= 32 || [...pool.values()].reduce((a, v) => a + v.data.length, n) > 32000000) return;
        v = {
          data: new Uint8Array(n),
          until: Date.now() + 30000,
          seen: new Set(),
          gzip: frame[1],
        };
        pool.set(key,v);
      }
      if (v.data.length !== n || v.seen.has(offset) || v.gzip !== frame[1]) return;
      v.seen.add(offset);
      v.data.set(frame.subarray(14), offset);
      const complete=v.seen.size===Math.ceil(n/size);
      // Duplicate and malformed frames must not postpone selective repair.
      progress?.(h.getUint32(2),complete,offset+frame.length-14===n);
      if (!complete) return;
      pool.delete(key);
      if(completed.size>=256)completed.delete(completed.keys().next().value!);
      completed.set(key,Date.now()+6000);
      if (!v.gzip) return v.data;
      return globalThis.DecompressionStream ? gzip(v.data, DecompressionStream) : inflateBounded(v.data);
    },
  };
}

export async function network() {
  const cfg = window.deepDBNetwork || {};
  const peer:{secure:boolean,config?:RTCConfiguration} = { secure: true };
  if (cfg.signal?.host)
    Object.assign(peer, {
      host: cfg.signal.host,
      port: cfg.signal.port || 443,
      path: cfg.signal.path || '/',
    });
  const iceServers:RTCIceServer[] = [
    { urls: cfg.stun || ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
  ];
  if (cfg.credentials)
    try {
      const url = new URL(cfg.credentials, location.href);
      if (url.origin !== location.origin || url.protocol !== 'https:') throw Error();
      const token = sessionStorage.getItem('ddb:vault');
      const headers = new Headers();
      if(token && url.pathname === '/api/turn')headers.set('Authorization','Bearer '+token);
      const res = await fetch(url, {
        headers,
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(2500),
      });
      const { urls, username, credential } = await res.json();
      if (res.ok && Array.isArray(urls) && urls.every((u) => /^turns?:/.test(u)) && username && credential)
        iceServers.push({ urls, username, credential });
    } catch {
      /* Direct and encrypted relay remain available. */
    }
  peer.config = { iceServers, iceCandidatePoolSize: 2 };
  return { peer };
}
export function relayAddress() {
  const relay=window.deepDBNetwork?.relay;
  return relay && /^wss:\/\//.test(relay) ? relay : 'wss://broker.hivemq.com:8884/mqtt';
}
