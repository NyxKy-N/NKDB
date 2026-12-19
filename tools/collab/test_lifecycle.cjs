const assert = require('node:assert/strict')
const {buildSync} = require('esbuild')
const js = buildSync({entryPoints:[__dirname+'/lifecycle.ts'],bundle:true,format:'cjs',write:false}).outputFiles[0].text
const mod={exports:{}}
new Function('module',js)(mod)
const {Lifecycle}=mod.exports

async function test(){
  const room=new Lifecycle()
  assert.equal(room.phase,'CONNECTING')
  room.network(true,true,false,true)
  assert.equal(room.phase,'SYNCING')
  room.network(true,true,true,false)
  assert.equal(room.phase,'READY')
  let calls=0
  for(let i=0;i<100;i++){
    const run=()=>room.run('sensitive-id',async()=>{calls++;return true})
    const first=run()
    assert.equal(room.phase,'RESTORING')
    assert.equal(first,run())
    assert.throws(()=>room.run('second',async()=>true),/already running/)
    assert.equal(await first,true)
    assert.equal(room.phase,'READY')
  }
  assert.equal(calls,100)
  assert.equal(room.diagnostics().events.length,64)
  assert(!JSON.stringify(room.diagnostics()).includes('sensitive-id'))
  await assert.rejects(room.run('failed',async()=>{throw Error('checkpoint')}),/checkpoint/)
  assert.equal(room.phase,'READY')
  room.network(false,false,true,false)
  assert.equal(room.phase,'OFFLINE')
  room.network(true,false,true,false)
  assert.equal(room.phase,'RECONNECTING')
  const late=room.run('late',async()=>{calls++;return true})
  room.close()
  await assert.rejects(late,{name:'AbortError'})
  assert.equal(calls,100)
  assert.equal(room.phase,'CLOSED')
  assert.throws(()=>room.assertActive(),{name:'AbortError'})
  assert(new Lifecycle().epoch>room.epoch)
  console.log('PASS lifecycle, duplicate restore, failure, cancellation, bounded diagnostics')
}
test().catch(error=>{console.error(error);process.exitCode=1})
