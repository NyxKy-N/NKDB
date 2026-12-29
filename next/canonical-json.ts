// Git-friendly deterministic Canonical JSON & Split-File Directory Format for NKDB projects.

export type CanonicalJsonOptions = {
  indent?: number
  stripVolatileCoords?: boolean
  sortById?: boolean
  roundCoords?: boolean
}

export type SplitProjectOptions = CanonicalJsonOptions & {
  includeHistory?: boolean
}

export type ProjectArchive = {
  format: 'deepDB/2'
  name: string
  created?: string
  data: Record<string, unknown>
  database?: string
  history?: unknown[]
}

const COORD_KEYS = new Set([
  'x', 'y', 'dx', 'dy', 'ox', 'oy', 'bendX', 'bendY', 'width', 'height', 'scale', 'zoom', 's'
])

const VOLATILE_UI_KEYS = new Set([
  'view', 'viewport', 'ox', 'oy', 'panX', 'panY', 'scrollX', 'scrollY', 'zoom', 'scale'
])

const ID_SORTED_ARRAY_KEYS = new Set([
  'entities', 'relationships', 'isas', 'tables', 'collections', 'domains', 'notes', 'subdiagrams', 'locked'
])

const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

const TOOL_FILE_MAP: ReadonlyArray<readonly [string, string]> = [
  ['er', 'er/model.json'],
  ['translater', 'translater/tables.json'],
  ['noer', 'noer/collections.json'],
  ['ra', 'ra/query.json']
]

const FILE_TO_TOOL = new Map<string, string>(TOOL_FILE_MAP.map(([k, p]) => [p, k]))

function roundCoord(n: number): number {
  const rounded = Math.round(n * 10) / 10
  return Object.is(rounded, -0) ? 0 : rounded
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const proto = Object.getPrototypeOf(v)
  return proto === Object.prototype || proto === null
}

function canonicalizeValue(
  value: unknown,
  parentKey: string | null,
  opts: Required<CanonicalJsonOptions>,
  depth: number,
  inSavedViews = false
): unknown {
  if (depth > 120) throw new Error('Object nesting too deep for canonical JSON')
  if (value === undefined) return null
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    if (opts.roundCoords && parentKey && COORD_KEYS.has(parentKey)) {
      if (parentKey === 's' && inSavedViews) return Object.is(value, -0) ? 0 : value
      return roundCoord(value)
    }
    return Object.is(value, -0) ? 0 : value
  }
  if (Array.isArray(value)) {
    const childInSavedViews = inSavedViews || parentKey === 'savedViews'
    const mapped = value.map(item => canonicalizeValue(item, null, opts, depth + 1, childInSavedViews))
    if (opts.sortById && parentKey && ID_SORTED_ARRAY_KEYS.has(parentKey)) {
      if (mapped.every(item => isPlainObject(item) && typeof item.id === 'string')) {
        return [...mapped].sort((a, b) =>
          cmpStr((a as { id: string }).id, (b as { id: string }).id)
        )
      }
      if (parentKey === 'locked' && mapped.every(item => typeof item === 'string')) {
        return [...mapped].sort((a, b) => cmpStr(a as string, b as string))
      }
    }
    return mapped
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {}
    const keys = Object.keys(value).sort(cmpStr)
    for (const k of keys) {
      if (FORBIDDEN_KEYS.has(k)) continue
      const v = value[k]
      if (v === undefined) continue
      if (opts.stripVolatileCoords && VOLATILE_UI_KEYS.has(k) && !(inSavedViews && k === 'view')) continue
      out[k] = canonicalizeValue(v, k, opts, depth + 1, inSavedViews || k === 'savedViews')
    }
    return out
  }
  // Fallback for objects with toJSON (e.g. Date)
  if (typeof value === 'object' && value !== null && typeof (value as { toJSON?: () => unknown }).toJSON === 'function') {
    return canonicalizeValue((value as { toJSON: () => unknown }).toJSON(), parentKey, opts, depth + 1, inSavedViews)
  }
  return value
}

export function canonicalJson(value: unknown, opts: CanonicalJsonOptions = {}): string {
  const resolved: Required<CanonicalJsonOptions> = {
    indent: opts.indent ?? 2,
    stripVolatileCoords: opts.stripVolatileCoords ?? false,
    sortById: opts.sortById ?? true,
    roundCoords: opts.roundCoords ?? true
  }
  const normalized = canonicalizeValue(value, null, resolved, 0)
  return JSON.stringify(normalized, null, resolved.indent) + '\n'
}

function assertSafeTree(value: unknown, depth = 0): void {
  if (depth > 100) throw new Error('Project nesting is too deep')
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const item of value) assertSafeTree(item, depth + 1)
    return
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) throw new Error('Invalid project field: ' + key)
    assertSafeTree((value as Record<string, unknown>)[key], depth + 1)
  }
}

function buildReadme(project: ProjectArchive, filePaths: string[]): string {
  const data = project.data || {}
  const erModel = (data.er as { model?: { entities?: unknown[]; relationships?: unknown[]; isas?: unknown[] } } | undefined)?.model
  const trTables = (data.translater as { tables?: { name?: string; attrs?: unknown[] }[] } | undefined)?.tables
  const noerModel = (data.noer as { model?: { collections?: unknown[] }; collections?: unknown[] } | undefined)
  const collections = noerModel?.model?.collections ?? noerModel?.collections
  const hasRa = !!data.ra

  const lines: string[] = [
    `# ${project.name}`,
    '',
    'Exported in NKDB Git-friendly split-file format (`deepDB/2`).',
    '',
    '## Model Summary',
    ''
  ]
  if (erModel) {
    lines.push(
      `- **designER**: ${erModel.entities?.length ?? 0} entities, ${erModel.relationships?.length ?? 0} relationships, ${erModel.isas?.length ?? 0} ISA hierarchies`
    )
  }
  if (Array.isArray(trTables)) {
    const colCount = trTables.reduce((sum, tbl) => sum + (tbl.attrs?.length ?? 0), 0)
    lines.push(`- **translatER**: ${trTables.length} tables, ${colCount} columns`)
  }
  if (Array.isArray(collections)) {
    lines.push(`- **noER**: ${collections.length} collections`)
  }
  if (hasRa) {
    lines.push('- **designQT**: relational algebra / query design present')
  }
  if (project.database) {
    lines.push('- **SQLite Lab**: embedded database snapshot present')
  }

  lines.push('', '## Files', '')
  for (const p of [...filePaths].sort(cmpStr)) {
    lines.push(`- \`${p}\``)
  }
  lines.push('')
  return lines.join('\n')
}

export function splitProjectToFiles(
  project: ProjectArchive,
  opts: SplitProjectOptions = {}
): Record<string, string> {
  if (
    !project ||
    typeof project !== 'object' ||
    project.format !== 'deepDB/2' ||
    typeof project.name !== 'string' ||
    !project.name.trim() ||
    !project.data ||
    typeof project.data !== 'object' ||
    Array.isArray(project.data)
  ) {
    throw new Error('Invalid deepDB/2 project archive')
  }
  assertSafeTree(project)

  const jsonOpts: CanonicalJsonOptions = {
    indent: opts.indent ?? 2,
    stripVolatileCoords: opts.stripVolatileCoords ?? false,
    sortById: opts.sortById ?? true,
    roundCoords: opts.roundCoords ?? true
  }

  const rawFiles: Record<string, string> = {}
  const data = project.data
  const presentTools: string[] = []

  for (const [toolKey, filePath] of TOOL_FILE_MAP) {
    if (Object.hasOwn(data, toolKey) && data[toolKey] !== undefined) {
      rawFiles[filePath] = canonicalJson(data[toolKey], jsonOpts)
      presentTools.push(toolKey)
    }
  }

  // Preserve any additional tool keys (e.g. sql, nf, notes, layout, report, documents, study)
  // in extras/<kind>.json so assembly is 100% lossless.
  const coreKeys = new Set(TOOL_FILE_MAP.map(([k]) => k))
  const extraKeys = Object.keys(data)
    .filter(k => !coreKeys.has(k) && !FORBIDDEN_KEYS.has(k) && data[k] !== undefined)
    .sort(cmpStr)
  for (const k of extraKeys) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(k)) {
      throw new Error('Invalid project data section key: ' + k)
    }
    rawFiles[`extras/${k}.json`] = canonicalJson(data[k], jsonOpts)
    presentTools.push(k)
  }

  const meta: Record<string, unknown> = {
    format: 'deepDB/2',
    name: project.name,
    splitFormat: 'nkdb/split-1',
    tools: presentTools
  }
  if (typeof project.created === 'string' && project.created) {
    meta.created = project.created
  }
  if (typeof project.database === 'string' && project.database) {
    meta.database = project.database
  }
  if (opts.includeHistory !== false && Array.isArray(project.history) && project.history.length > 0) {
    meta.history = project.history
  }

  rawFiles['project.json'] = canonicalJson(meta, { ...jsonOpts, sortById: false })
  rawFiles['README.md'] = buildReadme(project, [...Object.keys(rawFiles), 'README.md'])

  // Return keys in deterministic lexicographical order.
  const ordered: Record<string, string> = {}
  for (const k of Object.keys(rawFiles).sort(cmpStr)) {
    ordered[k] = rawFiles[k]
  }
  return ordered
}

function normalizeRelPath(raw: string): string {
  const cleaned = raw.replaceAll('\\', '/').replace(/^\.\//, '')
  if (!cleaned || cleaned.startsWith('/') || cleaned.includes('\0')) {
    throw new Error('Invalid file path in split project: ' + raw)
  }
  const parts = cleaned.split('/')
  if (parts.some(p => !p || p === '.' || p === '..')) {
    throw new Error('Unsafe path segment in split project: ' + raw)
  }
  return cleaned
}

function parseJsonValue(text: string, label: string): unknown {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('Invalid JSON in ' + label)
  }
  assertSafeTree(parsed)
  return parsed
}

function parseJsonObject(text: string, label: string): Record<string, unknown> {
  const parsed = parseJsonValue(text, label)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Expected JSON object in ' + label)
  }
  return parsed as Record<string, unknown>
}

export function assembleProjectFromFiles(files: Record<string, string>): ProjectArchive {
  if (!files || typeof files !== 'object' || Array.isArray(files)) {
    throw new Error('Invalid split project file map')
  }

  const normalized = new Map<string, string>()
  for (const [rawPath, content] of Object.entries(files)) {
    if (typeof content !== 'string') {
      throw new Error('Invalid file content for ' + rawPath)
    }
    const rel = normalizeRelPath(rawPath)
    if (normalized.has(rel)) throw new Error('Duplicate file path: ' + rel)
    normalized.set(rel, content)
  }

  const projectText = normalized.get('project.json')
  if (!projectText) throw new Error('Missing project.json in split project')
  const meta = parseJsonObject(projectText, 'project.json')

  if (meta.format !== 'deepDB/2') {
    throw new Error('Unsupported project format: ' + String(meta.format))
  }
  if (typeof meta.name !== 'string' || !meta.name.trim()) {
    throw new Error('Invalid project name in project.json')
  }

  const data: Record<string, unknown> = {}

  const coreToolKeys = new Set(TOOL_FILE_MAP.map(([k]) => k))
  for (const [filePath, content] of normalized) {
    if (filePath === 'project.json' || filePath === 'README.md') continue
    const coreTool = FILE_TO_TOOL.get(filePath)
    if (coreTool) {
      data[coreTool] = parseJsonObject(content, filePath)
      continue
    }
    const extraMatch = /^extras\/([a-zA-Z0-9_-]{1,64})\.json$/.exec(filePath)
    if (extraMatch) {
      const kind = extraMatch[1]
      if (FORBIDDEN_KEYS.has(kind) || coreToolKeys.has(kind)) {
        throw new Error('Forbidden section key: ' + kind)
      }
      data[kind] = parseJsonValue(content, filePath)
      continue
    }
    if(filePath.endsWith('.json'))throw new Error('Unsupported project file: '+filePath)
  }

  // A partial folder copy must not look like a valid project with empty tools.
  // Older manifests without a section list remain readable.
  if(meta.tools!==undefined&&(!Array.isArray(meta.tools)||new Set(meta.tools).size!==meta.tools.length||
    meta.tools.length!==Object.keys(data).length||meta.tools.some(k=>typeof k!=='string'||!Object.hasOwn(data,k))))
    throw new Error('Incomplete split project')
  if(meta.history!==undefined&&!Array.isArray(meta.history))throw new Error('Invalid project history')
  if(meta.database!==undefined&&typeof meta.database!=='string')throw new Error('Invalid project database')

  const archive: ProjectArchive = {
    format: 'deepDB/2',
    name: meta.name,
    data
  }
  if (typeof meta.created === 'string' && meta.created) {
    archive.created = meta.created
  }
  if (typeof meta.database === 'string') {
    archive.database = meta.database
  }
  if (Array.isArray(meta.history)) {
    archive.history = meta.history
  }
  return archive
}
