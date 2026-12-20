// Exercise the actual session patcher against a second replica, including
// an ordinary text edit that must not reassign the list order.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const esbuild=require('esbuild')
const source=fs.readFileSync(__dirname+'/session.js','utf8')
const test=`
const doc=new Y.Doc(), replica=new Y.Doc()
const map=doc.getMap('er')
const replicaER=replica.getMap('er')
const metrics={partitionReads:0,partitionHits:0}
const row=partitionReader(replica,metrics)
const paint=()=>read(replicaER,0,true,row)
const before={entities:[{id:'a',name:'A',attributes:[{id:'x'},{id:'y'}]},{id:'b',name:'B'}],
 isas:[{id:'i',childIds:['a','b']}]}
const restored=structuredClone(before)
restored.entities[0].attributes.reverse()
restored.entities.reverse()
restored.isas[0].childIds.reverse()
function verify(expected){
  Y.applyUpdate(replica,Y.encodeStateAsUpdate(doc,Y.encodeStateVector(replica)))
  const value=paint()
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
doc.destroy()
replica.destroy()
`
const script=esbuild.buildSync({stdin:{contents:source+'\n'+test,resolveDir:__dirname},bundle:true,platform:'node',write:false}).outputFiles[0].text
new Function('window','require','assert',script)({},require,assert)
console.log('PASS restored entity, attribute and ISA ordering across two replicas')
