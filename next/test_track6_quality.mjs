import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const esbuild = require('esbuild')

const stubPlugin = (exam) => ({
  name: 'track6-node-stubs',
  setup(build) {
    build.onResolve({filter: /^vue$/}, () => ({path: 'vue', namespace: 'stub'}))
    build.onResolve({filter: /dialog-motion|removal|command-palette/}, (args) => ({path: args.path, namespace: 'stub'}))
    if (exam) {
      build.onResolve({filter: /tr-import|ddl-parser|er-schema/}, (args) => ({path: args.path, namespace: 'exam-stub'}))
    }
    build.onLoad({filter: /.*/, namespace: 'stub'}, () => ({
      contents: `
        export const h = (tag, props, children) => ({ tag, props, children });
        export const ref = (v) => ({ value: v });
        export const render = () => {};
        export const defineComponent = (x) => x;
        export const showDialog = () => {};
        export const closeDialog = () => {};
        export const confirmRemoval = async () => true;
        export const navigationChord = () => {};
      `,
      loader: 'js'
    }))
    build.onLoad({filter: /.*/, namespace: 'exam-stub'}, () => ({
      contents: `
        export function parseDDL() { throw new Error('Disabled in Exam edition'); }
        export function buildSchema() { throw new Error('Disabled in Exam edition'); }
      `,
      loader: 'js'
    }))
  }
})

async function loadTs(file, exam = false) {
  const result = await esbuild.build({
    entryPoints: [path.join(__dirname, file)],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    define: {__EXAM__: JSON.stringify(exam), __NEXT__: 'true'},
    plugins: [stubPlugin(exam)]
  })
  const mod = {exports: {}}
  const fn = new Function('module', 'exports', 'require', result.outputFiles[0].text)
  fn(mod, mod.exports, require)
  return mod.exports
}

const tr = (en) => en

/* ============================================================================
 * 1. Heavy Compute Worker & Incremental Cache
 * ============================================================================ */
{
  const client = await loadTs('compute-worker-client.ts', false)
  const workerMod = await loadTs('compute-worker.ts', false)
  const examClient = await loadTs('compute-worker-client.ts', true)
  const examWorker = await loadTs('compute-worker.ts', true)

  client.clearComputeCache()
  client.resetComputeStats()

  // 1a. FNV-1a determinism & distinctness
  assert.equal(client.fnv1aHash('hello'), client.fnv1aHash('hello'))
  assert.notEqual(client.fnv1aHash('hello'), client.fnv1aHash('world'))

  // 1b. parse-json (string + caching + Blob)
  const jsonText = JSON.stringify({project: 'NKDB', tables: [1, 2, 3]})
  const parsed1 = await client.runCompute('parse-json', jsonText)
  assert.deepEqual(parsed1, {project: 'NKDB', tables: [1, 2, 3]})
  const s1 = client.computeStats()
  assert.equal(s1.misses, 1)
  assert.equal(s1.hits, 0)
  assert.equal(s1.syncFallbacks, 1)

  // Cache hit returns identical object without re-running fallback
  const t0 = performance.now()
  const parsed2 = await client.runCompute('parse-json', jsonText)
  const elapsedMs = performance.now() - t0
  assert.deepEqual(parsed2, parsed1)
  assert.ok(elapsedMs < 20, `expected fast cache hit, got ${elapsedMs}ms`)
  const s2 = client.computeStats()
  assert.equal(s2.hits, 1)
  assert.equal(s2.syncFallbacks, 1)

  // Blob parse-json
  const blob = new Blob([JSON.stringify({blobOk: true})], {type: 'application/json'})
  const parsedBlob = await client.runCompute('parse-json', blob)
  assert.deepEqual(parsedBlob, {blobOk: true})

  // 1c. history-diff off-main-thread / fallback
  const saved = {
    er: {model: {entities: [{id: 'e1', name: 'Student', attributes: []}]}},
    translater: {tables: [{id: 't1', name: 'Student', attrs: [{id: 'c1', name: 'id'}]}]}
  }
  const current = {
    er: {model: {entities: [{id: 'e1', name: 'Learner', attributes: []}]}},
    translater: {tables: [{id: 't1', name: 'Student', attrs: [{id: 'c1', name: 'student_id'}]}]}
  }
  const diff1 = await client.runCompute('history-diff', {saved, current})
  assert.ok(Array.isArray(diff1) && diff1.length >= 2)
  assert.ok(diff1.some((c) => c.tool === 'er' && c.after === '"Learner"'))
  assert.ok(diff1.some((c) => c.tool === 'translater' && c.after === '"student_id"'))
  const hitsBefore = client.computeStats().hits
  const diff2 = await client.runCompute('history-diff', {saved, current})
  assert.deepEqual(diff2, diff1)
  assert.equal(client.computeStats().hits, hitsBefore + 1)

  // 1d. parse-ddl via sync fallback & via executeComputeTask
  const ddl = 'CREATE TABLE Users (id INT PRIMARY KEY, email VARCHAR(255) UNIQUE); CREATE TABLE Orders (id INT PRIMARY KEY, user_id INT REFERENCES Users(id));'
  const ddlRes = await client.runCompute('parse-ddl', {sql: ddl, lang: 'en'})
  assert.equal(ddlRes.tables.length, 2)
  assert.equal(ddlRes.tables[0].name, 'Users')
  assert.equal(ddlRes.tables[1].attrs[1]._fk.table, 'Users')

  // 1e. er-schema via executeComputeTask (Standard) & ERSCHEMA fallback
  const erModel = {
    version: 1, name: 'Test', locked: [], isas: [], relationships: [],
    entities: [{id: 'e1', name: 'Course', type: 'entity', x: 0, y: 0, weak: false, fks: [],
      attributes: [{id: 'a1', name: 'cid', type: 'INT', key: true, multi: false, nocard: true}]}]
  }
  const schemaOut = await workerMod.executeComputeTask('er-schema', {model: erModel})
  assert.ok(schemaOut && Array.isArray(schemaOut.tables) && schemaOut.tables.length === 1)
  assert.equal(schemaOut.tables[0].name, 'Course')

  // 1f. LRU eviction cap (max 64 entries)
  client.clearComputeCache()
  for (let i = 0; i < 72; i++) {
    await client.runCompute('parse-json', JSON.stringify({idx: i}), {cacheKey: 'k' + i})
  }
  assert.equal(client.computeStats().cacheSize, 64)

  // 1g. Strict Exam guard blocks Standard-only ops in BOTH client & worker!
  assert.deepEqual(await examClient.runCompute('parse-json', '{"exam":true}'), {exam: true})
  const examDiff = await examWorker.executeComputeTask('history-diff', {saved: {er: {a: 1}}, current: {er: {a: 2}}})
  assert.equal(examDiff.length, 1)
  await assert.rejects(() => examClient.runCompute('parse-ddl', {sql: ddl}), /Exam/i)
  await assert.rejects(() => examClient.runCompute('er-schema', {model: erModel}), /Exam/i)
  await assert.rejects(() => examWorker.executeComputeTask('parse-ddl', {sql: ddl}), /Exam/i)
  await assert.rejects(() => examWorker.executeComputeTask('er-schema', {model: erModel}), /Exam/i)

  // 1h. Mocked Worker execution + timeout cancellation
  {
    const prevWin = globalThis.window
    const prevWorker = globalThis.Worker
    let terminated = 0
    globalThis.window = {location: {href: 'http://localhost/'}}
    globalThis.Worker = class MockWorker {
      constructor() { this.onmessage = null; this.onerror = null }
      postMessage(msg) {
        if (msg.payload === '{"hang":true}') return // simulate hang for timeout test
        setTimeout(() => {
          this.onmessage?.({data: {id: msg.id, ok: true, value: {fromWorker: true, op: msg.op}}})
        }, 5)
      }
      terminate() { terminated++ }
    }
    const wClient = await loadTs('compute-worker-client.ts', false)
    const wRes = await wClient.runCompute('parse-json', '{"fast":1}')
    assert.deepEqual(wRes, {fromWorker: true, op: 'parse-json'})
    assert.equal(wClient.computeStats().workerRuns, 1)
    assert.equal(wClient.computeStats().workerActive, true)
    await assert.rejects(
      () => wClient.runCompute('parse-json', '{"hang":true}', {timeoutMs: 30, noCache: true}),
      /timed out/i
    )
    assert.equal(wClient.computeStats().timeouts, 1)
    assert.equal(terminated, 1)
    wClient.terminateComputeWorker()
    if (prevWin === undefined) delete globalThis.window
    else globalThis.window = prevWin
    if (prevWorker === undefined) delete globalThis.Worker
    else globalThis.Worker = prevWorker
  }

  console.log('PASS 1/4: compute-worker & incremental cache (FNV-1a LRU, fallback, timeout, Exam guard)')
}

/* ============================================================================
 * 2. ER Auto-Layout Algorithm Upgrade
 * ============================================================================ */
{
  const {arrange} = await loadTs('er-layout.ts', false)
  const mkEnt = (id, name, extra = {}) => ({id, name, x: 0, y: 0, attributes: [], ...extra})
  const mkRel = (id, name, participants, extra = {}) => ({id, name, x: 0, y: 0, attributes: [], participants, ...extra})
  const mkGeo = (m) => Object.fromEntries([
    ...m.entities.map((e) => [e.id, {w: 160, h: 56}]),
    ...m.relationships.map((r) => [r.id, {w: 140, h: 72}])
  ])

  // 2a. Orthogonal multi-ISA depth + multi-parent diamond + cycle safety
  const isaModel = {
    entities: [
      mkEnt('person', 'Person'),
      mkEnt('student', 'Student'),
      mkEnt('staff', 'Staff'),
      mkEnt('local', 'Local'),
      mkEnt('remote', 'Remote'),
      mkEnt('ta', 'TA'),
      mkEnt('phd', 'PhD')
    ],
    relationships: [],
    isas: [
      {parentId: 'person', childIds: ['student', 'staff']},
      {parentId: 'person', childIds: ['local', 'remote']}, // orthogonal second ISA on same parent
      {parentId: 'student', childIds: ['ta', 'phd']},
      {parentId: 'staff', childIds: ['ta']} // multi-parent child
    ]
  }
  const isaCopy = structuredClone(isaModel)
  arrange(isaModel, mkGeo(isaModel), () => false, () => 140)
  arrange(isaCopy, mkGeo(isaCopy), () => false, () => 140)
  assert.deepEqual(isaModel, isaCopy, 'layout must be deterministic')
  const xOf = (m, id) => m.entities.find((e) => e.id === id).x
  const yOf = (m, id) => m.entities.find((e) => e.id === id).y
  assert.ok(xOf(isaModel, 'person') < xOf(isaModel, 'student'))
  assert.ok(xOf(isaModel, 'person') < xOf(isaModel, 'local'))
  assert.ok(xOf(isaModel, 'person') < xOf(isaModel, 'remote'))
  assert.ok(xOf(isaModel, 'student') < xOf(isaModel, 'ta'))
  assert.ok(xOf(isaModel, 'staff') < xOf(isaModel, 'ta'))
  assert.ok(xOf(isaModel, 'student') < xOf(isaModel, 'phd'))

  // Cycle-safe ISA layout must terminate without infinite loops or NaN
  const cyclicIsa = {
    entities: [mkEnt('a', 'A'), mkEnt('b', 'B'), mkEnt('c', 'C')],
    relationships: [],
    isas: [
      {parentId: 'a', childIds: ['b']},
      {parentId: 'b', childIds: ['c']},
      {parentId: 'c', childIds: ['a']}
    ]
  }
  arrange(cyclicIsa, mkGeo(cyclicIsa), () => false, () => 140)
  for (const e of cyclicIsa.entities) {
    assert.ok(Number.isFinite(e.x) && Number.isFinite(e.y))
  }

  // 2b. Weak Entity Owner Clustering (explicit identifying AND max==='1' heuristic)
  const weakModel = {
    entities: [
      mkEnt('cust', 'Customer'),
      mkEnt('ord', 'Order'),
      mkEnt('prod', 'Product'),
      mkEnt('line', 'OrderLine', {weak: true}),
      mkEnt('addr', 'Address', {weak: true})
    ],
    relationships: [
      mkRel('places', 'places', [{entityId: 'cust', max: 'N'}, {entityId: 'ord', max: '1'}]),
      mkRel('contains', 'contains', [{entityId: 'ord', max: 'N'}, {entityId: 'line', max: '1'}], {identifying: true}),
      mkRel('refers', 'refers', [{entityId: 'line', max: 'N'}, {entityId: 'prod', max: 'N'}]),
      // Weak entity Address identified via max==='1' heuristic (no explicit identifying flag)
      mkRel('has_addr', 'has_addr', [{entityId: 'cust', max: 'N'}, {entityId: 'addr', max: '1'}])
    ],
    isas: []
  }
  arrange(weakModel, mkGeo(weakModel), () => false, () => 140)
  // OrderLine must sit immediately to the right of Order, and Address immediately to the right of Customer
  assert.ok(xOf(weakModel, 'line') > xOf(weakModel, 'ord'), 'weak entity OrderLine placed right of owner Order')
  assert.ok(xOf(weakModel, 'addr') > xOf(weakModel, 'cust'), 'weak entity Address placed right of owner Customer')
  // OrderLine's X column should match adjacent column of Order (closer to Order than Customer is far)
  const ordToLineX = xOf(weakModel, 'line') - xOf(weakModel, 'ord')
  const custToAddrX = xOf(weakModel, 'addr') - xOf(weakModel, 'cust')
  assert.ok(ordToLineX > 150 && ordToLineX < 900, `OrderLine adjacent to Order (dx=${ordToLineX})`)
  assert.ok(custToAddrX > 150 && custToAddrX < 900, `Address adjacent to Customer (dx=${custToAddrX})`)

  // 2c. Recursive Relationship Anchoring (anchored directly above owner entity, not distant right gutter)
  const recModel = {
    entities: [mkEnt('dept', 'Department'), mkEnt('emp', 'Employee')],
    relationships: [
      mkRel('works_in', 'works_in', [{entityId: 'dept'}, {entityId: 'emp'}]),
      mkRel('manages', 'manages', [{entityId: 'emp', role: 'manager'}, {entityId: 'emp', role: 'report'}])
    ],
    isas: []
  }
  arrange(recModel, mkGeo(recModel), () => false, () => 140)
  const emp = recModel.entities.find((e) => e.id === 'emp')
  const manages = recModel.relationships.find((r) => r.id === 'manages')
  const empCx = emp.x + 80, empCy = emp.y + 28
  const manCx = manages.x + 70, manCy = manages.y + 36
  assert.ok(Math.abs(manCx - empCx) < 40, `recursive rel horizontally anchored to Employee (dx=${Math.abs(manCx - empCx)})`)
  assert.ok(manCy < empCy && empCy - manCy < 300, `recursive rel anchored directly above Employee (dy=${empCy - manCy})`)

  // 2d. Barycenter Edge-Crossing Minimization + Locked Nodes preserved
  // Construct intentionally crossed bipartite ordering: L0=[a1, a2, a3], L1=[b3, b2, b1] where a1-b1, a2-b2, a3-b3
  const crossModel = {
    entities: [
      mkEnt('a1', 'A1'), mkEnt('a2', 'A2'), mkEnt('a3', 'A3'),
      mkEnt('b3', 'B3'), mkEnt('b2', 'B2'), mkEnt('b1', 'B1')
    ],
    relationships: [
      mkRel('r1', 'R1', [{entityId: 'a1'}, {entityId: 'b1'}]),
      mkRel('r2', 'R2', [{entityId: 'a2'}, {entityId: 'b2'}]),
      mkRel('r3', 'R3', [{entityId: 'a3'}, {entityId: 'b3'}])
    ],
    isas: []
  }
  arrange(crossModel, mkGeo(crossModel), () => false, () => 140)
  // Verify matching pairs have monotonic vertical order (0 crossings between a1-b1, a2-b2, a3-b3)
  const pairs = [
    [yOf(crossModel, 'a1'), yOf(crossModel, 'b1')],
    [yOf(crossModel, 'a2'), yOf(crossModel, 'b2')],
    [yOf(crossModel, 'a3'), yOf(crossModel, 'b3')]
  ]
  let crossings = 0
  for (let i = 0; i < pairs.length; i++) {
    for (let j = i + 1; j < pairs.length; j++) {
      if ((pairs[i][0] - pairs[j][0]) * (pairs[i][1] - pairs[j][1]) < 0) crossings++
    }
  }
  assert.equal(crossings, 0, 'barycenter ordering must untangle crossed pairs to 0 crossings')

  // Locked node coordinates must remain untouched
  const lockModel = {
    entities: [mkEnt('p', 'Pinned', {x: 777, y: 888}), mkEnt('u', 'Unlocked', {x: 0, y: 0})],
    relationships: [mkRel('rel', 'Rel', [{entityId: 'p'}, {entityId: 'u'}])],
    isas: []
  }
  arrange(lockModel, mkGeo(lockModel), (id) => id === 'p', () => 140)
  assert.equal(xOf(lockModel, 'p'), 777)
  assert.equal(yOf(lockModel, 'p'), 888)

  console.log('PASS 2/4: er-layout upgrade (multi-ISA, weak clustering, recursive anchoring, barycenter, locks)')
}

/* ============================================================================
 * 3. Global 4-Tool Static Compatibility Guard
 * ============================================================================ */
{
  const compat = await loadTs('compatibility.ts', false)

  // 3a. Completely valid 4-tool project
  const validProject = {
    name: 'University',
    data: {
      er: {
        model: {
          version: 1, name: 'Uni', locked: [], isas: [],
          entities: [
            {
              id: 'e1', name: 'Student', type: 'entity', x: 0, y: 0, weak: false, fks: [],
              attributes: [
                {id: 'a1', name: 'sid', type: 'INT', key: true, multi: false, nocard: true},
                {id: 'a2', name: 'email', type: 'VARCHAR(120)', key: false, multi: false, nocard: true},
                {id: 'a3', name: 'tag', type: 'VARCHAR(60)', key: false, multi: false, nocard: true,
                  derived: {expression: 'lower(email)', sources: ['a2'], stored: false}}
              ],
              candidateKeys: [{id: 'ck1', name: 'uq_email', members: ['a2']}]
            }
          ],
          relationships: [],
          constraints: [{id: 'c1', name: 'check_student', kind: 'total', targets: ['e1']}]
        }
      },
      translater: {
        tables: [
          {id: 't1', name: 'Student', attrs: [{id: 'tc1', name: 'sid', pk: true, _type: 'INT'}]},
          {id: 't2', name: 'Enrollment', attrs: [
            {id: 'tc2', name: 'eid', pk: true, _type: 'INT'},
            {id: 'tc3', name: 'sid', fk: true, _type: 'INT', _fk: {table: 'Student', column: 'sid', tableId: 't1', columnId: 'tc1'}}
          ]}
        ]
      },
      noer: {
        model: {
          collections: [
            {id: 'nc1', name: 'users', fields: [{id: 'nf1', name: '_id', type: 'objectId', key: true}]},
            {id: 'nc2', name: 'orders', fields: [
              {id: 'nf2', name: 'userId', type: 'ref', ref: 'nc1'},
              {id: 'nf3', name: 'watchers', type: 'array', itemType: 'ref', ref: 'nc1'}
            ]}
          ]
        }
      },
      ra: {
        model: {
          root: {
            id: 'rn1', kind: 'select', pred: 'sid > 0', children: [
              {id: 'rn2', kind: 'relation', name: 'Student', children: [],
                sources: [{tool: 'translater', id: 't1', name: 'Student'}, {tool: 'translater', id: 'tc1', name: 'sid'}]}
            ]
          }
        }
      }
    }
  }
  const validReport = compat.inspectProject(validProject, tr, false)
  assert.equal(validReport.errors, 0, JSON.stringify(validReport.lines))
  assert.equal(validReport.warnings, 0, JSON.stringify(validReport.lines))
  assert.equal(compat.reviewProjects([validProject], tr, true), true)

  // 3b. Broken 4-tool fixtures covering every single guard across ER, translatER, noER, and RA
  // Deeply nested noER object (> 32 levels)
  let deepField = {id: 'df34', name: 'leaf', type: 'string'}
  for (let d = 33; d >= 1; d--) {
    deepField = {id: 'df' + d, name: 'lvl' + d, type: 'object', children: [deepField]}
  }
  // Cyclic RA tree
  const cycRaRoot = {id: 'ra_cyc_1', kind: 'select', pred: 'x = 1', children: []}
  cycRaRoot.children.push(cycRaRoot)

  const brokenProject = {
    name: 'BrokenAll4',
    data: {
      er: {
        model: {
          version: 1, name: 'BadER', locked: [], isas: [], relationships: [],
          entities: [{
            id: 'e1', name: 'User', type: 'entity', x: 0, y: 0, weak: false, fks: [],
            attributes: [
              {id: 'a1', name: 'x', type: 'INT', multi: false, nocard: true, derived: {expression: 'y+1', sources: ['a2'], stored: false}},
              {id: 'a2', name: 'y', type: 'INT', multi: false, nocard: true, derived: {expression: 'x+1', sources: ['a1'], stored: false}}
            ],
            candidateKeys: [{id: 'ck_bad', name: 'bad_ck', members: ['nonexistent_attr']}]
          }],
          constraints: [{id: 'c_bad', name: 'dangling_c', kind: 'exclusion', targets: ['e1', 'ghost_entity']}]
        }
      },
      translater: {
        tables: [
          {id: 't1', name: 'Orders', attrs: [
            {id: 'c1', name: 'id', pk: true, _type: 'INT'},
            {id: 'c2', name: 'id', _type: 'INT'}, // duplicate column name
            {id: 'c3', name: 'ghost_id', fk: true, _type: 'INT', _fk: {table: 'Ghost', column: 'id'}} // broken FK
          ]},
          {id: 't2', name: 'Orders', attrs: [{id: 'c4', name: 'id', pk: true}]}, // duplicate table name
          {id: 't3', name: 'EmptyTbl', attrs: []} // empty named table
        ]
      },
      noer: {
        model: {
          collections: [
            {id: 'nc1', name: 'Docs', fields: [
              {id: 'f1', name: '$illegal', type: 'string'},
              {id: 'f2', name: 'a.b', type: 'string'},
              {id: 'f3', name: 'brokenRef', type: 'ref', ref: 'missing_col'},
              {id: 'f4', name: 'brokenArrRef', type: 'array', itemType: 'ref', ref: 'missing_col_2'},
              deepField
            ]},
            {id: 'nc2', name: 'Docs', fields: []} // duplicate collection name
          ]
        }
      },
      ra: {
        model: {
          root: {
            id: 'r_join', kind: 'join', cond: 'a = b', children: [
              {id: 'r_unnamed', kind: 'relation', name: '', children: [],
                sources: [{tool: 'translater', id: 't1', name: 'OldOrdersName'}, {tool: 'translater', id: 'deleted_tbl', name: 'Gone'}]},
              {id: 'r_slot', kind: 'slot', children: []}
            ]
          }
        }
      }
    }
  }
  const rep = compat.inspectProject(brokenProject, tr, false)
  const codes = new Set(rep.lines.map((l) => l.code))
  // ER guards
  assert.ok(codes.has('er-candidate-key'), 'detects broken candidate key')
  assert.ok(codes.has('er-derived-cycle'), 'detects derived attribute cycle')
  assert.ok(codes.has('er-constraint-target'), 'detects dangling semantic constraint target')
  // translatER guards
  assert.ok(codes.has('tr-table-duplicate'), 'detects duplicate table name')
  assert.ok(codes.has('tr-col-duplicate'), 'detects duplicate column name')
  assert.ok(codes.has('tr-table-empty'), 'warns on empty named table')
  assert.ok(codes.has('tr-target-missing'), 'detects broken FK target')
  // noER guards
  assert.ok(codes.has('noer-col-duplicate'), 'detects duplicate collection name')
  assert.ok(codes.has('noer-invalid-field-name'), 'detects $ and . MongoDB field names')
  assert.ok(codes.has('noer-broken-ref'), 'detects broken ref and array<ref> targets')
  assert.ok(codes.has('noer-nesting-depth'), 'detects nesting depth > 32')
  // RA guards
  assert.ok(codes.has('ra-relation-unnamed'), 'detects missing base relation name')
  assert.ok(codes.has('ra-unfilled-slots'), 'warns on unfilled slots')
  assert.ok(codes.has('ra-source-drift'), 'warns on renamed translatER source')
  assert.ok(codes.has('ra-source-missing'), 'warns on deleted translatER source')

  // Cyclic RA tree check
  const cycReport = compat.inspectProject({name: 'CycRA', data: {ra: {model: {root: cycRaRoot}}}}, tr, false)
  assert.ok(cycReport.lines.some((l) => l.code === 'ra-tree-cycle'), 'detects cyclic RA tree')

  // reviewProjects opens modal for broken import and resolves via action callback
  let modalTitle = ''
  globalThis.DDB = {
    ui: {
      modal(opts) {
        modalTitle = opts.title
        opts.actions[1].onClick(() => opts.onDismiss())
      }
    }
  }
  const accepted = await compat.reviewProjects([brokenProject], tr, true)
  assert.equal(accepted, true)
  assert.ok(modalTitle.length > 0)
  delete globalThis.DDB

  console.log('PASS 3/4: compatibility guard (all 4 tools valid + broken fixtures)')
}

/* ============================================================================
 * 4. 4-Editor Keyboard Shortcut Parity & IME/Editable Guards
 * ============================================================================ */
{
  const keymap = await loadTs('keymap.ts', false)
  const allEditors = ['er', 'translater', 'noer', 'ra']

  const mkEvent = (opts = {}) => ({
    defaultPrevented: false,
    isComposing: false,
    keyCode: 0,
    key: '',
    code: '',
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    repeat: false,
    target: {tagName: 'DIV'},
    preventDefault() { this.defaultPrevented = true },
    getModifierState: () => false,
    ...opts
  })

  // 4a. Parity check across ALL 4 editors
  const parityMatrix = [
    [{ctrlKey: true, code: 'KeyZ', key: 'z'}, 'undo'],
    [{ctrlKey: true, code: 'KeyY', key: 'y'}, 'redo'],
    [{ctrlKey: true, shiftKey: true, code: 'KeyZ', key: 'Z'}, 'redo'],
    [{ctrlKey: true, code: 'KeyF', key: 'f'}, 'search'],
    [{code: 'F2', key: 'F2'}, 'rename'],
    [{code: 'Delete', key: 'Delete'}, 'delete'],
    [{code: 'Backspace', key: 'Backspace'}, 'delete'],
    [{shiftKey: true, code: 'Digit1', key: '!'}, 'zoom-fit'],
    [{shiftKey: true, code: 'Digit2', key: '@'}, 'zoom-selection'],
    [{code: 'Escape', key: 'Escape'}, 'cancel'],
    [{ctrlKey: true, code: 'KeyD', key: 'd'}, 'duplicate']
  ]

  for (const tool of allEditors) {
    for (const [evOpts, expectedAction] of parityMatrix) {
      const res = keymap.resolveEditorAction(tool, mkEvent(evOpts))
      assert.ok(res && res.kind === 'action' && res.action === expectedAction,
        `tool=${tool} expected ${expectedAction}, got ${JSON.stringify(res)}`)
    }
  }

  // 4b. Strict IME guard blocks every shortcut
  for (const imeOpts of [
    {isComposing: true, ctrlKey: true, code: 'KeyZ', key: 'z'},
    {keyCode: 229, code: 'F2', key: 'F2'},
    {key: 'Process', code: 'Delete'},
    {getModifierState: (m) => m === 'AltGraph', ctrlKey: true, code: 'KeyF', key: 'f'}
  ]) {
    assert.equal(keymap.resolveEditorAction('er', mkEvent(imeOpts)), null, 'IME event must be ignored')
  }

  // 4c. Editable input/textarea/select/contenteditable/textbox guard blocks every shortcut
  for (const target of [
    {tagName: 'INPUT'},
    {tagName: 'TEXTAREA'},
    {tagName: 'SELECT'},
    {tagName: 'DIV', isContentEditable: true},
    {tagName: 'DIV', getAttribute: (k) => (k === 'role' ? 'textbox' : null)},
    {tagName: 'SPAN', closest: (sel) => (sel.includes('input') ? {} : null)}
  ]) {
    assert.equal(keymap.resolveEditorAction('translater', mkEvent({code: 'Delete', key: 'Delete', target})), null)
    assert.equal(keymap.resolveEditorAction('noer', mkEvent({ctrlKey: true, code: 'KeyF', key: 'f', target})), null)
    assert.equal(keymap.resolveEditorAction('ra', mkEvent({code: 'F2', key: 'F2', target})), null)
  }

  // 4d. Custom shortcut override suppresses default and binds Ctrl+Alt+<key>
  const customMap = {'noer:search': 'k'}
  const blocked = keymap.resolveEditorAction('noer', mkEvent({ctrlKey: true, code: 'KeyF', key: 'f'}), customMap)
  assert.deepEqual(blocked, {kind: 'blocked-builtin', action: 'search', chord: 'mod+f'})
  const customFired = keymap.resolveEditorAction('noer', mkEvent({ctrlKey: true, altKey: true, code: 'KeyK', key: 'k'}), customMap)
  assert.deepEqual(customFired, {kind: 'action', action: 'search', chord: 'k'})

  // 4e. bindEditorKeys scoped lifecycle + AbortSignal cleanup
  const listeners = new Set()
  const mockDoc = {
    addEventListener(type, fn, opts) {
      if (type === 'keydown') {
        listeners.add(fn)
        opts?.signal?.addEventListener('abort', () => listeners.delete(fn), {once: true})
      }
    },
    removeEventListener(type, fn) { if (type === 'keydown') listeners.delete(fn) },
    querySelector: () => null
  }
  const mockRoot = {ownerDocument: mockDoc, isConnected: true, inert: false}
  const fired = []
  const ac = new AbortController()
  keymap.bindEditorKeys(mockRoot, 'translater', {
    search: () => fired.push('search'),
    rename: () => fired.push('rename'),
    duplicate: () => fired.push('duplicate'),
    cancel: () => fired.push('cancel')
  }, ac.signal)

  for (const fn of listeners) {
    fn(mkEvent({ctrlKey: true, code: 'KeyF', key: 'f'}))
    fn(mkEvent({code: 'F2', key: 'F2'}))
    fn(mkEvent({ctrlKey: true, code: 'KeyD', key: 'd'}))
    fn(mkEvent({code: 'Escape', key: 'Escape'}))
    // Composing event should NOT fire
    fn(mkEvent({isComposing: true, code: 'F2', key: 'F2'}))
  }
  assert.deepEqual(fired, ['search', 'rename', 'duplicate', 'cancel'])

  ac.abort()
  assert.equal(listeners.size, 0, 'AbortSignal must clean up keydown listener')

  console.log('PASS 4/4: keymap parity (4 editors, IME guard, editable guard, custom override, AbortSignal)')
}

console.log('ALL TRACK 6 QUALITY TESTS PASSED')
