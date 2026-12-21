const assert=require('node:assert/strict')
const ts=require('typescript')
const fs=require('node:fs')
const vm=require('node:vm')
const root={dataset:{},style:{setProperty(){},removeProperty(){}},toggleAttribute(){},removeAttribute(){}}
let delay,frame
const window=Object.assign(new EventTarget(),{setTimeout(fn,ms){assert.equal(ms,3000);delay=fn;return 1}})
const document=Object.assign(new EventTarget(),{documentElement:root,hidden:false})
const env=vm.createContext({window,document,matchMedia:()=>new EventTarget(),navigator:{hardwareConcurrency:12,deviceMemory:8},
  localStorage:{getItem:()=>null},requestAnimationFrame(fn){frame=fn;return 2},
  cancelAnimationFrame(id){if(id===2)frame=null},clearTimeout(id){if(id===1)delay=null}})
function load(name){
  const js=ts.transpile(fs.readFileSync(__dirname+'/'+name+'.ts','utf8'),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022})
  const out={}
  vm.runInContext('(function(exports,require){'+js+'})',env)(out,load)
  return out
}
const p=load('motion-policy').policy(()=>{})
p.mount()
assert.equal(root.dataset.motion,'full')
p.slow()
assert.equal(root.dataset.motion,'balanced')
delay()
frame(10)
frame(55)
assert.equal(frame,null)
delay()
for(let i=1;i<=23;i++)frame(100+i*16)
assert.equal(root.dataset.motion,'balanced')
frame(484)
assert.equal(root.dataset.motion,'full')
p.scene(2500)
assert.equal(root.dataset.motion,'reduced')
p.slow()
document.hidden=true
document.dispatchEvent(new Event('visibilitychange'))
assert.equal(delay,null)
document.hidden=false
document.dispatchEvent(new Event('visibilitychange'))
delay()
p.unmount()
assert.equal(frame,null)
assert.equal(root.dataset.motion,undefined)
console.log('PASS adaptive motion recovery, visibility and teardown')

p.mount()
p.reset()
root.dataset.roomStatic='1'
window.dispatchEvent(new Event('nk:room-motion'))
assert.equal(root.dataset.nkMotion,'off')
assert.equal(p.ms(300),0)
p.scene(3000)
p.slow()
assert.equal(root.dataset.nkMotion,'off')
delete root.dataset.roomStatic
window.dispatchEvent(new Event('nk:room-motion'))
assert.equal(root.dataset.nkMotion,'reduced')
p.reset()
assert.equal(root.dataset.nkMotion,'full')
p.unmount()
console.log('PASS room motion override and adaptive restore')
