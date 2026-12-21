import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'

const source=readFileSync(new URL('./stem-pass.ts',import.meta.url),'utf8')
const js=ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022})
let available=false,lost=false,drawn=0,copies=0,radius
const uploads=[]
const gl=new Proxy({
  drawingBufferWidth:640,drawingBufferHeight:480,NO_ERROR:0,
  isContextLost:()=>lost,getError:()=>0,getProgramParameter:()=>true,
  getExtension:()=>null,
  uniform1f(_,value){radius=value},
  uniform4f(_,r,g,b,a){assert.deepEqual([r,g,b,a],[1,0,0,1])},
  bufferSubData(_,offset,data,start,length){uploads.push([offset,start,length])},
  drawArraysInstanced(mode,start,vertices,count){assert.equal(vertices,4);drawn+=count}
},{get:(target,key)=>target[key]??(()=>({}))})
class Canvas{
  getContext(type){
    if(type==='webgl2')return available?gl:null
    return {clearRect(){},fillRect(){},getImageData(){return {data:[255,0,0,255]}}}
  }
}
const env={exports:{},OffscreenCanvas:Canvas}
runInNewContext(js,env)
const {stemPass}=env.exports
assert.equal(stemPass(),null)
available=true
const pass=stemPass()
const ctx={canvas:{width:640,height:480},save(){},restore(){},resetTransform(){},drawImage(){copies++}}
const lines=new Float64Array([1,2,3,4,0,5,6,7,8,1,9,10,11,12,0])
const render=()=>pass.paint(ctx,lines,new Set([0,5,10]),0,0,2,'red',1.7)
assert.equal(render(),true)
assert.equal(radius,1.7)
assert.equal(drawn,2)
assert.equal(render(),true)
assert.equal(uploads.length,1)
lines[10]=8
assert.equal(render(),true)
assert.deepEqual(uploads[1],[16,4,1])
lines[10]=1e9
assert.equal(render(),false)
assert.equal(copies,3)
lost=true
assert.throws(render,/context lost/)
pass.dispose()
console.log('PASS GPU unavailable, instanced stems, dash exclusion, color, DPR stroke, incremental upload, precision fallback and context loss')
