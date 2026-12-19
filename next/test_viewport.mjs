import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
const source=readFileSync(new URL('./viewport-index.ts',import.meta.url),'utf8')
const js=ts.transpile(source,{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022})
const {ViewportIndex}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))

const index=new ViewportIndex()
const expected=new Map()
function put(id,x,y){
  const item={id,x,y}
  expected.set(id,item)
  index.set(id,item)
}
function verify(x,y,w,h){
  const inside=p=>p.x>=x&&p.y>=y&&p.x<=x+w&&p.y<=y+h
  assert.deepEqual([...index.near(x,y,x+w,y+h)].filter(inside),[...expected.values()].filter(inside))
}
for(let id=0;id<25000;id++)put(id,(id%250-125)*160,(Math.floor(id/250)-50)*115)
verify(-20000,-5750,40000,11500)
for(let i=0;i<100;i++){
  put(i,i-512,0)
  put(24999-i,-512,512)
  verify(-512,-512,1024,1024)
  index.delete(i)
  expected.delete(i)
}
verify(-512,-512,1024,1024)
index.clear()
assert.equal([...index.near(-Infinity,-Infinity,Infinity,Infinity)].length,0)
console.log('PASS 25000 anchors, negative coordinates, tile boundaries, drag, order, delete and clear')
import {runInNewContext} from 'node:vm'
const dimensions=readFileSync(new URL('./dimensions.ts',import.meta.url),'utf8')
const moduleExports={}
runInNewContext(ts.transpile(dimensions,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),
  {exports:moduleExports,window:{},document:{}})
const {captionAnchor}=moduleExports
for(const [w,h] of [[34,18],[18,18],[12,12]]){
  const at=(d,badge=false)=>captionAnchor(d,w,h,badge,13,2)
  assert.equal(at('up').y,-at('down').y)
  assert.equal(at('left').x,-at('right').x)
  assert.equal(at('left').align,'end')
  assert.equal(at('right').align,'start')
  assert.ok(at('left').x < -w/2)
  assert.ok(at('up').y < -h/2)
  assert.ok(at('up',true).y > h/2)
  assert.ok(at('down',true).y < -h/2)
}
console.log('PASS composite, ordinary and child anchors and independent badges without layout APIs')
