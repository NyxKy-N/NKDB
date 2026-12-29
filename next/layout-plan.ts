import type {Geometry,Model} from './er-types'
import type {arrange} from './er-layout'
export type Job={model:Model,geo:Geometry,mode:string,selected:string[],spacing:number}
export type Position={id:string,x:number,y:number}
export function plan({model,geo,mode,selected,spacing}:Job,layout:typeof arrange,kernel?:import('./geometry-protocol').Solver){
  const only=new Set(selected),pinned=new Set((model.locked||[]).map(n=>n.id))
  const fixed=(id:string)=>pinned.has(id)||!!only.size&&!only.has(id)
  const nodes=[...model.entities,...model.relationships]
  const starts=new Map(nodes.map(n=>[n.id,{x:n.x,y:n.y}]))
  if(mode==='smart')layout(model,geo,fixed,()=>160,kernel)
  const moving=nodes.filter(n=>!fixed(n.id))
  if(mode==='hierarchy')rankLayout(model,fixed)
  const step=Math.round(460*spacing),height=Math.round(320*spacing)
  const cols=mode==='vertical'?1:mode==='horizontal'?moving.length:Math.ceil(Math.sqrt(moving.length))
  const origin=starts.get(moving[0]?.id)??{x:0,y:0}
  const positions:Position[]=[]
  const occupied=new Map<string,{x:number,y:number,w:number,h:number}[]>()
  function place(id:string,x:number,y:number,strict:boolean){
    if(!Number.isSafeInteger(Math.floor(x))||!Number.isSafeInteger(Math.floor(y)))return y
    const shape=geo[id]
    const w=shape.w+Math.round(170*spacing),h=shape.h+Math.round(148*spacing)
    // Index every covered cell so collisions with large fixed shapes are included.
    // Keep smart layouts near their intended lane instead of pushing a
    // whole column below the last pinned neighbour. Other layouts keep
    // their explicit row order and ISA ranks.
    let top=y,down:number|undefined
    let upwards=false
    for(;;){
      const x0=Math.floor(x/400),x1=Math.floor((x+w)/400),y0=Math.floor(top/400),y1=Math.floor((top+h)/400)
      let bottom=top
      if(!strict){
        for(let i=x0;i<=x1;i++)for(let j=y0;j<=y1;j++)
          for(const other of occupied.get(i+':'+j)||[])
            if(other.x<x+w&&x<other.x+other.w&&other.y<top+h&&top<other.y+other.h)
              bottom=upwards?Math.min(bottom,other.y-h):Math.max(bottom,other.y+other.h)
      }
      if(bottom!==top){
        if(upwards&&down!==undefined&&y-bottom>=down-y)top=down
        else {top=bottom;continue}
      }else if(!strict&&mode==='smart'&&!upwards&&top>y){
        down=top;upwards=true;top=y;continue
      }
      const item={x,y:top,w,h}
      for(let i=x0;i<=x1;i++)for(let j=Math.floor(top/400);j<=Math.floor((top+h)/400);j++){
        const key=i+':'+j
        if(!occupied.has(key))occupied.set(key,[])
        occupied.get(key)!.push(item)
      }
      return top
    }
  }
  for(const n of nodes)if(fixed(n.id))place(n.id,n.x,n.y,true)
  const first=moving[0]
  const sx=first?first.x:0,sy=first?first.y:0
  for(const [i,n] of moving.entries()){
    let x,y
    if(mode==='smart'||mode==='hierarchy'){
      x=origin.x+(n.x-sx)*spacing;y=origin.y+(n.y-sy)*spacing
    }else if(mode==='radial'){
      const phase=i*Math.PI*2/moving.length,r=step*moving.length/(Math.PI*2)
      x=origin.x+Math.sin(phase)*r;y=origin.y+(1-Math.cos(phase))*r
    }else{
      x=origin.x+(i%cols)*step;y=origin.y+Math.floor(i/cols)*height
    }
    x=Math.round(x);y=place(n.id,x,Math.round(y),false)
    positions.push({id:n.id,x,y})
  }
  return positions
}

// Use ISA precedence where available. For undirected relationships, orient
// edges outwards from a stable, highly connected entity in each component.
function rankLayout(model:Model,fixed:(id:string)=>boolean){
  const nodes=[...model.entities,...model.relationships]
  const links=new Map(nodes.map(n=>[n.id,new Set<string>()]))
  const incoming=new Map<string,number>(),children=new Map<string,Set<string>>()
  function link(a:string,b:string){
    if(a===b||!links.has(a)||!links.has(b))return
    links.get(a)!.add(b);links.get(b)!.add(a)
  }
  for(const r of model.relationships)for(const p of r.participants)link(r.id,p.entityId)
  for(const isa of model.isas){
    const a=isa.parentId
    if(!a||!links.has(a))continue
    const list=children.get(a)??new Set<string>()
    children.set(a,list)
    for(const b of isa.childIds)if(a!==b&&links.has(b)&&!list.has(b)){
      list.add(b);link(a,b)
      incoming.set(b,(incoming.get(b)??0)+1)
    }
  }
  const rank=new Map<string,number>()
  const roots=model.entities.map(e=>e.id).sort((a,b)=>
    Number(children.has(b))-Number(children.has(a))||links.get(b)!.size-links.get(a)!.size)
  for(const root of [...roots.filter(id=>!incoming.has(id)),...links.keys()]){
    if(rank.has(root))continue
    const queue=[root]
    rank.set(root,0)
    for(let i=0;i<queue.length;i++){
      const id=queue[i]
      for(const other of links.get(id)!)if(!rank.has(other)){
        rank.set(other,rank.get(id)!+1)
        queue.push(other)
      }
    }
  }
  // Iterative traversal terminates even for malformed cyclic imports.
  const queue=roots.filter(id=>!incoming.has(id))
  for(let i=0;i<queue.length;i++){
    const parent=queue[i]
    for(const id of children.get(parent)??[]){
      rank.set(id,Math.max(rank.get(id)!,rank.get(parent)!+1))
      const remaining=incoming.get(id)!-1
      incoming.set(id,remaining)
      if(!remaining)queue.push(id)
    }
  }
  const bands=new Map<number,typeof nodes>()
  for(const n of nodes){
    const level=rank.get(n.id)!
    if(!bands.has(level))bands.set(level,[])
    bands.get(level)!.push(n)
  }
  const order=new Map(nodes.map(n=>[n.id,n.x]))
  const levels=[...bands.keys()].sort((a,b)=>a-b)
  for(const direction of [1,-1,1,-1]){
    for(const level of direction>0?levels:[...levels].reverse()){
      const band=bands.get(level)!
      const scores=new Map<string,number>()
      for(const n of band){
        let sum=0,count=0
        for(const other of links.get(n.id)!)if((level-rank.get(other)!)*direction>0){
          sum+=order.get(other)!;count++
        }
        scores.set(n.id,count?sum/count:order.get(n.id)!)
      }
      band.sort((a,b)=>scores.get(a.id)!-scores.get(b.id)!)
      band.forEach((n,i)=>order.set(n.id,(i-(band.length-1)/2)*480))
    }
  }
  for(const n of nodes)if(!fixed(n.id)){n.x=order.get(n.id)!;n.y=rank.get(n.id)!*360}
}
