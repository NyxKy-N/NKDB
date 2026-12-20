import {seedDefaults} from './seed-defaults'
import * as Y from 'yjs'
import {watchText,textFields} from './text-merge'
import {sameSnapshot} from './snapshot'

type Row = Y.Map<unknown>
type Data = Record<string,unknown>
type ReadRow = ((row:Row) => Data) & {
  cachedList?(list:Row):Data[]|undefined
  rememberList?(list:Row,entries:Data[]):void
}
type Metrics = {partitionReads:number,partitionHits:number}
type Entry = [id:string,row:Row,order:number]

// The editor may normalize or mutate an entire received model. Keep the
// validated Yjs row private and detach only plain data before every handoff.
// Invalidate all ancestors, including nested text, undo and remote deletes.
export function partitionReader(doc:Y.Doc,metrics:Metrics,normalizesInput=false):ReadRow {
  const rows = new WeakMap<object,Data>();
  const lists = new WeakMap<object,Data[]>();
  doc.on('afterTransaction', tx => {
    for (const type of tx.changedParentTypes.keys()) {
      rows.delete(type);
      lists.delete(type);
    }
  });
  // A normalizing editor reads nested values and constructs its own tree.
  // Never expose mutable cache data, even when malformed input places an
  // unexpected nested value in a scalar field.
  function detach(value:unknown):unknown {
    if (!value || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(detach);
    const copy:Data = Object.create(null);
    for (const field in value) copy[field] = detach((value as Data)[field]);
    return copy;
  }
  const readOne:ReadRow = (row) => {
    let value = rows.get(row);
    if (!value) {
      value = read<Data>(row, 1, true, undefined, normalizesInput);
      rows.set(row, value);
      metrics.partitionReads++;
    } else metrics.partitionHits++;
    // Dangling reference cleanup below replaces the affected row on
    // the fresh outer list, never a property of the frozen cache.
    return normalizesInput ? value : detach(value) as Data;
  };
  if(normalizesInput) {
    // All cached rows are immutable. Reuse an unchanged list's validated
    // order without walking every Y.Map, but keep the caller's array writable
    // for reference cleanup (dangling FK / participants after a delete).
    readOne.cachedList=list=>{
      const hit=lists.get(list);
      if(!hit)return;
      metrics.partitionHits+=hit.length;
      return hit.slice();
    };
    readOne.rememberList=(list,entries)=>lists.set(list,entries.slice());
  }
  return readOne;
}
const listFields = new Set([
  'attributes','participants','entities','relationships','isas','collections',
  'tables','fields','nodes','childIds','children','attrs','fks','annotations','locked','_uniqueGroups'
]);
const typeFields = new Set(['type','max','min','totality','exclusivity']);
// Decode only plain data from a Yjs map. The calling tool still validates
// its schema before the object is handed to an editor.
export function read<T extends object=Data>(map:Row, depth = 0, reset = true, readRow?:ReadRow, immutable=false):T {
  if (depth > 40) throw Error('Invalid nesting');
  const result:Data = Object.create(null);
  // Y.Map.forEach visits visible values directly. Avoid allocating an
  // iterator result and [key, value] pair for each scalar in a large seed.
  map.forEach((value,field) => {
    if (field === '_order') return;
    if (field === '_erDefaults1') {
      if(typeof value!=='number'||!Number.isInteger(value)||value<0||value>=1<<seedDefaults.length)
        throw Error('Invalid seed defaults');
      for(let i=0;i<seedDefaults.length;i++)if(value&(1<<i)){
        const [key,fallback]=seedDefaults[i];
        if(!Object.hasOwn(result,key))result[key]=fallback;
      }
      return;
    }
    if (field in Object.prototype || field === 'prototype') throw Error('Invalid field');
    if (value instanceof Y.Text) {
      if (!textFields.has(field) || value.length > 65536) throw Error('Invalid text');
      watchText(value,reset);
      result[field] = value.toString();
    } else if (value instanceof Y.Map) {
      if (field === '_uniqueGroups') {
        const groups = [...value.keys()].sort().map((key) => {
          const group:unknown = JSON.parse(key);
          if (!Array.isArray(group) || !group.every((x) => typeof x === 'string'))
            throw Error('Invalid constraint');
          return immutable ? Object.freeze(group) : group;
        });
        result[field] = immutable ? Object.freeze(groups) : groups;
        return;
      }
      if (field === '_fk') {
        result[field] = read(value, depth + 1, reset, undefined, immutable);
        return;
      }
      if (!value.size) { result[field]=immutable ? Object.freeze([]) : []; return; }
      if (value.size > 50000) throw Error('List too long');
      const reusable=field!=='childIds' && value.size>=128 && readRow?.cachedList;
      const cached=reusable && reusable(value);
      if(cached){result[field]=cached;return;}
      // Retain deterministic tie-breaking for concurrent inserts, but avoid
      // repeated Y.Map lookups and sorting already-ordered large collections.
      const entries:Entry[] = [];
      let sorted = true, last:Entry|undefined;
      for (const [id,row] of value) {
        if (!(row instanceof Y.Map)) throw Error('Invalid row');
        const order:unknown = row.get('_order') ?? 0;
        if (typeof order!=='number' || !Number.isFinite(order)) throw Error('Invalid row order');
        if (last && (order < last[2] || (order === last[2] && id < last[0]))) sorted = false;
        entries.push(last = [id,row,order]);
      }
      if (!sorted) entries.sort((a,b)=>a[2]-b[2] || (a[0]<b[0]?-1:1));
      const decoded = entries.map(([id, row]) => {
        if (!/^[\w.:-]{1,160}$/.test(id) || id in Object.prototype) throw Error('Invalid id');
        if (field === 'childIds') return id;
        if (row.get('id') !== id) throw Error('Row reference mismatch');
        return readRow ? readRow(row) : read(row, depth + 1, reset, undefined, immutable);
      });
      result[field]=immutable ? Object.freeze(decoded) : decoded;
      if(reusable)readRow.rememberList?.(value,decoded as Data[]);
    } else {
      if (listFields.has(field)) throw Error('Invalid list');
      if (typeof value === 'number' && !Number.isFinite(value)) throw Error('Invalid number');
      if (typeof value === 'string' && value.length > 65536) throw Error('Too long');
      if (value !== null && typeof value!=='string' && typeof value!=='number' && typeof value!=='boolean')
        throw Error('Invalid field');
      if (
        (field==='id'||field.endsWith('Id')) &&
        value &&
        (!/^[\w.:-]{1,160}$/.test(String(value)) || String(value) in Object.prototype)
      )
        throw Error('Invalid reference');
      if (typeFields.has(field) && typeof value==='string' && /[<>"'&]/.test(value))
        throw Error('Invalid type');
      result[field] = value;
    }
  });
  if(immutable)Object.freeze(result);
  return result as T;
}

// Update the private baseline once, including sparse user edits. Share
// unchanged rows only with the previous private baseline (never the view).
export function snapshotEditor<T extends object>(view:T,previous:T):T {
  const snapshot:Data={annotations:[],locked:[],...view};
  let changed=Object.keys(snapshot).length!==Object.keys(previous).length;
  for (const key of Object.keys(snapshot)) {
    const current=snapshot[key], prior=(previous as Data)[key];
    if (Array.isArray(current) && Array.isArray(prior)) {
      let next:unknown[]|undefined;
      for (let i=0;i<current.length;i++) {
        if (sameSnapshot(current[i],prior[i])) continue;
        next ??= prior.slice(0,current.length);
        next[i]=JSON.parse(JSON.stringify(current[i]));
      }
      snapshot[key]=next || (prior.length===current.length ? prior : prior.slice(0,current.length));
    } else if (current && typeof current==='object')
      snapshot[key]=sameSnapshot(current,prior) ? prior : JSON.parse(JSON.stringify(current));
    if (snapshot[key]!==prior || !Object.hasOwn(previous,key)) changed=true;
  }
  return changed ? snapshot as T : previous;
}
