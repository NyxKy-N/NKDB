import {h,ref,render,defineComponent} from 'vue'
import {showDialog,closeDialog} from './dialog-motion'
import type {Translate} from './projects'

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

const COLORS = ['#7c5cff', '#16835d', '#d97706', '#c73545', '#0284c7']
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
function safeAnnotationColor(raw: unknown): string | undefined {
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

export function openAnnotationsDialog(opts: {
  title: string
  t: Translate
  signal?: AbortSignal
  author?: string
  targets: AnnotationTargetOption[]
  selectedTargetId?: string
  getAnnotations: () => ToolAnnotation[]
  setAnnotations: (next: ToolAnnotation[]) => void
  onLocate?: (targetId: string) => void
}) {
  const {title, t, signal, targets, onLocate} = opts
  const dlg = document.createElement('dialog')
  dlg.className = 'ws-dialog'
  dlg.dataset.i18nSkip = ''

  const items = ref<ToolAnnotation[]>(normalizeAnnotations(opts.getAnnotations()))
  const filter = ref<'all' | 'open' | 'resolved'>('all')
  const targetId = ref(opts.selectedTargetId || '')
  const text = ref('')
  const color = ref(COLORS[0])

  const persist = (next: ToolAnnotation[]) => {
    items.value = next
    opts.setAnnotations(next)
  }

  const targetName = (id: string, fallback = '') =>
    targets.find((x) => x.id === id)?.label || fallback || t('General model', 'Modello generale', '整个模型')

  const App = defineComponent(() => () => {
    const visible = items.value.filter((a) =>
      filter.value === 'all' ? true : filter.value === 'resolved' ? !!a.resolved : !a.resolved
    )
    return h('div', {style: 'display:grid;gap:12px;min-width:min(540px,92vw)'}, [
      h('header', {style: 'display:flex;align-items:center;justify-content:space-between;gap:8px'}, [
        h('b', title),
        h('button', {
          type: 'button',
          class: 'nk-close',
          'aria-label': t('Close', 'Chiudi', '关闭'),
          onClick: () => closeDialog(dlg)
        }, '×')
      ]),
      h('div', {class: 'ws-row', style: 'gap:6px;flex-wrap:wrap'}, [
        (['all', 'open', 'resolved'] as const).map((mode) =>
          h('button', {
            type: 'button',
            class: ['btn btn--sm', {'btn--primary': filter.value === mode}],
            onClick: () => { filter.value = mode }
          }, mode === 'all'
            ? t(`All (${items.value.length})`, `Tutti (${items.value.length})`, `全部 (${items.value.length})`)
            : mode === 'open'
              ? t(`Open (${items.value.filter((a) => !a.resolved).length})`, `Aperti (${items.value.filter((a) => !a.resolved).length})`, `未解决 (${items.value.filter((a) => !a.resolved).length})`)
              : t(`Resolved (${items.value.filter((a) => a.resolved).length})`, `Risolti (${items.value.filter((a) => a.resolved).length})`, `已解决 (${items.value.filter((a) => a.resolved).length})`))
        )
      ]),
      h('div', {style: 'display:grid;gap:8px;padding:10px;border:1px solid var(--border);border-radius:10px'}, [
        h('div', {class: 'ws-row', style: 'gap:8px;flex-wrap:wrap'}, [
          h('select', {
            'aria-label': t('Anchor target', 'Elemento collegato', '关联对象'),
            value: targetId.value,
            style: 'flex:1;min-width:160px',
            onChange: (e: Event) => { targetId.value = (e.target as HTMLSelectElement).value }
          }, [
            h('option', {value: ''}, t('General model', 'Modello generale', '整个模型')),
            ...targets.map((opt) => h('option', {value: opt.id}, opt.label))
          ]),
          h('select', {
            'aria-label': t('Tag color', 'Colore etichetta', '标签颜色'),
            value: color.value,
            onChange: (e: Event) => { color.value = (e.target as HTMLSelectElement).value }
          }, COLORS.map((c, i) => h('option', {value: c}, t(`Color ${i + 1}`, `Colore ${i + 1}`, `颜色 ${i + 1}`))))
        ]),
        h('textarea', {
          rows: 2,
          placeholder: t('Add a review comment or design note…', 'Aggiungi un commento o una nota…', '添加评审评论或设计批注…'),
          'aria-label': t('Comment text', 'Testo commento', '评论内容'),
          value: text.value,
          onInput: (e: Event) => { text.value = (e.target as HTMLTextAreaElement).value }
        }),
        h('div', {class: 'ws-row', style: 'justify-content:flex-end'}, [
          h('button', {
            type: 'button',
            class: 'btn btn--sm btn--primary',
            disabled: !text.value.trim(),
            onClick: () => {
              if (!text.value.trim()) return
              const chosen = targets.find((x) => x.id === targetId.value)
              const {list} = addAnnotation(items.value, {
                targetId: targetId.value,
                targetLabel: chosen?.label || '',
                author: opts.author || 'Local',
                text: text.value,
                color: color.value
              })
              persist(list)
              text.value = ''
            }
          }, t('Add comment', 'Aggiungi commento', '添加评论'))
        ])
      ]),
      visible.length
        ? h('div', {style: 'display:grid;gap:8px;max-height:38vh;overflow:auto'}, visible.map((a) =>
          h('div', {
            key: a.id,
            style: `display:grid;gap:6px;padding:8px 10px;border-radius:10px;border:1px solid var(--border);border-inline-start:3px solid ${safeAnnotationColor(a.color) || COLORS[0]};opacity:${a.resolved ? '.72' : '1'}`
          }, [
            h('div', {style: 'display:flex;justify-content:space-between;gap:8px;align-items:center;font-size:12px'}, [
              h('b', targetName(a.targetId, a.targetLabel)),
              h('small', `${a.author} · ${new Date(a.createdAt).toLocaleString()}`)
            ]),
            h('div', {style: 'white-space:pre-wrap;font-size:13px'}, a.text),
            h('div', {class: 'ws-row', style: 'gap:6px'}, [
              a.targetId && onLocate
                ? h('button', {
                  type: 'button',
                  class: 'btn btn--sm',
                  onClick: () => { closeDialog(dlg); onLocate(a.targetId) }
                }, t('Locate', 'Individua', '定位'))
                : null,
              h('button', {
                type: 'button',
                class: 'btn btn--sm',
                onClick: () => persist(toggleResolveAnnotation(items.value, a.id))
              }, a.resolved ? t('Reopen', 'Riapri', '重新打开') : t('Resolve', 'Risolvi', '标记已解决')),
              h('button', {
                type: 'button',
                class: 'btn btn--sm',
                style: 'color:var(--danger)',
                onClick: () => persist(removeAnnotation(items.value, a.id))
              }, t('Delete', 'Elimina', '删除'))
            ])
          ])
        ))
        : h('p', {style: 'margin:4px 0;opacity:.75;font-size:13px'}, t('No comments yet.', 'Nessun commento.', '暂无评论。'))
    ])
  })

  const destroy = () => {
    signal?.removeEventListener('abort', destroy)
    render(null, dlg)
    dlg.remove()
  }
  dlg.onclose = destroy
  signal?.addEventListener('abort', destroy, {once: true})
  document.body.append(dlg)
  render(h(App), dlg)
  showDialog(dlg)
}

export function openViewsDialog(opts: {
  title: string
  t: Translate
  signal?: AbortSignal
  getView: () => {x: number, y: number, s: number}
  applyView: (v: {x: number, y: number, s: number}, targetId?: string) => void
  selectedTargetId?: string
  getViews: () => ToolViewBookmark[]
  setViews: (next: ToolViewBookmark[]) => void
}) {
  const {title, t, signal} = opts
  const dlg = document.createElement('dialog')
  dlg.className = 'ws-dialog'
  dlg.dataset.i18nSkip = ''

  const views = ref<ToolViewBookmark[]>(normalizeSavedViews(opts.getViews()))
  const name = ref('')

  const persist = (next: ToolViewBookmark[]) => {
    views.value = next
    opts.setViews(next)
  }

  const App = defineComponent(() => () =>
    h('div', {style: 'display:grid;gap:12px;min-width:min(440px,92vw)'}, [
      h('header', {style: 'display:flex;align-items:center;justify-content:space-between;gap:8px'}, [
        h('b', title),
        h('button', {
          type: 'button',
          class: 'nk-close',
          'aria-label': t('Close', 'Chiudi', '关闭'),
          onClick: () => closeDialog(dlg)
        }, '×')
      ]),
      h('div', {class: 'ws-row', style: 'gap:8px'}, [
        h('input', {
          type: 'text',
          style: 'flex:1',
          placeholder: t('Bookmark name (e.g. Orders cluster)', 'Nome vista (es. Area ordini)', '视角书签名称（如：订单区域）'),
          'aria-label': t('Bookmark name', 'Nome vista', '视角名称'),
          value: name.value,
          onInput: (e: Event) => { name.value = (e.target as HTMLInputElement).value }
        }),
        h('button', {
          type: 'button',
          class: 'btn btn--sm btn--primary',
          disabled: !name.value.trim(),
          onClick: () => {
            if (!name.value.trim()) return
            const {list} = addViewBookmark(views.value, {
              name: name.value,
              view: opts.getView(),
              targetId: opts.selectedTargetId
            })
            persist(list)
            name.value = ''
          }
        }, t('Save current view', 'Salva vista attuale', '保存当前视角'))
      ]),
      views.value.length
        ? h('div', {style: 'display:grid;gap:6px;max-height:36vh;overflow:auto'}, views.value.map((v) =>
          h('div', {
            key: v.id,
            class: 'ws-row',
            style: 'justify-content:space-between;padding:8px 10px;border:1px solid var(--border);border-radius:10px'
          }, [
            h('div', {style: 'display:grid;gap:2px'}, [
              h('b', v.name),
              h('small', `${Math.round(v.view.s * 100)}% · (${Math.round(v.view.x)}, ${Math.round(v.view.y)})`)
            ]),
            h('div', {class: 'ws-row', style: 'gap:6px'}, [
              h('button', {
                type: 'button',
                class: 'btn btn--sm btn--primary',
                onClick: () => {
                  opts.applyView({...v.view}, v.targetId)
                  closeDialog(dlg)
                }
              }, t('Jump', 'Vai', '跳转')),
              h('button', {
                type: 'button',
                class: 'btn btn--sm',
                style: 'color:var(--danger)',
                onClick: () => persist(removeViewBookmark(views.value, v.id))
              }, t('Delete', 'Elimina', '删除'))
            ])
          ])
        ))
        : h('p', {style: 'margin:4px 0;opacity:.75;font-size:13px'}, t('No saved views yet.', 'Nessuna vista salvata.', '暂无保存的视角。'))
    ])
  )

  const destroy = () => {
    signal?.removeEventListener('abort', destroy)
    render(null, dlg)
    dlg.remove()
  }
  dlg.onclose = destroy
  signal?.addEventListener('abort', destroy, {once: true})
  document.body.append(dlg)
  render(h(App), dlg)
  showDialog(dlg)
}
