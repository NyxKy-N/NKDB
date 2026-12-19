type Field={name:string,pk:boolean,fk:boolean,id:string,_ord?:number}
type Table={id:string,attrs:Field[]}
type Source={name:string,attributes?:unknown[]}
function names(model?:{entities:Source[],relationships:Source[]}){
  const list:{name:string,kind:string,attrs:unknown[]}[]=[]
  if(model)for(const kind of ['entity','relationship']){
    for(const n of kind==='entity'?model.entities:model.relationships)
      if(n.name)list.push({kind,name:n.name,attrs:n.attributes||[]})
  }
  return list
}
function match(model:Parameters<typeof names>[0],value:string){
  const name=String(value||'').trim().toUpperCase()
  return name?names(model).find(n=>n.name.toUpperCase()===name)||null:null
}
function order(t:Table){
  const groups:Field[][]=[[],[],[]]
  for(const [i,a] of (t.attrs||[]).entries()){
    if(typeof a._ord!=='number')a._ord=i
    groups[a.pk?0:a.fk?1:2].push(a)
  }
  t.attrs=groups.flatMap(g=>g.sort((a,b)=>a._ord!-b._ord!))
}
function add(t:Table,raw:string,uid:(kind:string)=>string){
  const existing=new Set(t.attrs.map(a=>a.name.toUpperCase()))
  for(const part of String(raw||'').split(/[,，]/)){
    const name=part.trim(),key=name.toUpperCase()
    if(!key||existing.has(key))continue
    existing.add(key)
    t.attrs.push({id:uid('a'),name,pk:false,fk:false})
  }
  order(t)
}
Object.assign(window,{nkTables:{add,order,names,match}})
export {}
