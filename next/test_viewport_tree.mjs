import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
const source=readFileSync(new URL('./viewport-index.ts',import.meta.url),'utf8')
const js=ts.transpile(source,{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022})
const {ViewportIndex}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
const index=new ViewportIndex(), rows=new Map()
function put(id,x,y){
  const row=rows.get(id)??{id}
  Object.assign(row,{x,y})
  rows.set(id,row)
  index.set(id,row)
}
function check(x,y,w,h){
  const tile=v=>Math.floor(v/512)
  const expected=[...rows.values()].filter(p=>tile(p.x)>=tile(x)&&tile(p.x)<=tile(x+w)&&tile(p.y)>=tile(y)&&tile(p.y)<=tile(y+h))
  assert.deepEqual([...index.near(x,y,x+w,y+h)].map(p=>p.id),expected.map(p=>p.id))
}
function populate(){
  for(let i=0;i<5000;i++)put(i,(i%100-50)*512,(Math.floor(i/100)-25)*512)
}
populate()
check(-5120,-5120,10240,10240)
for(let i=0;i<800;i++){
  put(i,512*(i%32-16),512*(i%42-20)-1)
  put(10000+i,512*(i%80),512*Math.floor(i/80))
  index.delete(4999-i);rows.delete(4999-i)
  if(i%20===0)check(-8192+i,-5120,15400,11300)
}
check(-512,-512,512,512)
check(0,0,18000,10240)
for(const id of rows.keys())index.delete(id)
assert.equal(index.size,0)
rows.clear()
populate()
check(-16384,-8704,8192,8192)
assert.deepEqual([...index.near(-Infinity,-Infinity,Infinity,Infinity)], [...rows.values()])
index.clear()
assert.equal(index.size,0)
console.log('PASS R-tree inclusive cell bounds, mutated rows, movement, splits, deletion, refill and painter order')
rows.clear()
for(let i=0;i<5000;i++)put(i,i%2?512000:0,i*3)
check(-512,-512,51200,51200)
check(-512,-512,51200,51200)
const replacement={id:0,x:1,y:1}
index.set(0,replacement)
assert.equal([...index.near(-512,-512,50688,50688)][0],replacement)
put(2,512000,0)
check(-512,-512,51200,51200)
index.delete(4);rows.delete(4)
check(-512,-512,51200,51200)
index.clear();rows.clear()
check(-512,-512,51200,51200)
console.log('PASS sparse viewport cache, replacement, relocation, deletion and clear')
