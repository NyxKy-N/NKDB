// Validate external files before the legacy normalizers can fill in slots or
// discard malformed children. Keep optional IDs and unknown metadata intact.
type RecordValue=Record<string,unknown>
function record(raw:unknown):RecordValue{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Expected object')
  return raw as RecordValue
}
function optionalText(raw:RecordValue,keys:string[]){
  for(const key of keys)if(raw[key]!=null&&typeof raw[key]!=='string')throw Error('Invalid text')
}
function identifier(row:RecordValue,seen:Set<string>){
  const id=row.id
  if(id==null||id==='')return
  if(typeof id!=='string'||seen.has(id))throw Error('Invalid object id')
  seen.add(id)
}
export function algebraInput(raw:unknown,kinds:Record<string,{arity:number}>){
  const model=record(raw),ids=new Set<string>()
  optionalText(model,['name'])
  function read(value:unknown,depth:number){
    const row=record(value)
    identifier(row,ids)
    optionalText(row,['name','cols','pred','map','cond','groupBy','aggs'])
    const kind=row.kind
    if(depth>40||typeof kind!=='string'||!Object.hasOwn(kinds,kind))throw Error('Invalid operator')
    const children=row.children??[]
    // An unfinished tree can omit operands, which become editable slots.
    if(!Array.isArray(children)||children.length>kinds[kind]!.arity)throw Error('Invalid operands')
    for(const child of children)if(child!==null)read(child,depth+1)
  }
  read(model.root,0)
  return model
}
export function documentInput(raw:unknown){
  const model=record(raw),ids=new Set<string>(),references=new Set<string>()
  if(!Array.isArray(model.collections))throw Error('Missing collections')
  optionalText(model,['name'])
  function readFields(value:unknown,depth:number,seen:Set<string>){
    if(value==null)return
    if(!Array.isArray(value)||depth>32)throw Error('Invalid fields')
    for(const child of value){
      const field=record(child)
      identifier(field,seen)
      optionalText(field,['name','type','itemType','ref'])
      if(typeof field.ref==='string'&&field.ref)references.add(field.ref)
      if(Array.isArray(field.children)&&!field.children.length)continue
      readFields(field.children,depth+1,seen)
    }
  }
  for(const item of model.collections){
    const row=record(item)
    identifier(row,ids)
    optionalText(row,['name'])
    for(const axis of ['x','y'])if(row[axis]!=null&&!Number.isFinite(Number(row[axis])))throw Error('Invalid position')
    readFields(row.fields,0,new Set<string>())
  }
  for(const id of references)if(!ids.has(id))throw Error('Unknown reference')
  return model
}
