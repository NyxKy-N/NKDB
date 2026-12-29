export type TableRevision<T,A>={tables:T[],syncBaseline:T[]|null,annotations:A[]}
type Source<T>={syncBaseline?:T[]}
type State<T,A>={model:Source<T>|null,tables:T[],syncBaseline?:T[]|null,annotations?:A[]}

// The editor history adapter detaches the live snapshot on commit. Preserve
// table order, ordered FK columns and opaque fields without a second clone.
export function tableRevisions<T extends {attrs:unknown[]},A>(state:State<T,A>,notes:(value:unknown)=>A[]){
  function get():TableRevision<T,A>{
    return {tables:state.tables,syncBaseline:state.syncBaseline??null,annotations:state.annotations??[]}
  }
  function tables(value:unknown):T[]{
    if(!Array.isArray(value)||!value.every(t=>t&&Array.isArray(t.attrs)))throw Error('Invalid table revision')
    return value
  }
  function upgrade(value:unknown):TableRevision<T,A>{
    // Old sessions contain table arrays only. Preserve the accompanying
    // draft's metadata across these steps, just as the old reader did.
    if(Array.isArray(value))return {tables:tables(value),
      syncBaseline:structuredClone(state.syncBaseline??null),annotations:structuredClone(state.annotations??[])}
    if(!value||typeof value!=='object')throw Error('Invalid table revision')
    const row=value as Record<string,unknown>
    if(!Array.isArray(row.annotations))throw Error('Invalid annotations')
    return {tables:tables(row.tables),syncBaseline:row.syncBaseline===null?null:tables(row.syncBaseline),
      annotations:notes(row.annotations)}
  }
  function set(next:TableRevision<T,A>){
    const baseline=next.syncBaseline===null?undefined:structuredClone(next.syncBaseline)
    if(state.model){
      if(baseline)state.model.syncBaseline=baseline
      else delete state.model.syncBaseline
    }
    state.tables=next.tables
    state.syncBaseline=next.syncBaseline
    state.annotations=next.annotations.length?next.annotations:undefined
  }
  return {get,set,upgrade}
}
