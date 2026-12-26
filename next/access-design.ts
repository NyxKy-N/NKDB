import type {Collection} from './noer-schema'
export type Access={mode:string,key:string,reads:number,writes:number,secondary?:string}
export function accessDesign(all:Collection[],c:Collection,w:Access){
  const key=c.fields.find(f=>f.id===w.key)
  if(!key||!key.name||['object','array','mixed'].includes(key.type))throw Error('Choose a scalar key')
  const secondary=c.fields.find(f=>f.id===w.secondary)
  if(w.secondary&&(!secondary||secondary===key))throw Error('Choose a different secondary field')
  const properties=c.fields.filter(f=>f!==key&&f!==secondary).map(f=>({name:f.name,type:f.type}))
  const base={name:c.name,mode:w.mode,readsPerSecond:w.reads,writesPerSecond:w.writes}
  const unique=key.name==='_id'||key.key||key.unique||c.indexes?.some(ix=>ix.unique&&!ix.partialFilter?.trim()&&ix.keys.length===1&&ix.keys[0].field===key.name)
  if(w.mode==='Graph'){
    const edges=c.fields.filter(f=>f.type==='ref'||(f.type==='array'&&f.itemType==='ref')).map(f=>{
      const target=all.find(dest=>dest.id===f.ref)
      if(!target)throw Error('Unknown target: '+f.name)
      return {from:c.name,label:f.name,to:target.name,many:f.type==='array'}
    })
    return {...base,vertex:key.name,properties:properties.filter(p=>!edges.some(e=>e.label===p.name)),edges}
  }
  if(w.mode==='KV')return {...base,keyTemplate:c.name+':{'+key.name+'}',value:secondary?.name??properties,
    warnings:unique?[]:['Key is not unique · possible overwrite']}
  if(w.mode==='Wide-column'){
    if(secondary&&['object','array','mixed'].includes(secondary.type))throw Error('Choose a scalar clustering key')
    return {...base,partitionKey:key.name,clusteringKey:secondary?.name,columns:properties}
  }
  return {...base,filter:key.name,lookup:c.indexes?.find(ix=>!ix.partialFilter?.trim()&&ix.keys[0]?.field===key.name)?.name|| (unique?'unique':'scan')}
}
