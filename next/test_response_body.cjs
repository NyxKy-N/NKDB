const assert=require('node:assert/strict')
const build=require('esbuild').buildSync({entryPoints:[require('path').join(__dirname,'response-body.ts')],write:false,bundle:true,format:'cjs'})
const mod={exports:{}}
new Function('module','exports',build.outputFiles[0].text)(mod,mod.exports)
const read=r=>mod.exports.boundedBody(r,4,status=>Object.assign(Error(),{status}))
;(async()=>{
  assert.equal(await (await read(new Response('abcd'))).text(),'abcd')
  let cancelled=false
  const body=new ReadableStream({start(c){c.enqueue(new Uint8Array(2));c.enqueue(new Uint8Array(3))},cancel(){cancelled=true}})
  await assert.rejects(read(new Response(body)),{status:413})
  assert.ok(cancelled)
  assert.ok(!body.locked)
  await assert.rejects(read(new Response(null)),{status:422})
  console.log('PASS bounded response, missing length, cancellation and unlock')
})()
