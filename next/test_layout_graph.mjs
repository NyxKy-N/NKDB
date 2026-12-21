import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
async function load(name){
  const js=ts.transpile(readFileSync(new URL('./'+name+'.ts',import.meta.url),'utf8'),{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022})
  return import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
}
const {plan}=await load('layout-plan')
const {detour}=await load('orthogonal')
const entities=['child','root','grand','locked'].map((id,i)=>({id,x:500*i,y:40}))
const geo=Object.fromEntries(entities.map(({id})=>[id,{w:160,h:48}]))
const model={entities,relationships:[],locked:[{id:'locked'}],isas:[
  {parentId:'root',childIds:['child']},{parentId:'child',childIds:['grand']}]}
function run(selected=[]){return plan({model:structuredClone(model),mode:'hierarchy',geo,selected,spacing:1},()=>assert.fail())}
const rows=run()
assert.deepEqual(rows,run())
assert.equal(rows.length,3)
const levels=Object.fromEntries(rows.map(n=>[n.id,n.y]))
assert.ok(levels.root<levels.child && levels.child<levels.grand)
assert.deepEqual(run(['child']).map(n=>n.id),['child'])
model.isas.push({parentId:'grand',childIds:['root']})
assert.equal(run().length,3)
const a={x:0,y:0},b={x:400,y:0},box={x:180,y:0,w:60,h:90}
const blocked=(p,q)=>Math.max(p.x,q.x)>=138&&Math.min(p.x,q.x)<=222&&Math.max(p.y,q.y)>=-57&&Math.min(p.y,q.y)<=57
const path=detour(a,b,[box],blocked)
assert.deepEqual(path[0],a)
assert.deepEqual(path.at(-1),b)
for(let i=1;i<path.length;i++){
  const p=path[i-1],q=path[i]
  assert.ok((p.x===q.x||p.y===q.y)&&!blocked(p,q))
}
assert.equal(detour(a,b,[box],()=>true),undefined)
console.log('PASS layered layout, cycles, locks, selection and obstacle detours')
