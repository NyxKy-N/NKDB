import ts from 'typescript'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
function source(name){
  const text=readFileSync(new URL('./'+name+'.ts',import.meta.url),'utf8')
  return ts.transpileModule(text,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
}
const {extraction}=await import('data:text/javascript;base64,'+Buffer.from(source('field-tree')+'\n'+source('er-extraction').replace(/import .*field-tree.*;/,'')).toString('base64'))
const field={id:'phones',name:'phones',type:'TEXT',multi:true,min:2,max:'5'}
const owner={id:'person',name:'Person',x:10,y:15,attributes:[{id:'pkey',name:'id',key:true},field]}
const model={entities:[owner],relationships:[],locked:[]}
const plan=()=>extraction(model,owner,'phones',en=>en)
owner.candidateKeys=[{members:['phones']}]
assert(plan().error)
delete owner.candidateKeys
const original=structuredClone(model)
const preview=plan()
assert.deepEqual(model,original)
let n=0
const weak=preview.apply(kind=>kind+(++n))
assert.equal(weak.weak,true)
assert.equal(weak.attributes[0].id,'phones')
assert.equal(weak.attributes[0].key,true)
assert.equal(weak.attributes[0].multi,false)
assert.equal(owner.attributes.length,1)
const [a,b]=model.relationships[0].participants
assert.notEqual(a.id,b.id)
assert.deepEqual([a.entityId,a.min,a.max,b.entityId,b.min,b.max],['person',2,'5',weak.id,1,'1'])
console.log('PASS ER extraction preview, references, ID and range preservation')
