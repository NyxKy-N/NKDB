export interface ToolAnnotation {
  id: string
  targetId: string
  targetLabel: string
  author: string
  text: string
  createdAt: number
  updatedAt?: number
  resolved?: boolean
  color?: string
}

export interface ToolViewBookmark {
  id: string
  name: string
  view: {x: number, y: number, s: number}
  targetId?: string
  createdAt?: number
}

export interface AnnotationTargetOption {
  id: string
  label: string
}

export interface MergeAnnotationsResult {
  list: ToolAnnotation[]
  added: number
  updated: number
  skipped: number
}

export const COLORS = ['#7c5cff', '#16835d', '#d97706', '#c73545', '#0284c7']
const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

function randomId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(6)
    crypto.getRandomValues(bytes)
    return prefix + '_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  }
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8)
}

const SAFE_HEX_COLOR = /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i
export function safeAnnotationColor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const s = raw.trim()
  return SAFE_HEX_COLOR.test(s) ? s : undefined
}

export function normalizeAnnotations(raw: unknown): ToolAnnotation[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: ToolAnnotation[] = []
  for (const item of raw) {
    if (!isRec(item)) continue
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : randomId('ann')
    if (seen.has(id)) continue
    seen.add(id)
    const text = typeof item.text === 'string' ? item.text : typeof item.name === 'string' ? item.name : ''
    if (!text.trim()) continue
    out.push({
      id,
      targetId: typeof item.targetId === 'string' ? item.targetId : typeof item.target === 'string' ? item.target : '',
      targetLabel: typeof item.targetLabel === 'string' ? item.targetLabel : '',
      author: typeof item.author === 'string' && item.author.trim() ? item.author.trim() : 'Local',
      text: text.trim(),
      createdAt: typeof item.createdAt === 'number' && Number.isFinite(item.createdAt)
        ? item.createdAt
        : typeof item.at === 'number' && Number.isFinite(item.at)
          ? item.at
          : Date.now(),
      ...(typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? {updatedAt: item.updatedAt} : {}),
      ...(item.resolved ? {resolved: true} : {}),
      ...(safeAnnotationColor(item.color) ? {color: safeAnnotationColor(item.color)} : {})
    })
  }
  return out
}

export function normalizeSavedViews(raw: unknown): ToolViewBookmark[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: ToolViewBookmark[] = []
  for (const item of raw) {
    if (!isRec(item) || !isRec(item.view)) continue
    const name = typeof item.name === 'string' ? item.name.trim() : ''
    if (!name) continue
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : randomId('view')
    if (seen.has(id)) continue
    seen.add(id)
    const x = Number(item.view.x)
    const y = Number(item.view.y)
    const s = Number(item.view.s)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(s) || s <= 0) continue
    out.push({
      id,
      name,
      view: {x, y, s},
      ...(typeof item.targetId === 'string' && item.targetId ? {targetId: item.targetId} : {}),
      ...(typeof item.createdAt === 'number' && Number.isFinite(item.createdAt) ? {createdAt: item.createdAt} : {})
    })
  }
  return out
}

export function addAnnotation(
  list: ToolAnnotation[],
  input: {
    id?: string
    targetId?: string
    targetLabel?: string
    author?: string
    text: string
    color?: string
    createdAt?: number
  }
): {list: ToolAnnotation[], item: ToolAnnotation} {
  const text = input.text.trim()
  if (!text) throw new Error('Annotation text is required')
  const item: ToolAnnotation = {
    id: input.id?.trim() || randomId('ann'),
    targetId: input.targetId || '',
    targetLabel: input.targetLabel || '',
    author: input.author?.trim() || 'Local',
    text,
    createdAt: input.createdAt ?? Date.now(),
    ...(input.color ? {color: input.color} : {})
  }
  return {list: [...list, item], item}
}

export function updateAnnotation(
  list: ToolAnnotation[],
  id: string,
  patch: Partial<Pick<ToolAnnotation, 'text' | 'resolved' | 'color' | 'targetId' | 'targetLabel'>>
): ToolAnnotation[] {
  const now = Date.now()
  return list.map((item) => {
    if (item.id !== id) return item
    const next: ToolAnnotation = {...item, updatedAt: now}
    if (typeof patch.text === 'string' && patch.text.trim()) next.text = patch.text.trim()
    if (typeof patch.resolved === 'boolean') {
      if (patch.resolved) next.resolved = true
      else delete next.resolved
    }
    if (typeof patch.color === 'string') {
      if (patch.color.trim()) next.color = patch.color.trim()
      else delete next.color
    }
    if (typeof patch.targetId === 'string') next.targetId = patch.targetId
    if (typeof patch.targetLabel === 'string') next.targetLabel = patch.targetLabel
    return next
  })
}

export function toggleResolveAnnotation(list: ToolAnnotation[], id: string): ToolAnnotation[] {
  return list.map((item) => {
    if (item.id !== id) return item
    const resolved = !item.resolved
    const next: ToolAnnotation = {...item, updatedAt: Date.now()}
    if (resolved) next.resolved = true
    else delete next.resolved
    return next
  })
}

export function removeAnnotation(list: ToolAnnotation[], id: string): ToolAnnotation[] {
  return list.filter((item) => item.id !== id)
}

export function mergeAnnotations(existing: ToolAnnotation[], incoming: ToolAnnotation[]): MergeAnnotationsResult {
  const result = existing.map((a) => ({...a}))
  const indexById = new Map(result.map((a, i) => [a.id, i]))
  let added = 0
  let updated = 0
  let skipped = 0

  for (const item of incoming) {
    if (!item.id || !item.text.trim()) {
      skipped++
      continue
    }
    const idx = indexById.get(item.id)
    if (idx === undefined) {
      indexById.set(item.id, result.length)
      result.push({...item})
      added++
    } else {
      const cur = result[idx]
      const changed =
        cur.text !== item.text ||
        !!cur.resolved !== !!item.resolved ||
        (cur.color || '') !== (item.color || '') ||
        (cur.targetId || '') !== (item.targetId || '') ||
        (cur.targetLabel || '') !== (item.targetLabel || '')
      if (changed) {
        result[idx] = {
          ...cur,
          ...item,
          createdAt: cur.createdAt || item.createdAt,
          updatedAt: Math.max(cur.updatedAt || 0, item.updatedAt || Date.now())
        }
        updated++
      } else {
        skipped++
      }
    }
  }
  return {list: result, added, updated, skipped}
}

export function addViewBookmark(
  list: ToolViewBookmark[],
  input: {id?: string, name: string, view: {x: number, y: number, s: number}, targetId?: string}
): {list: ToolViewBookmark[], item: ToolViewBookmark} {
  const name = input.name.trim()
  if (!name) throw new Error('View bookmark name is required')
  const item: ToolViewBookmark = {
    id: input.id?.trim() || randomId('view'),
    name,
    view: {x: Math.round(input.view.x), y: Math.round(input.view.y), s: Number(input.view.s.toFixed(3))},
    ...(input.targetId ? {targetId: input.targetId} : {}),
    createdAt: Date.now()
  }
  return {list: [...list, item], item}
}

export function removeViewBookmark(list: ToolViewBookmark[], id: string): ToolViewBookmark[] {
  return list.filter((v) => v.id !== id)
}

export function renameViewBookmark(list: ToolViewBookmark[], id: string, name: string): ToolViewBookmark[] {
  const trimmed = name.trim()
  if (!trimmed) return list
  return list.map((v) => (v.id === id ? {...v, name: trimmed} : v))
}
