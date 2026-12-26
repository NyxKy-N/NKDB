import {mergeAnnotations,normalizeAnnotations,type ToolAnnotation} from './tool-annotations'

export interface ReviewSnapshotPayload {
  format: string
  name: string
  data: Record<string, unknown>
}

export interface ReviewAnnotationsBundle {
  er: Record<string, unknown>[]
  translater: ToolAnnotation[]
  noer: ToolAnnotation[]
  ra: ToolAnnotation[]
}

export interface ReviewSnapshotPackage {
  format: 'nkdb/review-1'
  readonly: true
  createdAt: string
  title: string
  projectName: string
  reviewer: string
  note: string
  digest: string
  payload: ReviewSnapshotPayload
  annotations: ReviewAnnotationsBundle
}

export interface VerifyReviewResult {
  ok: boolean
  snapshot?: ReviewSnapshotPackage
  error?: string
}

export interface ImportReviewCommentsResult {
  data: Record<string, unknown>
  added: number
  updated: number
  skipped: number
  byTool: {er: number, translater: number, noer: number, ra: number}
}

type Rec = Record<string, unknown>
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v)

const MAX_CANONICAL_DEPTH = 64

/** Deterministic canonical JSON serialization with sorted keys for stable SHA-256 digests. */
export function canonicalJson(value: unknown, depth = 0, seen = new WeakSet<object>()): string {
  if (depth > MAX_CANONICAL_DEPTH) throw new Error('Review snapshot nesting too deep')
  if (value !== null && typeof value === 'object') {
    const withToJson = value as {toJSON?: unknown}
    if (typeof withToJson.toJSON === 'function') {
      value = (withToJson.toJSON as () => unknown)()
    }
  }
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (seen.has(value)) throw new Error('Circular reference in review snapshot')
  seen.add(value)
  try {
    if (Array.isArray(value)) {
      return '[' + value.map((item) => (item === undefined || typeof item === 'function' || typeof item === 'symbol' ? 'null' : canonicalJson(item, depth + 1, seen))).join(',') + ']'
    }
    const rec = value as Rec
    const keys = Object.keys(rec).filter((k) => {
      const v = rec[k]
      return v !== undefined && typeof v !== 'function' && typeof v !== 'symbol'
    }).sort()
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(rec[k], depth + 1, seen)).join(',') + '}'
  } finally {
    seen.delete(value)
  }
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  const buf = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
}

function extractAnnotationsBundle(data: Rec): ReviewAnnotationsBundle {
  const erRaw = isRec(data.er) && isRec(data.er.model) && Array.isArray(data.er.model.annotations)
    ? data.er.model.annotations.filter(isRec).map((a) => structuredClone(a))
    : isRec(data.er) && Array.isArray(data.er.annotations)
      ? data.er.annotations.filter(isRec).map((a) => structuredClone(a))
      : []

  const translaterRaw = isRec(data.translater) ? normalizeAnnotations(data.translater.annotations) : []
  const noerRaw = isRec(data.noer)
    ? normalizeAnnotations(isRec(data.noer.model) ? data.noer.model.annotations : data.noer.annotations)
    : []
  const raRaw = isRec(data.ra)
    ? normalizeAnnotations(isRec(data.ra.model) ? data.ra.model.annotations : data.ra.annotations)
    : []

  return {
    er: erRaw,
    translater: translaterRaw,
    noer: noerRaw,
    ra: raRaw
  }
}

export async function exportReviewSnapshot(
  project: {format?: string, name?: string, data: Record<string, unknown>},
  opts: {reviewer?: string, title?: string, note?: string} = {}
): Promise<ReviewSnapshotPackage> {
  if (!isRec(project) || !isRec(project.data)) {
    throw new Error('Invalid project for review snapshot')
  }
  const cleanData = structuredClone(project.data)
  const payload: ReviewSnapshotPayload = {
    format: typeof project.format === 'string' && project.format ? project.format : 'deepDB/2',
    name: typeof project.name === 'string' && project.name.trim() ? project.name.trim() : 'Untitled project',
    data: cleanData
  }
  const digest = await sha256Hex(canonicalJson(payload))
  return {
    format: 'nkdb/review-1',
    readonly: true,
    createdAt: new Date().toISOString(),
    title: opts.title?.trim() || `${payload.name} · Review`,
    projectName: payload.name,
    reviewer: opts.reviewer?.trim() || '',
    note: opts.note?.trim() || '',
    digest,
    payload,
    annotations: extractAnnotationsBundle(cleanData)
  }
}

export async function verifyReviewSnapshot(raw: string | unknown): Promise<VerifyReviewResult> {
  let parsed: unknown = raw
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw)
    } catch {
      return {ok: false, error: 'Malformed JSON in review snapshot'}
    }
  }
  if (!isRec(parsed)) return {ok: false, error: 'Review snapshot must be a JSON object'}
  if (parsed.format !== 'nkdb/review-1') return {ok: false, error: 'Unsupported review snapshot format'}
  if (parsed.readonly !== true) return {ok: false, error: 'Review snapshot must be marked readonly'}
  if (typeof parsed.digest !== 'string' || !/^[a-f0-9]{64}$/.test(parsed.digest)) {
    return {ok: false, error: 'Invalid SHA-256 digest format'}
  }
  if (!isRec(parsed.payload) || !isRec(parsed.payload.data) || typeof parsed.payload.name !== 'string') {
    return {ok: false, error: 'Missing or invalid review snapshot payload'}
  }
  if (!isRec(parsed.annotations)) {
    return {ok: false, error: 'Missing annotations bundle in review snapshot'}
  }
  let computed: string
  try {
    computed = await sha256Hex(canonicalJson(parsed.payload))
  } catch (err) {
    return {ok: false, error: err instanceof Error ? err.message : 'Invalid review snapshot payload'}
  }
  if (computed !== parsed.digest) {
    return {ok: false, error: 'Integrity verification failed: review snapshot payload was modified'}
  }
  return {ok: true, snapshot: parsed as unknown as ReviewSnapshotPackage}
}

function mergeErAnnotations(
  existing: Rec[],
  incoming: Rec[]
): {list: Rec[], added: number, updated: number, skipped: number} {
  const list = existing.map((a) => structuredClone(a))
  const byId = new Map<string, number>()
  list.forEach((item, idx) => {
    if (typeof item.id === 'string' && item.id) byId.set(item.id, idx)
  })
  let added = 0
  let updated = 0
  let skipped = 0

  for (const raw of incoming) {
    if (!isRec(raw)) {
      skipped++
      continue
    }
    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : ''
    if (!id) {
      skipped++
      continue
    }
    const text = typeof raw.name === 'string' ? raw.name : typeof raw.text === 'string' ? raw.text : ''
    if (!text.trim()) {
      skipped++
      continue
    }
    const normalized: Rec = {
      id,
      name: text.trim(),
      author: typeof raw.author === 'string' ? raw.author : 'Reviewer',
      at: typeof raw.at === 'number' ? raw.at : typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
      target: typeof raw.target === 'string' ? raw.target : typeof raw.targetId === 'string' ? raw.targetId : '',
      parentId: typeof raw.parentId === 'string' ? raw.parentId : '',
      x: typeof raw.x === 'number' && Number.isFinite(raw.x) ? raw.x : 0,
      y: typeof raw.y === 'number' && Number.isFinite(raw.y) ? raw.y : 0,
      color: typeof raw.color === 'string' ? raw.color : '',
      region: !!raw.region,
      resolved: !!raw.resolved,
      ...(typeof raw.owner === 'string' && raw.owner ? {owner: raw.owner} : {}),
      ...(typeof raw.fieldId === 'string' && raw.fieldId ? {fieldId: raw.fieldId} : {}),
      ...(typeof raw.edited === 'number' && Number.isFinite(raw.edited) ? {edited: raw.edited} : {})
    }
    const idx = byId.get(id)
    if (idx === undefined) {
      byId.set(id, list.length)
      list.push(normalized)
      added++
    } else {
      const cur = list[idx]
      const changed =
        String(cur.name || '') !== String(normalized.name || '') ||
        !!cur.resolved !== !!normalized.resolved ||
        String(cur.color || '') !== String(normalized.color || '')
      if (changed) {
        list[idx] = {...cur, ...normalized, edited: Date.now()}
        updated++
      } else {
        skipped++
      }
    }
  }
  return {list, added, updated, skipped}
}

/**
 * Merges ONLY new/updated reviewer annotations/comments back into `projectData`
 * across all four tools (deduplicating by comment ID) WITHOUT mutating a single
 * entity, relationship, ISA, table, collection, or query node.
 */
export function importReviewComments(
  projectData: Record<string, unknown>,
  reviewPkg: ReviewSnapshotPackage
): ImportReviewCommentsResult {
  if (!isRec(projectData)) throw new Error('Invalid project data')
  if (!isRec(reviewPkg) || reviewPkg.format !== 'nkdb/review-1' || reviewPkg.readonly !== true || !isRec(reviewPkg.annotations)) {
    throw new Error('Invalid review snapshot package')
  }

  const next = structuredClone(projectData)
  let added = 0
  let updated = 0
  let skipped = 0
  const byTool = {er: 0, translater: 0, noer: 0, ra: 0}

  // 1. designER annotations (ONLY touches er.model.annotations, never entities/relationships/isas)
  const erIncoming = Array.isArray(reviewPkg.annotations.er) ? reviewPkg.annotations.er.filter(isRec) : []
  if (erIncoming.length && isRec(next.er)) {
    if (isRec(next.er.model)) {
      const existing = Array.isArray(next.er.model.annotations) ? next.er.model.annotations.filter(isRec) : []
      const res = mergeErAnnotations(existing, erIncoming)
      next.er.model.annotations = res.list
      added += res.added; updated += res.updated; skipped += res.skipped
      byTool.er = res.added + res.updated
    } else if (Array.isArray(next.er.entities) || Array.isArray(next.er.relationships)) {
      const existing = Array.isArray(next.er.annotations) ? next.er.annotations.filter(isRec) : []
      const res = mergeErAnnotations(existing, erIncoming)
      next.er.annotations = res.list
      added += res.added; updated += res.updated; skipped += res.skipped
      byTool.er = res.added + res.updated
    }
  }

  // 2. translatER annotations (ONLY touches translater.annotations, never tables/columns)
  const trIncoming = normalizeAnnotations(reviewPkg.annotations.translater)
  if (trIncoming.length && isRec(next.translater)) {
    const existing = normalizeAnnotations(next.translater.annotations)
    const res = mergeAnnotations(existing, trIncoming)
    next.translater.annotations = res.list
    added += res.added; updated += res.updated; skipped += res.skipped
    byTool.translater = res.added + res.updated
  }

  // 3. noER annotations (ONLY touches noer.model.annotations or noer.annotations, never collections/fields)
  const noerIncoming = normalizeAnnotations(reviewPkg.annotations.noer)
  if (noerIncoming.length && isRec(next.noer)) {
    const host = isRec(next.noer.model) ? next.noer.model : next.noer
    const existing = normalizeAnnotations(host.annotations)
    const res = mergeAnnotations(existing, noerIncoming)
    host.annotations = res.list
    added += res.added; updated += res.updated; skipped += res.skipped
    byTool.noer = res.added + res.updated
  }

  // 4. designQT (RA) annotations (ONLY touches ra.model.annotations or ra.annotations, never root/nodes)
  const raIncoming = normalizeAnnotations(reviewPkg.annotations.ra)
  if (raIncoming.length && isRec(next.ra)) {
    const host = isRec(next.ra.model) ? next.ra.model : next.ra
    const existing = normalizeAnnotations(host.annotations)
    const res = mergeAnnotations(existing, raIncoming)
    host.annotations = res.list
    added += res.added; updated += res.updated; skipped += res.skipped
    byTool.ra = res.added + res.updated
  }

  return {data: next, added, updated, skipped, byTool}
}

export async function verifyAndImportReviewComments(
  projectData: Record<string, unknown>,
  raw: string | unknown
): Promise<ImportReviewCommentsResult> {
  const verified = await verifyReviewSnapshot(raw)
  if (!verified.ok || !verified.snapshot) {
    throw new Error(verified.error || 'Invalid review snapshot')
  }
  return importReviewComments(projectData, verified.snapshot)
}
