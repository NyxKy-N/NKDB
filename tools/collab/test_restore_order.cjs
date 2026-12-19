// Exercise the actual session patcher against a second replica, including
// an ordinary text edit that must not reassign the list order.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const esbuild=require('esbuild')
const source=fs.readFileSync(__dirname+'/session.js','utf8')
const test=`
const doc=new Y.Doc(), replica=new Y.Doc()
const map=doc.getMap('er')
const before={entities:[{id:'a',name:'A',attributes:[{id:'x'},{id:'y'}]},{id:'b',name:'B'}],
 isas:[{id:'i',childIds:['a','b']}]}
const restored=structuredClone(before)
restored.entities[0].attributes.reverse()
restored.entities.reverse()
restored.isas[0].childIds.reverse()
function verify(expected){
  Y.applyUpdate(replica,Y.encodeStateAsUpdate(doc,Y.encodeStateVector(replica)))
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
doc.transact(()=>patch(map,renamed,before,true))
verify(before)
doc.destroy()
replica.destroy()
`
const script=esbuild.buildSync({stdin:{contents:source+'\n'+test,resolveDir:__dirname},bundle:true,platform:'node',write:false}).outputFiles[0].text
new Function('window','require','assert',script)({},require,assert)
console.log('PASS restored entity, attribute and ISA ordering across two replicas')
