// Deterministic in-process MQTT transport. Timings include AES and scheduling, not WAN.
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { EventEmitter } from 'node:events';
import assert from 'node:assert/strict';
import { frames, assembly } from './transport.js';
const links = new Set();
let traffic = 0,
  seq = 0,
  fault = false;
class Link extends EventEmitter {
  constructor() {
    super();
    links.add(this);
    this.connected = true;
    this.options = {};
    setImmediate(() => this.emit('connect'));
  }
  subscribe([a, b], done) {
    this.inbox = a.slice(0, -1);
    this.room = b.slice(0, -1);
    // Match MQTT.js SUBACK. Omitting grants forces discovery through
    // the 2.5 s heartbeat and times the wrong path.
    done(null, [a,b].map(topic => ({topic, qos:0})));
  }
  publish(path, data) {
    traffic += data.length;
    for (const l of links)
      if (l.connected && (path.startsWith(l.inbox) || path.startsWith(l.room))) {
        if (fault && ++seq % 8 === 0) continue;
        setTimeout(
          () => {
            if (l.connected) l.emit('message', path, data);
          },
          fault ? 10 + (seq % 7) * 9 : 3,
        );
      }
  }
  end() {
    links.delete(this);
  }
}
globalThis.window = Object.assign(new EventTarget(), { WS: { json: () => '' } });
globalThis.document = Object.assign(new EventTarget(), { body: { dataset: { route: 'er' } } });
globalThis.location = new URL('https://localhost/');
globalThis.sessionStorage = { getItem: () => null };
globalThis.broker = { connect: () => new Link() };
const entry = process.argv.includes('--before')
  ? {
      stdin: {
        contents: execFileSync('git', ['show', 'v2.3.4:tools/collab/session.js'], { encoding: 'utf8' }),
        resolveDir: process.cwd(),
      },
    }
  : { entryPoints: ['session.js'] };
const bundle = await build({
  ...entry,
  bundle: true,
  platform: 'browser',
  write: false,
  plugins: [
    {
      name: 'mock',
      setup(b) {
        b.onResolve({ filter: /^mqtt$/ }, () => ({ path: 'mqtt', namespace: 'mock' }));
        b.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({
          contents: 'export default globalThis.broker',
        }));
      },
    },
  ],
});
Function(bundle.outputFiles[0].text)();
import { isDeepStrictEqual as equal } from 'node:util';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn) {
  for (let i = 0; i < 1200; i++) {
    if (fn()) return;
    await sleep(10);
  }
  throw Error('timeout');
}
async function join(invite, n) {
  const a = {
    model: {
      entities: Array.from({ length: n }, (_, i) => ({
        id: 'e' + i,
        name: 'Book',
        x: i,
        y: 0,
        attributes: [],
      })),
      relationships: [],
    },
    tools: {},
  };
  const start = performance.now();
  a.s = await window.startCollab(
    {
      peek: () => a.model,
      get: () => structuredClone(a.model),
      set: (m) => {
        a.model = structuredClone(m);
      },
      busy: () => false,
      initial: (k) => (k === 'translater' ? { tables: [{ id: 'one', name: 'A', attrs: [] }] } : null),
      receive: (k, v) => (a.tools[k] = v),
      status: (r) => (a.ready = r),
      cursor() {},
      fail() {
        throw Error('bad data');
      },
    },
    invite,
  );
  a.link = [...links].at(-1);
  a.s.initTools();
  a.connect = performance.now() - start;
  await until(() => a.ready);
  a.first = performance.now() - start;
  return a;
}
const round = (x) => +x.toFixed(2);
for (const n of [2, 3, 5, 10]) {
  traffic = 0;
  const clients = [await join(null, 200)];
  const [h] = clients,
    key = h.s.link.split('join=')[1];
  while (clients.length < n) clients.push(await join(key, 0));
  await until(() => clients.every((c) => c.s.roster().length === n - 1));
  await sleep(250);
  const initial = traffic;
  traffic = 0;
  const start = performance.now();
  clients.forEach((c, i) => {
    c.model.entities[0].attributes.push({ id: 'a' + i, name: 'Test', children: [] });
    c.s.update();
  });
  await until(() => clients.every((c) => c.model.entities[0].attributes.length === n));
  const elapsed = performance.now() - start;
  global.gc?.();
  console.log({
    n,
    sessionMs: round(clients[1].connect),
    firstMs: round(clients[1].first),
    mergeMs: round(elapsed),
    initial,
    edit: traffic,
    heapMiB: round(process.memoryUsage().heapUsed / 1048576),
  });
  if (n === 10 && process.env.SOAK) {
    const start = performance.now(),
      duration = Number(process.env.SOAK) * 1000;
    let count = 0,
      last = 0;
    while (performance.now() - start < duration) {
      const i = count % n,
        c = clients[i];
      c.model.entities[i].x = 1000 + count++;
      c.s.update();
      await sleep(110);
      if (performance.now() - start > last + 30000) {
        last = performance.now() - start;
        global.gc?.();
        console.log(
          'soak',
          Math.floor(last / 1000),
          count,
          round(process.memoryUsage().heapUsed / 1048576),
          Math.min(...clients.map((c) => c.s.roster().length)),
        );
      }
    }
    await until(() => clients.every((c) => equal(c.model, h.model)));
    for (let i = 0; i < n; i++) assert.equal(h.model.entities[i].x, 1000 + count - 1 - ((count - 1 - i) % n));
    global.gc?.();
    console.log('PASS soak', count, round(process.memoryUsage().heapUsed / 1048576));
  }
  if (process.argv.includes('--full')) await exercise(clients, key);
  clients.forEach((c) => c.s.stop());
  await sleep(410);
}
async function exercise(clients, key) {
  const [a, b] = clients;
  const row = (c) => c.model.entities.find((e) => e.id === 'e0');
  const eq = async () => {
    await sleep(75);
    await until(() => clients.every((c) => equal(c.model, a.model)));
  };
  const tool = (c, k, fn) => {
    const next = structuredClone(c.tools[k]);
    fn(next);
    c.tools[k] = c.s.toolEdit(k, c.tools[k], next);
    c.s.applied(k);
  };
  const toolsEqual = async () => {
    await sleep(60);
    await until(() => clients.every((c) => equal(c.tools, a.tools)));
  };
  row(a).name = 'Book A';
  row(b).x = 51;
  for (const c of [a, b]) c.s.update();
  await eq();
  assert.equal(row(a).x, 51);
  assert.equal(row(b).name, 'Book A');
  row(a).name += 'X';
  row(b).name += 'Y';
  a.s.update(true);
  b.s.update(true);
  await eq();
  assert.match(row(b).name, /Book A(XY|YX)$/);
  a.s.undo.undo();
  await eq();
  assert.equal(row(b).name, 'Book AY');
  a.s.undo.redo();
  await eq();
  assert.ok(row(b).name.includes('X'));
  for (const [i, c] of [a, b].entries()) {
    row(c).attributes[0].children.push({ id: 's' + i, name: 's' });
    c.model.relationships.push({
      id: 'r' + i,
      name: 'Link',
      participants: [{ id: 'p' + i, entityId: 'e1' }],
    });
    c.s.update();
  }
  await eq();
  assert.equal(row(a).attributes[0].children.length, 2);
  assert.equal(a.model.relationships.length, 2);
  row(a).attributes[0].children.shift();
  row(b).attributes[0].children.pop();
  row(a).attributes.splice(1, 1);
  row(b).attributes[1].name = 'edited';
  a.s.update();
  b.s.update();
  await eq();
  assert.equal(row(a).attributes[0].children.length, 0);
  assert.equal(row(a).attributes.length, clients.length - 1);
  a.model.entities.splice(1, 1);
  b.model.entities[1].name = 'removed';
  a.s.update();
  b.s.update();
  await eq();
  assert.ok(!a.model.entities.some((e) => e.id === 'e1'));
  assert.ok(!b.model.relationships[0].participants.length);
  tool(a, 'translater', (v) => {
    v.tables[0].name = 'Title';
    v.tables[0]._uniqueGroups = [['id', 'code']];
  });
  tool(b, 'translater', (v) =>
    v.tables[0].attrs.push({ id: 'f', name: 'id', _fk: { table: 'A', column: 'id' } }),
  );
  await toolsEqual();
  assert.equal(a.tools.translater.tables[0].attrs[0]._fk.column, 'id');
  assert.deepEqual(b.tools.translater.tables[0]._uniqueGroups, [['id', 'code']]);
  b.s.history('translater').undo();
  await toolsEqual();
  assert.equal(a.tools.translater.tables[0].name, 'Title');
  assert.equal(a.tools.translater.tables[0].attrs.length, 0);
  b.s.history('translater').redo();
  await toolsEqual();
  tool(a, 'noer', (v) => v.collections.push({ id: 'n', name: 'N', fields: [], x: 0 }));
  tool(
    b,
    'ra',
    (v) =>
      (v.root = { id: 'q', kind: 'select', pred: 'x', children: [{ id: 'z', kind: 'slot', children: [] }] }),
  );
  await toolsEqual();
  tool(a, 'noer', (v) => v.collections[0].fields.push({ id: 'f', name: 'address', type: 'object' }));
  await toolsEqual();
  for (const [i, c] of [a, b].entries())
    tool(c, 'noer', (v) =>
      v.collections[0].fields[0].children.push({ id: 'nested' + i, name: 'nested' + i }),
    );
  await toolsEqual();
  assert.equal(a.tools.noer.collections[0].fields[0].children.length, 2);
  tool(a, 'noer', (v) => (v.collections[0].x = 71));
  tool(b, 'noer', (v) => (v.collections[0].name += 'B'));
  tool(a, 'ra', (v) => (v.root.pred = 'y'));
  tool(b, 'ra', (v) => (v.root.children[0].kind = 'relation'));
  await toolsEqual();
  assert.equal(b.tools.noer.collections[0].x, 71);
  assert.equal(a.tools.ra.root.children[0].kind, 'relation');
  assert.equal(b.tools.ra.root.pred, 'y');
  assert.ok(a.s.lease('e0'));
  assert.ok(b.s.lease('e0'));
  await sleep(60);
  assert.notEqual(a.s.occupied('e0'), b.s.occupied('e0'));
  a.s.lease('');
  b.s.lease('');
  b.link.connected = false;
  row(b).y = 133;
  row(a).x = 123;
  a.s.update();
  b.s.update();
  await sleep(100);
  b.link.connected = true;
  b.link.emit('connect');
  await eq();
  assert.equal(row(a).y, 133);
  assert.equal(row(b).x, 123);
  fault = true;
  for (let i = 0; i < 20; i++) {
    row(a).x++;
    row(b).y++;
    a.s.update();
    b.s.update();
    await sleep(16);
  }
  fault = false;
  for (const c of clients) c.link.emit('connect');
  await eq();
  assert.equal(row(a).x, 143);
  assert.equal(row(a).y, 153);
  if (clients.length === 2) {
    const f = await frames(crypto.getRandomValues(new Uint8Array(65000)));
    assert.ok(f.length > 1);
    const receiver = assembly();
    await receiver.add('x', f.at(-1));
    let result;
    for (const chunk of f.reverse()) result = await receiver.add('x', chunk);
    assert.equal(result.length, 65000);
    a.model.entities.push(
      ...Array.from({ length: 1800 }, (_, i) => ({ id: 'large' + i, name: 'Name' + i, attributes: [] })),
    );
    a.s.update();
    await eq();
    const late = await join(key, 0);
    assert.deepEqual(late.model, a.model);
    console.log('late', late.model.entities.length, round(late.first));
    late.s.stop();
    await sleep(450);
  }
  console.log('PASS', clients.length);
}
