// Exercise the actual session patcher against a second replica, including
// an ordinary text edit that must not reassign the list order.
const assert=require('node:assert/strict')
const esbuild=require('esbuild')
const test=`
import * as Y from 'yjs'
import {partitionReader,read,snapshotEditor,initialSnapshot} from './model-read.ts'
import {patch} from './model-patch.ts'
import {sameSnapshot} from './snapshot.ts'
assert.ok(sameSnapshot({a:1,b:[{c:'x'}]},{b:[{c:'x'}],a:1}))
assert.ok(!sameSnapshot({x:undefined},{y:undefined}))
assert.ok(!sameSnapshot({x:1,y:2},{x:1}))

// Wire defaults must round-trip without aliasing explicit edits. Check
// the pre-partition protocol's original 8 MB cap on a full grid.
{
  const host=new Y.Doc(), guest=new Y.Doc()
  const labels={labelX:0,labelY:0,labelDir:''}
  const entities=Array.from({length:2500},(_,i)=>({id:'e'+i,name:'Table'+i,type:'entity',
    x:420*(i%15),y:300*Math.floor(i/15),weak:false,fks:[],
    attributes:Array.from({length:5},(_,j)=>({...labels,id:'f'+i+'_'+j,name:'field'+j,
      type:'AUTO',key:false,partial:false,multi:false,min:0,nocard:false,composite:false,
      x:null,y:null,ox:null,oy:null,children:[]}))}))
  const relationships=[]
  for(let i=0;i<entities.length;i++)for(const step of [1,15]){
    if(i+step>=entities.length||step===1&&i%15===14)continue
    const id='r'+i+'_'+step
    relationships.push({id,name:'Link'+i,type:'relationship',x:i*15,y:i*7,attributes:[],
      participants:[i,i+step].map(n=>({...labels,id:id+'p'+n,bendX:0,bendY:0,role:'',min:0,max:'N',entityId:'e'+n}))})
  }
  const input={entities,relationships}
  const root=host.getMap('er')
  host.transact(()=>patch(root,{},input,false,true))
  const wire=Y.encodeStateAsUpdate(host)
  assert.equal(relationships.length,4818)
  assert.ok(wire.length+41<=8000000)
  Y.applyUpdate(guest,wire)
  assert.ok(sameSnapshot(input,read(guest.getMap('er'))))
  const changed=structuredClone(input)
  changed.entities[0].attributes[0].key=true
  delete changed.entities[1].attributes[0].x
  host.transact(()=>patch(root,input,changed))
  Y.applyUpdate(guest,Y.encodeStateAsUpdate(host,Y.encodeStateVector(guest)))
  assert.ok(sameSnapshot(changed,read(guest.getMap('er'))))
  host.transact(()=>patch(root,changed,input,true))
  assert.ok(sameSnapshot(input,read(root)))
  host.destroy();guest.destroy()
}

const doc=new Y.Doc(), replica=new Y.Doc()
const map=doc.getMap('er')
const replicaER=replica.getMap('er')
const metrics={partitionReads:0,partitionHits:0}
const row=partitionReader(replica,metrics)
const paint=()=>read(replicaER,0,true,row)
const normalized=partitionReader(replica,{partitionReads:0,partitionHits:0},true)
const immutable=()=>read(replicaER,0,true,normalized)
const before={entities:[{id:'a',name:'A',attributes:[{id:'x'},{id:'y'}]},{id:'b',name:'B'}],
 isas:[{id:'i',childIds:['a','b']}]}
const restored=structuredClone(before)
restored.entities[0].attributes.reverse()
restored.entities.reverse()
restored.isas[0].childIds.reverse()
function verify(expected){
  Y.applyUpdate(replica,Y.encodeStateAsUpdate(doc,Y.encodeStateVector(replica)))
  const value=paint()
  const frozen=immutable()
  const owner=frozen.entities.find(e=>e.id==='a')
  assert.ok(Object.isFrozen(owner)&&Object.isFrozen(owner.attributes[0]))
  assert.deepEqual(JSON.parse(JSON.stringify(frozen)),expected)
  const baseline={annotations:[],locked:[],...frozen}
  const view=structuredClone(baseline)
  const handed={...frozen,entities:frozen.entities.slice()}
  const first=initialSnapshot(view,handed)
  assert.ok(sameSnapshot(first,view))
  assert.equal(first.entities[0],frozen.entities[0])
  // An adapter may shallow-freeze a repaired row but retain mutable fields.
  const repaired=Object.freeze(structuredClone(owner))
  const independent=initialSnapshot({entities:[structuredClone(owner)]},{entities:[repaired]})
  repaired.attributes[0].name='changed after handoff'
  assert.deepEqual(independent.entities[0],owner)
  handed.entities.pop()
  assert.equal(first.entities.length,view.entities.length)
  assert.equal(snapshotEditor(view,baseline),baseline)
  const updated=view.entities.findIndex(e=>e.id==='a')
  view.entities[updated].attributes[0].name='editor change'
  const next=snapshotEditor(view,baseline)
  assert.notEqual(next.entities[updated],baseline.entities[updated])
  assert.equal(next.entities[1-updated],baseline.entities[1-updated])
  view.entities[updated].attributes[0].name='later change'
  assert.equal(next.entities[updated].attributes[0].name,'editor change')
  view.entities.reverse()
  assert.deepEqual(snapshotEditor(view,next).entities,view.entities)
  view.entities.pop()
  assert.deepEqual(snapshotEditor(view,next).entities,view.entities)
  assert.deepEqual(JSON.parse(JSON.stringify(value)),expected)
  // Simulate normalization and local edits to a borrowed UI copy.
  value.entities.find(e=>e.id==='a').attributes[0].name='local'
  assert.deepEqual(JSON.parse(JSON.stringify(paint())),expected)
  for(const d of [doc,replica])assert.deepEqual(JSON.parse(JSON.stringify(read(d.getMap('er')))),expected)
}
doc.transact(()=>patch(map,{},before))
verify(before)
doc.transact(()=>patch(map,before,restored,true))
verify(restored)
const renamed=structuredClone(restored)
renamed.entities[1].name='Updated'
doc.transact(()=>patch(map,restored,renamed))
verify(renamed)
const nested=structuredClone(renamed)
nested.entities[1].attributes[1].name='Text'
const count=metrics.partitionReads
doc.transact(()=>patch(map,renamed,nested))
verify(nested)
nested.entities[1].attributes[1].name='Text 2'
doc.transact(()=>map.get('entities').get('a').get('attributes').get('x').get('name').insert(4,' 2'))
verify(nested)
assert.equal(metrics.partitionReads-count,2)
assert.ok(metrics.partitionHits>metrics.partitionReads)
doc.transact(()=>patch(map,nested,before,true))
verify(before)
// Sparse patches preserve concurrent sibling edits. An immutable cache
// must invalidate even on nested changes, and never leak a caller's edits.
const bulk = {entities:Array.from({length:160},(_,i)=>({id:'node'+i,name:'N'+i,attributes:[{id:'a'+i,name:'old'}]})),
  relationships:Array.from({length:128},(_,i)=>({id:'rel'+i,name:'link'+i}))}
doc.transact(()=>patch(map,before,bulk,true))
function populate(){
  Y.applyUpdate(replica,Y.encodeStateAsUpdate(doc,Y.encodeStateVector(replica)))
  return immutable()
}
const full=populate()
assert.ok(Object.isFrozen(full.entities[127].attributes))
assert.ok(Object.isFrozen(full.entities[127].attributes[0]))
assert.ok(!Object.isFrozen(full.entities))
full.relationships.splice(2,1)
full.entities[5]={id:'edited'}
assert.equal(immutable().entities[5].id,'node5')
assert.equal(immutable().relationships.length,128)
const single={...bulk,entities:bulk.entities.slice()}
single.entities[127]={...single.entities[127],name:'renamed'}
doc.transact(()=>patch(map,bulk,single))
assert.equal(populate().entities[127].name,'renamed')
const after={...single,entities:[...single.entities,{id:'added',name:'new'}]}
doc.transact(()=>patch(map,single,after))
assert.equal(populate().entities[160].id,'added')
doc.transact(()=>map.get('entities').get('node42').get('attributes').get('a42').get('name').insert(3,'!'))
assert.equal(populate().entities[42].attributes[0].name,'old!')
doc.transact(()=>patch(map,after,single))
assert.equal(populate().entities.length,160)
assert.equal(immutable().entities[42].attributes[0].name,'old!')
doc.destroy()
replica.destroy()
`
const script=esbuild.buildSync({stdin:{loader:'ts',contents:test,resolveDir:__dirname},bundle:true,platform:'node',write:false}).outputFiles[0].text
new Function('require','assert',script)(require,assert)
console.log('PASS restored entity, attribute and ISA ordering across two replicas')
