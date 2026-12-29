import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))

async function loadBundle(entryCode, define = { __EXAM__: 'false' }) {
  const result = await build({
    stdin: { contents: entryCode, resolveDir: process.cwd() },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    define,
    write: false
  })
  return import(
    'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64')
  )
}

// ============================================================================
// 1. IndexedDB Draft Storage Beyond 5MB + QuotaExceededError Failover + Migration
// ============================================================================
function createMockIdbFactory() {
  const stores = new Map()
  return {
    _stores: stores,
    open(name) {
      const req = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null
      }
      queueMicrotask(() => {
        const existed = stores.has(name)
        if (!existed) stores.set(name, new Map())
        const dbMap = stores.get(name)
        const db = {
          objectStoreNames: { contains: s => dbMap.has(s) },
          createObjectStore(s) {
            if (!dbMap.has(s)) dbMap.set(s, new Map())
            return {}
          },
          close() {},
          transaction(storeName) {
            const storeData = dbMap.get(storeName) || new Map()
            const tx = { oncomplete: null, onabort: null, onerror: null, error: null }
            const finish = () => queueMicrotask(() => tx.oncomplete?.())
            return {
              get oncomplete() {
                return tx.oncomplete
              },
              set oncomplete(fn) {
                tx.oncomplete = fn
              },
              get onabort() {
                return tx.onabort
              },
              set onabort(fn) {
                tx.onabort = fn
              },
              get onerror() {
                return tx.onerror
              },
              set onerror(fn) {
                tx.onerror = fn
              },
              objectStore() {
                return {
                  put(val, key) {
                    storeData.set(Array.isArray(key)?JSON.stringify(key):key, val)
                    finish()
                  },
                  delete(key) {
                    storeData.delete(key)
                    finish()
                  },
                  get(key) {
                    const getReq = { result: undefined, onsuccess: null, onerror: null }
                    queueMicrotask(() => {
                      getReq.result = storeData.get(Array.isArray(key)?JSON.stringify(key):key)
                      getReq.onsuccess?.()
                      tx.oncomplete?.()
                    })
                    return getReq
                  },
                  getAllKeys() {
                    const kReq = { result: [...storeData.keys()] }
                    return kReq
                  },
                  getAll() {
                    const vReq = { result: [...storeData.values()] }
                    finish()
                    return vReq
                  }
                }
              }
            }
          }
        }
        req.result = db
        if (!existed) req.onupgradeneeded?.()
        req.onsuccess?.()
      })
      return req
    }
  }
}

function createMockStorage(quotaBytes = 5 * 1024 * 1024) {
  const map = new Map()
  let limit = quotaBytes
  return {
    _map: map,
    setQuota(n) {
      limit = n
    },
    get length() {
      return map.size
    },
    key(i) {
      return [...map.keys()][i] ?? null
    },
    clear() {
      map.clear()
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null
    },
    setItem(k, v) {
      const str = String(v)
      if (str.length > limit) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError')
      }
      map.set(k, str)
    },
    removeItem(k) {
      map.delete(k)
    }
  }
}

const storageMod = await loadBundle(`
  export * from './idb-drafts.ts'
  export * from './draft-port.ts'
`)

{
  const mockIdb = createMockIdbFactory()
  const rawStorage = createMockStorage(512 * 1024)
  const idbStore = storageMod.createIdbDraftStore({ idb: mockIdb, threshold: 256 * 1024 })
  const port = storageMod.draftPort(rawStorage, { idb: idbStore, threshold: 256 * 1024 })

  const key = 'designerdb:v1:draft:er'
  // 1a. Payload > 5MB exceeds localStorage limit -> seamlessly stored in IDB + tiny sentinel
  const hugePayload = JSON.stringify({
    kind: 'er',
    data: { model: { entities: Array.from({ length: 30000 }, (_, i) => ({ id: 'e' + i, name: 'Entity_' + i + '_数据0123456789'.repeat(16) })) } }
  })
  assert.ok(hugePayload.length > 5 * 1024 * 1024, 'payload must exceed 5MB')

  port.setItem(key, hugePayload)
  // Synchronous read works immediately via write-through memory cache
  assert.equal(port.getItem(key), hugePayload)
  assert.equal(rawStorage.getItem(key),null,'never expose an uncommitted sentinel')
  await idbStore.flush()
  const sentinelRaw = rawStorage.getItem(key)
  const sentinel = storageMod.isIdbSentinel(sentinelRaw)
  assert.ok(sentinel && sentinel.__idbDraft === true && sentinel.bytes > 5 * 1024 * 1024)
  await idbStore.flush()

  // 1b. Cold boot hydration into a brand-new store & draftPort
  const coldStore = storageMod.createIdbDraftStore({ idb: mockIdb, threshold: 256 * 1024 })
  const hydratedCount = await coldStore.hydrate(rawStorage)
  assert.equal(hydratedCount, 1)
  const coldPort = storageMod.draftPort(rawStorage, { idb: coldStore, threshold: 256 * 1024 })
  assert.equal(coldPort.getItem(key), hugePayload)

  // 1c. QuotaExceededError failover when even the tiny sentinel cannot fit in localStorage
  const tinyStorage = createMockStorage(10)
  const failoverStore = storageMod.createIdbDraftStore({ idb: mockIdb, threshold: 256 * 1024 })
  const failoverPort = storageMod.draftPort(tinyStorage, { idb: failoverStore, threshold: 256 * 1024 })
  const mediumPayload = JSON.stringify({ kind: 'translater', data: { tables: [{ id: 't1', name: 'Users', attrs: [] }] } })
  // Must NOT throw even though localStorage quota is 10 bytes!
  failoverPort.setItem('designerdb:v1:draft:translater', mediumPayload)
  assert.equal(failoverPort.getItem('designerdb:v1:draft:translater'), mediumPayload)
  await failoverStore.flush()
  assert.equal(await failoverStore.getFromIdb('designerdb:v1:draft:translater'), mediumPayload)

  // 1d. Legacy oversized localStorage entry migration + safe cleanup
  const legacyStorage = createMockStorage(1024 * 1024)
  const legacyKey = 'designerdb:v1:draft:noer'
  const legacyPayload = JSON.stringify({ kind: 'noer', data: { pad: 'x'.repeat(300 * 1024) } })
  legacyStorage.setItem(legacyKey, legacyPayload)
  const migStore = storageMod.createIdbDraftStore({ idb: mockIdb, threshold: 256 * 1024 })
  const migrated = await migStore.migrateLegacyDraft(legacyStorage, legacyKey, legacyPayload)
  assert.equal(migrated, true)
  assert.ok(storageMod.isIdbSentinel(legacyStorage.getItem(legacyKey)), 'legacy entry should be replaced with sentinel')
  const migPort = storageMod.draftPort(legacyStorage, { idb: migStore, threshold: 256 * 1024 })
  assert.equal(migPort.getItem(legacyKey), legacyPayload)

  const slot = 'designerdb:v1:draft:failure'
  const queue = storageMod.createIdbDraftStore({idb:mockIdb,threshold:3})
  const drafts = storageMod.draftPort(rawStorage,{idb:queue})
  drafts.setItem(slot,'original')
  await queue.flush()
  const original = rawStorage.getItem(slot)
  const write = queue.persistPut.bind(queue)
  const pendingFailures=[]
  queue.persistPut=()=>new Promise((resolve,reject)=>pendingFailures.push(()=>reject(Error('quota'))))
  for(const series of [['same','same'],['aaaa','bbbb','aaaa']]){
    drafts.setItem(slot,series[0])
    for(let i=0;i<series.length;i++){
      await new Promise(resolve=>setImmediate(resolve))
      assert.equal(pendingFailures.length,1)
      if(i+1<series.length)drafts.setItem(slot,series[i+1])
      pendingFailures.shift()()
    }
    await assert.rejects(queue.flush(),/quota/)
    assert.equal(drafts.getItem(slot),'original')
    assert.equal(rawStorage.getItem(slot),original)
  }
  queue.persistPut=write
  drafts.setItem(slot,'pending')
  rawStorage.setItem(slot,'new')
  await assert.rejects(queue.flush(),/another window/)
  assert.equal(drafts.getItem(slot),'new')
  drafts.setItem(slot,'pending')
  rawStorage.removeItem(slot)
  await assert.rejects(queue.flush(),/another window/)
  assert.equal(drafts.getItem(slot),null)
  drafts.setItem(slot,'pending')
  drafts.removeItem(slot)
  await queue.flush()
  assert.equal(drafts.getItem(slot),null)
  console.log('PASS repeated failures, identical edits, ABA, peer overwrite/delete, local delete')
  // 1e. Graceful degradation when indexedDB is unavailable (private mode / Node)
  const noIdbStore = storageMod.createIdbDraftStore({ idb: null })
  assert.equal(noIdbStore.available(), false)
  assert.equal(await noIdbStore.hydrate(rawStorage), 0)

  console.log('PASS 1/4: IndexedDB draft storage (>5MB, QuotaExceededError failover, hydration, legacy migration, private-mode fallback)')
}

// ============================================================================
// 2. Git-Friendly Canonical JSON & Split-File Directory Format
// ============================================================================
const canonicalMod = await loadBundle(`export * from './canonical-json.ts'`)

{
  // 2a. Key sorting, ID sorting for entities/tables while preserving column order, coord rounding & volatile stripping
  const docA = {
    view: { x: 120.4444, y: -33.777, s: 1.25 },
    ox: 14.9,
    oy: -22.1,
    zKey: 1,
    aKey: 2,
    entities: [
      { id: 'e2', name: 'Order', x: 100.123456, y: -0, attributes: [{ id: 'a2', name: 'second' }, { id: 'a1', name: 'first' }] },
      { id: 'e1', name: 'Customer', x: 50.6666, y: 20.04, attributes: [{ id: 'c2', name: 'email' }, { id: 'c1', name: 'id' }] }
    ]
  }
  const docB = {
    aKey: 2,
    zKey: 1,
    view: { x: 999.9, y: 888.8, s: 0.5 },
    ox: 500,
    oy: 500,
    entities: [
      { y: 20.01, x: 50.69, name: 'Customer', id: 'e1', attributes: [{ name: 'email', id: 'c2' }, { name: 'id', id: 'c1' }] },
      { y: 0, x: 100.14, name: 'Order', id: 'e2', attributes: [{ name: 'second', id: 'a2' }, { name: 'first', id: 'a1' }] }
    ]
  }
  const outA = canonicalMod.canonicalJson(docA, { indent: 2, stripVolatileCoords: true })
  const outB = canonicalMod.canonicalJson(docB, { indent: 2, stripVolatileCoords: true })
  assert.equal(outA, outB, 'Canonical JSON must be byte-identical regardless of key order, entity order, viewport pan/zoom, or sub-0.1px coord drift')
  assert.ok(!outA.includes('"view"'), 'stripVolatileCoords should remove view')
  assert.ok(!outA.includes('"ox"'), 'stripVolatileCoords should remove ox')
  const parsed = JSON.parse(outA)
  assert.deepEqual(parsed.entities.map(e => e.id), ['e1', 'e2'], 'entities sorted by id')
  assert.deepEqual(parsed.entities[0].attributes.map(a => a.name), ['email', 'id'], 'column/attribute order MUST be preserved')
  assert.equal(parsed.entities[0].x, 50.7)
  assert.equal(parsed.entities[1].y, 0)

  // 2b. Split project to files + lossless round-trip assembly
  const sampleProject = {
    format: 'deepDB/2',
    name: 'University DB',
    created: '2026-01-01T00:00:00.000Z',
    database: 'U1FMaXRl',
    data: {
      er: {
        model: {
          version: 1,
          name: 'University',
          entities: [
            { id: 'e2', name: 'Course', x: 300.1, y: 120.5, attributes: [] },
            { id: 'e1', name: 'Student', x: 100.2, y: 120.5, attributes: [] }
          ],
          relationships: [],
          isas: []
        }
      },
      translater: {
        dialect: 'PostgreSQL',
        tables: [
          { id: 't1', name: 'Student', attrs: [{ id: 'a1', name: 'id', pk: true, _type: 'INT' }] }
        ]
      },
      noer: {
        model: { collections: [{ id: 'c1', name: 'students', fields: [] }] }
      },
      ra: {
        root: { kind: 'relation', name: 'Student', children: [] }
      },
      notes: { text: 'Extra section preserved losslessly' }
    }
  }

  const files = canonicalMod.splitProjectToFiles(sampleProject)
  assert.ok('project.json' in files)
  assert.ok('er/model.json' in files)
  assert.ok('translater/tables.json' in files)
  assert.ok('noer/collections.json' in files)
  assert.ok('ra/query.json' in files)
  assert.ok('extras/notes.json' in files)
  assert.ok('README.md' in files)
  assert.match(files['README.md'], /University DB/)
  assert.match(files['README.md'], /2 entities/)
  assert.match(files['README.md'], /1 tables/)

  const reassembled = canonicalMod.assembleProjectFromFiles(files)
  assert.equal(reassembled.format, 'deepDB/2')
  assert.equal(reassembled.name, 'University DB')
  assert.equal(reassembled.database, 'U1FMaXRl')
  assert.deepEqual(reassembled.data.translater, sampleProject.data.translater)
  assert.deepEqual(reassembled.data.noer, sampleProject.data.noer)
  assert.deepEqual(reassembled.data.ra, sampleProject.data.ra)
  assert.deepEqual(reassembled.data.notes, sampleProject.data.notes)
  assert.equal(reassembled.data.er.model.entities.length, 2)

  // Validation guards
  assert.throws(() => canonicalMod.assembleProjectFromFiles({}), /Missing project\.json/)
  assert.throws(() => canonicalMod.assembleProjectFromFiles({ '../evil.json': '{}' }), /Unsafe path/)
  assert.throws(
    () => canonicalMod.assembleProjectFromFiles({ 'project.json': '{"format":"bad","name":"x"}' }),
    /Unsupported project format/
  )
  assert.throws(
    () =>
      canonicalMod.assembleProjectFromFiles({
        'project.json': '{"format":"deepDB/2","name":"x"}',
        'er/model.json': '{"__proto__":{"polluted":true}}'
      }),
    /Invalid project field/
  )

  console.log('PASS 2/4: Canonical JSON (deterministic sort, coord stability, volatile strip, split/assemble round-trip & guards)')
}

// ============================================================================
// 3. Multi-Dialect Pure Static Schema Migration Diff Generator + Exam Guard
// ============================================================================
const migrationMod = await loadBundle(`
  export * from './migration-diff.ts'
  export { generateMigrationSql as physicalGenerateMigrationSql, sqliteChanges } from './physical-design.ts'
`)
const examMigrationMod = await loadBundle(`export * from './migration-diff.ts'`, { __EXAM__: 'true' })

{
  assert.equal(typeof migrationMod.physicalGenerateMigrationSql, 'function')

  const beforeTables = [
    {
      id: 't_users',
      name: 'users',
      attrs: [
        { id: 'c_id', name: 'id', pk: true, _type: 'INT', _nn: true },
        { id: 'c_email', name: 'email', _type: 'VARCHAR(100)', _nn: false },
        { id: 'c_legacy', name: 'legacy_code', _type: 'VARCHAR(20)' }
      ],
      _uniqueGroups: [['email']],
      _checks: [{ name: 'chk_email', expr: "email <> ''" }],
      _indexes: [{ name: 'idx_users_legacy', columns: ['legacy_code'] }]
    },
    {
      id: 't_old_parent',
      name: 'old_parent',
      attrs: [{ id: 'op_id', name: 'id', pk: true, _type: 'INT' }]
    },
    {
      id: 't_old_child',
      name: 'old_child',
      attrs: [
        { id: 'oc_id', name: 'id', pk: true, _type: 'INT' },
        { id: 'oc_pid', name: 'parent_id', fk: true, _type: 'INT', _fk: { table: 'old_parent', column: 'id' } }
      ]
    }
  ]

  const afterTables = [
    {
      id: 't_users',
      name: 'users',
      attrs: [
        { id: 'c_id', name: 'id', pk: true, _type: 'INT', _nn: true },
        { id: 'c_email', name: 'email', _type: 'VARCHAR(255)', _nn: true, _default: "'none'" },
        { id: 'c_role', name: 'role', _type: 'VARCHAR(32)', _nn: true }
      ],
      _uniqueGroups: [['email', 'role']],
      _checks: [{ name: 'chk_role', expr: "role IN ('admin','user')" }],
      _indexes: [{ name: 'idx_users_email', columns: ['email'], unique: true }]
    },
    {
      id: 't_orders',
      name: 'orders',
      attrs: [
        { id: 'o_id', name: 'id', pk: true, _type: 'BIGINT', _auto: true },
        { id: 'o_uid', name: 'user_id', fk: true, _type: 'INT', _nn: true, _fk: { table: 'users', column: 'id', onDelete: 'CASCADE' } }
      ]
    },
    {
      id: 't_order_items',
      name: 'order_items',
      attrs: [
        { id: 'oi_id', name: 'id', pk: true, _type: 'BIGINT' },
        { id: 'oi_oid', name: 'order_id', fk: true, _type: 'BIGINT', _fk: { table: 'orders', column: 'id' } }
      ]
    }
  ]

  // Check all 6 dialects
  const allDialects = ['PostgreSQL', 'MySQL', 'SQLite', 'MariaDB', 'SQL Server', 'Oracle']
  for (const dialect of allDialects) {
    const res = migrationMod.generateMigrationSql(beforeTables, afterTables, dialect)
    assert.equal(res.dialect, dialect)
    assert.equal(res.summary.created, 2, dialect + ' created count')
    assert.equal(res.summary.dropped, 2, dialect + ' dropped count')
    assert.equal(res.summary.altered, 1, dialect + ' altered count')
    assert.ok(res.summary.indexesChanged >= 2, dialect + ' indexesChanged')
    assert.ok(res.destructive.some(w => w.code === 'drop-table'), dialect + ' drop-table warning')
    assert.ok(res.destructive.some(w => w.code === 'drop-column'), dialect + ' drop-column warning')
    assert.ok(res.destructive.some(w => w.code === 'add-not-null-no-default'), dialect + ' add-not-null warning')
    assert.ok(res.destructive.some(w => w.code === 'not-null-tighten'), dialect + ' not-null-tighten warning')

    // Topological create order: orders BEFORE order_items
    const idxOrders = res.sql.indexOf('CREATE TABLE')
    const createOrdersPos = res.sql.search(/CREATE TABLE ["`\[]orders["`\]]/)
    const createItemsPos = res.sql.search(/CREATE TABLE ["`\[]order_items["`\]]/)
    assert.ok(idxOrders >= 0 && createOrdersPos >= 0 && createItemsPos > createOrdersPos, dialect + ' topological create order')

    // Reverse FK drop order: old_child BEFORE old_parent
    const dropChildPos = res.sql.search(/DROP TABLE (?:IF EXISTS )?["`\[]old_child["`\]]/)
    const dropParentPos = res.sql.search(/DROP TABLE (?:IF EXISTS )?["`\[]old_parent["`\]]/)
    assert.ok(dropChildPos >= 0 && dropParentPos > dropChildPos, dialect + ' reverse FK drop order')
  }

  // Dialect-specific syntax assertions
  const pg = migrationMod.generateMigrationSql(beforeTables, afterTables, 'PostgreSQL')
  assert.match(pg.sql, /ALTER TABLE "users" ALTER COLUMN "email" TYPE VARCHAR\(255\);/)
  assert.match(pg.sql, /ALTER TABLE "users" ALTER COLUMN "email" SET NOT NULL;/)
  assert.match(pg.sql, /ALTER TABLE "users" ALTER COLUMN "email" SET DEFAULT 'none';/)
  assert.match(pg.sql, /DROP INDEX IF EXISTS "idx_users_legacy";/)
  assert.match(pg.sql, /CREATE UNIQUE INDEX "idx_users_email" ON "users" \("email"\);/)

  const mysql = migrationMod.generateMigrationSql(beforeTables, afterTables, 'MySQL')
  assert.match(mysql.sql, /ALTER TABLE `users` MODIFY COLUMN `email` VARCHAR\(255\)/)
  assert.match(mysql.sql, /DROP INDEX `idx_users_legacy` ON `users`;/)

  const mssql = migrationMod.generateMigrationSql(beforeTables, afterTables, 'SQL Server')
  assert.match(mssql.sql, /ALTER TABLE \[users\] ALTER COLUMN \[email\] NVARCHAR\(255\) NOT NULL;/)
  assert.match(mssql.sql, /ALTER TABLE \[users\] ADD \[role\] NVARCHAR\(32\) NOT NULL;/)

  const oracle = migrationMod.generateMigrationSql(beforeTables, afterTables, 'Oracle')
  assert.match(oracle.sql, /ALTER TABLE "users" MODIFY \("email" VARCHAR2\(255\)/)
  assert.match(oracle.sql, /DROP TABLE "old_child";/)

  const sqlite = migrationMod.generateMigrationSql(beforeTables, afterTables, 'SQLite')
  assert.ok(sqlite.statements.some(s => s.kind === 'sqlite-rebuild'), 'SQLite must emit 12-step rebuild guidance')
  assert.match(sqlite.sql, /SQLite 12-step table rebuild required/)
  assert.match(sqlite.sql, /PRAGMA foreign_keys = OFF/)
  assert.match(sqlite.sql, /PRAGMA foreign_key_check/)

  // Exam guard: MUST emit empty result in Exam build
  const examRes = examMigrationMod.generateMigrationSql(beforeTables, afterTables, 'PostgreSQL')
  assert.equal(examRes.sql, '')
  assert.equal(examRes.statements.length, 0)
  assert.equal(examRes.destructive.length, 0)
  assert.deepEqual(examRes.summary, { created: 0, dropped: 0, altered: 0, indexesChanged: 0 })

  console.log('PASS 3/4: Multi-dialect static migration diff (all 6 dialects, FK ordering, warnings, SQLite 12-step rebuild, Exam guard)')
}

// ============================================================================
// 4. Pluggable Cloud Sync Adapter Registry (S3 SigV4, GitHub/GitLab, Generic REST)
// ============================================================================
const syncMod = await loadBundle(`
  export * from './sync-adapters.ts'
  export { remoteWithAdapter } from './space-transport.ts'
`)

{
  // 4a. Registry checks
  const builtInIds = syncMod.listSyncAdapters().map(a => a.id).sort()
  assert.deepEqual(builtInIds, ['dav', 'git', 'private', 'rest', 's3'])
  const customAdapter = {
    id: 'custom-test',
    label: 'Custom Test',
    async get() { return { body: '{}', status: 200 } },
    async put() { return { status: 200 } },
    async remove() {},
    async test() { return { ok: true, status: 200 } }
  }
  syncMod.registerSyncAdapter(customAdapter)
  assert.equal(syncMod.getSyncAdapter('custom-test')?.label, 'Custom Test')
  assert.equal(syncMod.unregisterSyncAdapter('custom-test'), true)

  // 4b. AWS SigV4 deterministic signing (WebCrypto HMAC-SHA256)
  const signed = await syncMod.signAwsV4({
    method: 'PUT',
    url: 'https://s3.us-east-1.amazonaws.com/my-bucket/projects/demo.json',
    region: 'us-east-1',
    service: 's3',
    accessKeyId: 'NKDBLOCALTEST',
    secretAccessKey: 'local-signing-fixture',
    body: '{"hello":"world"}',
    headers: { 'Content-Type': 'application/json' },
    now: new Date('2026-06-15T12:00:00.000Z')
  })
  assert.equal(signed.credentialScope, '20260615/us-east-1/s3/aws4_request')
  assert.equal(signed.headers.Authorization, 'AWS4-HMAC-SHA256 Credential=NKDBLOCALTEST/20260615/us-east-1/s3/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=6470b6d317b66dd7d25bd38cc7b66659765d073fddc8eb80d198797648148316')
  assert.equal(signed.headers['x-amz-date'], '20260615T120000Z')
  assert.equal(signed.headers['x-amz-content-sha256'], '93a23971a914e5eacbf0a8d25154cda309c3c1c72fbb9914d47c60f3cb681588')

  // Mock globalThis.fetch for S3, GitHub, GitLab, and Generic REST ETag tests
  const originalFetch = globalThis.fetch
  const calls = []
  try {
    // 4c. S3 Compatible Adapter PUT / GET / HEAD
    const s3Objects = new Map()
    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method || 'GET', headers: init.headers || {}, body: init.body })
      const u = String(url)
      if (init.method === 'HEAD') return new Response(null, { status: 200 })
      if (init.method === 'PUT') {
        s3Objects.set(u, String(init.body || ''))
        return new Response(null, { status: 200, headers: { etag: '"s3-etag-1"' } })
      }
      if (init.method === 'GET') {
        const val = s3Objects.get(u)
        return val !== undefined
          ? new Response(val, { status: 200, headers: { etag: '"s3-etag-1"' } })
          : new Response('Not Found', { status: 404 })
      }
      if (init.method === 'DELETE') {
        s3Objects.delete(u)
        return new Response(null, { status: 204 })
      }
      return new Response(null, { status: 405 })
    }

    const s3Creds = {
      url: 'https://s3.us-east-1.amazonaws.com',
      bucket: 'nkdb-bucket',
      prefix: 'team-a',
      region: 'us-east-1',
      accessKeyId: 'AKIA_TEST',
      secretAccessKey: 'SECRET_TEST'
    }
    const s3Client = syncMod.remoteWithAdapter('s3', s3Creds)
    assert.equal((await s3Client.test()).ok, true)
    const putS3 = await s3Client.put('workspace.json', '{"v":1}')
    assert.equal(putS3.etag, '"s3-etag-1"')
    assert.match(calls.at(-1).headers.Authorization, /^AWS4-HMAC-SHA256 /)
    const gotS3 = await s3Client.get('workspace.json')
    assert.equal(gotS3.body, '{"v":1}')
    await s3Client.remove('workspace.json')

    // 4d. GitHub Contents API mock (Unicode base64 + SHA locking)
    const ghFiles = new Map()
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url)
      const method = init.method || 'GET'
      if (method === 'GET' && u.endsWith('/repos/acme/schemas')) {
        return new Response(JSON.stringify({ id: 1 }), { status: 200 })
      }
      if (method === 'PUT') {
        const body = JSON.parse(String(init.body))
        const existing = ghFiles.get(u)
        if (existing && body.sha !== existing.sha) {
          return new Response(JSON.stringify({ message: 'SHA mismatch' }), { status: 409 })
        }
        const nextSha = 'sha_' + (ghFiles.size + 1) + '_' + body.content.length
        ghFiles.set(u, { content: body.content, sha: nextSha })
        return new Response(JSON.stringify({ content: { sha: nextSha } }), { status: 200 })
      }
      if (method === 'GET') {
        const cleanU = u.split('?')[0]
        const rec = ghFiles.get(cleanU)
        if (!rec) return new Response('Not Found', { status: 404 })
        return new Response(JSON.stringify({ content: rec.content, sha: rec.sha }), { status: 200 })
      }
      return new Response(null, { status: 404 })
    }

    const ghCreds = {
      url: 'https://api.github.com',
      gitProvider: 'github',
      owner: 'acme',
      repo: 'schemas',
      branch: 'main',
      token: 'ghp_test_token'
    }
    const gh = syncMod.getSyncAdapter('git')
    assert.equal((await gh.test(ghCreds)).ok, true)
    const ghCreate = await gh.put('er/model.json', '{"name":"大学数据库 🎓"}', ghCreds)
    assert.ok(ghCreate.sha)
    const ghRead = await gh.get('er/model.json', ghCreds)
    assert.equal(ghRead.body, '{"name":"大学数据库 🎓"}')
    assert.equal(ghRead.sha, ghCreate.sha)
    // Optimistic lock conflict on wrong SHA
    await assert.rejects(() => gh.put('er/model.json', '{"v":2}', ghCreds, '"wrong-sha"'), err => err.status === 409)
    // Succeeds with matching SHA
    const ghUpdate = await gh.put('er/model.json', '{"v":2}', ghCreds, ghRead.etag)
    assert.ok(ghUpdate.sha && ghUpdate.sha !== ghRead.sha)

    // 4e. GitLab Repository Files API mock
    const glFiles = new Map()
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url)
      const method = init.method || 'GET'
      assert.equal(init.headers['PRIVATE-TOKEN'], 'glpat_test')
      if (method === 'POST' || method === 'PUT') {
        const body = JSON.parse(String(init.body))
        const existing = glFiles.get(u)
        if (method === 'PUT' && existing && body.last_commit_id !== existing.commit) {
          return new Response('Conflict', { status: 409 })
        }
        const commit = 'gl_commit_' + body.content.length
        glFiles.set(u, { content: body.content, commit })
        return new Response(JSON.stringify({ file_path: 'project.json', commit_id: commit }), { status: method === 'POST' ? 201 : 200 })
      }
      if (method === 'GET') {
        const cleanU = u.split('?')[0]
        const rec = glFiles.get(cleanU)
        return new Response(JSON.stringify({ content: rec.content, last_commit_id: rec.commit }), { status: 200 })
      }
      return new Response(null, { status: 404 })
    }
    const glCreds = {
      url: 'https://gitlab.example/api/v4',
      gitProvider: 'gitlab',
      projectId: '42',
      branch: 'main',
      token: 'glpat_test'
    }
    const glPut1 = await gh.put('project.json', '{"name":"GitLab 测试"}', glCreds)
    const glGet = await gh.get('project.json', glCreds)
    assert.equal(glGet.body, '{"name":"GitLab 测试"}')
    assert.equal(glGet.sha, glPut1.sha)

    // 4f. Generic REST / KV adapter with ETag optimistic locking
    const kvStore = new Map()
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url)
      const method = init.method || 'GET'
      assert.equal(init.headers.Authorization, 'Bearer kv-secret')
      if (method === 'PUT') {
        const cur = kvStore.get(u)
        if (init.headers['If-None-Match'] === '*' && cur) {
          return new Response('Exists', { status: 412 })
        }
        if (init.headers['If-Match'] && (!cur || cur.etag !== init.headers['If-Match'])) {
          return new Response('Precondition Failed', { status: 412 })
        }
        const nextEtag = `"v${(cur?.ver || 0) + 1}"`
        kvStore.set(u, { body: String(init.body || ''), etag: nextEtag, ver: (cur?.ver || 0) + 1 })
        return new Response(null, { status: 200, headers: { etag: nextEtag } })
      }
      if (method === 'GET') {
        const cur = kvStore.get(u)
        if (!cur) return new Response('Not Found', { status: 404 })
        return new Response(cur.body, { status: 200, headers: { etag: cur.etag } })
      }
      return new Response(null, { status: 204 })
    }
    const restCreds = { url: 'https://kv.example.workers.dev/nkdb', token: 'kv-secret' }
    const rest = syncMod.remoteWithAdapter('rest', restCreds)
    const r1 = await rest.put('state.json', '{"rev":1}', '*')
    assert.equal(r1.etag, '"v1"')
    await assert.rejects(() => rest.put('state.json', '{"rev":2}', '*'), err => err.status === 412)
    await assert.rejects(() => rest.put('state.json', '{"rev":2}', '"stale"'), err => err.status === 412)
    const r2 = await rest.put('state.json', '{"rev":2}', r1.etag)
    assert.equal(r2.etag, '"v2"')
    assert.equal((await rest.get('state.json')).body, '{"rev":2}')
  } finally {
    globalThis.fetch = originalFetch
  }

  console.log('PASS 4/4: Sync adapter registry (S3 SigV4, GitHub/GitLab base64+SHA, Generic REST ETag locking)')
}

console.log('ALL TRACK 5 STORAGE, CANONICAL JSON, MIGRATION DIFF, AND SYNC ADAPTER TESTS PASSED')
