import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'

const source=readFileSync(new URL('./edges.ts',import.meta.url),'utf8')
const js=ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022})
let worker,scheduled,watchdog,shown=0,closed=0,disconnected=0,terminated=0
class Worker extends EventTarget {
  constructor(){super();worker=this}
  postMessage(job){this.job=job}
  terminate(){terminated++}
  reply({seq,revision}){
    this.onmessage({data:{seq,revision,bitmap:{width:640,height:480,close(){closed++}}}})
  }
}
class Observer {observe(){} disconnect(){disconnected++}}
class Path2D {moveTo(){} lineTo(){}}
const noop=()=>{}
const layers=[]
const context={resetTransform:noop,setTransform:noop,setLineDash:noop,clearRect:noop,stroke:noop}
const element=()=>({
  style:{},dataset:{},setAttribute:noop,addEventListener:noop,removeEventListener:noop,remove:noop,
  getContext:type=>type==='bitmaprenderer'?{transferFromImageBitmap(){shown++}}:context
})
const raster={exports:{},Path2D}
runInNewContext(ts.transpile(readFileSync(new URL('./edge-raster.ts',import.meta.url),'utf8'),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),raster)
const env={
  exports:{},require:()=>({...raster.exports,currentProfile:()=>'auto',stemPass:()=>null,size:()=>({w:160,h:48}),edgePoint:a=>({x:a.x,y:a.y})}),Worker,Path2D,URL,Blob,devicePixelRatio:1,
  document:{baseURI:"http://localhost/",createElement(type){const el=element();if(type==='canvas')layers.push(el);return el}},
  window:{addEventListener:noop,removeEventListener:noop,Worker,Path2D,OffscreenCanvas:true,setTimeout(fn){watchdog=fn;return 1}},
  clearTimeout(){watchdog=null},requestAnimationFrame(fn){scheduled=fn;return 1},cancelAnimationFrame(){scheduled=null},
  ResizeObserver:class extends Observer {
    constructor(fn){super();env.onResize=fn}
  },MutationObserver:Observer,getComputedStyle:()=>({getPropertyValue:()=>'black'})
}
runInNewContext(js,env)
const host={...element(),isConnected:true,clientWidth:640,clientHeight:480,append:noop,prepend:noop}
const edge={id:'erEdges',removeAttribute:noop,setAttribute:noop,hasAttribute:()=>false}
const layer=env.exports.mountEdges(host,edge,()=>({x:0,y:0,s:1}))
const update=x=>layer.update({a:{p1:{x,y:0},p2:{x:50,y:50},cls:'attr'}})
function tick(){const fn=scheduled;scheduled=null;fn()}
update(1);tick()
const first=worker.job
update(2)
worker.reply(first)
assert.equal(shown,0)
tick()
const second=worker.job
assert.equal(second.patch[1],2)
const timeout=watchdog
worker.reply(first)
assert.equal(watchdog,timeout)
worker.reply(second)
assert.equal(shown,1)
assert.equal(closed,3)
update(3);tick()
const last=worker.job
watchdog()
assert.equal(terminated,1)
assert.equal(layers[0].width,0)
tick()
assert.equal(layers[1].dataset.edgeRenderer,'local')
worker.reply(last)
assert.equal(shown,1)
assert.equal(closed,4)
layer.destroy();layer.destroy()
assert.equal(disconnected,2)
assert.equal(layers[1].width,0)
assert.equal(scheduled,null)
console.log('PASS stale model, duplicate frame, timeout, local recovery, late bitmap release and idempotent destroy')

// A slower worker must continue to present full route rebuilds during a
// gesture, but a reply from an old gesture cannot replace the final frame.
let gesture={}
const stream=env.exports.mountEdges(host,edge,()=>({x:0,y:0,s:1}),()=>gesture)
const route=x=>stream.update({},[{from:'r',field:{entityId:'e'},p1:{x,y:0},p2:{x:50,y:50}}])
route(0);tick()
for(let x=1;x<=8;x++){
  const sent=worker.job
  route(x)
  worker.reply(sent)
  assert.equal(shown,1+x)
  tick()
  assert.equal(worker.job.lines[0],x)
}
gesture=null
route(9)
worker.reply(worker.job)
assert.equal(shown,9)
tick()
worker.reply(worker.job)
assert.equal(shown,10)
stream.destroy()
console.log('PASS continuous full-route drag, trailing update and stale gesture rejection')

// An empty entity should require only a single changed route, immediately.
gesture={}
const plain=env.exports.mountEdges(host,edge,()=>({x:0,y:0,s:1}),()=>gesture)
const field={id:'p',entityId:'e'}
const segment={from:'r',field,p1:{x:0,y:0},p2:{x:50,y:50},
  fromBox:{x:80,y:24,w:160,h:48},toBox:{x:280,y:64,w:160,h:48}}
plain.update({},[segment])
tick()
worker.reply(worker.job)
const entity={id:'e',name:'E',x:200,y:40,attributes:[]}
const model={entities:[entity],relationships:[{name:'R',x:0,y:0,participants:[field]}]}
assert.equal(plain.moveEntity({model:entity,id:'e',ntype:'entity'},model,{},new WeakMap(),{},noop,x=>x,noop),true)
plain.flushDrag()
assert.equal(scheduled,null)
assert.equal(worker.job.lines,undefined)
assert.equal(worker.job.patch[3],280)
const outstanding=worker.job
entity.x=238
assert.equal(plain.moveEntity({model:entity,id:'e',ntype:'entity'},model,{},new WeakMap(),{},noop,x=>x,noop),true)
assert.equal(worker.job,outstanding)
worker.reply(outstanding)
assert.equal(scheduled,null)
assert.notEqual(worker.job,outstanding)
assert.equal(worker.job.patch[3],318)
worker.reply(worker.job)
// A relationship drag moves the first endpoint while keeping the entity
// endpoint fixed. Curves and identifying keys require the full scene path.
const relation={id:'r',name:'R',x:37,y:20,participants:[field],attributes:[]}
model.relationships=[relation]
const move=()=>plain.moveEntity({model:relation,id:'r',ntype:'relationship'},model,{},new WeakMap(),{},noop,x=>x,noop)
assert.equal(move(),true)
plain.flushDrag()
assert.equal(worker.job.lines,undefined)
assert.deepEqual(Array.from(worker.job.patch).slice(1,5),[117,44,280,64])
worker.reply(worker.job)
segment.external=true
assert.equal(move(),false)
delete segment.external
field.bendX=25
assert.equal(move(),false)
delete field.bendX
model.relationships=[]
assert.equal(move(),false)
plain.destroy()
console.log('PASS plain entity immediate incident patch')

// Committing a large scene should keep all unchanged slots. Changing the
// destination in place must rebuild the index even with identical geometry.
const dense=env.exports.mountEdges(host,edge,()=>({x:0,y:0,s:1}))
const links=Array.from({length:600},(_,i)=>({...segment,from:'r'+i,
  field:{id:'p'+i,entityId:'e'+i},total:false}))
dense.update({},links)
tick()
assert.equal(worker.job.lines.length,3000)
worker.reply(worker.job)
const moved=links.map(link=>({...link,p1:{...link.p1},p2:{...link.p2}}))
moved[499].p2.x=475
moved[499].total=true
dense.update({},moved)
tick()
assert.equal(worker.job.lines,undefined)
assert.equal(worker.job.patch.length,6)
assert.equal(worker.job.patch[0],499*5)
assert.equal(worker.job.patch[3],475)
assert.equal(worker.job.patch[5],3)
worker.reply(worker.job)
dense.update({},moved.map(link=>({...link})))
assert.equal(scheduled,null)
moved[499].field.entityId='e37'
dense.update({},moved)
tick()
assert.equal(worker.job.lines.length,3000)
worker.reply(worker.job)
dense.destroy()
console.log('PASS dense reconciliation, changed cardinality and retargeted participant')

// Each shrink outruns the worker and exposes pixels outside its overscan.
// The common area must stay visible and update before the last wheel event.
let camera={x:0,y:0,s:1}
let held=null,trim
const timeoutFn=env.window.setTimeout
env.window.setTimeout=(fn,ms)=>{
  if(ms===180||ms===120){trim=fn;return 2}
  return timeoutFn(fn,ms)
}
const zoom=env.exports.mountEdges(host,edge,()=>camera,()=>held)
const surface=layers.at(-1)
const scene=x=>zoom.update({a:{p1:{x,y:0},p2:{x:50,y:50},cls:'attr'}})
scene(1);tick();worker.reply(worker.job)
const baseline=shown
camera={x:160,y:120,s:.5}
zoom.view()
assert.equal(surface.hidden,false)
assert.equal(surface.style.transform,'translate(160px,120px) scale(0.5)')
tick()
const lagged=worker.job
camera={x:240,y:180,s:.25}
zoom.view()
worker.reply(lagged)
assert.equal(shown,baseline+1)
assert.equal(surface.style.transform,'translate(128px,96px) scale(0.5)')
tick();worker.reply(worker.job)
assert.equal(surface.style.transform,'translate(-64px,-48px) scale(1)')
assert.equal(shown,baseline+2)
camera={x:160,y:120,s:.5}
zoom.view();tick()
const outdated=worker.job
scene(99)
camera={x:240,y:180,s:.25}
zoom.view();worker.reply(outdated)
assert.equal(shown,baseline+2)
tick();worker.reply(worker.job)
assert.equal(shown,baseline+3)
assert.equal(surface.hidden,false)
held={}
trim()
assert.equal(scheduled,null)
held=null
trim()
tick();worker.reply(worker.job)
assert.equal(worker.job.w,640)
assert.equal(worker.job.h,480)
// A splitter must not invalidate every in-flight frame as the host resizes.
const prior=shown
host.clientWidth=714;env.onResize();tick()
const smaller=worker.job
host.clientWidth=782;env.onResize()
assert.equal(surface.hidden,false)
worker.reply(smaller)
assert.equal(shown,prior+1)
assert.equal(surface.style.width,'714px')
tick()
assert.equal(worker.job.w,782)
worker.reply(worker.job)
assert.equal(surface.style.width,'782px')
assert.equal(surface.hidden,false)
const priorStops=terminated
const failedWorker=worker
failedWorker.dispatchEvent(new Event('messageerror'))
assert.equal(terminated,priorStops+1)
failedWorker.dispatchEvent(new Event('messageerror'))
assert.equal(terminated,priorStops+1)
zoom.destroy()
console.log('PASS live zoom-out reprojection, final correction and stale scene rejection')
