// Traverse in storage order, with a fast path for flat diagrams.
export function fields<T extends {children?:T[]}>(items:T[]):T[]{
  if(!items.some(x=>x.children?.length))return items
  const out:T[]=[]
  function append(branch:T[]){
    for(const n of branch){
      out.push(n)
      if(n.children?.length)append(n.children)
    }
  }
  append(items)
  return out
}
export function parentField<T extends {id:string,children?:T[]}>(items:T[],id:string){
  return fields(items).find(field=>field.children?.some(child=>child.id===id))
}
