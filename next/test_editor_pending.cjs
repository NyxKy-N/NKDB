const assert=require('node:assert/strict')
const build=require('esbuild').buildSync({entryPoints:[require('path').join(__dirname,'editor-pending.ts')],write:false,bundle:true,format:'cjs'})
const mod={exports:{}},win=new EventTarget(),doc=new EventTarget(),timers=new Map()
let id=0,now=0
win.setTimeout=(fn,ms)=>{timers.set(++id,{fn,ms});return id}
const run=ms=>{
  for(const [key,t] of timers)if(t.ms===ms){timers.delete(key);t.fn()}
}
new Function('module','exports','window','document','clearTimeout','performance',build.outputFiles[0].text)(mod,mod.exports,win,doc,key=>timers.delete(key),{now:()=>now})
const {editorPending,editorHistory}=mod.exports
let guest=false,writes=0,steps=0,fail=false
const view={x:1,y:0,s:1}
const drafts=editorPending(()=>guest,()=>{writes++;return !fail},()=>view)
drafts.schedule()
drafts.schedule()
assert.equal(timers.size,1)
win.dispatchEvent(new Event('nkdb:flush'))
run(200)
assert.equal(writes,1)
doc.dispatchEvent(new Event('freeze'))
assert.equal(writes,1)
view.x=5
win.dispatchEvent(new Event('pagehide'))
assert.equal(writes,2)
drafts.schedule()
guest=true
run(200)
guest=false
drafts.flush()
assert.equal(writes,2)
drafts.schedule()
drafts.cancel()
run(200)
assert.equal(writes,2)
fail=true
drafts.schedule()
run(200)
fail=false
drafts.flush()
assert.equal(writes,4)
drafts.schedule()
drafts.dispose()
drafts.schedule()
win.dispatchEvent(new Event('hashchange'))
run(200)
assert.equal(writes,5)
assert.equal(timers.size,0)
const history=editorHistory(()=>steps++)
history.schedule()
history.schedule()
history.finish()
history.finish()
run(500)
assert.equal(steps,1)
history.schedule()
history.commit()
run(500)
assert.equal(steps,2)
history.schedule()
history.cancel()
run(500)
assert.equal(steps,2)
history.schedule()
run(500)
assert.equal(steps,3)
console.log('PASS pending draft coalescing, suspension, view retention, guest guard, retry, teardown and history order')
let persisted=0
const continuous=editorPending(()=>false,()=>{persisted++})
for(now=0;now<=3000;now+=100)continuous.schedule()
assert.equal(persisted,2)
continuous.dispose()
assert.equal(persisted,3)
assert.equal(timers.size,0)
