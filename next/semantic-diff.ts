import {primaryFields} from './reference-model'
import type {Translate} from './projects'

export type DiffTool = 'er' | 'translater' | 'noer' | 'ra'
export type DiffSeverity = 'breaking' | 'caution' | 'safe'
export type DiffAction = 'added' | 'removed' | 'renamed' | 'modified'

export interface SemanticChange {
  id: string
  tool: DiffTool
  entityType: string
  objectId?: string
  objectName: string
  parentName?: string
  action: DiffAction
  severity: DiffSeverity
  summary: string
  before?: string
  after?: string
  reason?: string
}

export interface SemanticDiffResult {
  changes: SemanticChange[]
  byTool: Record<DiffTool, SemanticChange[]>
  counts: {
    total: number
    breaking: number
    caution: number
    safe: number
    byTool: Record<DiffTool, number>
  }
  hasBreaking: boolean
}

export interface ChangelogMeta {
  title?: string
  projectName?: string
  fromLabel?: string
  toLabel?: string
  date?: string
  author?: string
}

type Rec = Record<string, unknown>

const defaultTranslate: Translate = (en) => en
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v)
const asArr = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRec) : [])
const asStr = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const normKey = (s: string): string => s.trim().toLowerCase()
const stableJson = (v: unknown): string => {
  const sortVal = (x: unknown, depth = 0): unknown => {
    if (depth > 32 || x === null || typeof x !== 'object') return x ?? null
    if (Array.isArray(x)) return x.map((item) => sortVal(item, depth + 1))
    const rec = x as Rec
    const out: Rec = {}
    for (const k of Object.keys(rec).sort()) {
      if (rec[k] !== undefined) out[k] = sortVal(rec[k], depth + 1)
    }
    return out
  }
  return JSON.stringify(sortVal(v))
}

function toolDisplayName(tool: DiffTool): string {
  switch (tool) {
    case 'er': return 'designER'
    case 'translater': return 'translatER'
    case 'noer': return 'noER'
    case 'ra': return 'designQT'
  }
}

/* ---------------- Type narrowing heuristics ---------------- */

interface ParsedSqlType {
  family: 'int' | 'float' | 'decimal' | 'string' | 'bool' | 'date' | 'time' | 'binary' | 'json' | 'uuid' | 'other'
  rank: number
  len?: number
  precision?: number
  scale?: number
  raw: string
}

function parseSqlType(rawType: string): ParsedSqlType {
  const raw = rawType.trim().toUpperCase()
  const base = raw.replace(/\s*\(.*\)\s*$/, '').trim()
  const m = raw.match(/\(\s*(\d+)(?:\s*,\s*(\d+))?\s*\)/)
  const p1 = m ? Number(m[1]) : undefined
  const p2 = m && m[2] !== undefined ? Number(m[2]) : undefined

  if (/^(TINYINT|INT1)$/.test(base)) return {family: 'int', rank: 1, raw}
  if (/^(SMALLINT|INT2)$/.test(base)) return {family: 'int', rank: 2, raw}
  if (/^(MEDIUMINT|INT3)$/.test(base)) return {family: 'int', rank: 3, raw}
  if (/^(INT|INTEGER|INT4|SERIAL)$/.test(base)) return {family: 'int', rank: 4, raw}
  if (/^(BIGINT|INT8|BIGSERIAL)$/.test(base)) return {family: 'int', rank: 5, raw}

  if (/^(DECIMAL|NUMERIC|DEC|NUMBER|MONEY)$/.test(base)) {
    return {family: 'decimal', rank: 4, precision: p1 ?? 18, scale: p2 ?? 0, raw}
  }
  if (/^(REAL|FLOAT4|FLOAT)$/.test(base)) return {family: 'float', rank: 2, raw}
  if (/^(DOUBLE|DOUBLE PRECISION|FLOAT8)$/.test(base)) return {family: 'float', rank: 4, raw}

  if (/^(CHAR|CHARACTER|NCHAR)$/.test(base)) return {family: 'string', rank: 1, len: p1 ?? 1, raw}
  if (/^(VARCHAR|CHARACTER VARYING|NVARCHAR|VARCHAR2|STRING)$/.test(base)) {
    return {family: 'string', rank: 2, len: p1 ?? 255, raw}
  }
  if (/^(TINYTEXT)$/.test(base)) return {family: 'string', rank: 2, len: 255, raw}
  if (/^(TEXT|CLOB|MEDIUMTEXT|LONGTEXT|NTEXT)$/.test(base)) {
    return {family: 'string', rank: 5, len: Number.POSITIVE_INFINITY, raw}
  }

  if (/^(BOOL|BOOLEAN|BIT)$/.test(base)) return {family: 'bool', rank: 1, raw}
  if (/^(DATE)$/.test(base)) return {family: 'date', rank: 1, raw}
  if (/^(TIME|TIME WITHOUT TIME ZONE|TIME WITH TIME ZONE)$/.test(base)) return {family: 'time', rank: 1, raw}
  if (/^(DATETIME|TIMESTAMP|TIMESTAMP WITHOUT TIME ZONE|TIMESTAMP WITH TIME ZONE|TIMESTAMPTZ)$/.test(base)) {
    return {family: 'date', rank: 3, raw}
  }
  if (/^(BINARY|VARBINARY|BLOB|BYTEA)$/.test(base)) {
    return {family: 'binary', rank: base === 'BLOB' || base === 'BYTEA' ? 5 : 2, len: p1, raw}
  }
  if (/^(JSON|JSONB)$/.test(base)) return {family: 'json', rank: base === 'JSONB' ? 2 : 1, raw}
  if (/^(UUID|UNIQUEIDENTIFIER)$/.test(base)) return {family: 'uuid', rank: 1, raw}
  return {family: 'other', rank: 0, len: p1, raw}
}

export function isSqlTypeNarrowed(beforeType: string, afterType: string): boolean {
  const a = beforeType.trim()
  const b = afterType.trim()
  if (!a || !b || a.toUpperCase() === b.toUpperCase()) return false
  if (a.toUpperCase() === 'AUTO' || b.toUpperCase() === 'AUTO') return false
  const pa = parseSqlType(a)
  const pb = parseSqlType(b)
  if (pa.family === pb.family) {
    if (pa.family === 'string') {
      if (pa.len !== undefined && pb.len !== undefined) return pb.len < pa.len
      return pb.rank < pa.rank
    }
    if (pa.family === 'decimal') {
      return (pb.precision ?? 0) < (pa.precision ?? 0) || (pb.scale ?? 0) < (pa.scale ?? 0)
    }
    if (pa.family === 'binary') {
      if (pa.len !== undefined && pb.len !== undefined) return pb.len < pa.len
      return pb.rank < pa.rank
    }
    return pb.rank < pa.rank
  }
  // Safe cross-family widenings: int -> decimal/float/string, decimal -> float/string, date -> timestamp/string, uuid -> string
  if (pa.family === 'int' && (pb.family === 'decimal' || pb.family === 'float' || pb.family === 'string')) return false
  if (pa.family === 'decimal' && (pb.family === 'float' || pb.family === 'string')) return false
  if (pa.family === 'float' && pb.family === 'string') return false
  if (pa.family === 'uuid' && pb.family === 'string') return false
  if (pa.family === 'bool' && (pb.family === 'int' || pb.family === 'string')) return false
  // Everything else (e.g. string -> int, decimal -> int, float -> int, json -> int) is narrowing / incompatible
  return true
}

function isNoerTypeNarrowed(beforeType: string, afterType: string): boolean {
  const a = beforeType.trim().toLowerCase()
  const b = afterType.trim().toLowerCase()
  if (!a || !b || a === b) return false
  if (b === 'mixed') return false
  if (a === 'mixed') return true
  const numRank: Record<string, number> = {integer: 1, long: 2, number: 3, double: 4, decimal128: 5}
  if (a in numRank && b in numRank) return numRank[b] < numRank[a]
  if ((a === 'uuid' || a === 'objectid') && b === 'string') return false
  return true
}

/* ---------------- Snapshot extraction ---------------- */

function unwrapRoot(data: Record<string, unknown> | null | undefined): Rec {
  if (!isRec(data)) return {}
  if (isRec(data.data) && !('er' in data) && !('translater' in data) && !('noer' in data) && !('ra' in data)) {
    return data.data
  }
  return data
}

function extractEr(data: Rec): Rec | null {
  if (isRec(data.er)) {
    if (isRec(data.er.model)) return data.er.model
    if (Array.isArray(data.er.entities) || Array.isArray(data.er.relationships)) return data.er
  }
  if (Array.isArray(data.entities) || Array.isArray(data.relationships)) return data
  return null
}

function extractTranslater(data: Rec): Rec | null {
  if (isRec(data.translater)) {
    if (Array.isArray(data.translater.tables)) return data.translater
    if (isRec(data.translater.model) && Array.isArray(data.translater.model.tables)) return data.translater.model
  }
  if (Array.isArray(data.tables)) return data
  return null
}

function extractNoer(data: Rec): Rec | null {
  if (isRec(data.noer)) {
    if (isRec(data.noer.model)) return data.noer.model
    if (Array.isArray(data.noer.collections)) return data.noer
  }
  if (Array.isArray(data.collections)) return data
  return null
}

function extractRa(data: Rec): Rec | null {
  if (isRec(data.ra)) {
    if (isRec(data.ra.model)) return data.ra.model
    if (isRec(data.ra.root)) return data.ra
  }
  if (isRec(data.root)) return data
  return null
}

/* ---------------- Generic paired matcher ---------------- */

interface MatchedPair {
  key: string
  before?: Rec
  after?: Rec
}

function pairByIdOrName(beforeList: Rec[], afterList: Rec[]): MatchedPair[] {
  const pairs: MatchedPair[] = []
  const afterById = new Map<string, Rec>()
  const afterUnmatched: Rec[] = []
  const usedAfter = new Set<Rec>()

  for (const item of afterList) {
    const id = asStr(item.id)
    if (id && !afterById.has(id)) afterById.set(id, item)
    afterUnmatched.push(item)
  }

  for (const b of beforeList) {
    const id = asStr(b.id)
    let a = id ? afterById.get(id) : undefined
    if (!a) {
      const bn = normKey(asStr(b.name))
      if (bn) {
        a = afterUnmatched.find((x) => !usedAfter.has(x) && normKey(asStr(x.name)) === bn && (!asStr(x.id) || !beforeList.some((o) => asStr(o.id) === asStr(x.id))))
      }
    }
    if (a) usedAfter.add(a)
    pairs.push({key: id || asStr(b.name) || String(pairs.length), before: b, after: a})
  }
  for (const a of afterList) {
    if (!usedAfter.has(a)) {
      pairs.push({key: asStr(a.id) || asStr(a.name) || String(pairs.length), after: a})
    }
  }
  return pairs
}

/* ---------------- Tool 1: designER diff ---------------- */

function diffErAttributes(
  beforeAttrs: Rec[],
  afterAttrs: Rec[],
  parentName: string,
  push: (c: Omit<SemanticChange, 'id' | 'tool'>) => void,
  t: Translate,
  prefix = ''
) {
  for (const {before: a, after: b} of pairByIdOrName(beforeAttrs, afterAttrs)) {
    const aName = a ? (prefix ? prefix + '.' : '') + (asStr(a.name) || asStr(a.id) || '?') : ''
    const bName = b ? (prefix ? prefix + '.' : '') + (asStr(b.name) || asStr(b.id) || '?') : ''
    if (!a && b) {
      const req = !b.nocard && Number(b.min ?? 0) >= 1
      const isKey = !!b.key
      push({
        entityType: 'attribute',
        objectId: asStr(b.id) || undefined,
        objectName: bName,
        parentName,
        action: 'added',
        severity: isKey ? 'breaking' : req ? 'caution' : 'safe',
        summary: t(`Added attribute ${parentName}.${bName}`, `Aggiunto attributo ${parentName}.${bName}`, `新增属性 ${parentName}.${bName}`),
        after: asStr(b.type) || undefined,
        reason: isKey ? t('Added key attribute changes entity identifier', 'L’aggiunta di una chiave modifica l’identificatore', '新增主键属性改变了实体标识') : undefined
      })
      continue
    }
    if (a && !b) {
      push({
        entityType: 'attribute',
        objectId: asStr(a.id) || undefined,
        objectName: aName,
        parentName,
        action: 'removed',
        severity: 'breaking',
        summary: t(`Dropped attribute ${parentName}.${aName}`, `Eliminato attributo ${parentName}.${aName}`, `删除属性 ${parentName}.${aName}`),
        before: asStr(a.type) || undefined,
        reason: a.key ? t('Removed key attribute', 'Attributo chiave rimosso', '删除了主键属性') : t('Dropped attribute breaks existing mappings', 'La rimozione interrompe le mappature esistenti', '删除属性可能破坏现有映射')
      })
      continue
    }
    if (!a || !b) continue
    if (asStr(a.name) !== asStr(b.name)) {
      push({
        entityType: 'attribute',
        objectId: asStr(b.id) || undefined,
        objectName: bName,
        parentName,
        action: 'renamed',
        severity: a.key || b.key ? 'breaking' : 'caution',
        summary: t(`Renamed attribute ${parentName}.${aName} → ${bName}`, `Rinominato attributo ${parentName}.${aName} → ${bName}`, `重命名属性 ${parentName}.${aName} → ${bName}`),
        before: aName,
        after: bName
      })
    }
    if (!!a.key !== !!b.key || !!a.partial !== !!b.partial) {
      push({
        entityType: 'attribute',
        objectId: asStr(b.id) || undefined,
        objectName: bName,
        parentName,
        action: 'modified',
        severity: 'breaking',
        summary: t(`Changed key role of ${parentName}.${bName}`, `Modificato ruolo chiave di ${parentName}.${bName}`, `修改主键标记 ${parentName}.${bName}`),
        before: a.key ? (a.partial ? 'partial-key' : 'key') : 'non-key',
        after: b.key ? (b.partial ? 'partial-key' : 'key') : 'non-key'
      })
    }
    const ta = asStr(a.type)
    const tb = asStr(b.type)
    if (ta && tb && ta.toUpperCase() !== tb.toUpperCase()) {
      const narrowed = isSqlTypeNarrowed(ta, tb)
      push({
        entityType: 'attribute',
        objectId: asStr(b.id) || undefined,
        objectName: bName,
        parentName,
        action: 'modified',
        severity: narrowed ? 'breaking' : 'caution',
        summary: t(`Changed type of ${parentName}.${bName}: ${ta} → ${tb}`, `Tipo modificato per ${parentName}.${bName}: ${ta} → ${tb}`, `修改属性类型 ${parentName}.${bName}：${ta} → ${tb}`),
        before: ta,
        after: tb,
        reason: narrowed ? t('Narrowed or incompatible attribute type', 'Tipo ristretto o incompatibile', '类型收窄或不兼容') : undefined
      })
    }
    const minA = a.nocard ? 0 : Number(a.min ?? 0)
    const minB = b.nocard ? 0 : Number(b.min ?? 0)
    if (minA !== minB) {
      const tightened = minB > minA && minB >= 1
      push({
        entityType: 'attribute',
        objectId: asStr(b.id) || undefined,
        objectName: bName,
        parentName,
        action: 'modified',
        severity: tightened ? 'breaking' : 'safe',
        summary: t(`Changed min cardinality of ${parentName}.${bName}: ${minA} → ${minB}`, `Cardinalità minima di ${parentName}.${bName}: ${minA} → ${minB}`, `修改最小基数 ${parentName}.${bName}：${minA} → ${minB}`),
        before: String(minA),
        after: String(minB),
        reason: tightened ? t('Attribute became required', 'L’attributo è diventato obbligatorio', '属性变为必填') : undefined
      })
    }
    if (!!a.multi !== !!b.multi) {
      push({
        entityType: 'attribute',
        objectId: asStr(b.id) || undefined,
        objectName: bName,
        parentName,
        action: 'modified',
        severity: 'caution',
        summary: t(`Changed multivalued flag on ${parentName}.${bName}`, `Modificato multivalore su ${parentName}.${bName}`, `修改多值属性标记 ${parentName}.${bName}`),
        before: a.multi ? 'multivalued' : 'single',
        after: b.multi ? 'multivalued' : 'single'
      })
    }
    const chA = asArr(a.children)
    const chB = asArr(b.children)
    if (chA.length || chB.length) {
      diffErAttributes(chA, chB, parentName, push, t, bName)
    }
  }
}

function diffEr(beforeModel: Rec | null, afterModel: Rec | null, push: (c: Omit<SemanticChange, 'id' | 'tool'>) => void, t: Translate) {
  if (!beforeModel && !afterModel) return
  const bEnts = asArr(beforeModel?.entities)
  const aEnts = asArr(afterModel?.entities)
  const afterEntityIds = new Set(aEnts.map((e) => asStr(e.id)).filter(Boolean))

  for (const {before: a, after: b} of pairByIdOrName(bEnts, aEnts)) {
    const aName = a ? asStr(a.name) || asStr(a.id) || 'Entity' : ''
    const bName = b ? asStr(b.name) || asStr(b.id) || 'Entity' : ''
    if (!a && b) {
      push({
        entityType: 'entity',
        objectId: asStr(b.id) || undefined,
        objectName: bName,
        action: 'added',
        severity: 'safe',
        summary: t(`Added entity ${bName}`, `Aggiunta entità ${bName}`, `新增实体 ${bName}`)
      })
      continue
    }
    if (a && !b) {
      push({
        entityType: 'entity',
        objectId: asStr(a.id) || undefined,
        objectName: aName,
        action: 'removed',
        severity: 'breaking',
        summary: t(`Dropped entity ${aName}`, `Eliminata entità ${aName}`, `删除实体 ${aName}`),
        reason: t('Removing an entity breaks relationships and downstream tables', 'La rimozione interrompe associazioni e tabelle derivate', '删除实体会破坏关系和下游表')
      })
      continue
    }
    if (!a || !b) continue
    if (asStr(a.name) !== asStr(b.name)) {
      push({
        entityType: 'entity',
        objectId: asStr(b.id) || undefined,
        objectName: bName,
        action: 'renamed',
        severity: 'caution',
        summary: t(`Renamed entity ${aName} → ${bName}`, `Rinominata entità ${aName} → ${bName}`, `重命名实体 ${aName} → ${bName}`),
        before: aName,
        after: bName
      })
    }
    if (!!a.weak !== !!b.weak) {
      push({
        entityType: 'entity',
        objectId: asStr(b.id) || undefined,
        objectName: bName,
        action: 'modified',
        severity: 'caution',
        summary: t(`Changed weak-entity status on ${bName}`, `Stato entità debole modificato su ${bName}`, `修改弱实体状态 ${bName}`),
        before: a.weak ? 'weak' : 'strong',
        after: b.weak ? 'weak' : 'strong'
      })
    }
    diffErAttributes(asArr(a.attributes), asArr(b.attributes), bName, push, t)

    // Candidate keys
    for (const {before: ckA, after: ckB} of pairByIdOrName(asArr(a.candidateKeys), asArr(b.candidateKeys))) {
      const ckName = asStr(ckB?.name) || asStr(ckA?.name) || asStr(ckB?.id) || asStr(ckA?.id) || 'candidateKey'
      if (!ckA && ckB) {
        push({
          entityType: 'candidateKey',
          objectId: asStr(ckB.id) || undefined,
          objectName: ckName,
          parentName: bName,
          action: 'added',
          severity: 'caution',
          summary: t(`Added candidate key ${bName}.${ckName}`, `Aggiunta chiave candidata ${bName}.${ckName}`, `新增候选键 ${bName}.${ckName}`)
        })
      } else if (ckA && !ckB) {
        push({
          entityType: 'candidateKey',
          objectId: asStr(ckA.id) || undefined,
          objectName: ckName,
          parentName: bName,
          action: 'removed',
          severity: 'breaking',
          summary: t(`Removed candidate key ${bName}.${ckName}`, `Rimossa chiave candidata ${bName}.${ckName}`, `删除候选键 ${bName}.${ckName}`)
        })
      } else if (ckA && ckB && stableJson(ckA.members) !== stableJson(ckB.members)) {
        push({
          entityType: 'candidateKey',
          objectId: asStr(ckB.id) || undefined,
          objectName: ckName,
          parentName: bName,
          action: 'modified',
          severity: 'breaking',
          summary: t(`Changed candidate key members on ${bName}.${ckName}`, `Membri chiave candidata modificati su ${bName}.${ckName}`, `修改候选键成员 ${bName}.${ckName}`),
          before: stableJson(ckA.members),
          after: stableJson(ckB.members)
        })
      }
    }

    // Entity FKs (check broken targets)
    for (const fk of asArr(b.fks)) {
      const refEnt = asStr(fk.refEntityId)
      if (refEnt && !afterEntityIds.has(refEnt)) {
        push({
          entityType: 'fk',
          objectId: asStr(fk.id) || undefined,
          objectName: `${bName} → ${refEnt}`,
          parentName: bName,
          action: 'modified',
          severity: 'breaking',
          summary: t(`Broken ER foreign key on ${bName} targeting missing entity ${refEnt}`, `FK ER non valida su ${bName} verso entità mancante ${refEnt}`, `实体 ${bName} 存在失效外键引用 ${refEnt}`),
          reason: t('Referenced entity does not exist', 'L’entità referenziata non esiste', '引用的实体不存在')
        })
      }
    }
  }

  // Relationships
  for (const {before: a, after: b} of pairByIdOrName(asArr(beforeModel?.relationships), asArr(afterModel?.relationships))) {
    const aName = a ? asStr(a.name) || asStr(a.id) || 'Relationship' : ''
    const bName = b ? asStr(b.name) || asStr(b.id) || 'Relationship' : ''
    if (!a && b) {
      push({
        entityType: 'relationship',
        objectId: asStr(b.id) || undefined,
        objectName: bName,
        action: 'added',
        severity: 'safe',
        summary: t(`Added relationship ${bName}`, `Aggiunta associazione ${bName}`, `新增关系 ${bName}`)
      })
      continue
    }
    if (a && !b) {
      push({
        entityType: 'relationship',
        objectId: asStr(a.id) || undefined,
        objectName: aName,
        action: 'removed',
        severity: 'breaking',
        summary: t(`Dropped relationship ${aName}`, `Eliminata associazione ${aName}`, `删除关系 ${aName}`)
      })
      continue
    }
    if (!a || !b) continue
    if (asStr(a.name) !== asStr(b.name)) {
      push({
        entityType: 'relationship',
        objectId: asStr(b.id) || undefined,
        objectName: bName,
        action: 'renamed',
        severity: 'caution',
        summary: t(`Renamed relationship ${aName} → ${bName}`, `Rinominata associazione ${aName} → ${bName}`, `重命名关系 ${aName} → ${bName}`),
        before: aName,
        after: bName
      })
    }
    for (const key of ['identifying', 'mapping', 'onDelete', 'onUpdate'] as const) {
      if (stableJson(a[key]) !== stableJson(b[key])) {
        push({
          entityType: 'relationship',
          objectId: asStr(b.id) || undefined,
          objectName: bName,
          action: 'modified',
          severity: 'caution',
          summary: t(`Changed ${key} on relationship ${bName}`, `Modificato ${key} su associazione ${bName}`, `修改关系 ${bName} 的 ${key}`),
          before: String(a[key] ?? ''),
          after: String(b[key] ?? '')
        })
      }
    }
    const pBefore = asArr(a.participants)
    const pAfter = asArr(b.participants)
    for (const {before: pa, after: pb} of pairByIdOrName(pBefore, pAfter)) {
      if (!pa && pb) {
        const refId = asStr(pb.entityId)
        const broken = !!refId && !afterEntityIds.has(refId)
        push({
          entityType: 'participant',
          objectId: asStr(pb.id) || undefined,
          objectName: refId || 'participant',
          parentName: bName,
          action: 'added',
          severity: broken ? 'breaking' : 'caution',
          summary: t(`Added participant to ${bName}`, `Aggiunto partecipante a ${bName}`, `关系 ${bName} 新增参与实体`),
          after: `${refId} (${pb.min ?? 0}..${pb.max ?? 'N'})`
        })
      } else if (pa && !pb) {
        push({
          entityType: 'participant',
          objectId: asStr(pa.id) || undefined,
          objectName: asStr(pa.entityId) || 'participant',
          parentName: bName,
          action: 'removed',
          severity: 'breaking',
          summary: t(`Removed participant from ${bName}`, `Rimosso partecipante da ${bName}`, `关系 ${bName} 移除参与实体`),
          before: `${asStr(pa.entityId)} (${pa.min ?? 0}..${pa.max ?? 'N'})`
        })
      } else if (pa && pb) {
        const beforeCard = `${pa.min ?? 0}..${pa.max ?? 'N'}`
        const afterCard = `${pb.min ?? 0}..${pb.max ?? 'N'}`
        if (asStr(pa.entityId) !== asStr(pb.entityId) || beforeCard !== afterCard || asStr(pa.role) !== asStr(pb.role)) {
          const tightened = Number(pb.min ?? 0) > Number(pa.min ?? 0) || (String(pa.max) === 'N' && String(pb.max) === '1')
          const entityChanged = asStr(pa.entityId) !== asStr(pb.entityId)
          push({
            entityType: 'participant',
            objectId: asStr(pb.id) || undefined,
            objectName: asStr(pb.entityId) || 'participant',
            parentName: bName,
            action: 'modified',
            severity: entityChanged || tightened ? 'breaking' : 'caution',
            summary: t(`Updated participation on ${bName}`, `Aggiornata partecipazione su ${bName}`, `更新关系 ${bName} 的参与约束`),
            before: `${asStr(pa.entityId)} (${beforeCard})${asStr(pa.role) ? ' · ' + asStr(pa.role) : ''}`,
            after: `${asStr(pb.entityId)} (${afterCard})${asStr(pb.role) ? ' · ' + asStr(pb.role) : ''}`
          })
        }
      }
    }
    diffErAttributes(asArr(a.attributes), asArr(b.attributes), bName, push, t)
  }

  // ISAs
  for (const {before: a, after: b} of pairByIdOrName(asArr(beforeModel?.isas), asArr(afterModel?.isas))) {
    const aName = a ? asStr(a.name) || asStr(a.id) || 'ISA' : ''
    const bName = b ? asStr(b.name) || asStr(b.id) || 'ISA' : ''
    if (!a && b) {
      push({
        entityType: 'isa',
        objectId: asStr(b.id) || undefined,
        objectName: bName,
        action: 'added',
        severity: 'safe',
        summary: t(`Added ISA hierarchy ${bName}`, `Aggiunta gerarchia ISA ${bName}`, `新增 ISA 继承 ${bName}`)
      })
    } else if (a && !b) {
      push({
        entityType: 'isa',
        objectId: asStr(a.id) || undefined,
        objectName: aName,
        action: 'removed',
        severity: 'breaking',
        summary: t(`Removed ISA hierarchy ${aName}`, `Rimossa gerarchia ISA ${aName}`, `删除 ISA 继承 ${aName}`)
      })
    } else if (a && b) {
      const parentChanged = asStr(a.parentId) !== asStr(b.parentId)
      const beforeChildren = Array.isArray(a.childIds) ? a.childIds.map(String) : []
      const afterChildren = Array.isArray(b.childIds) ? b.childIds.map(String) : []
      const removedChild = beforeChildren.some((id) => !afterChildren.includes(id))
      const propsChanged =
        asStr(a.totality) !== asStr(b.totality) ||
        asStr(a.exclusivity) !== asStr(b.exclusivity) ||
        asStr(a.strategy) !== asStr(b.strategy)
      if (parentChanged || removedChild || stableJson(beforeChildren) !== stableJson(afterChildren) || propsChanged) {
        const tightened =
          (asStr(a.totality) !== 'total' && asStr(b.totality) === 'total') ||
          (asStr(a.exclusivity) !== 'disjoint' && asStr(b.exclusivity) === 'disjoint')
        push({
          entityType: 'isa',
          objectId: asStr(b.id) || undefined,
          objectName: bName,
          action: 'modified',
          severity: parentChanged || removedChild || tightened ? 'breaking' : 'caution',
          summary: t(`Modified ISA hierarchy ${bName}`, `Modificata gerarchia ISA ${bName}`, `修改 ISA 继承 ${bName}`),
          before: `parent=${asStr(a.parentId) || '—'}, children=[${beforeChildren.join(',')}], ${asStr(a.totality)}/${asStr(a.exclusivity)}`,
          after: `parent=${asStr(b.parentId) || '—'}, children=[${afterChildren.join(',')}], ${asStr(b.totality)}/${asStr(b.exclusivity)}`
        })
      }
    }
  }
}

/* ---------------- Tool 2: translatER diff ---------------- */

interface TableFkSpec {
  key: string
  name: string
  cols: string[]
  refTable: string
  refCols: string[]
  onDelete: string
  onUpdate: string
}

function collectTranslaterFks(table: Rec): TableFkSpec[] {
  const out: TableFkSpec[] = []
  const grouped = new Map<string, { items: { col: string; refCol: string; ord: number }[]; refTable: string; name: string; onDelete: string; onUpdate: string }>()
  asArr(table.attrs).forEach((attr, idx) => {
    if (attr.fk && isRec(attr._fk)) {
      const refTable = asStr(attr._fk.table)
      const refCol = asStr(attr._fk.column)
      if (refTable) {
        const colName = asStr(attr.name)
        const grpKey = asStr(attr._fkGroup) || asStr(attr._fk.group)
        const ord = typeof attr._fk.order === 'number' ? attr._fk.order : 1e6 + idx
        if (grpKey) {
          const mapKey = `grp:${grpKey}|${normKey(refTable)}`
          let g = grouped.get(mapKey)
          if (!g) {
            g = {
              items: [],
              refTable,
              name: asStr(attr._fk.name),
              onDelete: asStr(attr._fk.onDelete),
              onUpdate: asStr(attr._fk.onUpdate)
            }
            grouped.set(mapKey, g)
          }
          g.items.push({ col: colName, refCol, ord })
        } else {
          out.push({
            key: `col:${normKey(colName)}->${normKey(refTable)}.${normKey(refCol)}`,
            name: `${colName} → ${refTable}.${refCol}`,
            cols: [colName],
            refTable,
            refCols: [refCol],
            onDelete: asStr(attr._fk.onDelete),
            onUpdate: asStr(attr._fk.onUpdate)
          })
        }
      }
    }
  })
  for (const g of grouped.values()) {
    g.items.sort((a, b) => a.ord - b.ord)
    const cols = g.items.map((x) => x.col)
    const refCols = g.items.map((x) => x.refCol)
    out.push({
      key: `col:${cols.map(normKey).join(',')}->${normKey(g.refTable)}(${refCols.map(normKey).join(',')})`,
      name: g.name || (cols.length > 1 ? `(${cols.join(', ')}) → ${g.refTable}(${refCols.join(', ')})` : `${cols[0]} → ${g.refTable}.${refCols[0]}`),
      cols,
      refTable: g.refTable,
      refCols,
      onDelete: g.onDelete,
      onUpdate: g.onUpdate
    })
  }
  for (const fk of asArr(table.foreignKeys)) {
    const cols = Array.isArray(fk.columns) ? fk.columns.map(String) : []
    const refTable = asStr(fk.refTable)
    const refCols = Array.isArray(fk.refColumns) ? fk.refColumns.map(String) : []
    out.push({
      key: asStr(fk.id) || `tbl:${cols.map(normKey).join(',')}->${normKey(refTable)}(${refCols.map(normKey).join(',')})`,
      name: asStr(fk.name) || `(${cols.join(', ')}) → ${refTable}(${refCols.join(', ')})`,
      cols,
      refTable,
      refCols,
      onDelete: asStr(fk.onDelete),
      onUpdate: asStr(fk.onUpdate)
    })
  }
  return out
}

function isTargetUniqueInTable(targetTable: Rec, targetCols: string[]): boolean {
  const attrs = asArr(targetTable.attrs)
  const normCols = targetCols.map(normKey)
  if (!normCols.length || new Set(normCols).size !== normCols.length) return false
  // Check exact PK match
  const pkCols = primaryFields(attrs).map((a) => normKey(asStr(a.name)))
  if (pkCols.length === normCols.length && pkCols.every((c, i) => c === normCols[i])) return true
  if (pkCols.length === normCols.length && normCols.every((c) => pkCols.includes(c))) return true
  // Single column unique
  if (normCols.length === 1) {
    const found = attrs.find((a) => normKey(asStr(a.name)) === normCols[0])
    if (found && (found._uniq || found.pk)) return true
  }
  // Unique groups
  if (Array.isArray(targetTable._uniqueGroups)) {
    for (const grp of targetTable._uniqueGroups) {
      if (Array.isArray(grp) && grp.length === normCols.length && grp.map((x) => normKey(String(x))).every((c, i) => c === normCols[i])) {
        return true
      }
    }
  }
  // Unique indexes (exclude partial indexes with WHERE predicate)
  for (const ix of asArr(targetTable._indexes)) {
    if (!ix.unique || !Array.isArray(ix.columns) || asStr(ix.where)) continue
    const ixCols = ix.columns.map((x) => normKey(String(x)))
    if (ixCols.length === normCols.length && ixCols.every((c, i) => c === normCols[i])) return true
  }
  return false
}

function diffTranslater(beforeModel: Rec | null, afterModel: Rec | null, push: (c: Omit<SemanticChange, 'id' | 'tool'>) => void, t: Translate) {
  if (!beforeModel && !afterModel) return
  const bTables = asArr(beforeModel?.tables)
  const aTables = asArr(afterModel?.tables)
  const afterTableByName = new Map<string, Rec>()
  for (const tb of aTables) {
    const n = normKey(asStr(tb.name))
    if (n) afterTableByName.set(n, tb)
  }

  // Collect all FK target column signatures referenced in before/after so removing a unique target is flagged breaking.
  const referencedTargets = new Set<string>()
  for (const tb of [...bTables, ...aTables]) {
    for (const fk of collectTranslaterFks(tb)) {
      referencedTargets.add(`${normKey(fk.refTable)}:${fk.refCols.map(normKey).join(',')}`)
    }
  }

  for (const {before: a, after: b} of pairByIdOrName(bTables, aTables)) {
    const aName = a ? asStr(a.name) || asStr(a.id) || 'Table' : ''
    const bName = b ? asStr(b.name) || asStr(b.id) || 'Table' : ''
    if (!a && b) {
      push({
        entityType: 'table',
        objectId: asStr(b.id) || undefined,
        objectName: bName,
        action: 'added',
        severity: 'safe',
        summary: t(`Added table ${bName}`, `Aggiunta tabella ${bName}`, `新增表 ${bName}`)
      })
      continue
    }
    if (a && !b) {
      push({
        entityType: 'table',
        objectId: asStr(a.id) || undefined,
        objectName: aName,
        action: 'removed',
        severity: 'breaking',
        summary: t(`Dropped table ${aName}`, `Eliminata tabella ${aName}`, `删除表 ${aName}`),
        reason: t('Dropping a table causes data loss and breaks queries/FKs', 'L’eliminazione della tabella causa perdita di dati', '删除表会导致数据丢失并破坏依赖查询与外键')
      })
      continue
    }
    if (!a || !b) continue
    if (asStr(a.name) !== asStr(b.name)) {
      push({
        entityType: 'table',
        objectId: asStr(b.id) || undefined,
        objectName: bName,
        action: 'renamed',
        severity: 'breaking',
        summary: t(`Renamed table ${aName} → ${bName}`, `Rinominata tabella ${aName} → ${bName}`, `重命名表 ${aName} → ${bName}`),
        before: aName,
        after: bName,
        reason: t('Renaming a table breaks queries referencing the old name', 'Rinominare una tabella interrompe le query esistenti', '重命名表会破坏引用旧表名的查询')
      })
    }

    // Primary key set change
    const pkBefore = primaryFields(asArr(a.attrs)).map((c) => asStr(c.name)).join(', ')
    const pkAfter = primaryFields(asArr(b.attrs)).map((c) => asStr(c.name)).join(', ')
    if (pkBefore !== pkAfter) {
      push({
        entityType: 'pk',
        objectId: asStr(b.id) || undefined,
        objectName: `${bName} PRIMARY KEY`,
        parentName: bName,
        action: 'modified',
        severity: 'breaking',
        summary: t(`Changed primary key of ${bName}: (${pkBefore || 'none'}) → (${pkAfter || 'none'})`, `Chiave primaria di ${bName} modificata: (${pkBefore || 'nessuna'}) → (${pkAfter || 'nessuna'})`, `修改表 ${bName} 主键：(${pkBefore || '无'}) → (${pkAfter || '无'})`),
        before: pkBefore || 'none',
        after: pkAfter || 'none',
        reason: t('Primary key changes break identity and referencing foreign keys', 'La modifica della PK interrompe identità e FK', '主键变更会破坏记录标识与外键引用')
      })
    }

    // Columns
    for (const {before: ca, after: cb} of pairByIdOrName(asArr(a.attrs), asArr(b.attrs))) {
      const caName = ca ? asStr(ca.name) || asStr(ca.id) || 'col' : ''
      const cbName = cb ? asStr(cb.name) || asStr(cb.id) || 'col' : ''
      if (!ca && cb) {
        const addedNotNull = !!cb._nn && !asStr(cb._default) && !cb._autoIncrement
        push({
          entityType: 'column',
          objectId: asStr(cb.id) || undefined,
          objectName: cbName,
          parentName: bName,
          action: 'added',
          severity: addedNotNull ? 'breaking' : 'safe',
          summary: t(`Added column ${bName}.${cbName}${addedNotNull ? ' (NOT NULL without default)' : ''}`, `Aggiunta colonna ${bName}.${cbName}${addedNotNull ? ' (NOT NULL senza default)' : ''}`, `新增列 ${bName}.${cbName}${addedNotNull ? '（NOT NULL 且无默认值）' : ''}`),
          after: [asStr(cb._type), cb._nn ? 'NOT NULL' : '', cb._uniq ? 'UNIQUE' : ''].filter(Boolean).join(' ') || undefined,
          reason: addedNotNull ? t('Adding a NOT NULL column without a default fails on existing rows', 'Aggiungere NOT NULL senza default fallisce sui dati esistenti', '新增无默认值的 NOT NULL 列在已有数据上会失败') : undefined
        })
        continue
      }
      if (ca && !cb) {
        push({
          entityType: 'column',
          objectId: asStr(ca.id) || undefined,
          objectName: caName,
          parentName: bName,
          action: 'removed',
          severity: 'breaking',
          summary: t(`Dropped column ${bName}.${caName}`, `Eliminata colonna ${bName}.${caName}`, `删除列 ${bName}.${caName}`),
          before: asStr(ca._type) || undefined,
          reason: t('Dropping a column causes data loss and breaks queries', 'L’eliminazione della colonna causa perdita di dati', '删除列会导致数据丢失并破坏查询')
        })
        continue
      }
      if (!ca || !cb) continue

      if (asStr(ca.name) !== asStr(cb.name)) {
        const isTarget = referencedTargets.has(`${normKey(bName)}:${normKey(caName)}`)
        push({
          entityType: 'column',
          objectId: asStr(cb.id) || undefined,
          objectName: cbName,
          parentName: bName,
          action: 'renamed',
          severity: ca.pk || cb.pk || isTarget ? 'breaking' : 'caution',
          summary: t(`Renamed column ${bName}.${caName} → ${cbName}`, `Rinominata colonna ${bName}.${caName} → ${cbName}`, `重命名列 ${bName}.${caName} → ${cbName}`),
          before: caName,
          after: cbName
        })
      }

      const typeA = asStr(ca._type)
      const typeB = asStr(cb._type)
      if (typeA && typeB && typeA.toUpperCase() !== typeB.toUpperCase()) {
        const narrowed = isSqlTypeNarrowed(typeA, typeB)
        push({
          entityType: 'column',
          objectId: asStr(cb.id) || undefined,
          objectName: cbName,
          parentName: bName,
          action: 'modified',
          severity: narrowed ? 'breaking' : 'caution',
          summary: t(`Changed column type ${bName}.${cbName}: ${typeA} → ${typeB}`, `Tipo colonna ${bName}.${cbName}: ${typeA} → ${typeB}`, `修改列类型 ${bName}.${cbName}：${typeA} → ${typeB}`),
          before: typeA,
          after: typeB,
          reason: narrowed ? t('Column type narrowed or incompatible', 'Tipo colonna ristretto o incompatibile', '列类型收窄或不兼容，可能截断数据') : undefined
        })
      }

      if (!!ca._nn !== !!cb._nn) {
        const tightened = !!cb._nn && !ca._nn
        push({
          entityType: 'column',
          objectId: asStr(cb.id) || undefined,
          objectName: cbName,
          parentName: bName,
          action: 'modified',
          severity: tightened ? 'breaking' : 'safe',
          summary: tightened
            ? t(`Added NOT NULL on ${bName}.${cbName}`, `Aggiunto NOT NULL su ${bName}.${cbName}`, `为列 ${bName}.${cbName} 添加 NOT NULL`)
            : t(`Dropped NOT NULL on ${bName}.${cbName}`, `Rimosso NOT NULL su ${bName}.${cbName}`, `移除列 ${bName}.${cbName} 的 NOT NULL`),
          before: ca._nn ? 'NOT NULL' : 'NULL',
          after: cb._nn ? 'NOT NULL' : 'NULL',
          reason: tightened ? t('Existing NULL values will violate NOT NULL', 'I valori NULL esistenti violeranno il vincolo', '现有 NULL 值将违反 NOT NULL 约束') : undefined
        })
      }

      if (!!ca._uniq !== !!cb._uniq) {
        const removed = !!ca._uniq && !cb._uniq
        const isFkTarget = referencedTargets.has(`${normKey(bName)}:${normKey(cbName)}`) && !cb.pk
        push({
          entityType: 'unique',
          objectId: asStr(cb.id) || undefined,
          objectName: cbName,
          parentName: bName,
          action: removed ? 'removed' : 'added',
          severity: removed && isFkTarget ? 'breaking' : 'caution',
          summary: removed
            ? t(`Removed UNIQUE on ${bName}.${cbName}`, `Rimosso UNIQUE su ${bName}.${cbName}`, `移除列 ${bName}.${cbName} 的 UNIQUE`)
            : t(`Added UNIQUE on ${bName}.${cbName}`, `Aggiunto UNIQUE su ${bName}.${cbName}`, `为列 ${bName}.${cbName} 添加 UNIQUE`),
          reason: removed && isFkTarget ? t('Removed unique target referenced by a foreign key', 'Rimosso vincolo univoco referenziato da una FK', '移除了被外键引用的唯一约束目标') : undefined
        })
      }

      if (asStr(ca._check) !== asStr(cb._check)) {
        push({
          entityType: 'check',
          objectId: asStr(cb.id) || undefined,
          objectName: cbName,
          parentName: bName,
          action: !asStr(ca._check) ? 'added' : !asStr(cb._check) ? 'removed' : 'modified',
          severity: asStr(cb._check) ? 'caution' : 'safe',
          summary: t(`Updated CHECK constraint on ${bName}.${cbName}`, `Aggiornato vincolo CHECK su ${bName}.${cbName}`, `更新列 ${bName}.${cbName} 的 CHECK 约束`),
          before: asStr(ca._check) || undefined,
          after: asStr(cb._check) || undefined
        })
      }

      if (asStr(ca._default) !== asStr(cb._default)) {
        push({
          entityType: 'column',
          objectId: asStr(cb.id) || undefined,
          objectName: cbName,
          parentName: bName,
          action: 'modified',
          severity: 'safe',
          summary: t(`Changed DEFAULT on ${bName}.${cbName}`, `Modificato DEFAULT su ${bName}.${cbName}`, `修改列 ${bName}.${cbName} 默认值`),
          before: asStr(ca._default) || 'none',
          after: asStr(cb._default) || 'none'
        })
      }
    }

    // Foreign keys diff
    const bFks = new Map(collectTranslaterFks(a).map((f) => [f.key, f]))
    const aFks = new Map(collectTranslaterFks(b).map((f) => [f.key, f]))
    for (const [k, fk] of aFks) {
      if (!bFks.has(k)) {
        push({
          entityType: 'fk',
          objectName: fk.name,
          parentName: bName,
          action: 'added',
          severity: 'caution',
          summary: t(`Added foreign key on ${bName}: ${fk.name}`, `Aggiunta FK su ${bName}: ${fk.name}`, `表 ${bName} 新增外键：${fk.name}`)
        })
      } else {
        const prev = bFks.get(k)!
        if (prev.refTable !== fk.refTable || stableJson(prev.refCols) !== stableJson(fk.refCols) || prev.onDelete !== fk.onDelete || prev.onUpdate !== fk.onUpdate) {
          push({
            entityType: 'fk',
            objectName: fk.name,
            parentName: bName,
            action: 'modified',
            severity: prev.refTable !== fk.refTable || stableJson(prev.refCols) !== stableJson(fk.refCols) ? 'breaking' : 'caution',
            summary: t(`Modified foreign key on ${bName}: ${fk.name}`, `Modificata FK su ${bName}: ${fk.name}`, `修改表 ${bName} 外键：${fk.name}`),
            before: `${prev.refTable}(${prev.refCols.join(', ')})`,
            after: `${fk.refTable}(${fk.refCols.join(', ')})`
          })
        }
      }
    }
    for (const [k, fk] of bFks) {
      if (!aFks.has(k)) {
        push({
          entityType: 'fk',
          objectName: fk.name,
          parentName: bName,
          action: 'removed',
          severity: 'caution',
          summary: t(`Removed foreign key on ${bName}: ${fk.name}`, `Rimossa FK su ${bName}: ${fk.name}`, `表 ${bName} 删除外键：${fk.name}`)
        })
      }
    }

    // Unique groups
    const bUniq = new Set((Array.isArray(a._uniqueGroups) ? a._uniqueGroups : []).map((g) => Array.isArray(g) ? g.map((x) => String(x)).join(', ') : '').filter(Boolean))
    const aUniq = new Set((Array.isArray(b._uniqueGroups) ? b._uniqueGroups : []).map((g) => Array.isArray(g) ? g.map((x) => String(x)).join(', ') : '').filter(Boolean))
    for (const u of aUniq) {
      if (!bUniq.has(u)) {
        push({
          entityType: 'unique',
          objectName: `UNIQUE (${u})`,
          parentName: bName,
          action: 'added',
          severity: 'caution',
          summary: t(`Added unique constraint ${bName} (${u})`, `Aggiunto vincolo univoco ${bName} (${u})`, `表 ${bName} 新增唯一约束 (${u})`)
        })
      }
    }
    for (const u of bUniq) {
      if (!aUniq.has(u)) {
        const sig = `${normKey(bName)}:${u.split(',').map(normKey).join(',')}`
        const isFkTarget = referencedTargets.has(sig)
        push({
          entityType: 'unique',
          objectName: `UNIQUE (${u})`,
          parentName: bName,
          action: 'removed',
          severity: isFkTarget ? 'breaking' : 'caution',
          summary: t(`Removed unique constraint ${bName} (${u})`, `Rimosso vincolo univoco ${bName} (${u})`, `表 ${bName} 删除唯一约束 (${u})`),
          reason: isFkTarget ? t('Unique group referenced by a foreign key was removed', 'Gruppo univoco referenziato da FK rimosso', '删除了被外键引用的复合唯一约束') : undefined
        })
      }
    }

    // Table checks
    const normChecks = (raw: unknown): Map<string, string> => {
      const m = new Map<string, string>()
      if (!Array.isArray(raw)) return m
      raw.forEach((item, idx) => {
        if (typeof item === 'string' && item.trim()) m.set(item.trim(), item.trim())
        else if (isRec(item) && asStr(item.expr)) m.set(asStr(item.name) || `check_${idx}`, asStr(item.expr))
      })
      return m
    }
    const bChks = normChecks(a._checks)
    const aChks = normChecks(b._checks)
    for (const [k, expr] of aChks) {
      if (!bChks.has(k)) {
        push({
          entityType: 'check',
          objectName: k,
          parentName: bName,
          action: 'added',
          severity: 'caution',
          summary: t(`Added check constraint on ${bName}: ${expr}`, `Aggiunto CHECK su ${bName}: ${expr}`, `表 ${bName} 新增 CHECK 约束：${expr}`),
          after: expr
        })
      } else if (bChks.get(k) !== expr) {
        push({
          entityType: 'check',
          objectName: k,
          parentName: bName,
          action: 'modified',
          severity: 'caution',
          summary: t(`Modified check constraint on ${bName}: ${k}`, `Modificato CHECK su ${bName}: ${k}`, `修改表 ${bName} CHECK 约束：${k}`),
          before: bChks.get(k),
          after: expr
        })
      }
    }
    for (const [k, expr] of bChks) {
      if (!aChks.has(k)) {
        push({
          entityType: 'check',
          objectName: k,
          parentName: bName,
          action: 'removed',
          severity: 'safe',
          summary: t(`Removed check constraint on ${bName}: ${expr}`, `Rimosso CHECK su ${bName}: ${expr}`, `表 ${bName} 删除 CHECK 约束：${expr}`),
          before: expr
        })
      }
    }

    // Table indexes
    const normIndexes = (raw: unknown): Map<string, Rec> => {
      const m = new Map<string, Rec>()
      for (const ix of asArr(raw)) {
        const cols = Array.isArray(ix.columns) ? ix.columns.map(String).join(',') : ''
        const k = asStr(ix.name) || `${ix.unique ? 'uniq:' : 'idx:'}${cols}`
        m.set(k, ix)
      }
      return m
    }
    const bIdxs = normIndexes(a._indexes)
    const aIdxs = normIndexes(b._indexes)
    for (const [k, ix] of aIdxs) {
      const cols = Array.isArray(ix.columns) ? ix.columns.map(String).join(', ') : ''
      if (!bIdxs.has(k)) {
        push({
          entityType: 'index',
          objectName: k,
          parentName: bName,
          action: 'added',
          severity: ix.unique ? 'caution' : 'safe',
          summary: t(`Added ${ix.unique ? 'unique ' : ''}index ${k} on ${bName} (${cols})`, `Aggiunto indice ${ix.unique ? 'univoco ' : ''}${k} su ${bName} (${cols})`, `表 ${bName} 新增${ix.unique ? '唯一' : ''}索引 ${k} (${cols})`)
        })
      } else if (stableJson(bIdxs.get(k)) !== stableJson(ix)) {
        push({
          entityType: 'index',
          objectName: k,
          parentName: bName,
          action: 'modified',
          severity: 'caution',
          summary: t(`Modified index ${k} on ${bName}`, `Modificato indice ${k} su ${bName}`, `修改表 ${bName} 索引 ${k}`),
          before: stableJson(bIdxs.get(k)?.columns),
          after: stableJson(ix.columns)
        })
      }
    }
    for (const [k, ix] of bIdxs) {
      if (!aIdxs.has(k)) {
        const cols = Array.isArray(ix.columns) ? ix.columns.map((x) => normKey(String(x))).join(',') : ''
        const isFkTarget = !!ix.unique && referencedTargets.has(`${normKey(bName)}:${cols}`)
        push({
          entityType: 'index',
          objectName: k,
          parentName: bName,
          action: 'removed',
          severity: isFkTarget ? 'breaking' : 'caution',
          summary: t(`Dropped index ${k} on ${bName}`, `Eliminato indice ${k} su ${bName}`, `表 ${bName} 删除索引 ${k}`)
        })
      }
    }
  }

  // Validate surviving FKs in `after` for newly broken table/column/unique targets
  const beforeTableByName = new Map<string, Rec>()
  for (const tb of bTables) {
    const n = normKey(asStr(tb.name))
    if (n) beforeTableByName.set(n, tb)
  }
  const fkBrokenState = (tablesByName: Map<string, Rec>, fk: TableFkSpec): string | null => {
    const target = tablesByName.get(normKey(fk.refTable))
    if (!target) return 'missing-table'
    const targetAttrNames = new Set(asArr(target.attrs).map((c) => normKey(asStr(c.name))))
    const missingCol = fk.refCols.find((c) => c && !targetAttrNames.has(normKey(c)))
    if (missingCol) return 'missing-col:' + normKey(missingCol)
    if (fk.refCols.length && !isTargetUniqueInTable(target, fk.refCols)) return 'non-unique'
    return null
  }
  const beforeBrokenSigs = new Set<string>()
  for (const tb of bTables) {
    const tKey = normKey(asStr(tb.name) || asStr(tb.id))
    for (const fk of collectTranslaterFks(tb)) {
      const state = fkBrokenState(beforeTableByName, fk)
      if (state) beforeBrokenSigs.add(`${tKey}|${fk.key}|${state}`)
    }
  }
  for (const tb of aTables) {
    const tName = asStr(tb.name) || asStr(tb.id) || 'Table'
    const tKey = normKey(asStr(tb.name) || asStr(tb.id))
    for (const fk of collectTranslaterFks(tb)) {
      const state = fkBrokenState(afterTableByName, fk)
      if (!state || beforeBrokenSigs.has(`${tKey}|${fk.key}|${state}`)) continue
      const target = afterTableByName.get(normKey(fk.refTable))
      if (!target) {
        push({
          entityType: 'fk',
          objectName: fk.name,
          parentName: tName,
          action: 'modified',
          severity: 'breaking',
          summary: t(`Broken FK on ${tName}: referenced table "${fk.refTable}" does not exist`, `FK non valida su ${tName}: tabella "${fk.refTable}" mancante`, `表 ${tName} 外键失效：引用表“${fk.refTable}”不存在`),
          reason: t('Broken foreign key reference', 'Riferimento chiave esterna interrotto', '外键引用目标不存在')
        })
        continue
      }
      const targetAttrNames = new Set(asArr(target.attrs).map((c) => normKey(asStr(c.name))))
      const missingCol = fk.refCols.find((c) => c && !targetAttrNames.has(normKey(c)))
      if (missingCol) {
        push({
          entityType: 'fk',
          objectName: fk.name,
          parentName: tName,
          action: 'modified',
          severity: 'breaking',
          summary: t(`Broken FK on ${tName}: referenced column "${fk.refTable}.${missingCol}" does not exist`, `FK non valida su ${tName}: colonna "${fk.refTable}.${missingCol}" mancante`, `表 ${tName} 外键失效：引用列“${fk.refTable}.${missingCol}”不存在`),
          reason: t('Broken foreign key target column', 'Colonna destinazione FK mancante', '外键引用列不存在')
        })
      } else if (fk.refCols.length && !isTargetUniqueInTable(target, fk.refCols)) {
        push({
          entityType: 'fk',
          objectName: fk.name,
          parentName: tName,
          action: 'modified',
          severity: 'breaking',
          summary: t(`Broken FK on ${tName}: target "${fk.refTable}(${fk.refCols.join(', ')})" is neither PK nor UNIQUE`, `FK non valida su ${tName}: destinazione "${fk.refTable}(${fk.refCols.join(', ')})" non è PK né UNIQUE`, `表 ${tName} 外键失效：目标“${fk.refTable}(${fk.refCols.join(', ')})”非主键或唯一键`),
          reason: t('Foreign key target is no longer unique', 'Destinazione FK non più univoca', '外键目标不再具有唯一约束')
        })
      }
    }
  }
}

/* ---------------- Tool 3: noER diff ---------------- */

function diffNoerFields(
  beforeFields: Rec[],
  afterFields: Rec[],
  colName: string,
  afterColIds: Set<string>,
  push: (c: Omit<SemanticChange, 'id' | 'tool'>) => void,
  t: Translate,
  prefix = ''
) {
  for (const {before: a, after: b} of pairByIdOrName(beforeFields, afterFields)) {
    const aPath = a ? (prefix ? prefix + '.' : '') + (asStr(a.name) || asStr(a.id) || 'field') : ''
    const bPath = b ? (prefix ? prefix + '.' : '') + (asStr(b.name) || asStr(b.id) || 'field') : ''
    if (!a && b) {
      const req = !!b.required
      const brokenRef = (asStr(b.type) === 'ref' || (asStr(b.type) === 'array' && asStr(b.itemType) === 'ref')) && !!asStr(b.ref) && !afterColIds.has(asStr(b.ref))
      push({
        entityType: 'field',
        objectId: asStr(b.id) || undefined,
        objectName: bPath,
        parentName: colName,
        action: 'added',
        severity: req || brokenRef ? 'breaking' : 'safe',
        summary: t(`Added field ${colName}.${bPath}${req ? ' (required)' : ''}`, `Aggiunto campo ${colName}.${bPath}${req ? ' (obbligatorio)' : ''}`, `新增字段 ${colName}.${bPath}${req ? '（必填）' : ''}`),
        after: asStr(b.type) + (asStr(b.itemType) ? `<${asStr(b.itemType)}>` : ''),
        reason: brokenRef ? t('Reference target collection does not exist', 'Collezione referenziata mancante', '引用的目标集合不存在') : req ? t('Adding a required field breaks existing documents', 'Aggiungere un campo obbligatorio invalida i documenti esistenti', '新增必填字段会导致现有文档校验失败') : undefined
      })
      continue
    }
    if (a && !b) {
      push({
        entityType: 'field',
        objectId: asStr(a.id) || undefined,
        objectName: aPath,
        parentName: colName,
        action: 'removed',
        severity: 'breaking',
        summary: t(`Dropped field ${colName}.${aPath}`, `Eliminato campo ${colName}.${aPath}`, `删除字段 ${colName}.${aPath}`),
        before: asStr(a.type) || undefined
      })
      continue
    }
    if (!a || !b) continue

    if (asStr(a.name) !== asStr(b.name)) {
      push({
        entityType: 'field',
        objectId: asStr(b.id) || undefined,
        objectName: bPath,
        parentName: colName,
        action: 'renamed',
        severity: a.key || b.key ? 'breaking' : 'caution',
        summary: t(`Renamed field ${colName}.${aPath} → ${bPath}`, `Rinominato campo ${colName}.${aPath} → ${bPath}`, `重命名字段 ${colName}.${aPath} → ${bPath}`),
        before: aPath,
        after: bPath
      })
    }

    const describe=(f:Rec)=>{
      const items=Array.isArray(f.itemTypes)&&f.itemTypes.length?f.itemTypes.map(asStr).sort().join('|'):asStr(f.itemType)
      const array=f.type==='array'&&items?'<'+items+(f.itemNullable?'|null':'')+'>':''
      return asStr(f.type)+array+(f.nullable?'|null':'')
    }
    const typeA = describe(a)
    const typeB = describe(b)
    if (typeA !== typeB) {
      const narrowed = asStr(a.type) === asStr(b.type) && asStr(a.type) === 'array'
        ? isNoerTypeNarrowed(asStr(a.itemType), asStr(b.itemType))
        : isNoerTypeNarrowed(asStr(a.type), asStr(b.type))
      push({
        entityType: 'field',
        objectId: asStr(b.id) || undefined,
        objectName: bPath,
        parentName: colName,
        action: 'modified',
        severity: narrowed || a.itemNullable&&!b.itemNullable || a.nullable&&!b.nullable ? 'breaking' : 'caution',
        summary: t(`Changed field type ${colName}.${bPath}: ${typeA} → ${typeB}`, `Tipo campo ${colName}.${bPath}: ${typeA} → ${typeB}`, `修改字段类型 ${colName}.${bPath}：${typeA} → ${typeB}`),
        before: typeA,
        after: typeB
      })
    }

    if (!!a.required !== !!b.required) {
      const tightened = !!b.required && !a.required
      push({
        entityType: 'field',
        objectId: asStr(b.id) || undefined,
        objectName: bPath,
        parentName: colName,
        action: 'modified',
        severity: tightened ? 'breaking' : 'safe',
        summary: tightened
          ? t(`Marked field ${colName}.${bPath} as required`, `Campo ${colName}.${bPath} reso obbligatorio`, `将字段 ${colName}.${bPath} 设为必填`)
          : t(`Marked field ${colName}.${bPath} as optional`, `Campo ${colName}.${bPath} reso facoltativo`, `将字段 ${colName}.${bPath} 设为可选`),
        before: a.required ? 'required' : 'optional',
        after: b.required ? 'required' : 'optional'
      })
    }

    if (!!a.key !== !!b.key) {
      push({
        entityType: 'field',
        objectId: asStr(b.id) || undefined,
        objectName: bPath,
        parentName: colName,
        action: 'modified',
        severity: 'breaking',
        summary: t(`Changed key flag on ${colName}.${bPath}`, `Chiave modificata su ${colName}.${bPath}`, `修改主键标记 ${colName}.${bPath}`),
        before: a.key ? 'key' : 'non-key',
        after: b.key ? 'key' : 'non-key'
      })
    }

    if (!!a.unique !== !!b.unique) {
      push({
        entityType: 'field',
        objectId: asStr(b.id) || undefined,
        objectName: bPath,
        parentName: colName,
        action: 'modified',
        severity: 'caution',
        summary: t(`Changed unique flag on ${colName}.${bPath}`, `Univocità modificata su ${colName}.${bPath}`, `修改唯一标记 ${colName}.${bPath}`),
        before: a.unique ? 'unique' : 'non-unique',
        after: b.unique ? 'unique' : 'non-unique'
      })
    }

    const refA = asStr(a.ref)
    const refB = asStr(b.ref)
    if (refA !== refB) {
      const broken = !!refB && !afterColIds.has(refB)
      push({
        entityType: 'ref',
        objectId: asStr(b.id) || undefined,
        objectName: bPath,
        parentName: colName,
        action: !refA ? 'added' : !refB ? 'removed' : 'modified',
        severity: broken || (refA && refB) ? 'breaking' : 'caution',
        summary: t(`Changed reference target on ${colName}.${bPath}`, `Destinazione riferimento modificata su ${colName}.${bPath}`, `修改引用目标 ${colName}.${bPath}`),
        before: refA || 'none',
        after: refB || 'none'
      })
    } else if (refB && !afterColIds.has(refB)) {
      push({
        entityType: 'ref',
        objectId: asStr(b.id) || undefined,
        objectName: bPath,
        parentName: colName,
        action: 'modified',
        severity: 'breaking',
        summary: t(`Broken reference on ${colName}.${bPath} → missing collection ${refB}`, `Riferimento non valido su ${colName}.${bPath} → collezione mancante ${refB}`, `字段 ${colName}.${bPath} 引用失效：集合 ${refB} 不存在`),
        reason: t('Referenced collection was removed', 'La collezione referenziata è stata eliminata', '引用的集合已被删除')
      })
    }

    const chA = asArr(a.children)
    const chB = asArr(b.children)
    if (chA.length || chB.length) {
      const childPrefix = asStr(b.type) === 'array' ? bPath + '[]' : bPath
      diffNoerFields(chA, chB, colName, afterColIds, push, t, childPrefix)
    }
  }
}

function diffNoer(beforeModel: Rec | null, afterModel: Rec | null, push: (c: Omit<SemanticChange, 'id' | 'tool'>) => void, t: Translate) {
  if (!beforeModel && !afterModel) return
  const bCols = asArr(beforeModel?.collections)
  const aCols = asArr(afterModel?.collections)
  const afterColIds = new Set(aCols.map((c) => asStr(c.id)).filter(Boolean))

  for (const {before: a, after: b} of pairByIdOrName(bCols, aCols)) {
    const aName = a ? asStr(a.name) || asStr(a.id) || 'collection' : ''
    const bName = b ? asStr(b.name) || asStr(b.id) || 'collection' : ''
    if (!a && b) {
      push({
        entityType: 'collection',
        objectId: asStr(b.id) || undefined,
        objectName: bName,
        action: 'added',
        severity: 'safe',
        summary: t(`Added collection ${bName}`, `Aggiunta collezione ${bName}`, `新增集合 ${bName}`)
      })
      continue
    }
    if (a && !b) {
      push({
        entityType: 'collection',
        objectId: asStr(a.id) || undefined,
        objectName: aName,
        action: 'removed',
        severity: 'breaking',
        summary: t(`Dropped collection ${aName}`, `Eliminata collezione ${aName}`, `删除集合 ${aName}`)
      })
      continue
    }
    if (!a || !b) continue

    if (asStr(a.name) !== asStr(b.name)) {
      push({
        entityType: 'collection',
        objectId: asStr(b.id) || undefined,
        objectName: bName,
        action: 'renamed',
        severity: 'caution',
        summary: t(`Renamed collection ${aName} → ${bName}`, `Rinominata collezione ${aName} → ${bName}`, `重命名集合 ${aName} → ${bName}`),
        before: aName,
        after: bName
      })
    }

    diffNoerFields(asArr(a.fields), asArr(b.fields), bName, afterColIds, push, t)

    // Indexes
    const indexKey = (ix: Rec) => asStr(ix.name) || asStr(ix.id) || stableJson(ix.keys)
    const bIdxs = new Map(asArr(a.indexes).map((ix) => [indexKey(ix), ix]))
    const aIdxs = new Map(asArr(b.indexes).map((ix) => [indexKey(ix), ix]))
    for (const [k, ix] of aIdxs) {
      if (!bIdxs.has(k)) {
        push({
          entityType: 'index',
          objectName: k,
          parentName: bName,
          action: 'added',
          severity: ix.unique ? 'caution' : 'safe',
          summary: t(`Added index ${k} on ${bName}`, `Aggiunto indice ${k} su ${bName}`, `集合 ${bName} 新增索引 ${k}`)
        })
      } else if (stableJson(bIdxs.get(k)) !== stableJson(ix)) {
        push({
          entityType: 'index',
          objectName: k,
          parentName: bName,
          action: 'modified',
          severity: 'caution',
          summary: t(`Modified index ${k} on ${bName}`, `Modificato indice ${k} su ${bName}`, `修改集合 ${bName} 索引 ${k}`),
          before: stableJson(bIdxs.get(k)?.keys),
          after: stableJson(ix.keys)
        })
      }
    }
    for (const [k] of bIdxs) {
      if (!aIdxs.has(k)) {
        push({
          entityType: 'index',
          objectName: k,
          parentName: bName,
          action: 'removed',
          severity: 'caution',
          summary: t(`Dropped index ${k} on ${bName}`, `Eliminato indice ${k} su ${bName}`, `集合 ${bName} 删除索引 ${k}`)
        })
      }
    }

    // Shard key (real noER models store `shardKey.fields`; also accept legacy `.keys`)
    if (stableJson(a.shardKey) !== stableJson(b.shardKey)) {
      const shardArr = (sk: unknown) => isRec(sk) ? (Array.isArray(sk.fields) ? sk.fields : Array.isArray(sk.keys) ? sk.keys : []) : []
      const had = shardArr(a.shardKey).length > 0
      const has = shardArr(b.shardKey).length > 0
      if (had || has) {
        push({
          entityType: 'shardKey',
          objectName: `${bName} shardKey`,
          parentName: bName,
          action: !had ? 'added' : !has ? 'removed' : 'modified',
          severity: had ? 'breaking' : 'caution',
          summary: t(`Changed shard key on ${bName}`, `Chiave di sharding modificata su ${bName}`, `修改集合 ${bName} 分片键`),
          before: had ? stableJson(a.shardKey) : 'none',
          after: has ? stableJson(b.shardKey) : 'none',
          reason: had ? t('Changing or removing a shard key requires resharding', 'Modificare o rimuovere la shard key richiede resharding', '修改或移除分片键需要重建分片') : undefined
        })
      }
    }
  }
}

/* ---------------- Tool 4: designQT (RA) diff ---------------- */

interface RaFlatNode {
  id: string
  path: string
  kind: string
  name: string
  cols: string
  pred: string
  map: string
  cond: string
  groupBy: string
  aggs: string
}

function flattenRa(node: unknown, path = 'root', out: RaFlatNode[] = [], depth = 0): RaFlatNode[] {
  if (!isRec(node) || depth > 64) return out
  out.push({
    id: asStr(node.id) || path,
    path,
    kind: asStr(node.kind) || 'slot',
    name: asStr(node.name),
    cols: asStr(node.cols),
    pred: asStr(node.pred),
    map: asStr(node.map),
    cond: asStr(node.cond),
    groupBy: asStr(node.groupBy),
    aggs: asStr(node.aggs)
  })
  const children = Array.isArray(node.children) ? node.children : []
  children.forEach((child, i) => flattenRa(child, `${path}/${i}`, out, depth + 1))
  return out
}

function raNodeLabel(n: RaFlatNode): string {
  const detail = n.name || n.pred || n.cols || n.cond || n.map || n.groupBy || n.aggs
  return detail ? `${n.kind}(${detail})` : n.kind
}

function diffRa(beforeModel: Rec | null, afterModel: Rec | null, push: (c: Omit<SemanticChange, 'id' | 'tool'>) => void, t: Translate) {
  if (!beforeModel && !afterModel) return
  const bNodes = flattenRa(beforeModel?.root).filter((n) => n.kind !== 'slot')
  const aNodes = flattenRa(afterModel?.root).filter((n) => n.kind !== 'slot')

  const afterById = new Map(aNodes.map((n) => [n.id, n]))
  const matchedAfter = new Set<string>()

  for (const b of bNodes) {
    let a = afterById.get(b.id)
    if (!a) a = aNodes.find((x) => !matchedAfter.has(x.id) && x.path === b.path)
    if (a) matchedAfter.add(a.id)

    if (!a) {
      push({
        entityType: b.kind === 'relation' ? 'relation' : 'operator',
        objectId: b.id,
        objectName: raNodeLabel(b),
        action: 'removed',
        severity: 'breaking',
        summary: b.kind === 'relation'
          ? t(`Removed base relation ${b.name || b.id}`, `Rimossa relazione base ${b.name || b.id}`, `移除基表 ${b.name || b.id}`)
          : t(`Removed operator ${raNodeLabel(b)}`, `Rimosso operatore ${raNodeLabel(b)}`, `移除算子 ${raNodeLabel(b)}`),
        before: raNodeLabel(b)
      })
      continue
    }

    if (b.kind !== a.kind) {
      push({
        entityType: 'operator',
        objectId: a.id,
        objectName: raNodeLabel(a),
        action: 'modified',
        severity: 'breaking',
        summary: t(`Changed operator kind: ${b.kind} → ${a.kind}`, `Tipo operatore modificato: ${b.kind} → ${a.kind}`, `修改算子类型：${b.kind} → ${a.kind}`),
        before: raNodeLabel(b),
        after: raNodeLabel(a)
      })
      continue
    }

    if (b.kind === 'relation') {
      if (b.name !== a.name) {
        push({
          entityType: 'relation',
          objectId: a.id,
          objectName: a.name || a.id,
          action: 'renamed',
          severity: 'breaking',
          summary: t(`Renamed base relation ${b.name} → ${a.name}`, `Rinominata relazione base ${b.name} → ${a.name}`, `重命名基表 ${b.name} → ${a.name}`),
          before: b.name,
          after: a.name
        })
      }
      if (b.cols !== a.cols) {
        const bCols = b.cols.split(',').map((s) => s.trim()).filter(Boolean)
        const aCols = a.cols.split(',').map((s) => s.trim()).filter(Boolean)
        const droppedCol = bCols.some((c) => !aCols.includes(c))
        push({
          entityType: 'relation',
          objectId: a.id,
          objectName: a.name || a.id,
          action: 'modified',
          severity: droppedCol ? 'breaking' : 'safe',
          summary: t(`Updated base relation schema ${a.name || a.id}`, `Schema relazione base aggiornato ${a.name || a.id}`, `更新基表列定义 ${a.name || a.id}`),
          before: b.cols,
          after: a.cols
        })
      }
      continue
    }

    const propChecks: [keyof RaFlatNode, string, DiffSeverity][] = [
      ['pred', 'predicate', 'caution'],
      ['cond', 'join condition', 'caution'],
      ['cols', 'columns', b.kind === 'project' ? 'breaking' : 'caution'],
      ['map', 'rename mapping', 'breaking'],
      ['groupBy', 'group by', 'breaking'],
      ['aggs', 'aggregates', 'breaking']
    ]
    for (const [prop, label, baseSev] of propChecks) {
      if (b[prop] !== a[prop]) {
        let sev = baseSev
        if (prop === 'cols' && b.kind === 'project') {
          const bList = b.cols.split(',').map((s) => s.trim()).filter(Boolean)
          const aList = a.cols.split(',').map((s) => s.trim()).filter(Boolean)
          sev = bList.some((c) => !aList.includes(c)) ? 'breaking' : 'caution'
        }
        push({
          entityType: 'operator',
          objectId: a.id,
          objectName: raNodeLabel(a),
          action: 'modified',
          severity: sev,
          summary: t(`Updated ${label} on ${a.kind}`, `Aggiornato ${label} su ${a.kind}`, `修改算子 ${a.kind} 的 ${label}`),
          before: b[prop] || '—',
          after: a[prop] || '—'
        })
      }
    }
  }

  for (const a of aNodes) {
    if (!matchedAfter.has(a.id)) {
      push({
        entityType: a.kind === 'relation' ? 'relation' : 'operator',
        objectId: a.id,
        objectName: raNodeLabel(a),
        action: 'added',
        severity: 'safe',
        summary: a.kind === 'relation'
          ? t(`Added base relation ${a.name || a.id}`, `Aggiunta relazione base ${a.name || a.id}`, `新增基表 ${a.name || a.id}`)
          : t(`Added operator ${raNodeLabel(a)}`, `Aggiunto operatore ${raNodeLabel(a)}`, `新增算子 ${raNodeLabel(a)}`),
        after: raNodeLabel(a)
      })
    }
  }
}

/* ---------------- Main API ---------------- */

// Compare configurable constraints separately from type/identity changes.
// Traverse only model collections, never generated SQL, view state or caches.
const detailKeys = new Set([
  'minLength','maxLength','minimum','maximum','exclusiveMinimum','exclusiveMaximum','multipleOf',
  'enumValues','uniqueItems','minItems','maxItems','additionalProperties','pattern','format',
  'oneOf','anyOf','discriminator','_auto','_generated','_charset','_collate','_checkName','_namespace',
  '_comment','comment','annotations','dialect','domains','domainId','_domain','sources',
  'syncBaseline','_pkOrder','defaultValue','savedViews'
])
function diffDetails(a:Rec,b:Rec,path:string,push:(c:Omit<SemanticChange,'id'|'tool'>)=>void,t:Translate,depth=0){
  if(depth>64||a===b)return
  for(const key of new Set([...Object.keys(a),...Object.keys(b)])){
    if(a[key]===b[key])continue
    if(detailKeys.has(key)){
      const before=stableJson(a[key]),after=stableJson(b[key])
      if(before===after)continue
      const meta=['annotations','comment','_comment','savedViews'].includes(key)
      const tighter=typeof b[key]==='number'&&(
        /^max/i.test(key)?typeof a[key]!=='number'||Number(a[key])>Number(b[key]):
        /^min/i.test(key)&&(typeof a[key]!=='number'||Number(a[key])<Number(b[key])))
      const breaking=tighter||key==='additionalProperties'&&b[key]===false||key==='uniqueItems'&&b[key]===true
      push({entityType:meta?'metadata':'constraint',action:'modified',objectId:asStr(b.id)||undefined,
        objectName:path,summary:path+' · '+key+' · '+t('Changed','Modificato','已修改'),
        severity:meta?'safe':breaking?'breaking':'caution',before,after})
    }else if(['model','root'].includes(key)){
      const left=a[key],right=b[key]
      if(isRec(left)&&isRec(right))diffDetails(left,right,path,push,t,depth+1)
    }else if(['collections','entities','attributes','relationships','fields','tables','attrs','children'].includes(key)){
      for(const {before,after} of pairByIdOrName(asArr(a[key]),asArr(b[key]))){
        if(before&&after)diffDetails(before,after,path+'.'+(asStr(after.name)||asStr(after.id)||key),push,t,depth+1)
      }
    }
  }
}

export function semanticDiff(
  beforeData: Record<string, unknown> | null | undefined,
  afterData: Record<string, unknown> | null | undefined,
  t: Translate = defaultTranslate
): SemanticDiffResult {
  const beforeRoot = unwrapRoot(beforeData)
  const afterRoot = unwrapRoot(afterData)
  const changes: SemanticChange[] = []
  const byTool: Record<DiffTool, SemanticChange[]> = {er: [], translater: [], noer: [], ra: []}
  let seq = 0

  const makePusher = (tool: DiffTool) => (item: Omit<SemanticChange, 'id' | 'tool'>) => {
    const entry: SemanticChange = {id: `${tool}:${++seq}`, tool, ...item}
    changes.push(entry)
    byTool[tool].push(entry)
  }

  diffEr(extractEr(beforeRoot), extractEr(afterRoot), makePusher('er'), t)
  diffTranslater(extractTranslater(beforeRoot), extractTranslater(afterRoot), makePusher('translater'), t)
  diffNoer(extractNoer(beforeRoot), extractNoer(afterRoot), makePusher('noer'), t)
  diffRa(extractRa(beforeRoot), extractRa(afterRoot), makePusher('ra'), t)

  for(const tool of ['er','translater','noer','ra'] as const){
    const left=beforeRoot[tool],right=afterRoot[tool]
    if(isRec(left)&&isRec(right))diffDetails(left,right,tool,makePusher(tool),t)
  }
  let breaking = 0
  let caution = 0
  let safe = 0
  for (const c of changes) {
    if (c.severity === 'breaking') breaking++
    else if (c.severity === 'caution') caution++
    else safe++
  }

  return {
    changes,
    byTool,
    counts: {
      total: changes.length,
      breaking,
      caution,
      safe,
      byTool: {
        er: byTool.er.length,
        translater: byTool.translater.length,
        noer: byTool.noer.length,
        ra: byTool.ra.length
      }
    },
    hasBreaking: breaking > 0
  }
}

export function formatMarkdownChangelog(
  diff: SemanticDiffResult,
  meta: ChangelogMeta = {},
  t: Translate = defaultTranslate
): string {
  const title = meta.title || meta.projectName || t('Schema Changelog', 'Registro modifiche schema', '模式变更日志')
  const lines: string[] = [`# ${title}`]

  const metaBits: string[] = []
  if (meta.fromLabel || meta.toLabel) {
    metaBits.push(`${meta.fromLabel || t('Before', 'Prima', '之前')} → ${meta.toLabel || t('After', 'Dopo', '之后')}`)
  }
  if (meta.date) metaBits.push(meta.date)
  if (meta.author) metaBits.push(meta.author)
  if (metaBits.length) lines.push('', `> ${metaBits.join(' · ')}`)

  lines.push(
    '',
    t(
      `Summary: ${diff.counts.total} change(s) (${diff.counts.breaking} breaking, ${diff.counts.caution} caution, ${diff.counts.safe} safe)`,
      `Riepilogo: ${diff.counts.total} modifiche (${diff.counts.breaking} critiche, ${diff.counts.caution} attenzione, ${diff.counts.safe} sicure)`,
      `汇总：共 ${diff.counts.total} 项变更（${diff.counts.breaking} 项破坏性变更，${diff.counts.caution} 项注意项，${diff.counts.safe} 项安全变更）`
    )
  )

  if (!diff.changes.length) {
    lines.push('', t('No schema changes detected across all four tools.', 'Nessuna modifica rilevata nei quattro strumenti.', '四个工具中均未检测到模式变更。'))
    return lines.join('\n')
  }

  const breaking = diff.changes.filter((c) => c.severity === 'breaking')
  const additions = diff.changes.filter((c) => c.severity !== 'breaking' && c.action === 'added')
  const updates = diff.changes.filter((c) => c.severity !== 'breaking' && c.action !== 'added')

  const renderItem = (c: SemanticChange): string => {
    const tag = `[${toolDisplayName(c.tool)}]`
    const detail = c.before !== undefined && c.after !== undefined
      ? ` (\`${c.before}\` → \`${c.after}\`)`
      : c.before !== undefined
        ? ` (was \`${c.before}\`)`
        : c.after !== undefined
          ? ` (\`${c.after}\`)`
          : ''
    const note = c.reason ? ` — ${c.reason}` : ''
    return `- **${tag}** ${c.summary}${detail}${note}`
  }

  if (breaking.length) {
    lines.push('', `## ${t('Breaking Changes', 'Modifiche critiche', '破坏性变更')}`, '')
    for (const item of breaking) lines.push(renderItem(item))
  }
  if (additions.length) {
    lines.push('', `## ${t('Schema Additions', 'Aggiunte allo schema', '模式新增')}`, '')
    for (const item of additions) lines.push(renderItem(item))
  }
  if (updates.length) {
    lines.push('', `## ${t('Non-Breaking Updates', 'Aggiornamenti compatibili', '非破坏性更新')}`, '')
    for (const item of updates) lines.push(renderItem(item))
  }

  return lines.join('\n')
}
