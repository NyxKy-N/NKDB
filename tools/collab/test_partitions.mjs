import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {buildSync} from 'esbuild'
import {fileURLToPath} from 'node:url'
import {assembly,frames,waitForDrain} from './transport.ts'

const file=fileURLToPath(new URL('./partitions.ts',import.meta.url))
const bundled=buildSync({entryPoints:[file],bundle:true,format:'esm',write:false})
const {partitions,OFFER,ACCEPT,REPAIR}=await import('data:text/javascript;base64,'+
    Buffer.from(bundled.outputFiles[0].contents).toString('base64'))
// A slow data channel needs just one drain listener per burst. Do not
// change any threshold configured by the transport library.
const channel=Object.assign(new EventTarget(),{readyState:'open',bufferedAmount:300000,bufferedAmountLowThreshold:0})
const drains=Array.from({length:10},()=>waitForDrain(channel))
assert.equal(new Set(drains).size,1)
channel.bufferedAmount=100000
channel.dispatchEvent(new Event('bufferedamountlow'))
await Promise.all(drains)
assert.equal(channel.bufferedAmountLowThreshold,0)
channel.bufferedAmount=400000
const closing=waitForDrain(channel)
assert.notEqual(closing,drains[0])
channel.readyState='closed'
channel.dispatchEvent(new Event('close'))
await closing

const mailbox=[]
const incoming=assembly()
const session=partitions((to,packet)=>mailbox.push([to,packet]),incoming.missing)
let legacy=0
session.offer('modern',()=>legacy++)
session.offer('modern',()=>legacy++)
assert.deepEqual(mailbox.shift(),['modern',Uint8Array.of(OFFER)])
assert.equal(mailbox.length,0)
assert.equal(session.accept('modern'),true)
assert.equal(session.accept('modern'),false)
session.request('modern')
assert.deepEqual(mailbox.shift(),['modern',Uint8Array.of(ACCEPT)])
session.offer('old',()=>legacy++)
session.offer('closed',()=>legacy++)
session.release('closed')
mailbox.length=0
// Missing first and middle fragments. Reversed delivery and duplicates
// should not expose partial state or trigger a full resync.
const bytes=crypto.getRandomValues(new Uint8Array(64000))
const parts=await frames(bytes)
const id=new DataView(parts[0].buffer).getUint32(2)
const progress=[]
const probe=assembly()
const track=(...args)=>progress.push(args)
const malformed=parts[0].slice()
malformed[1]=2
await probe.add('peer',malformed,track)
assert.equal(probe.missing('peer',id),undefined)
assert.equal(progress.length,0)
await probe.add('peer',parts[0],track)
await probe.add('peer',parts[0],track)
assert.deepEqual(progress,[[id,false,false]])
await probe.add('second',parts[0])
probe.release('peer')
assert.equal(probe.missing('peer',id),undefined)
assert.equal(probe.missing('second',id).length,parts.length-1)
for(const part of [...parts].reverse())await probe.add('peer',part,track)
assert.deepEqual(progress[1],[id,false,true])
assert.deepEqual(progress.at(-1),[id,true,false])
assert.equal(progress.length,parts.length+1)
await probe.add('peer',parts[0],track)
assert.equal(progress.length,parts.length+1)
session.remember('modern',parts)
for(const index of [5,4,3,1,1]){
  const packet=await incoming.add('modern',parts[index])
  assert.equal(packet,undefined)
  session.progress('modern',id,false,index===parts.length-1)
}
await wait(155)
const [peer,request]=mailbox.shift()
assert.equal(peer,'modern')
assert.equal(request[0],REPAIR)
const body=request.subarray(1)
assert.equal(session.replay('other',body),undefined)
assert.equal(session.replay(peer,body.slice(0,-1)),undefined)
for(const tail of [[0,2,0,2],[0,2,0,1],[0,0,1,0]]){
  const invalid=body.slice()
  invalid.set(tail,4)
  assert.equal(session.replay(peer,invalid),undefined)
}
const repair=session.replay(peer,body)
assert.deepEqual(repair,[parts[0],parts[2]])
assert.equal(await incoming.add(peer,repair[0]),undefined)
assert.deepEqual(await incoming.add(peer,repair[1]),bytes)
session.progress(peer,id,true)
assert.equal(await incoming.add(peer,repair[0]),undefined)
assert.equal(incoming.missing(peer,id),undefined)
for(let i=0;i<3;i++)assert.equal(session.replay(peer,body).length,2)
assert.equal(session.replay(peer,body),undefined)
session.release(peer)
assert.equal(session.expecting(peer),false)
assert.equal(session.replay(peer,body),undefined)
await wait(185)
assert.equal(legacy,1)
assert.equal(session.accept('old'),false)
assert.equal(mailbox.length,0)
// The encrypted relay may pause in the middle of a large burst. A missing
// tail must not cause an eager replay of every frame still being sent.
session.request('slow')
mailbox.length=0
await incoming.add('slow',parts[0])
session.progress('slow',id,false,false)
// A newer fragmented edit and a one-frame gzip presence can finish before
// the original seed. Neither may turn off the seed's missing-tail retry.
session.progress('slow',(id+1)>>>0,false,false)
session.progress('slow',(id+1)>>>0,true,true)
session.progress('slow',(id+2)>>>0,true,true)
await wait(150)
assert.equal(mailbox.length,0)
await wait(465)
assert.equal(mailbox.length,1)
assert.equal(mailbox[0][1][0],REPAIR)
assert.equal(new DataView(mailbox[0][1].buffer).getUint32(1),id)
session.clear()
// An initial repair that is delayed by rendering must not generate a
// duplicate burst. Still retry if that first request is genuinely lost.
const pending=[]
const retry=partitions((peer,msg)=>pending.push(msg[0]),()=>[2])
retry.request('busy')
retry.progress('busy',id,false,true)
await wait(1200)
assert.deepEqual(pending,[ACCEPT,REPAIR])
await wait(700)
assert.deepEqual(pending,[ACCEPT,REPAIR,REPAIR])
retry.progress('busy',id,true)
retry.clear()
console.log('PASS negotiated seed, legacy fallback, bounded selective repair and cancellation')
