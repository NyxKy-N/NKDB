import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'

const source=readFileSync(new URL('./edge-raster.ts',import.meta.url),'utf8')
const js=ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022})
class Path2D { count=0; moveTo(){} lineTo(){this.count++} }
const env={exports:{},Path2D}
runInNewContext(js,env)
const order=[],clear=[]
const ctx=new Proxy({
  stroke(p){if(p.count)order.push(['cpu',this.strokeStyle,p.count])},
  clearRect(...args){clear.push(args)}
},{get:(obj,key)=>obj[key]??(()=>{})})
const canvas={width:800,height:600,getContext:()=>ctx}
const render=env.exports.rasterWorker(canvas,()=>({
  dispose(){},paint(ctx,lines,group,x,y,s,color,width,i){
    if(i===3)return false
    order.push(['gpu',color,group.size])
    return true
  }
}))
const lines=new Float64Array(5*640)
for(let i=0;i<640;i++)lines.set([5,5,25,25,i%5],5*i)
const ink=Array.from({length:5},(_,i)=>({stroke:'color'+i,width:2,alpha:1,dash:i===1?[5,4]:undefined}))
const data={view:{x:0,y:0,s:1},ratio:1,w:800,h:600,ink,fast:true}
const v={bounds:[30,30,40,40],path:'M32,32 L38,38',fill:'none',stroke:'none'}
render({...data,lines,vectors:[v]})
assert.deepEqual(order,['gpu','cpu','gpu','cpu','gpu'].map((k,i)=>[k,'color'+i,128]))
render({...data,fast:false,changedVectors:[[0,{...v,bounds:[70,70,80,80]}]]})
assert.deepEqual(clear.at(-1),[28,28,54,54])
render({...data,fast:false,changedVectors:[[0,{...v,bounds:[0,0,800,600]}]]})
assert.deepEqual(clear.at(-1),[0,0,800,600])
order.length=0
render({...data,lines,pairedRoutes:true,fast:false})
assert.deepEqual(order.find(x=>x[1]==='color3'),['cpu','color3',256])
console.log('PASS route GPU ordering, dashed and failed GPU fallback, vector dirty union and full fallback')
