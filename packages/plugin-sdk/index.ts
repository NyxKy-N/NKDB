/** Built-in commands only. No path, URL, credentials or runtime code loader. */
export type Capability='query.svg'|'schema.read'|'model.import'
type Frozen<T>=T extends object?{readonly [K in keyof T]:Frozen<T[K]>}:T
function freeze<T>(value:T,seen=new WeakSet<object>()):Frozen<T>{
  if(value!==null&&typeof value==='object'&&!seen.has(value)){
    // Freezing an object does not freeze internal slots (Map.set,
    // Date.setTime, shared buffers, etc.). The built-ins consume plain
    // structured model snapshots only. Reject unsupported containers.
    if(!Array.isArray(value)&&Object.prototype.toString.call(value)!=='[object Object]')
      throw Error('Unsupported plugin snapshot')
    seen.add(value)
    for(const child of Object.values(value))freeze(child,seen)
    Object.freeze(value)
  }
  return value as Frozen<T>
}
export type Builtin<Input,Output>={
  version:1
  id:string
  requires:readonly Capability[]
  execute:(snapshot:Frozen<Input>,signal:AbortSignal)=>Output
  dispose?:()=>void
}
export function runBuiltin<Input,Output>(
  command:Builtin<Input,Output>,
  input:Input,allowed:ReadonlySet<Capability>,signal=new AbortController().signal
):Output{
  if(command.version!==1||typeof command.id!=='string'||!command.id.trim()||
     !Array.isArray(command.requires)||!command.requires.length||command.requires.some(c=>!allowed.has(c)))
    throw Error('Unavailable operation')
  signal.throwIfAborted()
  let pending=false
  try{
    const snapshot=freeze(structuredClone(input))
    signal.throwIfAborted()
    const output=command.execute(snapshot,signal)
    // Only settle a deferred command after it finishes using the snapshot.
    // Re-check the signal on delivery so an abandoned preview cannot commit.
    if(output!=null&&typeof (output as {then?:unknown}).then==='function'){
      const result=Promise.resolve(output).then(value=>{signal.throwIfAborted();return value})
        .finally(()=>command.dispose?.())
      pending=true
      return result as Output
    }
    signal.throwIfAborted()
    return output
  }finally{if(!pending)command.dispose?.()}
}
