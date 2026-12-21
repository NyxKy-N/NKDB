import assert from 'node:assert/strict'
import {requestPoint,readPoint,overview,sample,PREVIEW,TILE,REGION} from './overview.ts'

const entities=Array.from({length:5000},(_,i)=>({id:String(i),name:'E'+i,x:100*i,y:-50*i}))
const relationships=entities.slice(1).map((_,i)=>({participants:[{entityId:String(i)},{entityId:String(i+1)}]}))
const model={entities,relationships}
const first=sample(model)
assert.equal(first[0],PREVIEW)
assert.equal(overview(first.subarray(1)).nodes.length,32)
for(const requestId of [undefined,1,0xffffffff]){
  const request=requestPoint(499900,-249950,requestId)
  assert.equal(request[0],REGION)
  assert.equal(request.length,requestId===undefined?9:13)
  const point=readPoint(request.subarray(1))
  assert.equal(point.requestId,requestId)
  const response=sample(model,point)
  assert.equal(response[0],TILE)
  assert.ok(response.length<=4096)
  const payload=response.subarray(1)
  assert.equal(JSON.parse(new TextDecoder().decode(payload)).length,requestId===undefined?4:5)
  const tile=overview(payload)
  assert.equal(tile.requestId,requestId)
  assert.equal(tile.nodes.length,32)
  assert.equal(tile.edges.length,31)
  assert.equal(tile.nodes[0][2],'E4999')
}
for(const id of [0,-1,1.5,2**32,null,'23']){
  assert.equal(requestPoint(0,0,id),undefined)
  const payload=JSON.stringify([5000,0,[[0,0,'a']],[],id])
  assert.equal(overview(new TextEncoder().encode(payload)),undefined)
}
for(const size of [0,4,9,10,11,12,13])assert.equal(readPoint(new Uint8Array(size)),undefined)
console.log('PASS tagged and legacy previews, near and distant regions, malformed identifiers')

const tagged=sample(model,{x:0,y:0,requestId:0x4e4b0001})
assert.equal(overview(first.subarray(1)).names,undefined)
assert.deepEqual(overview(tagged.subarray(1)).names[0],['0','E0'])
const forged=JSON.parse(new TextDecoder().decode(tagged.subarray(1)))
forged[5][0][1]='x'.repeat(129)
assert.equal(overview(new TextEncoder().encode(JSON.stringify(forged))),undefined)

entities[0].attributes=[{id:'field',name:'Name',children:[{id:'leaf',name:'Family'}]}]
Object.assign(relationships[0],{id:'r',name:'Teaches',attributes:[{id:'term',name:'Term'}]})
const details=sample(model,{x:0,y:0,requestId:0x4e4b8201})
assert.ok(details.length<=4096)
const content=overview(details.subarray(1))
assert.deepEqual(content.details,[[1,['r'],'Teaches'],[0,['0','field'],'Name'],[0,['0','field','leaf'],'Family'],[1,['r','term'],'Term']])
for(const bad of [[0,['0'],'Invalid'],[1,[],'Bad'],[2,['r'],'Bad'],[0,['0',null],'Bad'],[1,['r'],''],
                  [0,['0','field'],'Duplicate'],[0,['0','x','leaf'],'Orphan'],[0,['other','x'],'Wrong region']]){
  const payload=JSON.parse(new TextDecoder().decode(details.subarray(1)))
  payload[6].push(bad)
  assert.equal(overview(new TextEncoder().encode(JSON.stringify(payload))),undefined)
}
assert.equal(overview(sample(model,{x:0,y:0,requestId:0x4e4b8101}).subarray(1)).details,undefined)
console.log('PASS detail tiles, bounds and compatibility with entity-only readers')
