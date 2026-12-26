import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const source=['field-type','noer-sample','noer-schema','noer-export'].map(name=>readFileSync(new URL('./'+name+'.ts',import.meta.url),'utf8').replace(/^import .*$/gm,'')).join('\n')
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
const {exportMongoshScript}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
const field={field:'sku',order:1}
const script=exportMongoshScript({name:'Demo\nsecond line',collections:[{
 id:'c',name:'items',fields:[{name:'sku',type:'string'}],
 indexes:[{kind:'partial',keys:[field],unique:true,partialFilter:'{'},{kind:'hashed',keys:[field],unique:true}],
 shardKey:{fields:[{field:'sku',strategy:'hashed'}],unique:true}
}]})
assert.ok(!script.includes('\nsecond line'))
assert.ok(!script.includes('.createIndex('))
assert.ok(!script.includes('sh.shardCollection('))
assert.match(script,/invalid JSON/)
console.log('PASS invalid partial and hashed indexes, shard keys and multiline comments')
