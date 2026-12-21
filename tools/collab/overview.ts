// Legacy and initial hints never expose IDs. An explicitly tagged region
// may supply bounded ID/name pairs. Only extension 82 includes field paths.
export const DETAIL_REGION=0x4e4b82
const editableRegion=(n:number)=>Math.floor(n/65536)===0x4e4b
// It is a bounded sample of one neighbourhood, never a partial Yjs update.
export const PREVIEW=23, REGION=24, TILE=25
export type Point={x:number,y:number,requestId?:number}
const validId=(n:number)=>Number.isInteger(n)&&n>0&&n<=0xffffffff
export function requestPoint(x:number,y:number,requestId?:number){
  const px=Math.round(x),py=Math.round(y)
  if(!validCoord(px)||!validCoord(py))return
  if(requestId!==undefined&&!validId(requestId))return
  const packet=new Uint8Array(requestId===undefined?9:13)
  const v=new DataView(packet.buffer)
  packet[0]=REGION
  v.setInt32(1,px);v.setInt32(5,py)
  if(requestId!==undefined)v.setUint32(9,requestId)
  return packet
}
export function readPoint(data:Uint8Array){
  if(data.length!==8&&data.length!==12)return
  const v=new DataView(data.buffer,data.byteOffset,data.byteLength)
  const x=v.getInt32(0),y=v.getInt32(4)
  if(!validCoord(x)||!validCoord(y))return
  // Preserve the original four-field reply for an untagged v6 request.
  if(data.length===8)return {x,y}
  const requestId=v.getUint32(8)
  if(validId(requestId))return {x,y,requestId}
}
type Attribute={id:string,name?:string,children?:Attribute[]}
type Owner={id?:string,name?:string,attributes?:Attribute[]}
type Entity=Owner & {id:string,x:number,y:number}
type Link=Owner & {participants?:{entityId?:string}[]}
// 0 = entity, 1 = relationship. Only the issuer resolves these paths.
export type Detail=[0|1,string[],string]
export const detailKey=(index:number)=>'\u001e'+index
export type Addition={add:'field',name:string}|{add:'link',name:string,end:string}
export type Overview={insert?:(key:string,action:Addition)=>Promise<boolean|null>,details?:Detail[],move?:(key:string,x:number,y:number)=>Promise<boolean|null>,rename?:(key:string,name:string)=>Promise<boolean|null>,names?:[string,string][],requestId?:number,total:number,links:number,nodes:[number,number,string][],edges:[number,number][]}
const encoder=new TextEncoder()
const decoder=new TextDecoder('utf-8',{fatal:true})
const validCoord=(n:number)=>Number.isInteger(n)&&Math.abs(n)<=10_000_000
const validCount=(n:number)=>Number.isInteger(n)&&n>=0&&n<=50_000
const usable=(id:unknown):id is string=>typeof id==='string'&&id.length>0&&id.length<=96&&!id.startsWith('\u001e')
const usableName=(name:unknown):name is string=>typeof name==='string'&&name.length>0&&name.length<=128&&
  !/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(name)
export function isAddition(value:unknown):value is Addition{
  if(!value||typeof value!=='object'||Array.isArray(value))return false
  const a=value as Record<string,unknown>
  if(!usableName(a.name)||!a.name.trim()||a.name!==a.name.trim())return false
  const size=Object.keys(a).length
  return a.add==='field'?size===2:a.add==='link'&&size===3&&usable(a.end)
}

function nearbyDetails(near:Entity[],links:Link[],budget:number){
  const result:Detail[]=[]
  function add(row:Detail){
    const bytes=encoder.encode(JSON.stringify(row)).length+1
    if(bytes>budget||result.length>=40)return false
    budget-=bytes
    result.push(row)
    return true
  }
  function fields(kind:0|1,path:string[],children?:Attribute[]){
    if(path.length>=6||!Array.isArray(children))return
    for(const child of children.slice(0,8)){
      if(!usable(child?.id)||!usableName(child.name))continue
      const next=[...path,child.id]
      if(!add([kind,next,child.name]))return
      fields(kind,next,child.children)
    }
  }
  const owners=links.filter(link=>usable(link.id)&&usableName(link.name)&&add([1,[link.id],link.name]))
  if(near.length)fields(0,[near[0].id],near[0].attributes)
  for(const owner of owners.slice(0,2))fields(1,[owner.id!],owner.attributes)
  for(const node of near.slice(1,8))fields(0,[node.id],node.attributes)
  return result
}

export function sample(model:{entities?:Entity[],relationships?:Link[]},centre?:Point):Uint8Array|undefined {
  const {entities,relationships}=model
  if(!entities||entities.length<128||!relationships)return
  const nodes:Overview['nodes']=[],edges:Overview['edges']=[]
  const indexes=new Map<string,number>(),visible:Entity[]=[],localLinks:Link[]=[]
  const origin=centre??entities[0]
  const distance=(n:Entity)=>(n.x-origin.x)**2+(n.y-origin.y)**2
  // Bound work before encoding a large seed. Nearby nodes remain legible
  // on a phone even if the global diagram spans thousands of pixels.
  const near:Entity[]=[],distances:number[]=[]
  // Keep the 32 nearest entities. Requested regions can be far from the
  // initial neighbourhood. Bound selection work and avoid sorting the model.
  for(let i=0;i<Math.min(entities.length,centre?50000:512);i++){
    const node=entities[i],d=distance(node)
    if(!Number.isFinite(d)||(near.length===32&&distances[31]<=d))continue
    let lo=0,hi=near.length
    while(lo<hi){
      const mid=(lo+hi)>>1
      if(distances[mid]<=d)lo=mid+1
      else hi=mid
    }
    near.splice(lo,0,node)
    distances.splice(lo,0,d)
    if(near.length>32){near.pop();distances.pop()}
  }
  for(const node of near){
    if(nodes.length>=32)break
    const x=Math.round(node.x),y=Math.round(node.y)
    if(!validCoord(x)||!validCoord(y)||typeof node.name!=='string')continue
    indexes.set(node.id,nodes.length)
    visible.push(node)
    nodes.push([x,y,node.name.slice(0,18).replace(/[\u0000-\u001f\u007f]/g,' ')])
  }
  if(!nodes.length)return
  const end=centre?relationships.length:Math.min(1024,relationships.length)
  for(let i=0;i<end&&edges.length<64;i++){
    const link=relationships[i]
    const ends=link.participants
    if(!Array.isArray(ends))continue
    if(localLinks.length<8&&ends.length&&ends.length<=32&&ends.every(p=>indexes.has(p?.entityId||'')))localLinks.push(link)
    if(ends.length!==2)continue
    const a=indexes.get(ends[0]?.entityId||''),b=indexes.get(ends[1]?.entityId||'')
    if(a!==undefined&&b!==undefined&&a!==b)edges.push([a,b])
  }
  const payload=[entities.length,relationships.length,nodes,edges]
  if(centre?.requestId!==undefined)payload.push(centre.requestId)
  const bytes=encoder.encode(JSON.stringify(payload))
  if(centre?.requestId && editableRegion(centre.requestId)){
    // Keep an aligned prefix so a canvas hit cannot select another entity.
    const names:[string,string][]=[]
    for(const n of visible){
      if(!usable(n.id)||!usableName(n.name))break
      names.push([n.id,n.name])
    }
    while(names.length){
      const extra=encoder.encode(JSON.stringify([...payload,names]))
      if(extra.length<=4095){
        const detailed=(centre.requestId>>>8)===DETAIL_REGION
        if(detailed&&extra.length>3240&&names.length>8){names.length=Math.ceil(names.length*.75);continue}
        const details=detailed?nearbyDetails(visible.slice(0,names.length),localLinks,4095-extra.length-3):[]
        const body=details.length?encoder.encode(JSON.stringify([...payload,names,details])):extra
        const packet=new Uint8Array(body.length+1)
        packet[0]=TILE
        packet.set(body,1)
        return packet
      }
      names.length=Math.floor(names.length/2)
    }
  }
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
    if(!Array.isArray(raw)||raw.length<4||raw.length>7||(raw.length>4&&!validId(raw[4])))return
    const [total,links,nodes,edges]=raw
    if(!validCount(total)||!validCount(links)||!Array.isArray(nodes)||!Array.isArray(edges)||
        nodes.length<1||nodes.length>Math.min(total,32)||edges.length>Math.min(links,64))return
    if(nodes.some(row=>!Array.isArray(row)||row.length!==3||!validCoord(row[0])||!validCoord(row[1])||
      typeof row[2]!=='string'||row[2].length>18))return
    if(edges.some(edge=>!Array.isArray(edge)||edge.length!==2||
      !edge.every(index=>Number.isInteger(index)&&index>=0&&index<nodes.length)))return
    const tile={total,links,nodes,edges}
    if(raw.length>=6){
      const names=raw[5]
      if(!editableRegion(raw[4])||!Array.isArray(names)||!names.length||names.length>nodes.length||
        names.some(row=>!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||!row[0]||
          row[0].length>96||typeof row[1]!=='string'||!row[1]||row[1].length>128)||
        new Set(names.map(row=>row[0])).size!==names.length)return
      if(raw.length===7){
        const details=raw[6]
        if((raw[4]>>>8)!==DETAIL_REGION||!Array.isArray(details)||!details.length||details.length>40||
            names.some(row=>!usable(row[0])||!usableName(row[1]))||details.some(row=>!Array.isArray(row)||row.length!==3||
              (row[0]!==0&&row[0]!==1)||!Array.isArray(row[1])||row[1].length<(row[0]?1:2)||
              row[1].length>6||!row[1].every(usable)||!usableName(row[2])))return
        const parents=new Set(names.map(([id])=>JSON.stringify([0,id])))
        let fields=false
        for(const [kind,path] of details){
          const label=JSON.stringify([kind,...path])
          if(parents.has(label))return
          if(path.length>1){
            fields=true
            if(!parents.has(JSON.stringify([kind,...path.slice(0,-1)])))return
          }else if(fields)return
          parents.add(label)
        }
        return {...tile,requestId:raw[4],names,details}
      }
      return {...tile,requestId:raw[4],names}
    }
    return raw.length===5?{...tile,requestId:raw[4]}:tile
  } catch {return}
}
