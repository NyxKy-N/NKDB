// Optional v6 room hint. No IDs, attributes, history or editable records.
// It is a bounded sample of one neighbourhood, never a partial Yjs update.
export const PREVIEW=23, REGION=24, TILE=25
export type Point={x:number,y:number}
export function requestPoint(x:number,y:number){
  const px=Math.round(x),py=Math.round(y)
  if(!validCoord(px)||!validCoord(py))return
  const packet=new Uint8Array(9)
  const v=new DataView(packet.buffer)
  packet[0]=REGION
  v.setInt32(1,px);v.setInt32(5,py)
  return packet
}
export function readPoint(data:Uint8Array){
  if(data.length!==8)return
  const v=new DataView(data.buffer,data.byteOffset,data.byteLength)
  const x=v.getInt32(0),y=v.getInt32(4)
  if(validCoord(x)&&validCoord(y))return {x,y}
}
type Entity={id:string,x:number,y:number,name?:string}
type Link={participants?:{entityId?:string}[]}
export type Overview={total:number,links:number,nodes:[number,number,string][],edges:[number,number][]}
const encoder=new TextEncoder()
const decoder=new TextDecoder('utf-8',{fatal:true})
const validCoord=(n:number)=>Number.isInteger(n)&&Math.abs(n)<=10_000_000
const validCount=(n:number)=>Number.isInteger(n)&&n>=0&&n<=50_000

export function sample(model:{entities?:Entity[],relationships?:Link[]},centre?:Point):Uint8Array|undefined {
  const {entities,relationships}=model
  if(!entities||entities.length<128||!relationships)return
  const nodes:Overview['nodes']=[],edges:Overview['edges']=[]
  const indexes=new Map<string,number>()
  const origin=centre??entities[0]
  const distance=(n:Entity)=>(n.x-origin.x)**2+(n.y-origin.y)**2
  // Bound work before encoding a large seed. Nearby nodes remain legible
  // on a phone even if the global diagram spans thousands of pixels.
  const near:Entity[]=[]
  // Keep the 32 nearest entities. Requested regions can be far from the
  // initial neighbourhood. Bound selection work and avoid sorting the model.
  for(let i=0;i<Math.min(entities.length,centre?50000:512);i++){
    const node=entities[i],d=distance(node)
    if(near.length===32&&distance(near[31])<=d)continue
    let lo=0,hi=near.length
    while(lo<hi){
      const mid=(lo+hi)>>1
      if(distance(near[mid])<=d)lo=mid+1
      else hi=mid
    }
    near.splice(lo,0,node)
    if(near.length>32)near.pop()
  }
  for(const node of near){
    if(nodes.length>=32)break
    const x=Math.round(node.x),y=Math.round(node.y)
    if(!validCoord(x)||!validCoord(y)||typeof node.name!=='string')continue
    indexes.set(node.id,nodes.length)
    nodes.push([x,y,node.name.slice(0,18).replace(/[\u0000-\u001f\u007f]/g,' ')])
  }
  if(!nodes.length)return
  for(const link of centre?relationships:relationships.slice(0,1024)){
    if(edges.length>=64)break
    const ends=link.participants
    if(!Array.isArray(ends)||ends.length!==2)continue
    const a=indexes.get(ends[0]?.entityId||''),b=indexes.get(ends[1]?.entityId||'')
    if(a!==undefined&&b!==undefined&&a!==b)edges.push([a,b])
  }
  const bytes=encoder.encode(JSON.stringify([entities.length,relationships.length,nodes,edges]))
  if(bytes.length>4095)return
  const packet=new Uint8Array(bytes.length+1)
  packet[0]=centre?TILE:PREVIEW
  packet.set(bytes,1)
  return packet
}

export function overview(data:Uint8Array):Overview|undefined {
  if(!data.length||data.length>4095)return
  try {
    const raw=JSON.parse(decoder.decode(data))
    if(!Array.isArray(raw)||raw.length!==4)return
    const [total,links,nodes,edges]=raw
    if(!validCount(total)||!validCount(links)||!Array.isArray(nodes)||!Array.isArray(edges)||
        nodes.length<1||nodes.length>Math.min(total,32)||edges.length>Math.min(links,64))return
    if(nodes.some(row=>!Array.isArray(row)||row.length!==3||!validCoord(row[0])||!validCoord(row[1])||
      typeof row[2]!=='string'||row[2].length>18))return
    if(edges.some(edge=>!Array.isArray(edge)||edge.length!==2||
      !edge.every(index=>Number.isInteger(index)&&index>=0&&index<nodes.length)))return
    return {total,links,nodes,edges}
  } catch {return}
}
