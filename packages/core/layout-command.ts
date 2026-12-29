export type Point={id:string,x:number,y:number}
export function moveBatch(nodes:Point[],updates:Point[]){
  const byId=new Map(nodes.map(node=>[node.id,node]))
  const ids=new Set<string>()
  if(byId.size!==nodes.length)throw Error('Ambiguous layout ID')
  const changes=updates.map(({id,x,y})=>{
    const node=byId.get(id)
    if(!node||ids.has(id)||!Number.isFinite(x)||!Number.isFinite(y))throw Error('Invalid layout result')
    ids.add(id)
    return {node,x,y,previous:{id,x:node.x,y:node.y}}
  })
  for(const {node,x,y} of changes){node.x=x;node.y=y}
  return changes.map(change=>change.previous)
}
