type Entry={key:string,revision:number,value:string|null}
type Project={id:string,name:string,[field:string]:unknown}
type Named={name:string,savedAt?:number}
const catalog='deepdb:2:projects',prefix='designerdb:v1:'
export const imported='deepdb:2:electron-import-v1'
function split(key:string){
  const draft=/^designerdb:v1:draft:([^:]+)(?::(.+))?$/.exec(key)
  if(draft)return {id:draft[2]||'local',rename:(id:string)=>prefix+'draft:'+draft[1]+(id==='local'?'':':'+id)}
  const file=/^file:([^/]+)\/(db|history)$/.exec(key)
  if(file)return {id:file[1],rename:(id:string)=>'file:'+id+'/'+file[2]}
}
// Never use a project's display name to identify it across Chromium origins.
export function mergeWorkspaces(base:Entry[],sources:Entry[][]){
  const records=new Map(base.map(row=>[row.key,row]))
  const writes=new Map<string,Entry>()
  function put(key:string,value:string){
    const old=records.get(key)
    if(old?.value===value)return
    const row={key,value,revision:old?.revision??0}
    records.set(key,row);writes.set(key,row)
  }
  function projects(rows:Entry[]){
    const list:Project[]=JSON.parse(rows.find(r=>r.key===catalog)?.value||'[]')
    if(!Array.isArray(list))throw Error('Invalid catalog')
    const ids=new Set<string>()
    for(const p of list){
      if(!p.id||typeof p.id!=='string'||ids.has(p.id))throw Error('Invalid workspace ID')
      ids.add(p.id)
    }
    for(const r of rows){
      const id=split(r.key)?.id
      if(id&&r.value!==null&&!ids.has(id)){
        ids.add(id);list.push({id,name:id==='local'?'NKDB':id})
      }
    }
    return list
  }
  const all=projects(base)
  const taken=new Set(all.map(p=>p.id))
  for(const row of base){const id=split(row.key)?.id;if(id)taken.add(id)}
  for(const rows of sources){
    const mapping=new Map<string,string>()
    for(const p of projects(rows)){
      let id=p.id
      if(taken.has(id)){
        const incoming=rows.filter(r=>split(r.key)?.id===id)
        const existing=Array.from(records.values()).filter(r=>split(r.key)?.id===id&&r.value!==null)
        const original=all.find(q=>q.id===id)
        if(original&&JSON.stringify(original)===JSON.stringify(p)&&incoming.length===existing.length&&
          incoming.every(r=>records.get(r.key)?.value===r.value)){
          mapping.set(id,id);continue
        }
        id='project_'+crypto.randomUUID()
      }
      mapping.set(p.id,id);taken.add(id)
      let name=p.name||p.id
      for(let i=2;all.some(q=>q.name===name);i++)name=(p.name||p.id)+' ('+i+')'
      all.push({...p,id,name})
    }
    const index=new Map<string,Named[]>()
    const metadata=new Map<string,Map<string,Named>>()
    for(const r of rows){
      if(!r.key.startsWith(prefix+'index:')||!r.value)continue
      const entries:Named[]=JSON.parse(r.value)
      if(!Array.isArray(entries))throw Error('Invalid save index')
      metadata.set(r.key,new Map(entries.map(q=>[q.name,q])))
    }
    for(const r of rows){
      if(r.key===catalog||r.key.startsWith(prefix+'index:'))continue
      const part=split(r.key)
      if(part){put(part.rename(mapping.get(part.id)!),r.value!);continue}
      const match=/^designerdb:v1:([^:]+):(.+)$/.exec(r.key)
      if(!match)throw Error('Invalid named save')
      const [,kind,original]=match
      const key=prefix+kind+':',idx=prefix+'index:'+kind
      let name=original
      const value=JSON.parse(r.value!)
      for(let i=2;records.has(key+name)&&records.get(key+name)?.value!==r.value;i++)name=original+' ('+i+')'
      put(key+name,name===original?r.value!:JSON.stringify({...value,name}))
      const list:Named[]=index.get(idx)??JSON.parse(records.get(idx)?.value||'[]')
      if(!list.some(q=>q.name===name))list.push({savedAt:value.savedAt,...metadata.get(idx)?.get(original),name})
      index.set(idx,list)
    }
    for(const [key,list] of index)put(key,JSON.stringify(list))
  }
  if(all.length)put(catalog,JSON.stringify(all))
  put(imported,'1')
  return [...writes.values()]
}
