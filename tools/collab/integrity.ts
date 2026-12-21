import type {Doc} from 'yjs'

// A complete frame can still reference missing earlier Yjs operations.
// Only raw recovery checkpoints may retain such a document, never snapshots.
export function incomplete(doc:Doc) {
  return !!(doc.store.pendingStructs || doc.store.pendingDs)
}

// Direct channels have their own drain signal. Limit concurrent broker
// encryption while the relay is backlogged, rechecking after each group.
export function fragmentWindow(seed:boolean, direct:boolean, queued:number){
  return !seed || direct || queued>=262144 ? 1 : queued>=131072 ? 2 : 4
}
