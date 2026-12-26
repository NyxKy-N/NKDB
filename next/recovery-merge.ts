/** Three-way project merge shared by private-server and WebDAV recovery. */
type Fields = Record<string, unknown>
type Snapshot = {name?:string,data: Fields, database?: string}
type Scalar = null | boolean | number | string
type ResolveStructure = (path:string[],left:unknown,right:unknown)=>'left'|'right'
type Choose = (path: string[], local: Scalar, remote: Scalar) => Scalar
type Services = {
  kinds: readonly string[]
  check: (data: Fields) => void
  digest?: (raw: string) => Promise<string>
}

export const problem = (status: number) => Object.assign(new Error(), {status})
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
const object = (value: unknown): value is Fields =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const scalar = (value: unknown): value is Scalar =>
  value === null || typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean'
const own = (row: Fields, key: string) => Object.hasOwn(row, key) ? row[key] : undefined

function index(rows: unknown[]) {
  const values = new Map<string, Fields>()
  for (const row of rows) {
    if (!object(row) || typeof row.id !== 'string' || !row.id || values.has(row.id)) throw problem(412)
    values.set(row.id, row)
  }
  return values
}

// Each original sequence contributes order constraints. Insertion ties are
// resolved by the stable id, independently of which device initiated the sync.
function orderedIds(base: Map<string, Fields>, local: Map<string, Fields>, remote: Map<string, Fields>) {
  for (const side of [local, remote]) {
    const shared = [...side.keys()].filter(id => base.has(id))
    if (!same(shared, [...base.keys()].filter(id => side.has(id)))) throw problem(412)
  }
  const graph = new Map<string, {next: Set<string>, degree: number}>()
  for (const rows of [base, local, remote]) {
    let previous: Set<string> | undefined
    for (const id of rows.keys()) {
      let node = graph.get(id)
      if (!node) {
        node = {next: new Set<string>(), degree: 0}
        graph.set(id, node)
      }
      if (previous && !previous.has(id)) {
        previous.add(id)
        node.degree++
      }
      previous = node.next
    }
  }
  const ready: string[] = []
  for (const [id, node] of graph) if (!node.degree) ready.push(id)
  const result: string[] = []
  while (ready.length) {
    const id = ready.sort().shift()!
    result.push(id)
    for (const next of graph.get(id)!.next) if (--graph.get(next)!.degree === 0) ready.push(next)
  }
  if (result.length !== graph.size) throw problem(412)
  return result
}

function merge(base: unknown, local: unknown, remote: unknown, choose?: Choose, path: string[] = [], resolve?:ResolveStructure): unknown {
  if (path.length > 60) throw problem(412)
  if (same(local, remote) || same(base, remote)) return local
  if (same(base, local)) return remote
  if (object(base) && object(local) && object(remote)) {
    const result: Fields = {}
    for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) throw problem(412)
      const value = merge(own(base, key), own(local, key), own(remote, key), choose, [...path, key],resolve)
      if (value !== undefined) result[key] = value
    }
    return result
  }
  if (Array.isArray(base) && Array.isArray(local) && Array.isArray(remote)) {
    // Lists of primitives (composite keys, columns) are atomic: their
    // order carries meaning. Never zip the two edited lists by position.
    if(resolve&&[base,local,remote].every(list=>list.every(scalar)))
      return resolve(path,local,remote)==='right'?remote:local
    const b = index(base), l = index(local), r = index(remote)
    let order:string[]
    try{order=orderedIds(b,l,r)}
    catch(error){
      if(!resolve)throw error
      const left=[...l.keys()],right=[...r.keys()]
      const chosen=resolve([...path,'#order'],left,right)==='right'?r:l
      const other=chosen===r?l:r
      // Keep every ID for the subsequent three-way merge, including
      // delete/edit conflicts. Anchor new runs to their nearest successor.
      order=[]
      const before=new Map<string,string[]>()
      let pending:string[]=[]
      for(const id of other.keys()){
        if(!chosen.has(id))pending.push(id)
        else if(pending.length){before.set(id,pending);pending=[]}
      }
      for(const id of chosen.keys()){
        for(const extra of before.get(id)??[])order.push(extra)
        order.push(id)
      }
      for(const extra of pending)order.push(extra)
    }
    const result: unknown[] = []
    for (const id of order) {
      const row = merge(b.get(id), l.get(id), r.get(id), choose, [...path, id],resolve)
      if (row !== undefined) result.push(row)
    }
    return result
  }
  if (choose && scalar(local) && scalar(remote)) return choose(path, local, remote)
  // Only an interactive branch review can decide an edit vs deletion
  // or concurrent creation. Automatic recovery must still fail closed.
  if(resolve && path.length && (local===undefined||remote===undefined||base===undefined))
    return resolve(path,local,remote)==='right'?remote:local
  throw problem(412)
}

function validateLinks(data: Fields) {
  const model = object(data.er) ? data.er.model : undefined
  if (!model) return
  if (!object(model) || !Array.isArray(model.entities) || !Array.isArray(model.relationships)) throw problem(412)
  const ids = new Set<unknown>()
  for (const row of model.entities) {
    if (!object(row)) throw problem(412)
    ids.add(row.id)
  }
  for (const rel of model.relationships) {
    if (!object(rel)) throw problem(412)
    const participants = rel.participants || []
    if (!Array.isArray(participants)) throw problem(412)
    for (const edge of participants) if (!object(edge) || !ids.has(edge.entityId)) throw problem(412)
  }
}

export function createRecoveryMerge({kinds, check, digest}: Services) {
  function fingerprint(obj: Snapshot) {
    // Match the exact persisted tuple, including missing tools and the HTTP fallback.
    const raw = JSON.stringify([kinds.map(k => obj.data[k] ?? null), obj.database || ''])
    return digest ? digest(raw) : raw
  }

  function mergeProject<T extends Snapshot>(base: Snapshot, local: T, remote: Snapshot, choose?: Choose, resolve?:ResolveStructure) {
    const data = merge(base.data, local.data, remote.data, choose, [],resolve)
    const database = merge(base.database || '', local.database || '', remote.database || '', choose, ['database'])
    if (!object(data) || typeof database !== 'string') throw problem(412)
    validateLinks(data)
    check(data)
    // Older common ancestors did not store the display name. Preserve the
    // local label until a successful round trip establishes a named ancestor.
    if(base.name!==undefined&&local.name!==undefined&&remote.name!==undefined){
      const name=merge(base.name,local.name,remote.name,choose,['name'])
      if(typeof name!=='string'||!name.trim())throw problem(412)
      return {...local,data,database,name}
    }
    return {...local, data, database}
  }

  return {fingerprint, mergeProject}
}
