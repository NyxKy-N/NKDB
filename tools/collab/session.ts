import { incomplete, fragmentWindow } from './integrity.ts';
import {PREVIEW, REGION, TILE, DETAIL_REGION, requestPoint, readPoint, sample, overview,isAddition,type Addition} from './overview.ts';
import {issueTickets,editTicket,type Tickets} from './region-edit.ts';
import { OFFER, ACCEPT, STATE_V2, REPAIR, partitions } from './partitions.ts';
import {Lifecycle} from './lifecycle.ts';
import {sameSnapshot} from './snapshot.ts';
import { checkpoint, frames, assembly, network, relayAddress, waitForDrain } from './transport.ts';
import * as Y from 'yjs';
import mqtt from 'mqtt';

import {partitionReader,read,snapshotEditor,initialSnapshot} from './model-read.ts';

import {patch} from './model-patch.ts';
import {CollabAuditLedger,type AuditTranslate,type CollabAuditJson,type HostImportDecision,type HostImportProposal,type RegionOwnership} from './audit.ts';

import type {PeerLink,PeerNode} from './peer-types';
import type {Cursor,Entry,Room,Runtime,Workspace,Model} from '../../next/room-types';
type Bytes=Uint8Array<ArrayBuffer>;
function owned(bytes:Uint8Array):Bytes {
  return bytes.buffer instanceof ArrayBuffer ? bytes as Bytes : new Uint8Array(bytes);
}
type Shape=Model & Parameters<typeof sample>[0] & {isas?:unknown[]};
type UI=Parameters<Runtime['startCollab']>[0];
declare const window:Window & typeof globalThis & {
  deepMQTT:typeof mqtt, WS:Workspace,
  startCollab(ui:UI,invite?:string):Promise<Room & {
    occupied(id:string):boolean
    auditSummary(t?:AuditTranslate):{markdown:string,json:CollabAuditJson}
    claimRegion(tool:string,targetId:string,ttlMs?:number):{ok:boolean,owner:RegionOwnership}
    releaseRegion(tool:string,targetId:string):boolean
    regionOwner(tool:string,targetId:string):RegionOwnership|null
    setImportApprover(fn:((proposal:HostImportProposal)=>boolean|Promise<boolean>)|null):void
    requireHostImportApproval(enabled:boolean):void
    requestImportApproval(proposal:HostImportProposal):Promise<HostImportDecision>
  }>
};
type Timer=ReturnType<typeof setTimeout>;
type Field={id:string,ref?:string,children?:Field[],pk?:boolean,fk?:boolean,_ord?:number};
type NodeRow=Model & {id:string,kind:string,left?:string,right?:string,children?:NodeRow[]};
type Tool=Model & {tables:{attrs:Field[]}[],collections:{id:string,fields:Field[]}[],root:NodeRow|string,nodes?:NodeRow[]};
type FK={refEntityId?:string,refAttrId?:string};
type Participant={entityId?:string};
type ER=Model & {entities:{id:string,attributes?:Field[],fks?:FK[]}[],relationships:{participants?:Participant[]}[],isas:{parentId:string|null,childIds:string[]}[]};
type Member={rank:number,serial:number,seen:number,stamp?:number|null,tool?:string|null};
type Saved={saved:number,total:number};
type Job={nonce:string,stamp:number,total:number,waiting:Set<string>,promise:Promise<Saved>,local:boolean,finish(timeout?:boolean):void,cancel():void};
type Seed={packet:Uint8Array,rank:number,highestRank:number,nominee:string|null,compact?:Promise<Uint8Array>};
window.deepMQTT = mqtt;
const random = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('');
const enc = new TextEncoder();

const HELLO = 1,
  SYNC = 2,
  EDIT = 3,
  LEAVE = 4,
  PRESENT = 5;
const pack = (kind:number, bytes:ArrayLike<number> = []) => {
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
  const metrics={firstPeerMs:null as number|null,initialSyncMs:null as number|null,previewMs:null as number|null,previewTiles:0,sentFragments:0,receivedFragments:0,sentBytes:0,receivedBytes:0,remoteEdits:0,editorPaints:0,completeBursts:0,joinRetries:0,seedReuses:0,compactSeeds:0,partitionSeeds:0,partitionRepairs:0,partitionReads:0,partitionHits:0,seedApplyMs:0,firstDecodeMs:0,firstPaintMs:0,lastDecodeMs:0,lastPaintMs:0,lastCheckpointEncodeMs:0};
  // TURN discovery is optional. Do not hold the encrypted relay behind a
  // credential endpoint that may be slow or unreachable on this network.
  const rtcConfig=window.Peer && window.RTCPeerConnection ? network() : null;
  let net:Awaited<ReturnType<typeof network>>|undefined;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
  const identityKey = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign', 'verify'],
  );
  const myPublicJwk = await crypto.subtle.exportKey('jwk', identityKey.publicKey);
  const peerKeys = new Map<string, CryptoKey>();
  const peerKeyImports = new Map<string, Promise<CryptoKey | null>>();
  const peerPublicJwks = new Map<string, JsonWebKey>();
  const peerControlSeq = new Map<string, number>();
  let controlSeq = 0;
  let controlSendChain: Promise<void> = Promise.resolve();

  function rememberPeerKey(peerId: string, pubJwk: unknown) {
    if (peerKeys.has(peerId) || peerKeyImports.has(peerId)) return;
    if (!pubJwk || typeof pubJwk !== 'object') return;
    const jwk = pubJwk as JsonWebKey;
    if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || typeof jwk.x !== 'string' || typeof jwk.y !== 'string') return;
    peerPublicJwks.set(peerId, jwk);
    const task = crypto.subtle
      .importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
      .then((imported) => {
        if (!stopped && !peerKeys.has(peerId)) peerKeys.set(peerId, imported);
        return imported;
      })
      .catch(() => null)
      .finally(() => {
        peerKeyImports.delete(peerId);
      });
    peerKeyImports.set(peerId, task);
  }

  function queueControl(kind: number, payload: unknown, deliver: (pkt: Uint8Array) => void) {
    controlSendChain = controlSendChain
      .catch(() => {})
      .then(async () => {
        if (stopped) return;
        const pkt = await signControl(kind, payload);
        if (!stopped) deliver(pkt);
      });
  }

  async function signControl(kind: number, payload: unknown): Promise<Uint8Array> {
    const seq = ++controlSeq;
    const msg = JSON.stringify([kind, me, seq, payload]);
    const sigBuf = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      identityKey.privateKey,
      enc.encode(msg),
    );
    const sig = Array.from(new Uint8Array(sigBuf), (b) => b.toString(16).padStart(2, '0')).join('');
    return pack(kind, enc.encode(JSON.stringify({ seq, payload, sig })));
  }

  async function verifyControl(
    senderId: string,
    kind: number,
    body: Uint8Array,
  ): Promise<{ ok: true; payload: unknown } | { ok: false }> {
    let pub = peerKeys.get(senderId);
    if (!pub && peerKeyImports.has(senderId)) {
      pub = (await peerKeyImports.get(senderId)) || undefined;
    }
    if (!pub) return { ok: false };
    try {
      const parsed = JSON.parse(decoder.decode(body)) as {
        seq?: unknown;
        payload?: unknown;
        sig?: unknown;
      };
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        typeof parsed.seq !== 'number' ||
        !Number.isSafeInteger(parsed.seq) ||
        parsed.seq <= (peerControlSeq.get(senderId) || 0) ||
        typeof parsed.sig !== 'string' ||
        !/^[a-f0-9]{128}$/.test(parsed.sig)
      ) {
        return { ok: false };
      }
      const sigBytes = new Uint8Array(64);
      for (let i = 0; i < 64; i++) sigBytes[i] = parseInt(parsed.sig.slice(i * 2, i * 2 + 2), 16);
      const msg = JSON.stringify([kind, senderId, parsed.seq, parsed.payload]);
      const validSig = await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        pub,
        sigBytes,
        enc.encode(msg),
      );
      if (!validSig) return { ok: false };
      if (parsed.seq <= (peerControlSeq.get(senderId) || 0)) return { ok: false };
      peerControlSeq.set(senderId, parsed.seq);
      return { ok: true, payload: parsed.payload };
    } catch {
      return { ok: false };
    }
  }
  const incoming = assembly();
  // MQTT.js browser transport accepts Uint8Array as a binary payload.
  function publishBytes(topic:string,packet:Bytes) {
    relay.publish(topic,packet as Buffer);
  }
  const partition = partitions(send, incoming.missing);
  let cached:Uint8Array|null|undefined, cacheTimer:Timer|undefined, recoveryTimer:Timer|undefined;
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
  let base:Shape = host ? readEditor() : {};
  // Initialize the host in one CRDT transaction. Per-field transactions were
  // quadratic in accumulated bookkeeping on very large normalized models.
  if (host) doc.transact(() => patch(model, {}, base, false, ui.normalizesInput===true && (base.entities?.length??0)+(base.relationships?.length??0)>=128), 'seed');
  // Independent shared records prevent a table edit from replacing a collection or query.
  const channels = new Map<string,Y.Map<unknown>>();
  const histories = new Map<string,Y.UndoManager>();
  function flatten(k: string, value: Model|null|undefined) {
    if (!value) return {}; const tool=value as Tool;
    if (k === 'noer')
      return {
        ...value,
        collections: tool.collections.map((c) => ({
          ...c,
          fields: (c.fields || []).map((f) => ({ ...f, children: f.children || [] })),
        })),
      };
    if (k !== 'ra') return value;
    const nodes:NodeRow[] = [];
    function visit(n: NodeRow | undefined):string {
      if (!n) return '';
      const { children = [], x, y, bx, by, w, h, ...row } = n;
      nodes.push(row);
      row.left = visit(children[0]);
      row.right = visit(children[1]);
      return row.id;
    }
    return { ...value, root: visit(tool.root as NodeRow), nodes };
  }
  function toolValue(k: string, reset = false) {
    const value = read<Tool>(channels.get(k)!, 0, reset);
    if (
      k === 'translater' &&
      (!Array.isArray(value.tables) || value.tables.some((t) => !Array.isArray(t.attrs)))
    )
      throw Error('Invalid table');
    if (k === 'translater') {
      const priority = (a:Field) => (a.pk ? 0 : a.fk ? 1 : 2);
      for (const row of value.tables)
        row.attrs.sort((a, b) => priority(a) - priority(b) || (a._ord ?? 0) - (b._ord ?? 0));
    }
    if (k === 'ra') {
      const nodes = new Map((value.nodes || []).map((row) => [row.id, row]));
      function expand(id: string, depth = 0):NodeRow|null {
        if (!nodes.has(id) || depth > 48) return null;
        const { left, right, ...row } = nodes.get(id)!;
        nodes.delete(id);
        if (typeof row.kind !== 'string' || row.kind in Object.prototype) throw Error('Invalid operation');
        row.children = [left, right].filter(Boolean).map(
          (child) =>
            expand(child!, depth + 1) || {
              id: 'slot-' + row.id + '-' + (child === left ? 0 : 1),
              kind: 'slot',
              children: [],
            },
        );
        return row;
      }
      value.root = expand(value.root as string) || { id: 'slot0', kind: 'slot', children: [] };
      delete value.nodes;
    }
    if (k === 'noer') {
      if (!Array.isArray(value.collections) || value.collections.some((c) => !Array.isArray(c.fields)))
        throw Error('Invalid collection');
      const ids = new Set(value.collections.map((c) => c.id));
      function clean(f: Field) {
        if (f.ref && !ids.has(f.ref)) f.ref = '';
        f.children?.forEach(clean);
      }
      value.collections.forEach((c) => c.fields?.forEach(clean));
    }
    return value;
  }
  function writeTool(k: string, prev: Model|null|undefined, next: Model|null) {
    const map = channels.get(k)!;
    doc.transact(() => patch(map, flatten(k, prev), flatten(k, next)), 'tool');
    return toolValue(k);
  }
  // Never run editor lifecycle callbacks while Yjs is still dispatching
  // observers. A restore may change every tool in the same transaction.
  const changedTools = new Set<string>();
  const retriesByTool = new Map<string,{attempt:number,timer:Timer}>();
  let delivering = false;
  function deliverTool(k: string) {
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
  function scheduleTool(k: string) {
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
  let erChanged = false, erRevision = 0;
  model.observeDeep(() => {
    erChanged = true;
    ++erRevision;
  });
  const undo = new Y.UndoManager(model, { trackedOrigins: new Set(['local']) });
  const peers = new Map<string,number>(),
    direct = new Map<string,PeerLink>();
  let stopped = false,
    rendering = false,
    ready = host,
    pending:Timer|undefined,
    peer:PeerNode|undefined,
    relay:ReturnType<typeof mqtt.connect>,
    directory:PeerNode|undefined,
    lookup:PeerLink|undefined;
  const members = new Map<string,Member>(),
    dialing = new Map<string,number>(),
    departed = new Set<string>();
  const valid = (id:unknown):id is string => typeof id==="string" && /^[a-f0-9]{32}$/.test(id) && id !== me;
  // Logical arrival order avoids relying on the clocks of different devices.
  // Concurrent arrivals break ties by id. Rejoining always gets a new id.
  let rank = host ? 1 : 0,
    highestRank = rank,
    seq = 0,
    leader:string|null = null;
  const decoder = new TextDecoder();
  const topic = 'deepdb/v6/' + room + '/';
  const address = topic + me;
  const link = new URL('./', location.protocol === 'file:' ? 'https://deepdbweb.vercel.app/' : location.href);
  link.hash = '/tools/er?join=' + room + '.' + secret;

  const nick = () => String(window.WS.json('nickname', '') || me.slice(0, 5)).slice(0, 28);
  const names = new Map<string,string>(),
    latency = new Map<string,number>();
  const jitter=new Map<string,number>(), cursorOrder=new Map<string,number>();
  let cursorSerial=0;
  const viewerKeys = new Map<string,{key:CryptoKey,all:boolean}>();
  let snapshotTimer:Timer|undefined,
    vaultTimer:Timer|undefined,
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
      if (!stopped && viewerKeys.has(code)) publishBytes('deepdb/watch/' + topic, packet);
    }
  }
  // Optional private-server backup. Only the room capability can decrypt it.
  const vaultToken = sessionStorage.getItem('ddb:vault');
  const vaultPath = '/api/projects/room_v6_' + room;
  let vaultVersion = host ? '*' : null;
  async function persist() {
    if (!vaultToken || pending || incomplete(doc) || !ready || !vaultDirty || saving || leader !== me || stopped) return;
    saving = true;
    vaultDirty = false;
    try {
      if (!vaultVersion) {
        await recover();
        if (!vaultVersion || pending || incomplete(doc) || stopped) {
          vaultDirty = true;
          return;
        }
      }
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const cipher = new Uint8Array(
        await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, owned(Y.encodeStateAsUpdate(doc))),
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
  const log = doc.getMap<{raw:string,author:string,label:string,at:number}>('versions-v1');
  const collabMeta = doc.getMap<unknown>('collab-meta-v1');
  const collabRegions = doc.getMap<{ownerPeerId:string,ownerName:string,tool:string,targetId:string,claimedAt:number,expiresAt:number}>('collab-regions-v1');
  const events:Entry[] = [], admins = new Set<string>();
  const audit = new CollabAuditLedger();
  collabRegions.observe((event) => {
    for (const [rKey, change] of event.changes.keys) {
      const idx = rKey.indexOf(':');
      if (idx <= 0) continue;
      const tool = rKey.slice(0, idx), targetId = rKey.slice(idx + 1);
      if (change.action === 'delete') {
        audit.releaseRegion(me, tool, targetId, true);
      } else {
        const entry = collabRegions.get(rKey);
        if (entry && entry.ownerPeerId !== me && entry.expiresAt > Date.now()) {
          audit.claimRegion(entry.ownerPeerId, entry.tool, entry.targetId, entry.ownerName, Math.max(1000, entry.expiresAt - Date.now()));
        }
      }
    }
  });
  let importApprover:((proposal:HostImportProposal)=>boolean|Promise<boolean>)|null = null;
  let hostImportGate = false;
  const isHostImportGateActive = () => hostImportGate || collabMeta.get('hostImportGate') === true;
  function currentModels(reset=false) {
    return Object.fromEntries([['er',read(model,0,reset)],...[...channels].map(([k,map])=>[k,read(map,0,reset)])]);
  }
  function versions(){
    return [...log.entries()].filter(([id,v])=>valid(id) && Number.isSafeInteger(v?.at) &&
      typeof v.raw==='string' && typeof v.author==='string' && typeof v.label==='string')
      .map(([id,{at,author,label}])=>({id,at,author,label})).sort((a,b)=>b.at-a.at || a.id.localeCompare(b.id));
  }
  function capture(label='') {
    const raw=JSON.stringify(currentModels());
    // Repeated manual saves still have a durable barrier and a notification,
    // but do not evict nine distinct recovery points with identical records.
    const history=versions();
    const title=String(label||'').slice(0,80);
    const latest=history[0] && log.get(history[0].id);
    if(latest && latest.raw===raw && latest.label===title && latest.author===nick())return true;
    const size=enc.encode(raw).length;
    if(size>2400000 || Y.encodeStateAsUpdate(doc).length+size>7500000) return false;
    doc.transact(()=>{
      let used=size;
      const at=Math.max(Date.now(),(history[0]?.at||0)+1);
      history.forEach(({id},i)=>{
        used+=enc.encode(log.get(id)!.raw).length;
        if(i>=9 || used>3000000) log.delete(id);
      });
      log.set(random(),{raw,at,author:nick(),label:title});
    },'version');
    return true;
  }
  function versionData(id: string):Record<string,Model> & {er:Model}{
    const raw=log.get(id)?.raw;
    if(typeof raw!=='string' || raw.length>2400000) throw Error('Invalid version');
    const data=JSON.parse(raw);
    window.WS.check(data);
    if(!Array.isArray(data.er?.entities) || !Array.isArray(data.er.relationships) ||
       !Array.isArray(data.translater?.tables) || !Array.isArray(data.noer?.collections) ||
       !Array.isArray(data.ra?.nodes)) throw Error('Invalid version');
    return data;
  }
  // Import is an editor operation, never a room restart. A viewer has no
  // editing session. Bind the confirmation to the visible ER revision, and
  // reject stale confirmations instead of erasing edits made during the picker.
  function replaceER(target:Model, expected:number, label:string) {
    return life.run('import:'+random(), async()=>{
      if(outgoingSave)await outgoingSave.promise;
      function guard(){
        life.assertActive();
        if(stopped || viewsPending() || ui.busy())throw Error('Room unavailable');
        update();
        if(erRevision!==expected)throw Error('ER changed');
      }
      guard();
      if(leader!==me && (isHostImportGateActive() || importApprover)){
        const decision=await audit.requestHostImportApproval({
          proposerPeerId:me,
          proposerName:nick(),
          tool:'er',
          label,
          objectCount:Array.isArray(target.entities)?target.entities.length:0,
          isHost:false
        },importApprover);
        if(!decision.approved)throw Error('Host approval required');
      }
      window.WS.check(target);
      if(!Array.isArray(target.entities)||!Array.isArray(target.relationships)||!Array.isArray(target.isas))
        throw Error('Invalid ER');
      const incoming=target as ER;
      const fields=new Map<string,Set<string>>();
      for(const row of incoming.entities){
        const ids=new Set<string>();
        const stack=[...(row.attributes||[])];
        while(stack.length){
          const field=stack.pop()!;
          ids.add(field.id);
          if(field.children)stack.push(...field.children);
        }
        fields.set(row.id,ids);
      }
      const invalid=incoming.relationships.some(r=>!Array.isArray(r.participants)||r.participants.some(p=>p.entityId&&!fields.has(p.entityId))) ||
        incoming.entities.some(e=>e.fks?.some(f=>f.refEntityId&&(!fields.has(f.refEntityId)||
          f.refAttrId&&!fields.get(f.refEntityId)!.has(f.refAttrId)))) ||
        incoming.isas.some(i=>i.parentId&&!fields.has(i.parentId)||i.childIds.some(id=>!fields.has(id)));
      if(invalid)throw Error('Invalid ER references');
      const before=read<ER>(model,0,true);
      if(sameSnapshot(before,target))return true;
      // Try the exact patch (including reused IDs and Y.Text values) on a
      // private replica. A thrown exception inside a Yjs transaction alone
      // would NOT roll back partial writes.
      const scratch=new Y.Doc();
      try {
        const test=scratch.getMap('er');
        Y.applyUpdate(scratch,Y.encodeStateAsUpdate(doc));
        scratch.transact(()=>patch(test,before,target,true));
        if(!sameSnapshot(read(test,0,true),target))throw Error('Invalid ER roundtrip');
        const size=enc.encode(JSON.stringify(currentModels())).length;
        if(Y.encodeStateAsUpdate(scratch).length+size>7500000)throw Error('Room history full');
      }finally{ scratch.destroy(); }
      if(!capture(label))throw Error('Room history full');
      if(!await save())throw Error('Recovery point unavailable');
      guard();
      regionReaders.clear();
      undo.stopCapturing();
      doc.transact(()=>patch(model,before,target,true),'local');
      undo.stopCapturing();
      audit.recordChange(me,nick(),'er','import',label||'ER import');
      render();
      flush();
      // This write is already visible to peers. Report a disk failure
      // separately rather than retrying the import over their later changes.
      return save();
    });
  }
  function restoreVersion(id: string) {
    return life.run(id, async()=>{
      if(outgoingSave)await outgoingSave.promise;
      life.assertActive();
      return applyVersion(id);
    });
  }
  async function applyVersion(id: string) {
    if(leader!==me || stopped || !ready || incomplete(doc) || ui.busy() || renderFailures || retriesByTool.size) throw Error('Host unavailable');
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
    if(mutation!==guarded || incomplete(doc))throw Error('Concurrent edits');
    life.assertActive();
    const before=currentModels(true);
    // Restoration can preserve the same row and name while replacing its
    // other fields. Tickets from before that boundary no longer authorize edits.
    regionReaders.clear();
    doc.transact(()=>{
      for(const [k,map] of [['er',model],...channels] as const) patch(map,before[k],target[k],true);
    },'restore');
    if(!sameSnapshot(currentModels(),target))throw Error('Restore verification failed');
    deliverTools();
    render();
    flush();
    // The transaction has committed. Persist it independently of transient view errors.
    return save();
  }
  for(const [tool,map] of [['designER',model],...channels] as const) {
    map.observeDeep((changes,tx)=>{
      if(!ready || stopped || tx.origin==='disk' || tx.origin==='vault') return;
      const origin=tx.origin, author=valid(origin) ? names.get(origin) || origin.slice(0,5) : nick();
      const change=changes.find(e=>e.path.length>1) || changes[0];
      const fields=[...(change instanceof Y.YMapEvent ? change.keysChanged : [])];
      const path=change.path;
      const rows=map.get(String(path[0])); const node=rows instanceof Y.Map ? rows.get(String(path[1] || fields[0])) : null;
      const what=[({translater:'translatER',noer:'noER',ra:'designQT'} as Record<string,string>)[tool]||tool, String(node?.get?.('name') || path[1] || ''), (path.length%2 ? path.at(-1) : fields[0] || path.at(-1))].filter(Boolean).join(' · ').slice(0,120);
      const at=Date.now();
      audit.recordChange(valid(origin)?origin:me,author,tool==='designER'?'er':tool,'edit',what);
      if(events[0]?.author===author && events[0].what===what && at-events[0].at<1200) events[0].at=at;
      else events.unshift({at,author,what});
      events.length=Math.min(100,events.length);
    });
  }
  function grant(id: string, enabled: boolean){
    if(leader!==me || !members.has(id))return;
    if(enabled) admins.add(id); else admins.delete(id);
    queueControl(17, [...admins], (pkt) => broadcast(pkt));
  }
  // A preferred host is ephemeral. After they leave, normal succession resumes.
  let nominee:string|null = null;
  function transfer(id: string) {
    if (leader !== me || !members.has(id)) return;
    queueControl(9, id, (pkt) => broadcast(pkt));
    nominee = id;
    status();
  }
  function remove(id: string) {
    if(leader && leader!==me && admins.has(me) && id!==leader && !admins.has(id)){
      const targetLeader = leader;
      queueControl(18, id, (pkt) => send(targetLeader, pkt));
      return;
    }
    if (leader !== me || !members.has(id)) return;
    queueControl(10, id, (pkt) => broadcast(pkt));
    departed.add(id);
    setTimeout(() => forget(id), 250);
  }
  // Include deletions: equal state vectors alone cannot confirm a delete.
  // Local transaction counter for restore barriers. A 32-bit wire stamp
  // is a reconciliation hint and cannot prove that nothing changed.
  let mutation=0;
  let stamp:number|undefined, announceTimer:Timer|undefined, cachedVector:Uint8Array|undefined, rosterTimer:Timer|undefined, repairTimer:Timer|undefined;
  let lastMutation = -Infinity;
  const deferredChecks = new Set<string>();
  const earlyRequests=new Set<string>();
  function checkRevision(id: string) {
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
  let auditTimer:Timer|undefined;
  function auditRevision(){
    if(auditTimer || stopped || !ready)return;
    auditTimer=setTimeout(()=>{
      auditTimer=undefined;
      if(stopped || !ready)return;
      const own=revision(), groups=new Map<number,{count:number,id:string}>();
      let agreement=1;
      for(const [id,m] of members){
        if(m.stamp==null || !Number.isSafeInteger(m.stamp))continue;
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
      if (member.rank < oldest || (member.rank === oldest && chosen && id < chosen)) {
        oldest = member.rank;
        chosen = id;
      }
    }
    const priorLeader=leader;
    leader = nominee && (nominee === me || members.has(nominee)) ? nominee : chosen;
    if(priorLeader!==leader){
      admins.clear();
      if(priorLeader===me)regionReaders.clear();
    }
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
  let structuralAt=-Infinity;
  function update(isTyping = false) {
    if (!ready || rendering || stopped || renderFailures) return false;
    // During camera motion and remote renders compare the borrowed view first.
    // Only the detached snapshot below may become the next CRDT baseline.
    let next:Shape;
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
      structuralAt=performance.now();
      queueMicrotask(()=>{if(!stopped&&batch.length)flush()});
    }
    const removed = (base.entities?.length ?? 0) > (next.entities?.length ?? 0);
    base = next;
    if (removed && !pending) pending = setTimeout(render, 16);
    return true;
  }
  // Bound paint coalescing from the first update; finish early when all
  // known writers contributed. Do not accelerate retries or initial sync.
  const writers=new Set<string>();
  let coalescing=false;
  // A slow tab can split one burst across two paint windows. Keep a short
  // record of the writers already painted, only for small busy rooms.
  let partialUntil=0;
  const paintedWriters=new Set<string>();
  function queuePaint(origin: unknown) {
    if (!pending) {
      // Large models need one layout per concurrent burst, including
      // three-person rooms. One other writer still paints immediately.
      const dense=ready && members.size>=2 && needsPartitions();
      coalescing=ready && (dense || members.size>=5) && valid(origin);
      // The initial document is already complete after assembly. There
      // is no local gesture to coalesce until the editor is unlocked.
      // A local edit does not imply a burst from every peer. Bound the
      // wait to one frame for ordinary rooms, even with inactive members.
      // A local structural edit and remote writes in the same frame
      // frequently fan out across several encrypted broker deliveries.
      // Let a busy room finish the burst before rebuilding the view.
      // The final writer still flushes in a microtask, never at the cap.
      const simultaneous=coalescing && performance.now()-structuralAt<180;
      // Larger bursts can span several broker delivery turns. Give
      // overlapping local structural writes one extra frame in big rooms.
      const delay=simultaneous ? (dense ? 64 : members.size>=8 ? 68 : 48) :
        dense && coalescing ? 32 : document.hidden || members.size>=5 ? 12 : 6;
      pending=setTimeout(render,ready ? delay : 0);
      if(!ready && valid(origin)){
        // Mount the complete seed after this transaction without waiting
        // for the next (potentially background-clamped) timer turn.
        const firstPaint=pending;
        queueMicrotask(()=>{if(!stopped && pending===firstPaint)render()});
      }
    }
    if (!coalescing || !valid(origin) || !members.has(origin)) return;
    writers.add(origin);
    const continuing=performance.now()<partialUntil;
    if(!continuing&&writers.size<members.size)return;
    for(const id of members.keys()){
      if(!writers.has(id)&&!(continuing&&paintedWriters.has(id)))return;
    }
    partialUntil=0;
    paintedWriters.clear();
    coalescing=false;
    metrics.completeBursts++;
    // Do not pay a full timer turn (or a background-tab clamp) when every
    // writer has contributed. Leave pending set until the microtask so other
    // updates in this transaction still coalesce and teardown can cancel it.
    const queued=pending;
    queueMicrotask(()=>{
      if(!stopped && pending===queued)render();
    });
  }
  function render() {
    // Dense editors can spend longer than the burst timeout painting
    // a partial update. Remember its writers until the next broker turn.
    if(coalescing&&(members.size>=5||needsPartitions())){
      const now=performance.now();
      if(now>=partialUntil){
        paintedWriters.clear();
        partialUntil=now+(needsPartitions()?240:80);
      }
      for(const id of writers)paintedWriters.add(id);
    }
    writers.clear();
    coalescing=false;
    clearTimeout(pending);
    pending = undefined;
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
      const decodeStart=performance.now();
      const value = read<ER>(model, 0, true, needsPartitions() ? readRow : undefined);
      if (!Array.isArray(value.entities) || !Array.isArray(value.relationships)) throw Error('Invalid model');
      const ids = new Map(value.entities.map((e) => [e.id, e]));
      const validParticipant=(p:Participant)=>!p.entityId || ids.has(p.entityId);
      for (const [index,r] of value.relationships.entries())
        if (r.participants && !r.participants.every(validParticipant))
          value.relationships[index]={...r,participants:r.participants.filter(validParticipant)};
      const targets = new Map<string,Set<string>>();
      function hasAttribute(id: string, attr: string){
        // Composite keys can point to any nested leaf in an older model.
        // Index only referenced entities and never change their field lists.
        let fields=targets.get(id);
        if(!fields){
          fields=new Set<string>();
          const pending=[ids.get(id)!.attributes||[]];
          while(pending.length){
            for(const field of pending.pop()!){
              fields.add(field.id);
              if(field.children?.length)pending.push(field.children);
            }
          }
          targets.set(id,fields);
        }
        return fields.has(attr);
      }
      const validKey=(f:FK)=>!f.refEntityId || (ids.has(f.refEntityId) &&
        (!f.refAttrId || hasAttribute(f.refEntityId,f.refAttrId)));
      for (const [index,e] of value.entities.entries())
        if (e.fks?.length && !e.fks.every(validKey))
          value.entities[index]={...e,fks:e.fks.filter(validKey)};
      for (const [index,i] of (value.isas || []).entries()) {
        const parentId=i.parentId && ids.has(i.parentId) ? i.parentId : null;
        value.isas[index]={...i,parentId,childIds:i.childIds.filter(id=>ids.has(id))};
      }
      validated = true;
      const paintStart=performance.now();
      ui.set(value, first);
      metrics.lastDecodeMs=Math.round(paintStart-decodeStart);
      metrics.lastPaintMs=Math.round(performance.now()-paintStart);
      lastPaint=performance.now();
      if(first){
        metrics.firstDecodeMs=metrics.lastDecodeMs;
        metrics.firstPaintMs=metrics.lastPaintMs;
      }
      metrics.editorPaints++;
      // A regular remote delta alters very few rows. Keep independent
      // baseline rows whose value already matches the normalized view.
      base = ui.normalizesInput===true && ui.peek && needsPartitions()
        ? (first ? initialSnapshot(ui.peek(), value) : snapshotEditor(ui.peek(), base))
        : readEditor();
      if (first) {
        for (const k of channels.keys()) ui.receive(k, toolValue(k));
        // A checkpoint can open before discovery on a slow network. Its owner
        // must never outrank the live room simply because no reply arrived yet.
        rank = highestRank ? ++highestRank : (highestRank = 1000000);
        doc.off('afterTransaction', initialChange);
        doc.on('update', changed);
        ready = true;
        earlyRequests.clear();
        metrics.initialSyncMs=Math.round(performance.now()-started);
        queueMicrotask(mergeCache);
        if (deferredChecks.size) {
          for (const id of deferredChecks) if (!departed.has(id)) hello(id);
          deferredChecks.clear();
        }
        announce();
      }
      renderFailures = 0;
      if (dirty) scheduleCheckpoint();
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
  const turns = new Set<string>(),
    retries = new Map<string,number>(),
    leases = new Map<string,{ids:string[],serial:number,until:number}>();
  let held:string|string[] = '',
    pulse:Timer|undefined,
    leaseSeq = 0;
  function lease(id: string|string[]) {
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
  function occupied(id: string) {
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
  const prepared = new WeakMap<Uint8Array,ReturnType<typeof frames>>();
  async function send(to: string, bytes: Uint8Array) {
    try {
      if (bytes.length <= 4096) return await transmit(to, bytes);
      let pendingFrames = prepared.get(bytes);
      if (!pendingFrames) {
        pendingFrames = frames(owned(bytes));
        prepared.set(bytes, pendingFrames);
        pendingFrames.catch(() => prepared.delete(bytes));
      }
      const parts = await pendingFrames;
      if (bytes[0]===STATE_V2) partition.remember(to,parts);
      // A room seed is self-indexed. Pipeline a small window over the relay
      // while retaining sequential delivery and backpressure on a data channel.
      for(let pos=0;pos<parts.length;){
        const windowSize=fragmentWindow(bytes[0]===STATE_V2,!!direct.get(to)?.open,relay?.stream?.writableLength??0);
        if(stopped||departed.has(to))return;
        if(windowSize===1)await transmit(to,parts[pos]);
        else await Promise.all(parts.slice(pos,pos+windowSize).map(frame=>transmit(to,frame)));
        pos+=windowSize;
      }
    } catch {
      if (!stopped) ui.networkError?.();
    }
  }
  let lastCursor:string|undefined, lastCursorAt=0, cursorFrame=0, cursorTimer:Timer|0=0, latestCursor:Omit<Cursor,'name'>|null;
  // Collapse bursts per sender before touching the DOM. Document updates
  // and drag leases are processed immediately, even in a background tab.
  const cursorInbox = new Map<string,Cursor>();
  const outgoingCursors = new Map<string,Uint8Array|null>();
  // At most one encryption in flight per peer. Replace queued positions,
  // never edit messages, while a connection is busy.
  // Share one encrypted publication when all recipients use the relay.
  // Keep individual delivery for mixed rooms to avoid duplicating traffic.
  function relayFanout(){
    return peers.size>=2 && direct.size===0 && relay?.connected;
  }
  async function sendCursor(id: string, packet: Uint8Array|null|undefined){
    if(!packet)return;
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
    let period=peers.size>=5?50:1000/30;
    for(const id of peers.keys()){
      const queue=direct.get(id)?.dataChannel?.bufferedAmount??relay?.stream?.writableLength??0;
      const delay=(latency.get(id)??0)+2*(jitter.get(id)??0);
      if(queue>65536||delay>240){period=1000/15;break}
      if(delay>110||queue>16384)period=Math.max(period,50);
    }
    const wait=period-(now-lastCursorAt);
    if(lastCursorAt&&wait>0){
      cursorTimer=setTimeout(()=>{cursorTimer=0;publishCursor()},Math.ceil(wait));
      return;
    }
    lastCursor=text;
    lastCursorAt=now;
    const packet=pack(6,enc.encode(JSON.stringify({...latestCursor,seq:++cursorSerial})));
    if(relayFanout())sendCursor('room',packet);
    else for(const id of peers.keys())sendCursor(id,packet);
  }
  async function transmit(to: string, bytes: Uint8Array) {
    const conn = direct.get(to);
    if (!conn?.open && !relay?.connected) return;
    // Presence is transient. Do not spend encryption work on a saturated link.
    if (bytes[0]===6 && conn?.open && conn.dataChannel?.bufferedAmount>262144) return;
    const target = topic + to + '/' + me;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: enc.encode(target) },
      key,
      owned(bytes),
    );
    const packet = new Uint8Array(12 + cipher.byteLength);
    packet.set(iv);
    packet.set(new Uint8Array(cipher), 12);
    if (conn?.open) {
      try {
        const channel = conn.dataChannel;
        if (channel?.bufferedAmount > 262144) {
          if (bytes[0] === 6) return;
          await waitForDrain(channel);
          if (channel.bufferedAmount > 524288) throw Error('Congestion');
        }
        if (direct.get(to)!==conn || !conn.open) throw Error('Connection replaced');
        conn.send(packet);
        if(bytes[0]===11)metrics.sentFragments++;
        metrics.sentBytes+=packet.byteLength;
        return;
      } catch {
        if(direct.get(to)===conn){
          direct.delete(to);
          turns.delete(to);
        }
      }
    }
    if (relay?.connected){
      publishBytes(target, packet);
      if(bytes[0]===11)metrics.sentFragments++;
      metrics.sentBytes+=packet.byteLength;
    }
  }
  // Direct neighbours exchange changes even when the creator has gone.
  // Yjs drops duplicate updates, including those received through a bridge.
  function broadcast(bytes: Uint8Array, except?: string) {
    for (const id of peers.keys()) if (id !== except) send(id, bytes);
  }
  let batch:Uint8Array[] = [],
    batchTimer:Timer|undefined,
    localTimer:Timer|undefined,
    dirty = false,
    writing:Promise<boolean>|null = null,
    savedAt = 0,
    saveFailed = false, saveReason = "";
  let lastPaint=-Infinity, saveDeadline=0;
  // Encoding a full checkpoint on a dense room can consume multiple
  // frames. Avoid running it between the last incoming delta and its paint.
  // Never move the deadline on a subsequent edit. Manual saves, tab hide
  // and teardown bypass this scheduler.
  function scheduleCheckpoint() {
    // During initial decode changed() can run hundreds of ms before
    // the guest can edit. Start the deadline at the validated first
    // paint instead; render() schedules the dirty checkpoint at ready.
    if(!ready||localTimer!==undefined)return;
    saveDeadline=performance.now()+1200;
    // A dense first paint is frequently followed by a burst of edits.
    // Avoid encoding the same seed twice while the UI is accepting input.
    // Keep the 1200 ms deadline and immediate lifecycle/manual flushes.
    const settling=needsPartitions()&&performance.now()-lastPaint<100
    localTimer=setTimeout(checkpointWhenSettled,settling?720:300);
  }
  function checkpointWhenSettled(){
    localTimer=undefined;
    if(stopped||!dirty||!ready)return;
    const now=performance.now();
    if(now<saveDeadline && !document.hidden && needsPartitions() &&
       (pending || batch.length || now-lastMutation<280 || now-lastPaint<240)){
      localTimer=setTimeout(checkpointWhenSettled,Math.min(120,saveDeadline-now));
      return;
    }
    void save();
  }
  function save() {
    if (!ready) return Promise.resolve(false);
    if (writing) return writing;
    if (!dirty) return Promise.resolve(true);
    writing = (async () => {
      try {
        do {
          dirty = false;
          const before=performance.now();
          const bytes=owned(Y.encodeStateAsUpdate(doc));
          metrics.lastCheckpointEncodeMs=Math.round(performance.now()-before);
          await checkpoint(room, key, bytes);
          savedAt = Date.now();
          saveFailed = false;
          saveReason = "";
        } while (dirty);
        return true;
      } catch(error) {
        dirty = true;
        life.note('CHECKPOINT_FAILED');
        saveFailed = true;
        saveReason=error instanceof DOMException?error.name:'Unavailable';
        return false;
      }
    })().finally(() => { writing = null; if(!stopped)ui.checkpointChanged?.(); });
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
    batchTimer = undefined;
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
  function initialChange(tx: Y.Transaction) {
    if (tx.changed.size || tx.deleteSet.clients.size) changed(null, tx.origin);
  }
  if (host) doc.on('update', changed);
  else doc.on('afterTransaction', initialChange);
  function changed(bytes: Uint8Array|null, origin: unknown) {
    if (stopped) return;
    ++mutation;
    stamp = cachedVector = seed = largeSeed = undefined;
    if(origin==='local' && !peers.size)primeInvitation()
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
    scheduleCheckpoint();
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
  const hello = (id:string) => send(id, pack(HELLO, stateVector()));
  const presence = (id:string, order:number, serial:number) =>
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
          id === me ? myPublicJwk : peerPublicJwks.get(id),
        ]),
      ),
    );
  // A single late subscriber only needs one copy of our presence.
  // Keep the independent revision timer for existing peers. A concurrent
  // heartbeat already reaches the entire roster and cancels this reply.
  const rosterRequests=new Set<string>();
  function replyRoster(id:string,wait:number){
    rosterRequests.add(id);
    rosterTimer ??= setTimeout(()=>{
      rosterTimer=undefined;
      const single=rosterRequests.size===1 ? rosterRequests.values().next().value : undefined;
      rosterRequests.clear();
      if(stopped||!ready)return;
      if(single && relay?.connected && !direct.size){
        if(!departed.has(single))void send(single,presence(me,rank,++seq));
      }else announce();
    },wait);
  }
  function announce() {
    if (!ready || stopped) return;
    // The full presence includes the current revision. Do not follow an
    // initial sync or heartbeat with the same pending revision announcement.
    clearTimeout(announceTimer);
    clearTimeout(rosterTimer);
    rosterRequests.clear();
    rosterTimer = undefined;
    const message = presence(me, rank, ++seq);
    send('room', message);
    for (const id of direct.keys()) send(id, message);
  }
  function forget(id: string) {
    deferredChecks.delete(id);
    earlyRequests.delete(id);
    if(previewSender===id){
      previewSender=undefined;
      requestAt=0;
      for(const request of inflightNames.values())if(request.owner===id)request.finish(null);
    }
    regionReaders.delete(id);
    audit.releasePeerRegions(id);
    const staleRegions: string[] = [];
    collabRegions.forEach((v, k) => { if (v?.ownerPeerId === id) staleRegions.push(k); });
    if (staleRegions.length) {
      doc.transact(() => { for (const k of staleRegions) collabRegions.delete(k); }, 'local');
    }
    partition.release(id);
    incoming.release(id);
    inFlight.delete(id);
    admins.delete(id);
    inboundSaves.delete(id);
    cursorInbox.delete(id);
    ui.cursor(id, null);
    leases.delete(id);
    turns.delete(id);
    retries.delete(id);
    names.delete(id);
    latency.delete(id);jitter.delete(id);cursorOrder.delete(id);
    if (nominee === id) nominee = null;
    members.delete(id);
    peers.delete(id);
    direct.get(id)?.close();
    direct.delete(id);
    status();
  }
  // A manual save is a barrier. Peers confirm only after their encrypted
  // IndexedDB transaction commits. Exchange missing Yjs structs on mismatch.
  const inboundSaves = new Map<string,Map<string,{at:number,writing:boolean,committed:boolean}>>();
  let outgoingSave:Job|null;
  function saveTogether(label?: string, restored=false):Promise<Saved> {
    if (life.restoring || !ready || stopped || incomplete(doc) || renderFailures || retriesByTool.size) return Promise.reject(Error('Room unavailable'));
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
    let resolve!:(result:Saved)=>void, reject!:(e:Error)=>void, timer:Timer,retry:Timer;
    const promise = new Promise<Saved>((ok, no) => { resolve = ok; reject = no; });
    const job:Job = outgoingSave = { nonce, stamp: revision(), total, waiting, promise, local: false, finish, cancel };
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
    function requestMissing(delay: number){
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
  function saveMessage(id: string, kind: number, body: Uint8Array) {
    if (!ready || !members.has(id) || body.length < 32) return;
    const nonce = decoder.decode(body.subarray(0, 32));
    if (!valid(nonce)) return;
    const payload = body.subarray(32);
    const reply = (type:number, bytes:Uint8Array = new Uint8Array()) => {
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
      if(requests.size>=64)requests.delete(requests.keys().next().value!);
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
    save().then(async ok=>{
      const current=()=>!stopped&&inboundSaves.get(id)===requests&&requests.get(nonce)===entry;
      if(!current())return;
      let committed=ok&&!incomplete(doc);
      const name=names.get(id)||id.slice(0,5);
      if(committed&&ui.persistSharedSave){
        try {committed=await ui.persistSharedSave(name);}
        catch {committed=false;}
        if(!current())return;
      }
      entry.writing=false;
      if(committed){
        entry.committed=true;
        reply(16);
      }else requests.delete(nonce);
      ui.saved?.(name, committed);
    });
  }
  // Guests joining together ask for the same document. Reuse the
  // encoded snapshot and its compressed frames only while the revision
  // and election metadata still match. Encryption remains per recipient.
  let seed:Seed|undefined, seedTimer:Timer|undefined, largeSeed:Seed|undefined, largeTimer:Timer|undefined;
  const inFlight = new Map<string,{until:number}>();
  function needsPartitions(){
    const size=(value:unknown)=>value instanceof Y.Map ? value.size : 0;
    const n=(size(model.get('entities'))||0)+(size(model.get('relationships'))||0);
    return n>=128 || [...channels.values()].some(map=>
      (size(map.get('collections')) || size(map.get('tables')) || size(map.get('nodes')) || 0)>=128);
  }
  // The incomplete guest never submits a Y.Doc. Only the leader may
  // commit the field, against an exact identity and value from its tile.
  const LIVE_TILE=26, RENAME_REGION=27, REGION_RESULT=28, INSERT_TILE=29;
  type Grant={until:number,next:number,left:number,tiles:Map<number,Tickets>,responses:Map<number,Uint8Array>};
  const regionReaders=new Map<string,Grant>();
  const previews=new WeakMap<object,Uint8Array>();
  const inflightNames=new Map<number,{owner:string,finish:(ok:boolean|null)=>void}>();
  let commandSerial=0;
  function submitRegionEdit(owner:string,region:number,key:string,name:string|[number,number]|Addition):Promise<boolean|null>{
    if(stopped||ready||pending||owner!==previewSender||!partition.expecting(owner)||
      (typeof name==='string'&&(!name.trim()||name.length>128))||inflightNames.size>=8)return Promise.resolve(false);
    const serial=++commandSerial;
    return new Promise(resolve=>{
      const finish=(ok:boolean|null)=>{
        clearTimeout(timer);
        inflightNames.delete(serial);
        resolve(ok);
      };
      const timer=setTimeout(()=>finish(null),4000);
      inflightNames.set(serial,{owner,finish});
      void send(owner,pack(RENAME_REGION,enc.encode(JSON.stringify([serial,region,key,name])))).catch(()=>finish(null));
    });
  }
  function applyRegionEdit(peer:string,region:number,key:string,name:string|[number,number]|Addition){
    const grant=regionReaders.get(peer);
    const tiles=grant?.tiles.get(region);
    if(!tiles||!grant||grant.until<performance.now()||leader!==me||!ready||
       life.restoring||incomplete(doc)||renderFailures||ui.busy())return false;
    return editTicket(model,tiles,region,key,name,id=>
      occupied(id)||(Array.isArray(held)?held.includes(id):held===id));
  }
  let previewSender:string|undefined,requestAt=0;
  // The host has not consumed its own Yjs seed, so its first remote
  // delta otherwise pays for decoding and validating every row at once.
  // Warm the same immutable row cache in bounded idle slices while the
  // first guests assemble their seed. Stop on any transaction or local
  // interaction, and never keep a separate cache or a second model copy.
  let warming:number|undefined, warmAttempted=false;
  function warmHostRows() {
    if(!host || warmAttempted || !ui.normalizesInput || !globalThis.requestIdleCallback ||
       stopped || pending || renderFailures || metrics.partitionReads)return;
    const generation=mutation;
    warmAttempted=true;
    function* candidates() {
      for(const field of ['entities','relationships']){
        const rows=model.get(field);
        if(rows instanceof Y.Map)yield* rows.values();
      }
    }
    const rows=candidates();
    function slice(budget:IdleDeadline){
      warming=undefined;
      if(stopped || pending || mutation!==generation || ui.busy())return;
      const until=performance.now()+Math.min(5,budget.timeRemaining()-1);
      try {
        while(performance.now()<until){
          const {value,done}=rows.next();
          if(done || !(value instanceof Y.Map))return;
          readRow(value);
        }
      } catch {
        // The authoritative render path still validates the whole graph.
        return;
      }
      warming=requestIdleCallback(slice);
    }
    warming=requestIdleCallback(slice);
  }
  function partitionSeed(){
    if(largeSeed && largeSeed.rank===rank && largeSeed.highestRank===highestRank && largeSeed.nominee===nominee){
      metrics.seedReuses++
      return largeSeed.packet
    }
    // Rank changes during a join burst only change the header. The
    // mutation hook drops both seed caches before any new edit is read.
    const packet=seedHeader(STATE_V2,largeSeed?.packet.subarray(41) ?? Y.encodeStateAsUpdateV2(doc))
    largeSeed={packet,rank,highestRank,nominee}
    clearTimeout(largeTimer)
    largeTimer=setTimeout(()=>{largeSeed=undefined},3500)
    return packet
  }
  // Prime one invitation during the idle period before the first peer
  // connects. changed() invalidates the seed synchronously on any mutation.
  let primeTimer:Timer|undefined, primed=false
  function primeInvitation(){
    if(!host||primed||members.size||!needsPartitions())return
    clearTimeout(primeTimer)
    primeTimer=setTimeout(()=>{
      if(stopped||members.size||largeSeed||ui.busy()||pending||document.hidden)return
      primed=true
      try{
        const packet=partitionSeed()
        const work=frames(owned(packet))
        prepared.set(packet,work)
        work.catch(()=>prepared.delete(packet))
      }catch{largeSeed=undefined}
    },80)
  }
  async function sendPartitions(id: string){
    if (!ready || stopped || departed.has(id) || incomplete(doc)) return;
    if ((inFlight.get(id)?.until ?? 0) > performance.now()) return;
    const token={until:performance.now()+1200};
    inFlight.set(id,token);
    try {
      // The preview has no Yjs state and is never persisted. Send it first
      // so the guest can inspect the graph while we encode the complete seed.
      if(ui.overview && !pending && !renderFailures){
        try {
          const hint=previews.get(base) ?? sample(base);
          if(hint){
            previews.set(base,hint);
            // A retry must not silently invalidate a live edit in progress.
            if((regionReaders.get(id)?.until??0)<=performance.now())
              regionReaders.set(id,{until:performance.now()+15000,next:0,left:8,tiles:new Map(),responses:new Map()});
            await send(id,hint);
          }
        } catch { /* Optional hints never block the authoritative seed. */ }
      }
      if(stopped || departed.has(id) || inFlight.get(id)!==token)return;
      const packet=partitionSeed()
      metrics.partitionSeeds++;
      await send(id,packet);
      warmHostRows();
    }finally{
      if(inFlight.get(id)===token)inFlight.delete(id);
    }
  }
  function seedHeader(kind: number, delta: Uint8Array){
    const packet = new Uint8Array(41 + delta.length);
    packet[0] = kind;
    const header = new DataView(packet.buffer, 1);
    header.setUint32(0, rank);
    header.setUint32(4, highestRank);
    if (nominee) packet.set(enc.encode(nominee), 9);
    packet.set(delta, 41);
    return packet;
  }
  function seedPacket(vector: Uint8Array, first: boolean) {
    const empty = vector.length === 1 && vector[0] === 0;
    if (empty && incomplete(doc)) return;
    if (empty && seed && seed.rank === rank && seed.highestRank === highestRank && seed.nominee === nominee) {
      metrics.seedReuses++;
      return seed.packet;
    }
    const delta = empty && seed ? seed.packet.subarray(41) : Y.encodeStateAsUpdate(doc, vector);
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
  // A retry still uses the original packet for older gzip-less WebViews.
  async function sendSeed(id: string, packet: Uint8Array, first: boolean) {
    if (!first || packet!==seed?.packet || packet.length<=512 || packet.length>4096 ||
        !globalThis.CompressionStream) return send(id,packet);
    const cached=seed;
    const compact=await (cached.compact ??= frames(owned(packet),512)
      .then(([frame])=>frame.length<packet.length ? frame : packet,()=>packet));
    if(stopped || departed.has(id))return;
    if(compact!==packet)metrics.compactSeeds++;
    return send(id,compact);
  }
  function receive(id: string, packet: Uint8Array, roomMessage=false) {
    if (!peers.has(id) && peers.size >= 64) return;
    if (stopped || departed.has(id) || !packet.length || packet.length > 8000000) return;
    const kind = packet[0],
      body = packet.subarray(1);
    if(kind===REGION_RESULT){
      if(roomMessage||body.length!==5||body[4]>1)return;
      const result=inflightNames.get(new DataView(body.buffer,body.byteOffset,5).getUint32(0));
      if(result?.owner===id)result.finish(body[4]===1);
      return;
    }
    if(kind===RENAME_REGION){
      if(roomMessage||body.length>1536||!regionReaders.has(id))return;
      let raw;
      try{raw=JSON.parse(decoder.decode(body))}catch{return}
      if(!Array.isArray(raw)||raw.length!==4)return;
      const [serial,region,key,name]=raw;
      if(!Number.isInteger(serial)||serial<1||serial>0xffffffff||!Number.isInteger(region)||region<1||region>0xffffffff||
         typeof key!=='string'||!key||key.length>96)return;
      if(Array.isArray(name)){
        if(name.length!==2||!name.every(v=>Number.isSafeInteger(v)&&Math.abs(v)<=10000000))return;
      }else if(!isAddition(name)&&(typeof name!=='string'||!name.trim()||
         name.length>128||/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(name)))return;
      const reply=new Uint8Array(5);
      new DataView(reply.buffer).setUint32(0,serial);
      reply[4]=applyRegionEdit(id,region,key,Array.isArray(name)?[name[0],name[1]]:name)?1:0;
      void send(id,pack(REGION_RESULT,reply));
      return;
    }
    if(kind===REGION){
      const grant=regionReaders.get(id),now=performance.now();
      if(roomMessage||!grant||grant.until<now||grant.next>now||!grant.left||pending||renderFailures)return;
      const centre=readPoint(body);
      if(!centre)return;
      grant.next=now+180;
      grant.left--;
      // Retries with the same ID must not refresh ticket coordinates silently.
      const existing=centre.requestId&&grant.responses.get(centre.requestId);
      if(existing){void send(id,existing);return}
      const tile=sample(base,centre);
      if(tile&&centre.requestId&&[0x4e4b80,0x4e4b81,DETAIL_REGION].includes(centre.requestId>>>8)&&leader===me&&ready&&!incomplete(doc)){
        const info=overview(tile.subarray(1));
        if(info?.names){
          grant.tiles.set(centre.requestId,issueTickets(model,info));
          tile[0]=(centre.requestId>>>8)===DETAIL_REGION?INSERT_TILE:LIVE_TILE;
          grant.responses.set(centre.requestId,tile);
        }
      }
      if(tile)void send(id,tile);
      return;
    }
    if(kind===TILE||kind===LIVE_TILE||kind===INSERT_TILE){
      if(!roomMessage && id===previewSender && !ready && !pending && partition.expecting(id)){
        const tile=overview(body);
        if(tile){
          const region=tile.requestId;
          if(kind===INSERT_TILE&&region&&(region>>>8)===DETAIL_REGION&&tile.names)
            tile.insert=(key,action)=>submitRegionEdit(id,region,key,action);
          if(kind!==TILE&&region&&tile.names)tile.rename=(key,name)=>submitRegionEdit(id,region,key,name);
          if(kind!==TILE&&region&&[0x4e4b81,DETAIL_REGION].includes(region>>>8)&&tile.names?.length&&
             ((region>>>8)===DETAIL_REGION||tile.names.length===tile.nodes.length))
            tile.move=(key,x,y)=>submitRegionEdit(id,region,key,[x,y]);
          ui.tile?.(tile);metrics.previewTiles++
        }
      }
      return;
    }
    if (kind === PREVIEW) {
      if (!roomMessage && !ready && !pending && ui.overview && !previewSender && partition.expecting(id)) {
        const hint=overview(body);
        if (hint) {
          previewSender=id;
          // A replacement leader can seed the same guest after a disconnect.
          // Keep the original panel and its queued edits. Only future region
          // reads follow the new peer. Existing edit grants stay peer-bound.
          if(metrics.previewMs!==null)return;
          ui.overview(hint,(x,y,requestId)=>{
            const now=performance.now(),owner=previewSender;
            if(stopped||ready||pending||now<requestAt||!owner||!partition.expecting(owner))return;
            const request=requestPoint(x,y,requestId);
            if(request){requestAt=now+200;void send(owner,request)}
          });
          metrics.previewMs=Math.round(performance.now()-started);
        }
      }
      return;
    }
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
      if(id!==leader || body.length>4096) return;
      void verifyControl(id, 17, body).then((res) => {
        if (!res.ok || stopped || id !== leader) return;
        const list = res.payload;
        if(Array.isArray(list) && list.length<=64 && list.every(x=>typeof x==='string' && (x===me || valid(x)))){
          admins.clear();
          list.forEach(x=>admins.add(x));
        }
      });
      return;
    }
    if(kind===18){
      if(body.length>1024 || leader!==me || !admins.has(id))return;
      void verifyControl(id, 18, body).then((res) => {
        if (!res.ok || stopped || leader !== me || !admins.has(id)) return;
        const target = res.payload;
        if(typeof target==='string' && valid(target) && !admins.has(target)) remove(target);
      });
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
      void verifyControl(id, kind, body).then((res) => {
        if (!res.ok || stopped || id !== leader) return;
        const target = res.payload;
        if (typeof target !== 'string') return;
        if (kind === 9) {
          if (target === me || members.has(target)) nominee = target;
          status();
        } else if (target === me) ui.removed();
        else if (valid(target)) {
          departed.add(target);
          forget(target);
        }
      });
      return;
    }
    if (kind === 6) {
      if (!members.has(id)||body.length>8192) return;
      const p = JSON.parse(decoder.decode(body)),
        v = p?.view;
      if (!v || ![p.x, p.y, v.x, v.y, v.s].every(Number.isFinite) || v.s < 0.1 || v.s > 5) return;
      if(p.seq!==undefined){
        if(!Number.isSafeInteger(p.seq)||p.seq<=(cursorOrder.get(id)??0))return;
        cursorOrder.set(id,p.seq)
      }else if(cursorOrder.has(id))return;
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
      if (members.has(id)&&Number.isFinite(ms) && ms >= 0 && ms < 120000) {
        const previous=latency.get(id)??ms;
        latency.set(id,Math.round(previous*.75+ms*.25));
        jitter.set(id,.75*(jitter.get(id)??0)+.25*Math.abs(ms-previous));
      }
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
      const [who, order, serial, name, tool, remoteStamp, pubJwk] = JSON.parse(decoder.decode(body));
      const previous = members.get(who);
      if (
        !valid(who) ||
        who === me ||
        departed.has(who) ||
        !Number.isSafeInteger(order) ||
        order < 1 ||
        order > 10000000 ||
        (!members.has(who) && members.size >= 64) ||
        !Number.isSafeInteger(serial) ||
        serial <= (previous?.serial || 0) ||
        // Prevent serial poisoning (e.g. MAX_SAFE_INTEGER) and leader/rank spoofing
        (previous?.serial && serial > previous.serial + 10000) ||
        (previous && order < previous.rank) ||
        (!previous && order === 1 && (host || (!!leader && leader !== me && members.get(leader)?.rank === 1))) ||
        (who !== id && (who === leader || !members.has(id)))
      )
        return;
      if (pubJwk && (who === id || members.has(id))) {
        rememberPeerKey(who, pubJwk);
      }
      highestRank = Math.max(highestRank, order);
      if (typeof name === 'string') names.set(who, name.slice(0, 28));
      // A seed may arrive before the first presence. Its provisional
      // rank is enough for election, but must not suppress a direct dial.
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
        replyRoster(id, 40);
      // Only the elected host responds to an empty room-wide vector.
      // Targeted HELLO remains available when the leader is unreachable.
      if (ready && !(roomMessage && body.length === 1 && relay?.connected && leader !== me && members.size >= 1)) {
        // The seed header already carries the leader rank. Share a single
        // full presence per short join burst without delaying the seed.
        if (first && roomMessage && body.length===1 && relayFanout())
          replyRoster(id,12);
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
        // Avoid one empty-vector request per edit in a drag burst.
        // Reconcile this writer once seeded, even if another peer replied.
        deferredChecks.add(id);
        if (!pending && performance.now()-fragmentSeen>=640 && !earlyRequests.has(id)){
          earlyRequests.add(id);
          hello(id);
        }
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
          const before=performance.now();
          Y.applyUpdateV2(doc,body.subarray(40),id);
          metrics.seedApplyMs=Math.round(performance.now()-before);
          partition.release(id);
        } else Y.applyUpdate(doc, body.subarray(40), id);
      } else Y.applyUpdate(doc, body, id);
    }
    // A paint timer already marks the room as syncing. Computing a
    // complete deletion set and vector on each edit in a burst is costly.
    if(kind===EDIT && pending && life.phase==='SYNCING')return;
    status();
  }
  function attach(conn: PeerLink, id: string) {
    conn.on('open', () => {
      dialing.delete(id);
      if (!peers.has(id) && peers.size >= 64) return conn.close();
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
            // A late sample from the previous connection must not relabel its replacement.
            if(stopped || direct.get(id)!==conn)return;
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
      if (direct.get(id) === conn && (data instanceof ArrayBuffer || data instanceof Uint8Array)) decode(address + '/' + id, new Uint8Array(data));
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
  let lookupWatch:Timer|undefined, dialWatch:Timer|undefined, triedLookup = false, triedDial = false;
  const waitingForPeer = () => !stopped && !ready && !direct.size && !peers.size && peer?.open;
  function dial(id: string, bootstrap = false) {
    if (
      stopped ||
      !peer?.open ||
      !valid(id) ||
      direct.has(id) ||
      departed.has(id) ||
      (!bootstrap && (me > id || (relay?.connected && members.size > 5 && direct.size >= 4))) ||
      Date.now() < (dialing.get(id) ?? 0)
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
    if (net && ready && !directory && (leader === me || !direct.size)) {
      const alias = (directory = new Peer(prefix + 'entry', net.peer));
      alias.on('connection', (conn) => {
        conn.on('error', () => {});
        conn.on('open', () => conn.send(me));
      });
      const release = () => {
        if (directory !== alias) return;
        directory = undefined;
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
          if (lookup === conn) lookup = undefined;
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
        if (lookup === conn) lookup = undefined;
      });
      setTimeout(() => {
        conn.close();
        if (lookup === conn) lookup = undefined;
      }, 4200);
    }
  }
  function startPeer() {
    if(!net)return;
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
      peer = undefined;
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
  let brokerSeen = Date.now(), joinTimer:Timer|undefined, fragmentSeen=-Infinity, rawRequested=false;
  // A missed QoS0 discovery or response used to stall until the next
  // heartbeat. Prefer a known member when just the seed was lost. Keep
  // the ordinary heartbeat as the fallback and avoid racing a large seed.
  function retryJoin(stream: typeof relay.stream, delay=320) {
    clearTimeout(joinTimer);
    if (stopped || ready || delay>1280) return;
    joinTimer=setTimeout(()=>{
      if(stopped || ready || pending || relay.stream!==stream || !relay.connected)return;
      // A negotiated seed can take longer to encode than discovery itself.
      // Keep short retries for a lost HELLO, but do not reset a live stream.
      if(performance.now()-fragmentSeen>=Math.max(2000,delay)) {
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
    relay.options.reconnectPeriod = Math.min(30000, (relay.options.reconnectPeriod ?? 1000) * 2 + Math.random() * 500);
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
  async function decode(path: string, data: Uint8Array) {
    const id = path.split('/').pop();
    if (id === me && path === topic + 'room/' + me) brokerSeen = Date.now();
    if (!valid(id) || stopped || departed.has(id) || data.length < 29 || data.length > 8000100) return;
    try {
      const bytes = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: owned(data.subarray(0, 12)), additionalData: enc.encode(path) },
        key,
        owned(data.subarray(12)),
      );
      if(stopped)return;
      metrics.receivedBytes+=data.byteLength;
      metrics.firstPeerMs??=Math.round(performance.now()-started);
      const frame=new Uint8Array(bytes);
      const roomMessage=path===topic+'room/'+id;
      // The common edit/roster path has no fragments to assemble.
      if(frame[0]!==11)return receive(id,frame,roomMessage);
      metrics.receivedFragments++;
      if(!ready) {
        // An older WebView may lack gzip streams. Retry a compact seed
        // once, directly, without waiting for the fragment watchdog.
        // Never discard the first fragment of a multipart transfer.
        if(frame[1]===1 && !globalThis.DecompressionStream && !rawRequested && !partition.expecting(id) &&
           frame.length>=15 && frame.length<=12014 && new DataView(frame.buffer,frame.byteOffset).getUint32(10)===0 &&
           new DataView(frame.buffer,frame.byteOffset).getUint32(6)===frame.length-14){
          fragmentSeen=performance.now();
          rawRequested=true;
          metrics.joinRetries++;
          hello(id);
          return;
        }
      }
      const packet = await incoming.add(id, frame,(transfer,complete,tail)=>{
        if(!ready)fragmentSeen=performance.now();
        if(!roomMessage && partition.expecting(id))partition.progress(id,transfer,complete,tail);
      });
      if (packet) receive(id,packet,roomMessage);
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
        const iceServers=fresh.peer.config?.iceServers;
      if (stopped || !net?.peer.config || !iceServers || iceServers.length < 2) return;
        net.peer.config.iceServers = iceServers;
        for (const c of direct.values()) {
          try {
            const pc = c.peerConnection;
            pc.setConfiguration({ ...pc.getConfiguration(), iceServers });
          } catch {}
        }
      },
      45 * 60 * 1000,
    );
  let ticks = 0;
  function tick() {
    incoming.prune();
    const now=performance.now();
    for(const [id,grant] of regionReaders)if(grant.until<now)regionReaders.delete(id);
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
          if (!pending && performance.now()-fragmentSeen>=2000) hello(id);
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
    if (!ready && !pending && performance.now()-fragmentSeen>=2000) hello('room');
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
  function viewsPending(){
    return !!(!ready||incomplete(doc)||renderFailures||pending||retriesByTool.size||changedTools.size||rendering);
  }
  function diagnostics(){
    // Exact bytes in the pre-merge Yjs edit queue. Excludes framing,
    // in-flight transmissions, heartbeats, snapshots and cursor traffic.
    const pendingBytes=batch.reduce((n,edit)=>n+edit.byteLength,0);
    let rttMs=null;
    for (const id of members.keys()) {
      const ms=latency.get(id);
      if (ms!=null && Number.isFinite(ms) && ms>=0 && ms<120000) rttMs=Math.max(ms,rttMs??0);
    }
    return {...life.diagnostics(),metrics:{...metrics,pendingBytes,pendingEdits:batch.length,
      rttMs,peers:members.size,pendingSave:!!writing||dirty,saveFailed,viewsPending:viewsPending()}};
  }
  primeInvitation()
  return {
    lease,
    occupied,
    auditSummary:(t?:AuditTranslate)=>({markdown:audit.formatAuditMarkdown(t),json:audit.exportAuditJson()}),
    claimRegion:(tool:string,targetId:string,ttlMs=30000)=>{
      const rKey=`${tool}:${targetId}`;
      const now=Date.now();
      const existing=collabRegions.get(rKey);
      const ownerActive=existing&&(existing.ownerPeerId===me||members.has(existing.ownerPeerId));
      if(existing && ownerActive && existing.expiresAt>now && existing.ownerPeerId!==me){
        return {ok:false,owner:{ownerPeerId:existing.ownerPeerId,ownerName:existing.ownerName,tool:existing.tool,targetId:existing.targetId,claimedAt:existing.claimedAt,expiresAt:existing.expiresAt}};
      }
      const res=audit.claimRegion(me,tool,targetId,nick(),ttlMs);
      if(res.ok){
        doc.transact(()=>{
          collabRegions.set(rKey,{ownerPeerId:me,ownerName:nick(),tool,targetId,claimedAt:res.owner.claimedAt,expiresAt:res.owner.expiresAt});
        },'local');
      }
      return res;
    },
    releaseRegion:(tool:string,targetId:string)=>{
      const rKey=`${tool}:${targetId}`;
      const existing=collabRegions.get(rKey);
      if(existing && existing.ownerPeerId!==me && leader!==me)return false;
      const localOk=audit.releaseRegion(me,tool,targetId,leader===me);
      if(existing){
        doc.transact(()=>{collabRegions.delete(rKey);},'local');
        return true;
      }
      return localOk;
    },
    regionOwner:(tool:string,targetId:string)=>{
      const rKey=`${tool}:${targetId}`;
      const existing=collabRegions.get(rKey);
      const ownerActive=existing&&(existing.ownerPeerId===me||members.has(existing.ownerPeerId));
      if(existing && ownerActive && existing.expiresAt>Date.now()){
        return {ownerPeerId:existing.ownerPeerId,ownerName:existing.ownerName,tool:existing.tool,targetId:existing.targetId,claimedAt:existing.claimedAt,expiresAt:existing.expiresAt};
      }
      return audit.ownerOf(tool,targetId);
    },
    setImportApprover:(fn:((proposal:HostImportProposal)=>boolean|Promise<boolean>)|null)=>{importApprover=fn;},
    requireHostImportApproval:(enabled:boolean)=>{
      hostImportGate=!!enabled;
      if(leader===me){
        doc.transact(()=>{collabMeta.set('hostImportGate',hostImportGate);},'local');
      }
    },
    requestImportApproval:(proposal:HostImportProposal)=>audit.requestHostImportApproval(proposal,importApprover),
    link: link.href,
    saveTogether, versions, versionData, restoreVersion, grant, replaceER,
    get erRevision(){return erRevision;},
    get acknowledgements(){
      const job = outgoingSave;
      if(job)return {total:job.total,saved:job.total-job.waiting.size-(job.local?0:1)};
    },
    get viewsPending(){return viewsPending()},
    get phase(){return life.phase},
    diagnostics,
    // Snapshot rows are private and immutable between revisions. Defer
    // cloning until a consumer actually opens the relational editor.
    sourceReader(){
      const snapshot=base;
      return ()=>structuredClone(snapshot);
    },
    currentER:()=>{life.assertActive();return read(model,0,false)},
    events:()=>events.slice(),
    get admin(){return admins.has(me);},
    get storage() { return { savedAt, pending: !!writing || dirty, failed: saveFailed, reason:saveReason }; },
    async checkpoint() {
      if (!ready || stopped) throw Error('Room unavailable');
      update();
      flush();
      if (!(await save())) throw Error('Room checkpoint failed');
    },
    announce,
    history: (k) => histories.get(k)!,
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
        tool: members.get(id)?.tool || 'er',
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
      if(refreshIce)clearInterval(refreshIce);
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
      rosterRequests.clear();
      clearTimeout(repairTimer);
      clearTimeout(auditTimer);
      clearTimeout(joinTimer);
      clearTimeout(seedTimer);
      clearTimeout(largeTimer);
      clearTimeout(primeTimer);
      if(warming!==undefined)cancelIdleCallback(warming);
      regionReaders.clear();
      for(const request of inflightNames.values())request.finish(null);
      partition.clear();
      inFlight.clear();
      largeSeed=seed=undefined;
      deferredChecks.clear();
      earlyRequests.clear();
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
