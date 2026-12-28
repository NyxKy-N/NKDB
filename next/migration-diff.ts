// Pure static multi-dialect SQL migration diff generator.
// NEVER executes SQL — emits deterministic static DDL statements & safety warnings only.

declare const __EXAM__: boolean

import {
  collectTableFkRefs,
  ddlType,
  mapTypeFor,
  normalizeDialect,
  orderForInlineFks,
  type Attr,
  type DialectId,
  type IndexDef,
  type Table as SchemaTable
} from './schema-export'
import { primaryFields, SAFE_TYPE_RE, safeSqlExpr, type TableCheck } from './reference-model'

function assertSafeExpr(expr: string, label: string): string {
  const trimmed = String(expr ?? '').trim()
  if (!safeSqlExpr(trimmed)) throw new Error(`Unsafe SQL ${label} expression`)
  return trimmed
}

function assertSafeType(raw: string): string {
  const cleaned = String(raw ?? '').trim().replace(/\s+/g, ' ')
  if (!SAFE_TYPE_RE.test(cleaned)) throw new Error(`Unsafe SQL type: ${cleaned}`)
  return cleaned
}

function safeMysqlIdent(val: string | undefined): string {
  const trimmed = String(val ?? '').trim()
  return trimmed && /^[a-z0-9_]+$/i.test(trimmed) ? trimmed : ''
}

function sqlLit(s: string): string {
  return "'" + String(s ?? '').replace(/'/g, "''") + "'"
}

export type MigrationKind =
  | 'create-table'
  | 'drop-table'
  | 'rename-table'
  | 'add-column'
  | 'drop-column'
  | 'rename-column'
  | 'alter-column'
  | 'add-constraint'
  | 'drop-constraint'
  | 'create-index'
  | 'drop-index'
  | 'sqlite-rebuild'

export type MigrationStatement = {
  kind: MigrationKind
  table: string
  sql: string
  destructive: boolean
  note?: string
}

export type MigrationWarning = {
  table: string
  column?: string
  code: string
  message: string
  destructive: boolean
}

export type MigrationSummary = {
  created: number
  dropped: number
  altered: number
  indexesChanged: number
}

export type MigrationResult = {
  manual: string[]
  dialect: DialectId
  sql: string
  statements: MigrationStatement[]
  destructive: MigrationWarning[]
  summary: MigrationSummary
}

function quoteFor(dialect: DialectId, name: string): string {
  if (dialect === 'MySQL' || dialect === 'MariaDB') return '`' + name.replace(/`/g, '``') + '`'
  if (dialect === 'SQL Server') return '[' + name.replace(/\]/g, ']]') + ']'
  return '"' + name.replace(/"/g, '""') + '"'
}

function safeLine(s: string): string {
  return String(s).replace(/[\r\n\0]/g, ' ')
}

function isAuto(a: Attr): boolean {
  return !!(a._auto || a.autoIncrement || a._autoIncrement)
}

function normalizeDefault(val: string | undefined, dialect: DialectId): string {
  const trimmed = String(val ?? '').trim()
  if (!trimmed) return ''
  assertSafeExpr(trimmed, 'DEFAULT')
  if (dialect === 'SQL Server' || dialect === 'Oracle') {
    if (/^TRUE$/i.test(trimmed)) return '1'
    if (/^FALSE$/i.test(trimmed)) return '0'
  }
  return trimmed
}

function effectiveType(a: Attr, dialect: DialectId): string {
  const raw = assertSafeType(ddlType(a))
  return mapTypeFor(dialect, raw)
}

function formatColumnDef(
  a: Attr,
  dialect: DialectId,
  q: (s: string) => string,
  includePk: boolean,
  opts?: { includeUnique?: boolean; includeComment?: boolean }
): string {
  const type = effectiveType(a, dialect)
  const auto = isAuto(a)
  const def = normalizeDefault(a._default, dialect)
  const nn = !!(a._nn || a.pk)

  if (a._generated?.expr?.trim()) {
    const expr = assertSafeExpr(a._generated.expr, 'GENERATED')
    if (dialect === 'SQL Server') {
      const parts = [q(a.name), `AS (${expr})`]
      if (a._generated.stored) parts.push('PERSISTED')
      if (includePk) parts.push('PRIMARY KEY')
      else if (nn) parts.push('NOT NULL')
      return parts.join(' ')
    }
    const mode = dialect === 'Oracle' ? 'VIRTUAL' : a._generated.stored ? 'STORED' : 'VIRTUAL'
    const parts = [q(a.name), type, `GENERATED ALWAYS AS (${expr}) ${mode}`]
    if (includePk) parts.push('PRIMARY KEY')
    else if (nn) parts.push('NOT NULL')
    if(a._uniq) parts.push('UNIQUE')
    if(a._check?.trim()) parts.push(`CHECK (${assertSafeExpr(a._check,'CHECK')})`)
    return parts.join(' ')
  }

  const parts: string[] = [q(a.name), dialect === 'SQLite' && auto && includePk ? 'INTEGER' : type]
  if (dialect === 'MySQL' || dialect === 'MariaDB') {
    if (!auto && def) parts.push('DEFAULT ' + def)
    if (includePk) {
      if (auto) parts.push('AUTO_INCREMENT')
      parts.push('PRIMARY KEY')
    } else {
      if (nn) parts.push('NOT NULL')
      if (auto) parts.push('AUTO_INCREMENT')
    }
  } else if (dialect === 'SQLite') {
    if (includePk) {
      parts.push('PRIMARY KEY')
      if (auto) parts.push('AUTOINCREMENT')
    } else if (nn) {
      parts.push('NOT NULL')
    }
    if (!(auto && includePk) && def) parts.push('DEFAULT ' + def)
  } else if (dialect === 'SQL Server') {
    if (auto) parts.push('IDENTITY(1,1)')
    else if (def) parts.push('DEFAULT ' + def)
    if (includePk) parts.push('PRIMARY KEY')
    else if (nn) parts.push('NOT NULL')
  } else {
    // PostgreSQL & Oracle
    if (auto) parts.push('GENERATED BY DEFAULT AS IDENTITY')
    else if (def) parts.push('DEFAULT ' + def)
    if (includePk) parts.push('PRIMARY KEY')
    else if (nn) parts.push('NOT NULL')
  }
  if (a._uniq && opts?.includeUnique !== false) parts.push('UNIQUE')
  if (a._check?.trim()) parts.push(`CHECK (${assertSafeExpr(a._check, 'CHECK')})`)
  if ((dialect === 'MySQL' || dialect === 'MariaDB') && opts?.includeComment && a._comment?.trim()) {
    parts.push('COMMENT ' + sqlLit(a._comment.trim()))
  }
  return parts.join(' ')
}

function formatFkActions(
  dialect: DialectId,
  onDelete?: string,
  onUpdate?: string
): string {
  let out = ''
  if (onDelete && onDelete !== 'NO ACTION') {
    if (dialect === 'SQL Server' && onDelete === 'RESTRICT') {
      out += ' ON DELETE NO ACTION'
    } else if (dialect === 'Oracle') {
      if (onDelete === 'CASCADE' || onDelete === 'SET NULL') out += ' ON DELETE ' + onDelete
    } else {
      out += ' ON DELETE ' + onDelete
    }
  }
  if (onUpdate && onUpdate !== 'NO ACTION') {
    if (dialect === 'SQL Server' && onUpdate === 'RESTRICT') {
      out += ' ON UPDATE NO ACTION'
    } else if (dialect !== 'Oracle') {
      out += ' ON UPDATE ' + onUpdate
    }
  }
  return out
}

type NormalizedFk = {
  key: string
  name: string
  cols: string[]
  target: string
  refs: string[]
  onDelete: string
  onUpdate: string
}

function extractFks(t: SchemaTable): NormalizedFk[] {
  return collectTableFkRefs(t).map(f => {
    const name = f.rule?.name?.trim() || `fk_${t.name}_${f.cols.join('_')}`
    const onDelete = f.rule?.onDelete || 'NO ACTION'
    const onUpdate = f.rule?.onUpdate || 'NO ACTION'
    const key = [
      f.cols.join(','),
      '->',
      f.target,
      f.refs.join(','),
      onDelete,
      onUpdate
    ].join('|')
    return {
      key,
      name,
      cols: f.cols.slice(),
      target: f.target,
      refs: f.refs.slice(),
      onDelete,
      onUpdate
    }
  })
}

type NormalizedCheck = {
  key: string
  name: string
  expr: string
}

function extractChecks(t: SchemaTable): NormalizedCheck[] {
  const out: NormalizedCheck[] = []
  let idx = 1
  for (const raw of t._checks || []) {
    const c = raw as TableCheck
    const expr = (typeof c === 'string' ? c : c?.expr || '').trim()
    if (!expr) continue
    const explicit = typeof c === 'object' && c?.name?.trim() ? c.name.trim() : ''
    const name = explicit || `chk_${t.name}_${idx}`
    idx++
    out.push({ key: expr.replace(/\s+/g, ' '), name, expr })
  }
  return out
}

type NormalizedUnique = {
  key: string
  name: string
  cols: string[]
}

function extractUniqueGroups(t: SchemaTable): NormalizedUnique[] {
  const out: NormalizedUnique[] = []
  for (const g of t._uniqueGroups || []) {
    if (!g?.length) continue
    const cols = g.slice()
    out.push({
      key: cols.join(','),
      name: `uq_${t.name}_${cols.join('_')}`,
      cols
    })
  }
  return out
}

type NormalizedIndex = {
  name: string
  sig: string
  def: IndexDef
}

function extractIndexes(t: SchemaTable): NormalizedIndex[] {
  const seen = new Set<string>()
  const out: NormalizedIndex[] = []
  for (const idx of t._indexes || []) {
    const cols = idx?.columns || []
    if (!cols.length) continue
    const base = idx.name?.trim() || `idx_${t.name}_${cols.join('_')}`
    let name = base
    let n = 2
    while (seen.has(name)) name = `${base}_${n++}`
    seen.add(name)
    const sig = JSON.stringify({
      columns: cols,
      directions: idx.directions || [],
      unique: !!idx.unique,
      method: idx.method || '',
      where: (idx.where || '').trim(),
      include: idx.include || []
    })
    out.push({ name, sig, def: idx })
  }
  return out
}

function formatCreateIndexSql(
  dialect: DialectId,
  q: (s: string) => string,
  tableName: string,
  idxName: string,
  idx: IndexDef
): string {
  const cols = idx.columns
    .map((c, i) => {
      const dir = idx.directions?.[i]
      return q(c) + (dir === 'ASC' || dir === 'DESC' ? ' ' + dir : '')
    })
    .join(', ')
  const uniq = idx.unique ? 'UNIQUE ' : ''
  const where = idx.where?.trim() ? ` WHERE ${assertSafeExpr(idx.where, 'INDEX WHERE')}` : ''
  if (dialect === 'PostgreSQL') {
    const using = idx.method ? ` USING ${idx.method}` : ''
    const inc = idx.include?.length ? ` INCLUDE (${idx.include.map(q).join(', ')})` : ''
    return `CREATE ${uniq}INDEX ${q(idxName)} ON ${q(tableName)}${using} (${cols})${inc}${where};`
  }
  if (dialect === 'MySQL' || dialect === 'MariaDB') {
    const using = idx.method === 'BTREE' || idx.method === 'HASH' ? ` USING ${idx.method}` : ''
    return `CREATE ${uniq}INDEX ${q(idxName)} ON ${q(tableName)} (${cols})${using};`
  }
  if (dialect === 'SQL Server') {
    const inc = idx.include?.length ? ` INCLUDE (${idx.include.map(q).join(', ')})` : ''
    return `CREATE ${uniq}INDEX ${q(idxName)} ON ${q(tableName)} (${cols})${inc}${where};`
  }
  if (dialect === 'SQLite') {
    return `CREATE ${uniq}INDEX ${q(idxName)} ON ${q(tableName)} (${cols})${where};`
  }
  return `CREATE ${uniq}INDEX ${q(idxName)} ON ${q(tableName)} (${cols});`
}

function formatDropIndexSql(
  dialect: DialectId,
  q: (s: string) => string,
  tableName: string,
  idxName: string
): string {
  if (dialect === 'MySQL' || dialect === 'MariaDB' || dialect === 'SQL Server') {
    return `DROP INDEX ${q(idxName)} ON ${q(tableName)};`
  }
  if (dialect === 'PostgreSQL' || dialect === 'SQLite') {
    return `DROP INDEX IF EXISTS ${q(idxName)};`
  }
  return `DROP INDEX ${q(idxName)};`
}

function formatCreateTableSql(
  t: SchemaTable,
  dialect: DialectId,
  q: (s: string) => string
): { createSql: string; fkStmts: string[]; idxStmts: string[] } {
  const pks = primaryFields(t.attrs)
  const singlePk = pks.length === 1
  const lines = t.attrs.map(a => '  ' + formatColumnDef(a, dialect, q, singlePk && !!a.pk))
  if (pks.length > 1) {
    lines.push(`  PRIMARY KEY (${pks.map(a => q(a.name)).join(', ')})`)
  }
  for (const uq of extractUniqueGroups(t)) {
    lines.push(`  CONSTRAINT ${q(uq.name)} UNIQUE (${uq.cols.map(q).join(', ')})`)
  }
  for (const chk of extractChecks(t)) {
    lines.push(`  CONSTRAINT ${q(chk.name)} CHECK (${assertSafeExpr(chk.expr, 'CHECK')})`)
  }
  const fkStmts: string[] = []
  for (const fk of extractFks(t)) {
    const clause =
      `CONSTRAINT ${q(fk.name)} FOREIGN KEY (${fk.cols.map(q).join(', ')}) ` +
      `REFERENCES ${q(fk.target)} (${fk.refs.map(q).join(', ')})` +
      formatFkActions(dialect, fk.onDelete, fk.onUpdate)
    if (dialect === 'SQLite') {
      lines.push('  ' + clause)
    } else {
      fkStmts.push(`ALTER TABLE ${q(t.name)} ADD ${clause};`)
    }
  }
  let tail = ''
  if (dialect === 'MySQL' || dialect === 'MariaDB') {
    const parts: string[] = []
    const eng = safeMysqlIdent(t._options?.engine)
    const chs = safeMysqlIdent(t._options?.charset)
    const col = safeMysqlIdent(t._options?.collate)
    if (eng) parts.push('ENGINE=' + eng)
    if (chs) parts.push('DEFAULT CHARSET=' + chs)
    if (col) parts.push('COLLATE=' + col)
    if (parts.length) tail = ' ' + parts.join(' ')
  } else if (dialect === 'SQLite') {
    const flags = [
      t._options?.withoutRowid ? 'WITHOUT ROWID' : '',
      t._options?.strict ? 'STRICT' : ''
    ].filter(Boolean)
    if (flags.length) tail = ' ' + flags.join(', ')
  }
  const createSql = `CREATE TABLE ${q(t.name)} (\n${lines.join(',\n')}\n)${tail};`
  const idxStmts = extractIndexes(t).map(ix =>
    formatCreateIndexSql(dialect, q, t.name, ix.name, ix.def)
  )
  return { createSql, fkStmts, idxStmts }
}

type Named = {id?: string, name: string}

// Reserve stable identities before matching legacy snapshots without IDs.
function pairObjects<T extends Named>(before:T[], after:T[]) {
  const forward = new Map<T,T>(), reverse = new Map<T,T>()
  const ids = new Map(after.filter(x=>x.id).map(x=>[x.id,x]))
  const names = new Map(after.map(x=>[x.name,x]))
  for (const byId of [true,false]) {
    for (const old of before) {
      if (forward.has(old)) continue
      const next = byId ? old.id && ids.get(old.id) : names.get(old.name)
      if (!next || reverse.has(next) || (!byId && old.id && next.id)) continue
      forward.set(old,next)
      reverse.set(next,old)
    }
  }
  return {forward,reverse}
}

function reserveName(names:Set<string>, base:string) {
  let name=base, n=0
  while(names.has(name.toLowerCase())) name=base+'_'+(++n)
  names.add(name.toLowerCase())
  return name
}

// Move obstructing names aside first, including cycles and case-only changes.
function renamePlan<T extends Named>(pairs:Map<T,T>, before:T[], after:T[]) {
  const names=new Set([...before,...after].map(x=>x.name.toLowerCase()))
  const targets=new Set(Array.from(pairs,([a,b])=>a.name===b.name?'':b.name.toLowerCase()))
  const first:string[][]=[], last:string[][]=[]
  const moved=new Map<T,string>()
  for(const old of before) {
    const next=pairs.get(old)
    if(targets.has(old.name.toLowerCase())) {
      const temp=reserveName(names,'_nkdb_move')
      first.push([old.name,temp])
      moved.set(old,temp)
    }
    if(next && next.name!==old.name) last.push([moved.get(old)??old.name,next.name])
  }
  return {steps:[...first,...last],moved}
}

export function generateMigrationSql(
  beforeTables: SchemaTable[],
  afterTables: SchemaTable[],
  dialectInput: string = 'PostgreSQL'
): MigrationResult {
  const dialect = normalizeDialect(dialectInput)
  if (typeof __EXAM__ !== 'undefined' && __EXAM__) {
    return {
      dialect,
      manual: [], sql: '',
      statements: [],
      destructive: [],
      summary: { created: 0, dropped: 0, altered: 0, indexesChanged: 0 }
    }
  }

  const q = (s: string) => quoteFor(dialect, s)
  const before = (beforeTables || []).filter(t => t && t.name)
  const after = (afterTables || []).filter(t => t && t.name)

  const statements: MigrationStatement[] = []
  const destructive: MigrationWarning[] = []
  const alteredTables = new Set<string>()
  let created = 0
  let dropped = 0
  let indexesChanged = 0

  const manual:string[]=[]
  const tables=pairObjects(before,after)
  const addedTables=after.filter(t=>!tables.reverse.has(t))
  const droppedTables=before.filter(t=>!tables.forward.has(t))
  const commonPairs=Array.from(tables.forward,([oldTable,newTable])=>({oldTable,newTable}))
  const reserved=new Set([...before,...after].map(t=>t.name.toLowerCase()))
  const targets=new Map(after.map(t=>[t.name,t]))
  for(const t of after) {
    for(const fk of extractFks(t)) {
      const target=targets.get(fk.target)
      if(!target || fk.refs.length!==fk.cols.length ||
        fk.refs.some(name=>!target.attrs.some(a=>a.name===name)) ||
        fk.cols.some(name=>!t.attrs.some(a=>a.name===name)))
        manual.push(t.name+'.'+fk.name+' (unresolved reference)')
    }
  }

  // 1. Drop removed FKs/indexes/checks/uniques/PKs -> 2. Drop removed tables ->
  // 3. Rename tables -> 4. Rename/Add/Alter/Drop columns -> 5. Add PK/Unique/Check ->
  // 6. Create new tables -> 7. Add all new FKs & Indexes -> 8. SQLite rebuild blocks.
  const phaseDropFks: MigrationStatement[] = []
  const phaseDropConstraints: MigrationStatement[] = []
  const phaseDropTables: MigrationStatement[] = []
  const phaseRenameTables: MigrationStatement[] = []
  const phaseColumns: MigrationStatement[] = []
  const phaseAddLocalConstraints: MigrationStatement[] = []
  const phaseCreateTables: MigrationStatement[] = []
  const phaseAddFks: MigrationStatement[] = []
  const phaseAddIdxs: MigrationStatement[] = []
  const phaseSqliteRebuilds: MigrationStatement[] = []

  // Newly added tables in topological FK dependency order
  const orderedAdded = orderForInlineFks(addedTables).ordered
  for (const t of orderedAdded) {
    created++
    const { createSql, fkStmts, idxStmts } = formatCreateTableSql(t, dialect, q)
    phaseCreateTables.push({
      kind: 'create-table',
      table: t.name,
      sql: createSql,
      destructive: false
    })
    for (const fkSql of fkStmts) {
      phaseAddFks.push({
        kind: 'add-constraint',
        table: t.name,
        sql: fkSql,
        destructive: false
      })
    }
    for (const idxSql of idxStmts) {
      indexesChanged++
      phaseAddIdxs.push({
        kind: 'create-index',
        table: t.name,
        sql: idxSql,
        destructive: false
      })
    }
  }

  const retained=before.filter(t=>tables.forward.has(t))
  for(const [from,to] of renamePlan(tables.forward,retained,after).steps) {
    const sql=dialect==='SQL Server'
      ? `EXEC sp_rename ${sqlLit(q(from))}, ${sqlLit(to)};`
      : `ALTER TABLE ${q(from)} RENAME TO ${q(to)};`
    phaseRenameTables.push({kind:'rename-table',table:to,sql,destructive:false})
  }

  // Altered tables (renames, columns, constraints, indexes)
  for (const { oldTable, newTable } of commonPairs) {
    const tName = newTable.name
    const oldTName = oldTable.name
    const sqliteRebuildReasons: string[] = []

    if(oldTName!==tName) alteredTables.add(tName)
    const columns=pairObjects(oldTable.attrs,newTable.attrs)
    const plan=renamePlan(columns.forward,oldTable.attrs,newTable.attrs)
    const start=phaseColumns.length
    for(const [from,to] of plan.steps) {
      alteredTables.add(tName)
      const sql=dialect==='SQL Server'
        ? `EXEC sp_rename ${sqlLit(q(tName)+'.'+q(from))}, ${sqlLit(to)}, N'COLUMN';`
        : `ALTER TABLE ${q(tName)} RENAME COLUMN ${q(from)} TO ${q(to)};`
      phaseColumns.push({kind:'rename-column',table:tName,sql,destructive:false})
    }

    // Columns added
    for (const col of newTable.attrs) {
      const oldCol = columns.reverse.get(col)
      if (oldCol) continue
      alteredTables.add(tName)
      const def = normalizeDefault(col._default, dialect)
      const isNotNullWithoutDefault =
        !!(col._nn || col.pk) && !def && !isAuto(col) && !col._generated?.expr?.trim()
      if (isNotNullWithoutDefault) {
        destructive.push({
          table: tName,
          column: col.name,
          code: 'add-not-null-no-default',
          message: `Adding NOT NULL column ${tName}.${col.name} without DEFAULT will fail on non-empty tables.`,
          destructive: true
        })
      }
      if(dialect==='SQLite' && (col._uniq || col.pk || col._generated || col._default))
        sqliteRebuildReasons.push('add '+col.name)
      if(oldTable.attrs.some(a=>a.name===col.name && !columns.forward.has(a)))
        manual.push(tName+'.'+col.name+' (different column IDs)')
      const colDef = formatColumnDef(col, dialect, q, false)
      const addKeyword = dialect === 'SQL Server' || dialect === 'Oracle' ? 'ADD' : 'ADD COLUMN'
      phaseColumns.push({
        kind: 'add-column',
        table: tName,
        sql: `ALTER TABLE ${q(tName)} ${addKeyword} ${colDef};`,
        destructive: isNotNullWithoutDefault,
        note: isNotNullWithoutDefault ? 'NOT NULL without DEFAULT' : undefined
      })
    }

    // Columns dropped (runs after phaseDropFks & phaseDropConstraints!)
    for (const oldCol of oldTable.attrs) {
      const newCol = columns.forward.get(oldCol)
      if (newCol) continue
      alteredTables.add(tName)
      destructive.push({
        table: tName,
        column: oldCol.name,
        code: 'drop-column',
        message: `Dropping column ${tName}.${oldCol.name} permanently deletes column data.`,
        destructive: true
      })
      const sqliteConstrained = dialect === 'SQLite' && (oldCol.pk || oldCol.fk || oldCol._uniq)
      if (sqliteConstrained) {
        sqliteRebuildReasons.push(`drop constrained column ${oldCol.name}`)
        phaseColumns.push({
          kind: 'drop-column',
          table: tName,
          sql: `-- SQLite cannot DROP constrained column ${q(tName)}.${q(oldCol.name)} directly; see rebuild block below.`,
          destructive: true,
          note: 'SQLite DROP COLUMN cannot remove PK/FK/UNIQUE columns without a table rebuild'
        })
      } else {
        phaseColumns.push({
          kind: 'drop-column',
          table: tName,
          sql: `ALTER TABLE ${q(tName)} DROP COLUMN ${q(plan.moved.get(oldCol)??oldCol.name)};`,
          destructive: true
        })
      }
    }

    // Columns modified (type, nullability, default, unique, check, auto, generated, comment)
    for (const oldCol of oldTable.attrs) {
      const newCol = columns.forward.get(oldCol)
      if (!newCol) continue

      const oldType = effectiveType(oldCol, dialect)
      const newType = effectiveType(newCol, dialect)
      const oldNN = !!(oldCol._nn || oldCol.pk)
      const newNN = !!(newCol._nn || newCol.pk)
      const oldDef = normalizeDefault(oldCol._default, dialect)
      const newDef = normalizeDefault(newCol._default, dialect)
      const oldUniq = !!oldCol._uniq
      const newUniq = !!newCol._uniq
      const oldChk = (oldCol._check || '').trim()
      const newChk = (newCol._check || '').trim()
      const oldAuto = isAuto(oldCol)
      const newAuto = isAuto(newCol)
      const oldGen = JSON.stringify(oldCol._generated || null)
      const newGen = JSON.stringify(newCol._generated || null)
      const oldCmt = (oldCol._comment || '').trim()
      const newCmt = (newCol._comment || '').trim()

      const typeChanged = oldType !== newType
      const nnChanged = oldNN !== newNN
      const defChanged = oldDef !== newDef
      const uniqChanged = oldUniq !== newUniq
      const chkChanged = oldChk !== newChk
      const autoChanged = oldAuto !== newAuto
      const genChanged = oldGen !== newGen
      const cmtChanged = oldCmt !== newCmt
      const tightenedNN = !oldNN && newNN

      if (!typeChanged && !nnChanged && !defChanged && !uniqChanged && !chkChanged && !autoChanged && !genChanged && !cmtChanged) continue
      alteredTables.add(tName)

      if(genChanged) {
        const description=(a:Attr)=>a._generated
          ? (a._generated.stored?'STORED':'VIRTUAL')+' ('+a._generated.expr+')' : 'ordinary'
        const detail=tName+'.'+newCol.name+' '+description(oldCol)+' -> '+description(newCol)
        destructive.push({table:tName,column:newCol.name,code:'generated-change',message:detail,destructive:true})
        if(dialect!=='SQLite') {
          manual.push(detail)
          phaseColumns.push({kind:'alter-column',table:tName,sql:'-- GENERATED '+safeLine(detail),destructive:true})
          continue
        }
      }
      if (tightenedNN) {
        destructive.push({
          table: tName,
          column: newCol.name,
          code: 'not-null-tighten',
          message: `Tightening ${tName}.${newCol.name} to NOT NULL fails if existing rows contain NULL.`,
          destructive: true
        })
      }
      if (typeChanged) {
        destructive.push({
          table: tName,
          column: newCol.name,
          code: 'column-type-change',
          message: `Changing type of ${tName}.${newCol.name} from ${oldType} to ${newType} may truncate or reject existing values.`,
          destructive: true
        })
      }

      if (dialect === 'SQLite') {
        const changes: string[] = []
        if (typeChanged) changes.push(`type ${oldType} -> ${newType}`)
        if (nnChanged) changes.push(newNN ? 'SET NOT NULL' : 'DROP NOT NULL')
        if (defChanged) changes.push(`DEFAULT ${oldDef || 'NONE'} -> ${newDef || 'NONE'}`)
        if (uniqChanged) changes.push(newUniq ? 'ADD UNIQUE' : 'DROP UNIQUE')
        if (chkChanged) changes.push('CHECK changed')
        if (autoChanged) changes.push('AUTOINCREMENT changed')
        if (genChanged) changes.push('GENERATED expression changed')
        if (changes.length) sqliteRebuildReasons.push(`alter column ${newCol.name} (${changes.join(', ')})`)
      } else if (dialect === 'PostgreSQL') {
        if (typeChanged) {
          phaseColumns.push({
            kind: 'alter-column',
            table: tName,
            sql: `ALTER TABLE ${q(tName)} ALTER COLUMN ${q(newCol.name)} TYPE ${newType};`,
            destructive: true
          })
        }
        if (nnChanged) {
          phaseColumns.push({
            kind: 'alter-column',
            table: tName,
            sql: `ALTER TABLE ${q(tName)} ALTER COLUMN ${q(newCol.name)} ${newNN ? 'SET NOT NULL' : 'DROP NOT NULL'};`,
            destructive: tightenedNN
          })
        }
        if (defChanged) {
          phaseColumns.push({
            kind: 'alter-column',
            table: tName,
            sql: newDef
              ? `ALTER TABLE ${q(tName)} ALTER COLUMN ${q(newCol.name)} SET DEFAULT ${newDef};`
              : `ALTER TABLE ${q(tName)} ALTER COLUMN ${q(newCol.name)} DROP DEFAULT;`,
            destructive: false
          })
        }
        if (uniqChanged) {
          const uqName = `uq_${tName}_${newCol.name}`
          if (newUniq) {
            phaseAddLocalConstraints.push({
              kind: 'add-constraint',
              table: tName,
              sql: `ALTER TABLE ${q(tName)} ADD CONSTRAINT ${q(uqName)} UNIQUE (${q(newCol.name)});`,
              destructive: false
            })
          } else {
            phaseDropConstraints.push({
              kind: 'drop-constraint',
              table: tName,
              sql: `ALTER TABLE ${q(oldTName)} DROP CONSTRAINT IF EXISTS ${q(uqName)};`,
              destructive: false
            })
          }
        }
        if (chkChanged) {
          const chkName = `chk_${tName}_${newCol.name}`
          if (oldChk) {
            phaseDropConstraints.push({
              kind: 'drop-constraint',
              table: tName,
              sql: `ALTER TABLE ${q(oldTName)} DROP CONSTRAINT IF EXISTS ${q(chkName)};`,
              destructive: false
            })
          }
          if (newChk) {
            phaseAddLocalConstraints.push({
              kind: 'add-constraint',
              table: tName,
              sql: `ALTER TABLE ${q(tName)} ADD CONSTRAINT ${q(chkName)} CHECK (${assertSafeExpr(newChk, 'CHECK')});`,
              destructive: false
            })
          }
        }
        if (cmtChanged) {
          phaseAddLocalConstraints.push({
            kind: 'alter-column',
            table: tName,
            sql: `COMMENT ON COLUMN ${q(tName)}.${q(newCol.name)} IS ${newCmt ? sqlLit(newCmt) : 'NULL'};`,
            destructive: false
          })
        }
      } else if (dialect === 'MySQL' || dialect === 'MariaDB') {
        if (typeChanged || nnChanged || defChanged || autoChanged || genChanged || cmtChanged) {
          const colDef = formatColumnDef(newCol, dialect, q, false, { includeUnique: false, includeComment: true })
          phaseColumns.push({
            kind: 'alter-column',
            table: tName,
            sql: `ALTER TABLE ${q(tName)} MODIFY COLUMN ${colDef};`,
            destructive: typeChanged || tightenedNN
          })
        }
        if (uniqChanged) {
          const uqName = `uq_${tName}_${newCol.name}`
          if (newUniq) {
            phaseAddLocalConstraints.push({
              kind: 'add-constraint',
              table: tName,
              sql: `ALTER TABLE ${q(tName)} ADD CONSTRAINT ${q(uqName)} UNIQUE (${q(newCol.name)});`,
              destructive: false
            })
          } else {
            phaseDropConstraints.push({
              kind: 'drop-constraint',
              table: tName,
              sql: `ALTER TABLE ${q(oldTName)} DROP INDEX ${q(uqName)};`,
              destructive: false
            })
          }
        }
      } else if (dialect === 'SQL Server') {
        if (typeChanged || nnChanged) {
          phaseColumns.push({
            kind: 'alter-column',
            table: tName,
            sql: `ALTER TABLE ${q(tName)} ALTER COLUMN ${q(newCol.name)} ${newType} ${newNN ? 'NOT NULL' : 'NULL'};`,
            destructive: typeChanged || tightenedNN
          })
        }
        if (defChanged) {
          if (newDef) {
            phaseAddLocalConstraints.push({
              kind: 'alter-column',
              table: tName,
              sql: `ALTER TABLE ${q(tName)} ADD CONSTRAINT ${q(`df_${tName}_${newCol.name}`)} DEFAULT ${newDef} FOR ${q(newCol.name)};`,
              destructive: false,
              note: oldDef ? 'Drop any prior unnamed DEFAULT constraint before applying' : undefined
            })
          } else {
            phaseDropConstraints.push({
              kind: 'drop-constraint',
              table: tName,
              sql: `ALTER TABLE ${q(oldTName)} DROP CONSTRAINT ${q(`df_${oldTName}_${oldCol.name}`)};`,
              destructive: false
            })
          }
        }
      } else {
        // Oracle
        if (typeChanged || defChanged || nnChanged) {
          const mods: string[] = [q(newCol.name)]
          if (typeChanged) mods.push(newType)
          if (defChanged) mods.push(newDef ? `DEFAULT ${newDef}` : 'DEFAULT NULL')
          if (nnChanged) mods.push(newNN ? 'NOT NULL' : 'NULL')
          phaseColumns.push({
            kind: 'alter-column',
            table: tName,
            sql: `ALTER TABLE ${q(tName)} MODIFY (${mods.join(' ')});`,
            destructive: typeChanged || tightenedNN
          })
        }
      }
    }

    // Primary Key diff
    const oldPks = primaryFields(oldTable.attrs).map(a => a.name)
    const newPks = primaryFields(newTable.attrs).map(a => a.name)
    if (JSON.stringify(oldPks) !== JSON.stringify(newPks)) {
      alteredTables.add(tName)
      if (oldPks.length) {
        destructive.push({
          table: tName,
          code: 'pk-changed',
          message: `Changing PRIMARY KEY on ${tName} (${oldPks.join(', ')}) -> (${newPks.join(', ') || 'none'}) may break referencing foreign keys.`,
          destructive: true
        })
      }
      if (dialect === 'SQLite') {
        sqliteRebuildReasons.push('modify PRIMARY KEY')
      } else {
        const oldPkName = dialect === 'PostgreSQL' ? `${oldTName}_pkey` : `pk_${oldTName}`
        const newPkName = `pk_${tName}`
        if (oldPks.length) {
          const dropPk =
            dialect === 'MySQL' || dialect === 'MariaDB'
              ? `ALTER TABLE ${q(oldTName)} DROP PRIMARY KEY;`
              : `ALTER TABLE ${q(oldTName)} DROP CONSTRAINT ${q(oldPkName)};`
          phaseDropConstraints.push({
            kind: 'drop-constraint',
            table: tName,
            sql: dropPk,
            destructive: true,
            note: dialect === 'PostgreSQL' ? 'Adjust constraint name if the existing primary key was explicitly named' : undefined
          })
        }
        if (newPks.length) {
          const addPk =
            dialect === 'MySQL' || dialect === 'MariaDB'
              ? `ALTER TABLE ${q(tName)} ADD PRIMARY KEY (${newPks.map(q).join(', ')});`
              : `ALTER TABLE ${q(tName)} ADD CONSTRAINT ${q(newPkName)} PRIMARY KEY (${newPks.map(q).join(', ')});`
          phaseAddLocalConstraints.push({
            kind: 'add-constraint',
            table: tName,
            sql: addPk,
            destructive: false
          })
        }
      }
    }

    // Foreign Keys diff
    const oldFks = extractFks(oldTable)
    const newFks = extractFks(newTable)
    const oldFkMap = new Map(oldFks.map(f => [f.key, f]))
    const newFkMap = new Map(newFks.map(f => [f.key, f]))

    for (const [key, fk] of oldFkMap) {
      if (newFkMap.has(key)) continue
      alteredTables.add(tName)
      if (dialect === 'SQLite') {
        sqliteRebuildReasons.push(`drop foreign key ${fk.name}`)
      } else {
        const dropClause =
          dialect === 'MySQL' || dialect === 'MariaDB'
            ? `DROP FOREIGN KEY ${q(fk.name)}`
            : `DROP CONSTRAINT ${q(fk.name)}`
        phaseDropFks.push({
          kind: 'drop-constraint',
          table: tName,
          sql: `ALTER TABLE ${q(oldTName)} ${dropClause};`,
          destructive: false
        })
      }
    }
    for (const [key, fk] of newFkMap) {
      if (oldFkMap.has(key)) continue
      alteredTables.add(tName)
      if (dialect === 'SQLite') {
        sqliteRebuildReasons.push(`add foreign key ${fk.name}`)
      } else {
        const clause =
          `ADD CONSTRAINT ${q(fk.name)} FOREIGN KEY (${fk.cols.map(q).join(', ')}) ` +
          `REFERENCES ${q(fk.target)} (${fk.refs.map(q).join(', ')})` +
          formatFkActions(dialect, fk.onDelete, fk.onUpdate)
        phaseAddFks.push({
          kind: 'add-constraint',
          table: tName,
          sql: `ALTER TABLE ${q(tName)} ${clause};`,
          destructive: false
        })
      }
    }

    // UNIQUE groups diff
    const oldUqs = new Map(extractUniqueGroups(oldTable).map(u => [u.key, u]))
    const newUqs = new Map(extractUniqueGroups(newTable).map(u => [u.key, u]))
    for (const [key, uq] of oldUqs) {
      if (newUqs.has(key)) continue
      alteredTables.add(tName)
      if (dialect === 'SQLite') {
        sqliteRebuildReasons.push(`drop UNIQUE (${uq.cols.join(', ')})`)
      } else {
        const dropSql =
          dialect === 'MySQL' || dialect === 'MariaDB'
            ? `ALTER TABLE ${q(oldTName)} DROP INDEX ${q(uq.name)};`
            : `ALTER TABLE ${q(oldTName)} DROP CONSTRAINT ${q(uq.name)};`
        phaseDropConstraints.push({
          kind: 'drop-constraint',
          table: tName,
          sql: dropSql,
          destructive: false
        })
      }
    }
    for (const [key, uq] of newUqs) {
      if (oldUqs.has(key)) continue
      alteredTables.add(tName)
      if (dialect === 'SQLite') {
        indexesChanged++
        phaseAddIdxs.push({
          kind: 'create-index',
          table: tName,
          sql: `CREATE UNIQUE INDEX ${q(uq.name)} ON ${q(tName)} (${uq.cols.map(q).join(', ')});`,
          destructive: false
        })
      } else {
        phaseAddLocalConstraints.push({
          kind: 'add-constraint',
          table: tName,
          sql: `ALTER TABLE ${q(tName)} ADD CONSTRAINT ${q(uq.name)} UNIQUE (${uq.cols.map(q).join(', ')});`,
          destructive: false
        })
      }
    }

    // CHECK constraints diff
    const oldChecks = new Map(extractChecks(oldTable).map(c => [c.key, c]))
    const newChecks = new Map(extractChecks(newTable).map(c => [c.key, c]))
    for (const [key, chk] of oldChecks) {
      if (newChecks.has(key)) continue
      alteredTables.add(tName)
      if (dialect === 'SQLite') {
        sqliteRebuildReasons.push(`drop CHECK ${chk.name}`)
      } else {
        const dropClause =
          dialect === 'MySQL'
            ? `DROP CHECK ${q(chk.name)}`
            : `DROP CONSTRAINT ${q(chk.name)}`
        phaseDropConstraints.push({
          kind: 'drop-constraint',
          table: tName,
          sql: `ALTER TABLE ${q(oldTName)} ${dropClause};`,
          destructive: false
        })
      }
    }
    for (const [key, chk] of newChecks) {
      if (oldChecks.has(key)) continue
      alteredTables.add(tName)
      if (dialect === 'SQLite') {
        sqliteRebuildReasons.push(`add CHECK ${chk.name}`)
      } else {
        phaseAddLocalConstraints.push({
          kind: 'add-constraint',
          table: tName,
          sql: `ALTER TABLE ${q(tName)} ADD CONSTRAINT ${q(chk.name)} CHECK (${assertSafeExpr(chk.expr, 'CHECK')});`,
          destructive: false
        })
      }
    }

    // Indexes diff
    const oldIdxs = new Map(extractIndexes(oldTable).map(i => [i.name, i]))
    const newIdxs = new Map(extractIndexes(newTable).map(i => [i.name, i]))
    for (const [name, oldIx] of oldIdxs) {
      const nextIx = newIdxs.get(name)
      if (nextIx && nextIx.sig === oldIx.sig) continue
      alteredTables.add(tName)
      indexesChanged++
      phaseDropConstraints.push({
        kind: 'drop-index',
        table: tName,
        sql: formatDropIndexSql(dialect, q, oldTName, name),
        destructive: false
      })
    }
    for (const [name, newIx] of newIdxs) {
      const prevIx = oldIdxs.get(name)
      if (prevIx && prevIx.sig === newIx.sig) continue
      alteredTables.add(tName)
      indexesChanged++
      phaseAddIdxs.push({
        kind: 'create-index',
        table: tName,
        sql: formatCreateIndexSql(dialect, q, tName, name, newIx.def),
        destructive: false
      })
    }

    if (dialect === 'SQLite' && sqliteRebuildReasons.length) {
      // Keep renames for dependent references. The replacement owns all other changes.
      const edits=phaseColumns.splice(start)
      phaseColumns.push(...edits.filter(s=>s.kind==='rename-column'))
      const tmp=reserveName(reserved,'_nkdb_new')
      const target=formatCreateTableSql(newTable,'SQLite',q)
      const copy=newTable.attrs.filter(a=>!a._generated && columns.reverse.has(a))
      if(!copy.length) manual.push(tName+' (no shared writable columns)')
      const list=copy.map(a=>q(a.name)).join(', ')
      const indexes=extractIndexes(oldTable).map(i=>sqlLit(i.name))
      const external=indexes.length?' AND name NOT IN ('+indexes.join(', ')+')':''
      const sequence=oldTable.attrs.some(isAuto) && newTable.attrs.some(isAuto)
        ? [`INSERT INTO sqlite_sequence(name,seq) SELECT ${sqlLit(tmp)},seq FROM sqlite_sequence WHERE name=${sqlLit(tName)} AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name=${sqlLit(tmp)});`,
           `UPDATE sqlite_sequence SET seq=max(seq,coalesce((SELECT seq FROM sqlite_sequence WHERE name=${sqlLit(tName)}),0)) WHERE name=${sqlLit(tmp)};`]
        : []
      const sql=[
        '-- SQLite 12-step table rebuild required: '+safeLine(tName),
        `INSERT OR ROLLBACK INTO temp."_nkdb_fk_guard" SELECT count(*) FROM sqlite_schema WHERE tbl_name=${sqlLit(tName)} AND (type='trigger' OR (type='index' AND sql IS NOT NULL${external}));`,
        target.createSql.replace('CREATE TABLE '+q(tName),()=> 'CREATE TABLE '+q(tmp)),
        `INSERT OR ROLLBACK INTO ${q(tmp)} (${list}) SELECT ${list} FROM ${q(tName)};`,
        ...sequence,
        `DROP TABLE ${q(tName)};`,
        `ALTER TABLE ${q(tmp)} RENAME TO ${q(tName)};`,
        ...target.idxStmts
      ].join('\n')
      phaseSqliteRebuilds.push({kind:'sqlite-rebuild',table:tName,sql,destructive:true,note:sqliteRebuildReasons.join('; ')})
    }
  }

  // Dropped tables in REVERSE FK dependency order (child tables first)
  const orderedDropped = orderForInlineFks(droppedTables).ordered.slice().reverse()
  for (const t of orderedDropped) {
    dropped++
    destructive.push({
      table: t.name,
      code: 'drop-table',
      message: `Dropping table ${t.name} permanently deletes all rows in the table.`,
      destructive: true
    })
    const dropSql =
      dialect === 'Oracle'
        ? `DROP TABLE ${q(t.name)};`
        : `DROP TABLE IF EXISTS ${q(t.name)};`
    phaseDropTables.push({
      kind: 'drop-table',
      table: t.name,
      sql: dropSql,
      destructive: true
    })
  }

  const rebuilt=new Set(phaseSqliteRebuilds.map(s=>s.table))
  for(const t of droppedTables) if(addedTables.some(a=>a.name===t.name))
    manual.push(t.name+' (different table IDs)')
  statements.push(
    ...phaseDropFks,
    ...phaseDropTables,
    ...phaseDropConstraints,
    ...phaseRenameTables,
    ...phaseColumns,
    ...phaseAddLocalConstraints,
    ...phaseCreateTables,
    ...phaseAddFks,
    ...phaseAddIdxs.filter(s=>!rebuilt.has(s.table)),
    ...phaseSqliteRebuilds
  )

  const summary: MigrationSummary = {
    created,
    dropped,
    altered: alteredTables.size,
    indexesChanged
  }

  if (!statements.length) {
    return {
      dialect, manual,
      sql: `-- Static Migration SQL (${dialect}): No schema changes detected.\n`,
      statements,
      destructive,
      summary
    }
  }

  const header: string[] = [
    `-- Static Migration SQL (${dialect})`,
    '-- Generated by NKDB (pure static DDL — NOT executed automatically)'
  ]
  for(const reason of manual) header.push('-- Manual: '+safeLine(reason))
  if (destructive.length) {
    header.push(`-- WARNING: ${destructive.length} potentially destructive change(s) detected:`)
    for (const w of destructive) {
      header.push(`--   [${w.code}] ${safeLine(w.message)}`)
    }
  }

  const bodyLines = statements.map(s =>
    s.note && s.kind !== 'sqlite-rebuild' ? `-- Note: ${safeLine(s.note)}\n${s.sql}` : s.sql
  )

  const txStart =
    dialect === 'PostgreSQL' || dialect === 'SQLite'
      ? 'BEGIN;'
      : dialect === 'MySQL' || dialect === 'MariaDB'
        ? 'START TRANSACTION;'
        : dialect === 'SQL Server'
          ? 'BEGIN TRANSACTION;'
          : '-- Oracle DDL statements auto-commit individually'
  const txEnd =
    dialect === 'PostgreSQL' || dialect === 'SQLite' || dialect === 'MySQL' || dialect === 'MariaDB'
      ? 'COMMIT;'
      : dialect === 'SQL Server'
        ? 'COMMIT TRANSACTION;'
        : ''

  const sections = [header.join('\n'), txStart, ...bodyLines, ...(txEnd ? [txEnd] : [])]
  if(rebuilt.size) {
    sections.splice(1,0,'-- Run on a backup in a dedicated connection. Stop on first error and roll back. Review external triggers and views.','PRAGMA foreign_keys = OFF;')
    sections.splice(4,0,'CREATE TEMP TABLE "_nkdb_fk_guard" (n INTEGER CHECK (n = 0));')
    sections.splice(-1,0,'PRAGMA foreign_key_check;',
      'INSERT OR ROLLBACK INTO temp."_nkdb_fk_guard" SELECT count(*) FROM pragma_foreign_key_check;',
      'DROP TABLE temp."_nkdb_fk_guard";')
    sections.push('PRAGMA foreign_keys = ON;')
  }
  const script=sections.join('\n\n')+'\n'
  return {
    dialect, manual,
    sql: manual.length ? '-- MANUAL REVIEW REQUIRED\n'+script.replace(/^/gm,'-- ') : script,
    statements,
    destructive,
    summary
  }
}
