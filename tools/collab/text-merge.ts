import type * as Y from 'yjs'
// Retain the indices visible in a parked editor while remote transactions arrive.
// Positions are UTF-16 offsets. Never delete characters inserted by a remote user.
const shadows = new WeakMap<Y.Text,number[]|null>();
export function watchText(text:Y.Text,reset=false) {
  if (shadows.has(text)) {
    if(reset)shadows.set(text,null)
    return
  }
  shadows.set(text, null);
  text.observe(trackText);
}
const insertLength=(v:string|object|undefined)=>typeof v==='string'?v.length:v===undefined?0:1
function trackText(event:Y.YTextEvent, tx:Y.Transaction) {
  if (tx.local) return;
  const text=event.target;
  const prev = shadows.get(text);
  const delta = event.delta;
  const before = text.length + delta.reduce((n, d) => n + (d.delete || 0) - insertLength(d.insert), 0);
  const indices = prev || Array.from({ length: before }, (_, i) => i);
  let at = 0;
  for (const d of delta) {
    at += d.retain || 0;
    if (d.insert) {
      const length=insertLength(d.insert)
      for (let i = 0; i < indices.length; i++) if (indices[i] >= at) indices[i] += length;
      at += length;
    } else if (d.delete) {
      for (let i = 0; i < indices.length; i++)
        if (indices[i] >= at) indices[i] = indices[i] < at + d.delete ? -1 : indices[i] - d.delete;
    }
  }
  shadows.set(text, indices);

}
export function editText(text:Y.Text, old:string, next:string) {
  let a = 0,
    b = 0;
  while (a < old.length && old[a] === next[a]) a++;
  while (b < Math.min(old.length, next.length) - a && old[old.length - b - 1] === next[next.length - b - 1])
    b++;
  if (a && /[\uD800-\uDBFF]/.test(old[a - 1])) a--;
  if (b && /[\uDC00-\uDFFF]/.test(old[old.length - b])) b--;
  const indices = shadows.get(text);
  const added = next.slice(a, next.length - b);
  if (!indices) {
    if (old.length - a - b > 0) text.delete(a, old.length - a - b);
    if (added) text.insert(a, added);
    return;
  }
  const removed = indices.splice(a, old.length - a - b);
  let count = 0;
  for (let i = removed.length - 1; i >= 0; i--) {
    if (removed[i] < 0) continue;
    const end = removed[i] + 1;
    while (i > 0 && removed[i - 1] === removed[i] - 1 && removed[i - 1] >= 0) i--;
    const length = end - removed[i];
    text.delete(removed[i], length);
    count += length;
  }
  for (let i = a; i < indices.length; i++) if (indices[i] >= 0) indices[i] -= count;
  const pos = indices.slice(a).find((x) => x >= 0) ?? text.length;
  if (added) text.insert(pos, added);
  shadows.set(text, [
    ...indices.slice(0, a),
    ...Array.from({ length: added.length }, (_, i) => pos + i),
    ...indices.slice(a).map((x) => (x < 0 ? x : x + added.length)),
  ]);
}
export const textFields = new Set(['name', 'role', 'cols', 'pred', 'map', 'cond', 'groupBy', 'aggs', 'description']);
