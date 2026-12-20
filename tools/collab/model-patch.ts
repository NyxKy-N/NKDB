import {seedMask,defaultBit} from './seed-defaults'
import * as Y from 'yjs'
import {sameSnapshot} from './snapshot'
import {editText,textFields,watchText} from './text-merge'

type RecordData=Record<string,unknown>
type Entry=RecordData & {id:string}
const record=(v:unknown):RecordData=>v&&typeof v==='object'?v as RecordData:{}
const key=(item:Entry|string)=>typeof item==='string'?item:item.id

// Lists are maps keyed by persistent ER ids. Only touch fields changed locally
// since the last render, even when remote edits arrived during a drag or IME.
export function patch(map:Y.Map<unknown>, before:RecordData, after:RecordData, restoringOrder=false,seed=false,compact=false):void {
  const mask=compact?seedMask(after):0;
  if(mask)map.set('_erDefaults1',mask);
  // A restore may omit a formerly packed field. Only clear that bit,
  // leaving concurrent explicit scalar writes authoritative.
  const packed=map.get('_erDefaults1');
  if(!mask && typeof packed==='number'){
    let keep=packed;
    for(const field of Object.keys(before))if(!Object.hasOwn(after,field))keep&=~defaultBit(field);
    if(keep!==packed)map.set('_erDefaults1',keep);
  }
  for (const field of Object.keys(before)) if (!Object.hasOwn(after, field)) map.delete(field);
  for (const [field, value] of Object.entries(after)) {
    if(mask && (mask & defaultBit(field)))continue;
    const old = before[field];
    if (!restoringOrder && Array.isArray(value) && value === old) continue;
    if (field === '_uniqueGroups' && Array.isArray(value)) {
      let groups = map.get(field) as Y.Map<boolean>|undefined;
      if (!groups) map.set(field, (groups = new Y.Map<boolean>()));
      const prev = new Set((Array.isArray(old)?old:[]).map((g) => JSON.stringify(g)));
      for (const group of value) {
        const id = JSON.stringify(group);
        if (!prev.delete(id)) groups.set(id, true);
      }
      for (const id of prev) groups.delete(id);
      continue;
    }
    if (field === '_fk' && value && typeof value === 'object') {
      let fk = map.get(field) as Y.Map<unknown>;
      if (!(fk instanceof Y.Map)) map.set(field, (fk = new Y.Map()));
      patch(fk, record(old), record(value), restoringOrder);
      continue;
    }
    if (!Array.isArray(value)) {
      if (value === old) continue;
      if (textFields.has(field) && typeof value === 'string') {
        let text = map.get(field) as Y.Text;
        if (!(text instanceof Y.Text)) {
          text = new Y.Text(value);
          map.set(field, text);
          watchText(text);
        } else editText(text, typeof old==='string'?old:'', value);
      } else map.set(field, value);
      continue;
    }
    let list = map.get(field) as Y.Map<Y.Map<unknown>>|undefined;
    const prior:(Entry|string)[]=Array.isArray(old)?old:[];
    // Normalization can materialize optional empty lists absent in older rooms.
    // Preserve remote deletions of populated lists, but allow a first insertion.
    if (!list && old && (prior.length || !value.length)) continue;
    if (!list) map.set(field, (list = new Y.Map<Y.Map<unknown>>()));
    // snapshotEditor shares unchanged detached rows. A single drag or
    // append does not require indexing every sibling, nor should it touch
    // rows concurrently deleted on a peer. A reorder falls back to the
    // ordinary keyed diff for the affected range.
    let start=0,end=value.length;
    if(!restoringOrder) {
      while(start<end && start<prior.length && prior[start]===value[start])start++;
      if(prior.length===end)
        while(end>start && prior[end-1]===value[end-1])end--;
    }
    const prev = new Map<string,Entry|string>();
    const priorEnd=prior.length===value.length?end:prior.length;
    for(let i=start;i<priorEnd;i++)prev.set(key(prior[i]),prior[i]);
    for(let index=start;index<end;index++) {
      const item=value[index];
      const id = key(item);
      let row = list.get(id);
      if (!row && !prev.has(id)) {
        list.set(id, (row = new Y.Map()));
        row.set('_order', index);
      }
      // A restore is an explicit ordered snapshot. Do not renumber ordinary
      // edits: simultaneous inserts on other peers must remain independent.
      if (row && restoringOrder && row.get('_order')!==index) row.set('_order',index);
      if (row && field !== 'childIds' && (restoringOrder || !sameSnapshot(prev.get(id),item)))
        patch(row, record(prev.get(id)), item, restoringOrder,seed,seed && (field==='attributes'||field==='participants'));
      prev.delete(id);
    }
    for (const id of prev.keys()) list.delete(id);
  }
}
