import assert from 'node:assert/strict'
import {gzipSync} from 'node:zlib'
import {assembly,frames} from './transport.js'

// A compressible document with enough variety to exercise multiple frames.
const bytes=new TextEncoder().encode(JSON.stringify(Array.from({length:25000},(_,i)=>({id:i,name:'entry '+i}))))
const parts=await frames(bytes)
assert.ok(parts.length>1&&parts[0][1]===1)
const native=globalThis.DecompressionStream
try{
  for(const decoder of [native,undefined]){
    globalThis.DecompressionStream=decoder
    const input=assembly()
    let payload
    for(const frame of [...parts].reverse())payload=await input.add('member',frame)
    assert.deepEqual(payload,bytes)
  }
  const overflow=gzipSync(new Uint8Array(8000001))
  assert.ok(overflow.length<12000)
  const frame=new Uint8Array(14+overflow.length)
  frame.set([11,1])
  new DataView(frame.buffer).setUint32(6,overflow.length)
  frame.set(overflow,14)
  await assert.rejects(assembly().add('member',frame),/Payload too large/)
}finally{
  globalThis.DecompressionStream=native
}
console.log('PASS reordered gzip fragments with native and fallback decoders and bounded output')
