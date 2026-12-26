import ts from 'typescript'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {dirname,resolve} from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))

function loadModule(bundleCode) {
  return import('data:text/javascript;base64,' + Buffer.from(bundleCode, 'utf8').toString('base64'))
}

function transpile(name) {
  const text = readFileSync(resolve(here, name + '.ts'), 'utf8')
  return ts.transpileModule(text, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText
}

function stripImports(code) {
  return code.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*import\s+.*from\s+['"][^'"]+['"]\s*$/gm, '')
}

/* ------------------------------------------------------------------ */
/* 1. Strict TypeScript check on all owned files (zero errors/unused)  */
/* ------------------------------------------------------------------ */
{
  const owned = [
    'er-types.ts',
    'er-identifiers.ts',
    'er-derivation.ts',
    'er-extraction.ts',
    'er-range.ts',
    'er-isa-analysis.ts',
    'er-schema.ts',
    'inspect-er.ts',
    'er-surface.ts',
    'commands.ts',
    'models.ts'
  ].map(f => resolve(here, f))
  const cfgPath = resolve(here, 'tsconfig.json')
  const cfgRaw = ts.readConfigFile(cfgPath, p => readFileSync(p, 'utf8'))
  const parsed = ts.parseJsonConfigFileContent(cfgRaw.config, ts.sys, here)
  const program = ts.createProgram(parsed.fileNames, { ...parsed.options, noEmit: true })
  const ownedSet = new Set(owned.map(p => p.toLowerCase()))
  const diags = ts.getPreEmitDiagnostics(program).filter(d => d.file && ownedSet.has(resolve(d.file.fileName).toLowerCase()))
  if (diags.length) {
    const formatted = diags.map(d => {
      const pos = d.file.getLineAndCharacterOfPosition(d.start)
      return `${d.file.fileName}:${pos.line + 1}:${pos.character + 1} TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`
    }).join('\n')
    assert.fail('TypeScript diagnostics in owned files:\n' + formatted)
  }
  console.log('PASS TypeScript strict check on all 11 owned files')
}

/* ------------------------------------------------------------------ */
/* Load transpiled modules in-memory                                  */
/* ------------------------------------------------------------------ */
const fieldTreeJs = transpile('field-tree')
const identJs = stripImports(transpile('er-identifiers'))
const derivJs = stripImports(transpile('er-derivation'))
const schemaJs = transpile('field-type').replace(/export\s+/g,'') + stripImports(transpile('er-isa-analysis')).replace(/export\s+/g,'') + stripImports(transpile('er-schema'))
const extractJs = stripImports(transpile('er-extraction'))
const modelsJs = stripImports(transpile('models'))
const historyJs = transpile('editor-history')

const erSchema = await loadModule([
  fieldTreeJs.replace(/export\s+/g, ''),
  identJs.replace(/export\s+/g, ''),
  derivJs.replace(/export\s+/g, ''),
  schemaJs
].join('\n'))

const erIdent = await loadModule([
  fieldTreeJs.replace(/export\s+/g, ''),
  identJs
].join('\n'))

const erExtract = await loadModule([
  fieldTreeJs.replace(/export\s+/g, ''),
  extractJs
].join('\n'))

const erModels = await loadModule([
  fieldTreeJs.replace(/export\s+/g, ''),
  modelsJs
].join('\n'))

const editorHistory = await loadModule(historyJs)

const tEn = (en) => en
const tIt = (_en, it) => it
const tZh = (_en, _it, zh) => zh
const makeUid = () => { let n = 0; return (p) => p + '_' + (++n) }
const uniqueName = (base, taken) => {
  const used = new Set(taken.map(s => s.toLowerCase()))
  if (!used.has(base.toLowerCase())) return base
  let i = 2
  while (used.has((base + i).toLowerCase())) i++
  return base + i
}

/* ------------------------------------------------------------------ */
/* 2. Runtime VNode tests for Bug 1, Bug 2, Bug 3A, Bug 3C, Tasks 4-5 */
/* ------------------------------------------------------------------ */
{
  // Build a lightweight VNode harness to execute rangeEditor and inspectER directly!
  let renderedTree = null
  let rearrangeCalls = 0
  let sharedEffects = 0
  const vnodeHelper = `
    function h(type, propsOrChildren, maybeChildren) {
      let props = {}, children = []
      if (propsOrChildren && typeof propsOrChildren === 'object' && !Array.isArray(propsOrChildren) && !propsOrChildren.__vnode) {
        props = propsOrChildren
        children = maybeChildren === undefined ? [] : (Array.isArray(maybeChildren) ? maybeChildren : [maybeChildren])
      } else if (propsOrChildren !== undefined) {
        children = Array.isArray(propsOrChildren) ? propsOrChildren : [propsOrChildren]
      }
      return { __vnode: true, type, props, children: children.flat(Infinity).filter(x => x !== null && x !== undefined && x !== false) }
    }
    const isVNode = v => !!(v && v.__vnode)
    const render = (vnode) => { globalThis.__LAST_VNODE__ = vnode }
    const __EXAM__ = false
    const WS = { t: (en) => en }
    const springOpen = 'ease'
    const effect = (_el, kind) => { if (kind === 'shared') globalThis.__SHARED_EFFECTS__++ }
    const rearrange = () => { globalThis.__REARRANGE_CALLS__++; return () => {} }
    const HTMLInputElement = class {}
    const CSS = { escape: (s) => String(s) }
    const advice = (text) => h('span', { class: 'nk-advice' }, text)
    const section = (title, body, badge) => h('div', { class: 'insp-section' }, [h('div', { class: 'insp-title' }, [title, badge]), ...body])
  `
  const controlsJs = stripImports(transpile('controls')).replace(/export\s+/g, '').replace(/\bconst section\b/, 'const _ctrlSection')
  const rangeJs = stripImports(transpile('er-range')).replace(/export\s+/g, '')
  const inspectJs = stripImports(transpile('inspect-er'))
  const inspMod = await loadModule([
    vnodeHelper,
    fieldTreeJs.replace(/export\s+/g, ''),
    identJs.replace(/export\s+/g, ''),
    controlsJs,
    'const renderControls = show',
    rangeJs,
    'export { rangeEditor }',
    inspectJs
  ].join('\n'))

  function walkVNodes(node, visit) {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(n => walkVNodes(n, visit)); return }
    visit(node)
    if (Array.isArray(node.children)) node.children.forEach(c => walkVNodes(c, visit))
  }
  function findAll(root, pred) {
    const out = []
    walkVNodes(root, n => { if (pred(n)) out.push(n) })
    return out
  }
  function hasClass(n, cls) {
    const c = n?.props?.class
    if (typeof c === 'string') return c.split(/\s+/).includes(cls)
    if (Array.isArray(c)) return c.some(x => typeof x === 'string' && x.split(/\s+/).includes(cls))
    return false
  }

  // Bug 1: rangeEditor wraps Apply button in <div class="insp-actions nk-range-actions">
  const rangeTree = inspMod.rangeEditor(tEn, 0, 'N', { 'data-attr-id': 'a1' })
  assert.equal(rangeTree.type, 'details')
  const actionWraps = findAll(rangeTree, n => n.type === 'div' && hasClass(n, 'nk-range-actions') && hasClass(n, 'insp-actions'))
  assert.equal(actionWraps.length, 1, 'Apply button must be wrapped in .insp-actions.nk-range-actions')
  assert.equal(findAll(actionWraps[0], n => n.type === 'button' && n.props?.['data-act'] === 'set-bounds').length, 1)

  // Bug 2 & Bug 3A & Bug 3C: execute inspectER on an entity with ONLY a composite attribute (no other PK!)
  const fakePanel = {
    scrollTop: 0,
    querySelector: (sel) => sel === '.insp' ? {} : null
  }
  const compModel = {
    version: 1, locked: [], name: 'CompUI',
    entities: [{
      id: 'e1', type: 'entity', name: 'AddressBook', x: 0, y: 0, weak: false, fks: [],
      attributes: [
        {
          id: 'a_addr', name: 'Address', type: 'AUTO', composite: true, multi: false, nocard: true, key: false,
          children: [
            { id: 'c1', name: 'street', type: 'VARCHAR(64)', multi: false, nocard: true, key: false },
            { id: 'c2', name: 'multiSub', type: 'VARCHAR(64)', multi: true, nocard: false, min: 0, key: false },
            { id: 'c3', name: 'derivedSub', type: 'VARCHAR(64)', multi: false, nocard: true, key: false, derived: { expression: 'street', sources: ['c1'], stored: false } },
            { id: 'c4', name: 'nestedComp', type: 'AUTO', composite: true, multi: false, nocard: true, key: false, children: [{ id: 'c4a', name: 'leaf', type: 'TEXT', multi: false, nocard: true }] }
          ]
        },
        { id: 'a_simple', name: 'label', type: 'VARCHAR(64)', multi: false, nocard: true, key: false }
      ]
    }],
    relationships: [{
      id: 'r1', type: 'relationship', name: 'Rel', x: 0, y: 0, participants: [],
      attributes: [{
        id: 'ra1', name: 'Period', type: 'AUTO', composite: true, multi: false, nocard: true,
        children: [{ id: 'rc1', name: 'start', type: 'DATE', multi: false, nocard: true }]
      }]
    }],
    isas: []
  }
  const baseHelpers = {
    fkEntries: () => [], fkLabel: () => '', fkIsIdentifying: () => false, fkCandidates: () => [],
    analyzeIsaStrategy: erSchema.analyzeIsaStrategy
  }

  // Open detail view of composite attribute on entity (NO other top-level PK exists!)
  globalThis.__REARRANGE_CALLS__ = 0
  globalThis.__SHARED_EFFECTS__ = 0
  inspMod.inspectER(fakePanel, compModel, { ntype: 'entity', id: 'e1' }, 'a_addr', '', ['AUTO', 'VARCHAR(64)'], baseHelpers, [])
  renderedTree = globalThis.__LAST_VNODE__
  const miniRows = findAll(renderedTree, n => n.type === 'div' && hasClass(n, 'attr-child-row'))
  assert.equal(miniRows.length, 4)
  const pkBox = (row) => findAll(row, n => n.type === 'input' && n.props?.type === 'checkbox')[0]
  assert.equal(pkBox(miniRows[0]).props.disabled, false, 'Bug 3A: leaf subattribute PK must be ENABLED even with no other top-level PK')
  assert.equal(pkBox(miniRows[1]).props.disabled, true, 'multivalued subattribute PK must be disabled')
  assert.equal(pkBox(miniRows[2]).props.disabled, true, 'derived subattribute PK must be disabled')
  assert.equal(pkBox(miniRows[3]).props.disabled, true, 'composite subattribute PK must be disabled')
  assert(findAll(renderedTree, n => n.type === 'button' && n.props?.['data-act'] === 'flatten-composite').length === 1, 'Flatten composite button rendered')

  // Bug 3C: re-render SAME owner + attr (e.g. after addChild / delChild) -> ZERO rearrange, ZERO shared slide effect!
  globalThis.__REARRANGE_CALLS__ = 0
  globalThis.__SHARED_EFFECTS__ = 0
  inspMod.inspectER(fakePanel, compModel, { ntype: 'entity', id: 'e1' }, 'a_addr', '', ['AUTO', 'VARCHAR(64)'], baseHelpers, [])
  assert.equal(globalThis.__REARRANGE_CALLS__, 0, 'Bug 3C: rearrange must NOT run inside attribute detail view')
  assert.equal(globalThis.__SHARED_EFFECTS__, 0, 'Bug 3C: staying on same owner+attr must NOT flash shared transition')

  // Bug 2: detail view of leaf attribute has structured derived attribute wrappers
  inspMod.inspectER(fakePanel, compModel, { ntype: 'entity', id: 'e1' }, 'a_simple', '', ['AUTO', 'VARCHAR(64)'], baseHelpers, [])
  const derivedBox = findAll(globalThis.__LAST_VNODE__, n => n.type === 'details' && n.props?.['data-derived'] !== undefined)[0]
  assert(derivedBox, 'derived details block rendered on leaf attribute')
  assert.equal(findAll(derivedBox, n => hasClass(n, 'nk-derived-flag')).length, 1)
  assert.equal(findAll(derivedBox, n => hasClass(n, 'nk-derived-sources')).length, 1)
  assert.equal(findAll(derivedBox, n => hasClass(n, 'nk-derived-title')).length, 1)
  assert.equal(findAll(derivedBox, n => hasClass(n, 'nk-derived-list')).length, 1)
  assert.equal(findAll(derivedBox, n => hasClass(n, 'insp-actions')).length, 1)

  // Bug 3A: relationship composite subattribute omits entity PK checkbox completely
  inspMod.inspectER(fakePanel, compModel, { ntype: 'relationship', id: 'r1' }, 'ra1', '', ['AUTO', 'DATE'], baseHelpers, [])
  const relChildRow = findAll(globalThis.__LAST_VNODE__, n => hasClass(n, 'attr-child-row'))[0]
  assert.equal(findAll(relChildRow, n => n.type === 'input' && n.props?.type === 'checkbox').length, 0, 'relationship subattribute must omit entity PK checkbox')

  // Task 4 & Task 5 UI: ISA inspector renders strategy selector, collapsible live preview & Advanced constraints
  const isaModel = {
    version: 1, locked: [], name: 'IsaUI',
    entities: [
      { id: 'ep', type: 'entity', name: 'Parent', x: 0, y: 0, weak: false, fks: [], attributes: [{ id: 'ep_id', name: 'id', type: 'INT', key: true, multi: false, nocard: true }] },
      { id: 'ec', type: 'entity', name: 'Child', x: 0, y: 100, weak: false, fks: [], attributes: [{ id: 'ec_x', name: 'extra', type: 'TEXT', multi: false, nocard: true }] }
    ],
    relationships: [],
    isas: [{ id: 'i1', type: 'isa', name: 'ISA', x: 0, y: 50, parentId: 'ep', childIds: ['ec'], totality: 'p', exclusivity: 'e' }]
  }
  inspMod.inspectER(fakePanel, isaModel, { ntype: 'isa', id: 'i1' }, undefined, '', ['AUTO'], {
    ...baseHelpers,
    isaDraftStrategy: () => 'concrete-subtypes'
  }, [])
  const isaVnode = globalThis.__LAST_VNODE__
  assert.equal(findAll(isaVnode, n => n.type === 'select' && n.props?.['data-act'] === 'preview-isa-strategy').length, 1, 'ISA strategy selector rendered')
  assert.equal(findAll(isaVnode, n => n.type === 'details' && n.props?.['data-isa-preview'] !== undefined).length, 1, 'collapsible ISA live preview rendered')
  assert.equal(findAll(isaVnode, n => n.type === 'button' && n.props?.['data-act'] === 'apply-isa-strategy').length, 1, 'Apply ISA strategy button rendered')
  assert(findAll(isaVnode, n => hasClass(n, 'err-note')).length >= 1, 'unsafe partial concrete-subtypes displays err-note warning in inspector')
  assert.equal(findAll(isaVnode, n => n.type === 'details' && n.props?.['data-constraints-panel'] !== undefined).length, 1, 'collapsed Advanced constraints panel rendered')

  // Task 5 UI: relationship with >=2 participants renders Convert to associative entity button
  const rel2Model = {
    ...isaModel,
    relationships: [{
      id: 'r2', type: 'relationship', name: 'Links', x: 0, y: 0, attributes: [],
      participants: [
        { id: 'p1', entityId: 'ep', min: 0, max: 'N', role: '', bendX: 0, bendY: 0 },
        { id: 'p2', entityId: 'ec', min: 0, max: 'N', role: '', bendX: 0, bendY: 0 }
      ]
    }]
  }
  inspMod.inspectER(fakePanel, rel2Model, { ntype: 'relationship', id: 'r2' }, undefined, '', ['AUTO'], baseHelpers, [])
  assert.equal(findAll(globalThis.__LAST_VNODE__, n => n.type === 'button' && n.props?.['data-act'] === 'reify-relationship').length, 1, 'reify-relationship button rendered')

  // Verify drag skip guard in er-surface.ts
  const surfSrc = readFileSync(resolve(here, 'er-surface.ts'), 'utf8')
  assert.match(surfSrc, /if\(a\?\.moved\)return/, 'attribute drag must skip inspector re-render')
  assert.match(surfSrc, /keepInspector:true/, 'board coordinate drags keep inspector stable')
  console.log('PASS Bug 1, Bug 2, Bug 3A, Bug 3C runtime VNode & guard checks')
}

/* ------------------------------------------------------------------ */
/* 3. Bug 3B: Composite PK migration & legacy backward compatibility  */
/* ------------------------------------------------------------------ */
{
  const uid = makeUid()
  const graph = erModels.normalizeER({
    name: 'CompositePK',
    entities: [{
      id: 'e1', name: 'Room', x: 0, y: 0, weak: false, fks: [],
      attributes: [{ id: 'a1', name: 'code', type: 'VARCHAR(64)', key: true, nocard: true, multi: false }]
    }],
    relationships: [],
    isas: []
  }, uid)

  const added = erModels.nkFields.editAttribute(graph, 'entity', 'e1', 'a1', undefined, true, '', uid, uniqueName)
  const attr = graph.entities[0].attributes[0]
  assert.equal(added.first, 'code')
  assert.equal(attr.composite, true)
  assert.equal(attr.key, false, 'composite parent must not retain stale hidden a.key=true')
  assert.equal(attr.children.length, 1)
  assert.equal(attr.children[0].key, true, 'first subattribute inherits PK from parent')

  erModels.nkFields.editAttribute(graph, 'entity', 'e1', 'a1', undefined, true, '', uid, uniqueName)
  attr.children[1].key = true

  const built = erSchema.buildSchema(graph)
  const pks = built.tables[0].columns.filter(c => c.pk).map(c => c.name)
  assert.equal(pks.length, 2)
  assert(!pks.includes('id'), 'should not synthesize surrogate id when composite subattributes form PK')

  erModels.nkFields.editAttribute(graph, 'entity', 'e1', 'a1', attr.children[1].id, false, '', uid, uniqueName)
  erModels.nkFields.editAttribute(graph, 'entity', 'e1', 'a1', attr.children[0].id, false, '', uid, uniqueName)
  assert.equal(attr.composite, false)
  assert.equal(attr.children.length, 0)
  assert.equal(attr.key, true, 'deleting last keyed subattribute restores parent a.key=true')

  const legacy = {
    version: 1, locked: [], name: 'LegacyCompositeKey',
    entities: [{
      id: 'ent_leg', type: 'entity', name: 'Building', x: 0, y: 0, weak: false, fks: [],
      attributes: [{
        id: 'addr', name: 'Address', type: 'AUTO', key: true, composite: true, multi: false, nocard: true,
        children: [
          { id: 'c_st', name: 'street', type: 'VARCHAR(64)', key: false, multi: false, nocard: true },
          { id: 'c_no', name: 'number', type: 'INT', key: false, multi: false, nocard: true },
          { id: 'c_virt', name: 'full', type: 'VARCHAR(255)', key: false, multi: false, nocard: true, derived: { expression: 'street + number', sources: ['c_st', 'c_no'], stored: false } }
        ]
      }],
      candidateKeys: [{ id: 'ak1', name: 'DupKey', members: ['c_st', 'c_no'] }]
    }],
    relationships: [], isas: []
  }
  const legBuilt = erSchema.buildSchema(legacy)
  const legPks = legBuilt.tables[0].columns.filter(c => c.pk).map(c => c.name)
  assert.deepEqual(legPks, ['Address_street', 'Address_number'], 'legacy composite PK falls back to non-virtual leaves')
  const keyCheck = erIdent.inspectKeys(legacy.entities[0])
  assert.equal(keyCheck[0].error, 'duplicate', 'er-identifiers detects duplicate alternate key matching legacy composite PK')
  console.log('PASS Bug 3B composite PK migration, restore & legacy backward compatibility')
}

/* ------------------------------------------------------------------ */
/* 4. Task 4: All 3 ISA strategies & (t/p, e/o) applicability matrix  */
/* ------------------------------------------------------------------ */
function universityModel(totality = 't', exclusivity = 'e', strategy = undefined) {
  return {
    version: 1, locked: [], name: 'University',
    entities: [
      { id: 'ent_person', type: 'entity', name: 'Person', x: 0, y: 0, weak: false, fks: [], attributes: [
        { id: 'p_id', name: 'id', type: 'INT', key: true, multi: false, nocard: true },
        { id: 'p_name', name: 'name', type: 'VARCHAR(64)', multi: false, nocard: true },
        { id: 'p_phone', name: 'phone', type: 'VARCHAR(32)', multi: true, min: 0, nocard: false }
      ] },
      { id: 'ent_city', type: 'entity', name: 'City', x: 0, y: 200, weak: false, fks: [], attributes: [
        { id: 'ci_id', name: 'id', type: 'INT', key: true, multi: false, nocard: true },
        { id: 'ci_name', name: 'name', type: 'VARCHAR(64)', multi: false, nocard: true }
      ] },
      { id: 'ent_event', type: 'entity', name: 'Event', x: 0, y: 360, weak: false, fks: [], attributes: [
        { id: 'ev_id', name: 'id', type: 'INT', key: true, multi: false, nocard: true }
      ] },
      { id: 'ent_badge', type: 'entity', name: 'Badge', x: 0, y: 500, weak: false, fks: [], attributes: [
        { id: 'bg_id', name: 'id', type: 'INT', key: true, multi: false, nocard: true }
      ] },
      { id: 'ent_dept', type: 'entity', name: 'Department', x: 100, y: 200, weak: false, fks: [], attributes: [
        { id: 'd_id', name: 'id', type: 'INT', key: true, multi: false, nocard: true }
      ] },
      { id: 'ent_prof', type: 'entity', name: 'Professor', x: 200, y: 100, weak: false, fks: [], attributes: [
        { id: 'pr_email', name: 'email', type: 'VARCHAR(255)', multi: false, nocard: true },
        { id: 'pr_office', name: 'office', type: 'VARCHAR(64)', multi: false, nocard: true }
      ] },
      { id: 'ent_stu', type: 'entity', name: 'Student', x: 400, y: 100, weak: false, fks: [], attributes: [
        { id: 'st_email', name: 'email', type: 'VARCHAR(255)', multi: false, nocard: true },
        { id: 'st_birth', name: 'birthDate', type: 'DATE', multi: false, nocard: true }
      ] },
      { id: 'ent_course', type: 'entity', name: 'Course', x: 300, y: 300, weak: false, fks: [], attributes: [
        { id: 'co_id', name: 'id', type: 'INT', key: true, multi: false, nocard: true },
        { id: 'co_title', name: 'title', type: 'VARCHAR(255)', multi: false, nocard: true }
      ] }
    ],
    relationships: [
      { id: 'rel_lives', type: 'relationship', name: 'LivesIn', x: 0, y: 100, attributes: [], participants: [
        { id: 'pl1', entityId: 'ent_person', min: 1, max: '1', role: '', bendX: 0, bendY: 0 },
        { id: 'pl2', entityId: 'ent_city', min: 0, max: 'N', role: '', bendX: 0, bendY: 0 }
      ] },
      { id: 'rel_owns_badge', type: 'relationship', name: 'IssuedTo', x: 0, y: 420, attributes: [], participants: [
        { id: 'po1', entityId: 'ent_badge', min: 1, max: '1', role: '', bendX: 0, bendY: 0 },
        { id: 'po2', entityId: 'ent_person', min: 0, max: 'N', role: '', bendX: 0, bendY: 0 }
      ] },
      { id: 'rel_attends', type: 'relationship', name: 'Attends', x: 0, y: 300, attributes: [], participants: [
        { id: 'pa1', entityId: 'ent_person', min: 0, max: 'N', role: '', bendX: 0, bendY: 0 },
        { id: 'pa2', entityId: 'ent_event', min: 0, max: 'N', role: '', bendX: 0, bendY: 0 }
      ] },
      { id: 'rel_advises', type: 'relationship', name: 'Advises', x: 300, y: 100, attributes: [], participants: [
        { id: 'pad1', entityId: 'ent_prof', min: 0, max: 'N', role: '', bendX: 0, bendY: 0 },
        { id: 'pad2', entityId: 'ent_stu', min: 0, max: '1', role: '', bendX: 0, bendY: 0 }
      ] },
      { id: 'rel_belongs', type: 'relationship', name: 'BelongsTo', x: 200, y: 200, attributes: [], participants: [
        { id: 'pb1', entityId: 'ent_dept', min: 1, max: 'N', role: '', bendX: 0, bendY: 0 },
        { id: 'pb2', entityId: 'ent_stu', min: 1, max: '1', role: '', bendX: 0, bendY: 0 }
      ] },
      { id: 'rel_teaches', type: 'relationship', name: 'Teaches', x: 300, y: 200, attributes: [], participants: [
        { id: 'pt1', entityId: 'ent_prof', min: 0, max: 'N', role: '', bendX: 0, bendY: 0 },
        { id: 'pt2', entityId: 'ent_course', min: 0, max: '1', role: '', bendX: 0, bendY: 0 }
      ] },
      { id: 'rel_enrolls', type: 'relationship', name: 'Enrolls', x: 400, y: 250, attributes: [
        { id: 'en_grade', name: 'grade', type: 'DECIMAL(10,2)', multi: false, nocard: true }
      ], participants: [
        { id: 'pe1', entityId: 'ent_stu', min: 0, max: 'N', role: '', bendX: 0, bendY: 0 },
        { id: 'pe2', entityId: 'ent_course', min: 0, max: 'N', role: '', bendX: 0, bendY: 0 }
      ] }
    ],
    isas: [
      { id: 'isa_person', type: 'isa', name: 'ISA', x: 200, y: 50, parentId: 'ent_person', childIds: ['ent_prof', 'ent_stu'], totality, exclusivity, ...(strategy ? { strategy } : {}) }
    ]
  }
}

function assertValidFks(schema) {
  const names = new Set(schema.tables.map(t => t.name))
  for (const tbl of schema.tables) {
    for (const col of tbl.columns) {
      if (col.fk) assert(names.has(col.fk.table), `Dangling FK in ${tbl.name}.${col.name} -> ${col.fk.table}`)
    }
  }
}

{
  // Strategy A: parent-child
  const sA = erSchema.buildSchema(universityModel('t', 'e'))
  assertValidFks(sA)
  assert(sA.tables.some(t => t.name === 'Person'))
  assert(sA.tables.find(t => t.name === 'Professor').columns.some(c => c.pk && c.fk?.table === 'Person'))

  // Strategy B: single-table (t, e)
  const sBe = erSchema.buildSchema(universityModel('t', 'e', 'single-table'))
  assertValidFks(sBe)
  const personBe = sBe.tables.find(t => t.name === 'Person')
  assert(!sBe.tables.some(t => t.name === 'Professor' || t.name === 'Student'))
  assert(personBe.columns.some(c => c.name === 'person_type' && c.nn === true))
  assert(personBe.columns.some(c => c.name === 'professor_email' && !c.nn))
  assert(personBe.columns.some(c => c.name === 'student_email' && !c.nn))
  assert(personBe.columns.some(c => c.name === 'professor_id' && c.fk?.table === 'Person' && !c.nn), 'sibling-to-sibling Advises redirects to nullable self-FK professor_id on Person')
  assert(personBe.columns.some(c => c.fk?.table === 'Department' && c.nn === false), 'folded subtype FK on parent table is nullable')
  assert(sBe.tables.find(t => t.name === 'Course').columns.some(c => c.fk?.table === 'Person'))
  assert(sBe.tables.find(t => t.name === 'Enrolls').columns.some(c => c.fk?.table === 'Person'))

  // Strategy B: single-table (p, e) & (t, o)
  const sBpe = erSchema.buildSchema(universityModel('p', 'e', 'single-table'))
  assert.equal(sBpe.tables.find(t => t.name === 'Person').columns.find(c => c.name === 'person_type').nn, false)
  const sBto = erSchema.buildSchema(universityModel('t', 'o', 'single-table'))
  assert(sBto.tables.find(t => t.name === 'Person').columns.some(c => c.name === 'is_professor' && c.type === 'BOOLEAN'))
  assert(sBto.tables.find(t => t.name === 'Person').columns.some(c => c.name === 'is_student' && c.type === 'BOOLEAN'))

  // Strategy C: concrete-subtypes (t, e) -> removes Person, pushes PK/attrs/multivalued/relationships cleanly!
  const sC = erSchema.buildSchema(universityModel('t', 'e', 'concrete-subtypes'))
  assertValidFks(sC)
  assert(!sC.tables.some(t => t.name === 'Person'))
  for (const childName of ['Professor', 'Student']) {
    const tbl = sC.tables.find(t => t.name === childName)
    assert(tbl.columns.some(c => c.name === 'id' && c.pk && !c.fk))
    assert(tbl.columns.some(c => c.name === 'name'))
    assert(tbl.columns.some(c => c.fk?.table === 'City'), '1:N (parent max=1) pushes FK into each child table')
    assert(sC.tables.some(t => t.name === childName + '_phone'), 'parent multivalued attribute pushed down to concrete child tables')
    assert(sC.tables.some(t => t.name === 'Attends_' + childName), 'parent N:M expanded into per-subtype junction tables')
  }
  const badgeC = sC.tables.find(t => t.name === 'Badge')
  assert(badgeC.columns.some(c => c.fk?.table === 'Professor' && !c.nn), '1:N (parent max=N) adds nullable FK per concrete subtype')
  assert(badgeC.columns.some(c => c.fk?.table === 'Student' && !c.nn))

  // Full applicability matrix (3 strategies x 4 combinations)
  for (const [tot, exc] of [['t', 'e'], ['t', 'o'], ['p', 'e'], ['p', 'o']]) {
    const m = universityModel(tot, exc)
    const isa = m.isas[0]
    assert.equal(erSchema.analyzeIsaStrategy(m, isa, 'parent-child', tEn).applicable, true)
    assert.equal(erSchema.analyzeIsaStrategy(m, isa, 'single-table', tEn).applicable, true)
    const aCS = erSchema.analyzeIsaStrategy(m, isa, 'concrete-subtypes', tEn)
    assert.equal(aCS.applicable, tot === 't' && exc === 'e')
    if (!aCS.applicable) assert(aCS.warnings.length > 0)
  }

  // EN/IT/ZH translations
  const mPO = universityModel('p', 'o')
  assert(erSchema.analyzeIsaStrategy(mPO, mPO.isas[0], 'concrete-subtypes', tIt).warnings.length >= 2)
  assert(erSchema.analyzeIsaStrategy(mPO, mPO.isas[0], 'concrete-subtypes', tZh).warnings.length >= 2)

  // checkModel + single-step undo for ISA strategy
  assert(erSchema.checkModel(universityModel('p', 'e', 'concrete-subtypes')).some(i => i.level === 'err'))
  assert(erSchema.checkModel(universityModel('t', 'o', 'concrete-subtypes')).some(i => i.level === 'warn'))

  let curModel = universityModel('t', 'e')
  const hist = editorHistory.createHistory({ get: () => curModel, set: m => { curModel = m }, limit: 20 })
  curModel.isas[0].strategy = 'single-table'
  hist.push()
  assert.equal(curModel.isas[0].strategy, 'single-table')
  assert.equal(hist.undo(), true)
  assert.equal(curModel.isas[0].strategy, undefined, 'single Ctrl+Z undoes ISA strategy change')

  // Persistence in normalizeER
  const uid = makeUid()
  assert.equal(erModels.normalizeER(universityModel('t', 'e', 'single-table'), uid).isas[0].strategy, 'single-table')
  assert.equal('strategy' in erModels.normalizeER(universityModel('t', 'e'), uid).isas[0], false)
  console.log('PASS Task 4 all 3 ISA strategies, edge redirects, (t/p, e/o) matrix, undo & persistence')
}

/* ------------------------------------------------------------------ */
/* 5. Task 5: flattenComposite, reifyRelationship & constraints       */
/* ------------------------------------------------------------------ */
{
  // 5A. flattenComposite + single-step undo
  let model = {
    version: 1, locked: [], name: 'FlattenTest',
    entities: [{
      id: 'e_emp', type: 'entity', name: 'Employee', x: 0, y: 0, weak: false, fks: [],
      attributes: [
        {
          id: 'a_code', name: 'Code', type: 'AUTO', composite: true, multi: false, nocard: true, key: false,
          children: [
            { id: 'c_dept', name: 'dept', type: 'VARCHAR(16)', key: true, multi: false, nocard: true },
            { id: 'c_num', name: 'num', type: 'INT', key: true, multi: false, nocard: true }
          ]
        },
        {
          id: 'a_addr', name: 'Address', type: 'AUTO', composite: true, multi: false, nocard: false, min: 0, key: false,
          children: [
            { id: 'c_city', name: 'city', type: 'VARCHAR(64)', multi: false, nocard: true },
            { id: 'c_zip', name: 'zip', type: 'VARCHAR(16)', multi: false, nocard: true }
          ]
        },
        {
          id: 'a_tags', name: 'Tags', type: 'AUTO', composite: true, multi: true, nocard: false, min: 0,
          children: [{ id: 'c_tag', name: 'label', type: 'VARCHAR(32)', multi: false, nocard: true }]
        }
      ],
      candidateKeys: [
        { id: 'ak_leaf', name: 'ByCityZip', members: ['c_city', 'c_zip'] },
        { id: 'ak_parent', name: 'LegacyParentRef', members: ['a_addr'] }
      ]
    }],
    relationships: [], isas: []
  }
  const hist = editorHistory.createHistory({ get: () => model, set: m => { model = m }, limit: 20 })
  assert(erExtract.flattenComposite(model, model.entities[0], 'a_tags', tEn)?.error)

  const before = structuredClone(model)
  const planCode = erExtract.flattenComposite(model, model.entities[0], 'a_code', tEn)
  assert.deepEqual(model, before)
  planCode.apply()
  hist.push()
  assert.deepEqual(erSchema.buildSchema(model).tables[0].columns.filter(c => c.pk).map(c => c.name), ['Code_dept', 'Code_num'])

  // Undo restores composite attribute in 1 step
  assert.equal(hist.undo(), true)
  assert.equal(model.entities[0].attributes[0].composite, true)
  assert.equal(model.entities[0].attributes[0].children.length, 2)

  // Flatten optional composite & verify candidateKeys update
  erExtract.flattenComposite(model, model.entities[0], 'a_addr', tEn).apply()
  assert.deepEqual(model.entities[0].candidateKeys[1].members, ['c_city', 'c_zip'])
  console.log('PASS Task 5A flattenComposite PK, optionality, candidate keys & single-step undo')
}

{
  // 5B. reifyRelationship (M:N + ternary + recursive) & single-step undo
  const uid = makeUid()
  let model = {
    version: 1, locked: [], name: 'ReifyTest',
    entities: [
      { id: 'e_stu', type: 'entity', name: 'Student', x: 0, y: 0, weak: false, fks: [], attributes: [{ id: 's_id', name: 'sid', type: 'INT', key: true, multi: false, nocard: true }] },
      { id: 'e_crs', type: 'entity', name: 'Course', x: 400, y: 0, weak: false, fks: [], attributes: [{ id: 'c_id', name: 'cid', type: 'INT', key: true, multi: false, nocard: true }] },
      { id: 'e_trm', type: 'entity', name: 'Term', x: 200, y: 300, weak: false, fks: [], attributes: [{ id: 't_id', name: 'tid', type: 'INT', key: true, multi: false, nocard: true }] }
    ],
    relationships: [
      {
        id: 'r_enr', type: 'relationship', name: 'Enrolls', x: 200, y: 100,
        attributes: [{ id: 'a_grade', name: 'grade', type: 'DECIMAL(10,2)', multi: false, nocard: true }],
        participants: [
          { id: 'p1', entityId: 'e_stu', min: 0, max: 'N', role: 'learner', bendX: 0, bendY: 0 },
          { id: 'p2', entityId: 'e_crs', min: 1, max: 'N', role: '', bendX: 0, bendY: 0 },
          { id: 'p3', entityId: 'e_trm', min: 0, max: 'N', role: '', bendX: 0, bendY: 0 }
        ]
      }
    ],
    isas: [],
    constraints: [
      { id: 'con_1', name: 'EnrollRule', kind: 'identifying', targets: ['r_enr'], note: 'Unique per term', logical: true }
    ]
  }
  const hist = editorHistory.createHistory({ get: () => model, set: m => { model = m }, limit: 20 })
  const snap = structuredClone(model)
  const plan = erExtract.reifyRelationship(model, 'r_enr', tEn)
  assert.deepEqual(model, snap)

  const { entity, relationships } = plan.apply(uid)
  hist.push()
  assert.equal(entity.name, 'Enrolls')
  assert.equal(relationships.length, 3, 'ternary relationship creates 3 binary relationships')
  assert.equal(entity.fks.length, 3)
  assert.deepEqual(model.constraints[0].targets, [entity.id])

  const reifiedSchema = erSchema.buildSchema(model)
  assertValidFks(reifiedSchema)
  const enrollsTbl = reifiedSchema.tables.find(t => t.name === 'Enrolls')
  assert.equal(enrollsTbl.columns.filter(c => c.pk).length, 3, 'ternary associative entity has 3-column composite PK')
  assert(enrollsTbl.columns.some(c => c.name === 'grade' && !c.pk))

  // Single Ctrl+Z restores original ternary relationship and constraint target!
  assert.equal(hist.undo(), true)
  assert.equal(model.relationships.length, 1)
  assert.equal(model.relationships[0].id, 'r_enr')
  assert.equal(model.entities.length, 3)
  assert.deepEqual(model.constraints[0].targets, ['r_enr'])
  console.log('PASS Task 5B reifyRelationship (ternary, FKs, schema & single-step undo)')
}

{
  // 5C. Semantic constraints preservation, validation & schema notes/warnings
  const uid = makeUid()
  const raw = {
    name: 'ConstraintsTest',
    entities: [
      { id: 'e1', name: 'Person', attributes: [{ id: 'a1', name: 'id', key: true }] },
      { id: 'e2', name: 'Project', attributes: [{ id: 'a2', name: 'id', key: true }] }
    ],
    relationships: [
      { id: 'r1', name: 'Leads', participants: [{ entityId: 'e1', min: 0, max: 'N' }, { entityId: 'e2', min: 1, max: '1' }] },
      { id: 'r2', name: 'WorksOn', participants: [{ entityId: 'e1', min: 0, max: 'N' }, { entityId: 'e2', min: 0, max: 'N' }] }
    ],
    isas: [],
    constraints: [
      { id: 'c1', name: 'LeadInWorks', kind: 'inclusion', targets: ['r1', 'r2'], note: 'Leader must work on project', logical: true },
      { id: 'c2', name: 'BrokenRef', kind: 'xor', targets: ['r1', 'missing_id'], logical: true }
    ]
  }
  const normalized = erModels.normalizeER(raw, uid)
  const reloaded = erModels.normalizeER(JSON.parse(JSON.stringify(normalized)), uid)
  assert.deepEqual(reloaded.constraints, normalized.constraints)

  const issues = erSchema.checkModel(reloaded)
  assert(issues.some(i => i.level === 'warn' && i.msg.includes('BrokenRef')))

  const built = erSchema.buildSchema(reloaded)
  assert(built.notes.some(n => n.includes('LeadInWorks') && n.includes('Leads') && n.includes('WorksOn')))
  assert(built.warnings.some(w => w.includes('LeadInWorks')))
  assert(built.warnings.some(w => w.includes('BrokenRef')))
  console.log('PASS Task 5C semantic constraints persistence, validation & schema notes/warnings')
}

console.log('ALL TESTS PASSED')
