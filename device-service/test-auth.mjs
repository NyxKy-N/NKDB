import assert from 'node:assert/strict'
import {generateKeyPairSync,sign,createHash,randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'

const probe=createServer().listen(0,'127.0.0.1')
await once(probe,'listening')
const {port}=probe.address()
probe.close()
const url='http://127.0.0.1:'+port
const server=spawn(process.execPath,[fileURLToPath(new URL('./test-only.mjs',import.meta.url)),String(port)])
const hash=x=>createHash('sha256').update(x).digest('base64url')
function client(){
 const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
 const pub=publicKey.export({type:'spki',format:'der'}).toString('base64url')
 let ticket
 async function request(op,extra={},expected=200){
   const body={op,v:1,at:Date.now(),aud:url,nonce:randomUUID(),...extra}
   if(ticket)body.binding=hash(ticket)
   const sig=sign('sha256',Buffer.from(JSON.stringify(body)),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url')
   const response=await fetch(url+'/device',{method:'POST',headers:{Origin:'http://localhost:4174','Content-Type':'application/json'},body:JSON.stringify({ticket,body,sig})})
   assert.equal(response.status,expected,op+' '+response.status)
   if(response.ok)return response.json()
 }
 async function login(provider,expected=200,cancel=false){
   const params=new URL((await request('begin',{provider,pub})).url).searchParams
   const cb=new URL(params.get('redirect_uri'))
   cb.searchParams.set('state',params.get('state'))
   if(!cancel)cb.searchParams.set('code',params.get('code_challenge'))
   const res=await fetch(cb)
   assert.equal(res.status,cancel?400:200)
   assert.equal((await fetch(cb)).status,401)
   if(cancel)return
   const code=(await res.text()).trim().split('\n').at(-1)
   const result=await request('redeem',{pub,code,name:'fixture',os:'test'},expected)
   if(result?.ticket)ticket=result.ticket
   await request('redeem',{pub,code},401)
   return result
 }
 return {request,login}
}
try{
 await once(server.stdout,'data')
 const a=client(),b=client(),c=client()
 await a.login('google',200,true)
 const first=await a.login('google'),second=await b.login('google'),third=await c.login('github')
 assert.equal(first.account,second.account)
 assert.notEqual(first.account,third.account)
 await a.login('github',409)
 await c.request('approve',{target:second.device},409)
 const unrelated=await b.request('pair')
 await c.request('scan',unrelated,409)
 await c.request('confirmPair',{...unrelated,target:second.device},409)
 await c.request('erase')
 await c.request('poll',{},401)
 assert.ok((await a.login('github')).linked)
 await a.request('unlink',{provider:'github'})
 await a.request('unlink',{provider:'google'},400)
 await b.request('rename',{name:'pending'},403)
 const firstCode=await b.request('pair')
 const pair=await b.request('pair')
 await a.request('scan',firstCode,409)
 assert.equal((await a.request('scan',pair)).id,second.device)
 await a.request('confirmPair',{...pair,target:first.device},409)
 await a.request('confirmPair',{...pair,target:second.device})
 await a.request('scan',pair,409)
 await b.request('rename',{name:'approved'})
 const repeat={nonce:randomUUID()}
 await b.request('poll',repeat)
 await b.request('poll',repeat,409)
 const lan=(await a.request('poll',{lan:true})).lan
 assert.ok(lan)
 assert.equal((await b.request('poll',{lan:true})).lan,lan)
 await a.request('revoke',{target:second.device})
 assert.notEqual((await a.request('poll',{lan:true})).lan,lan)
 await b.request('poll',{},401)
 await a.request('logout')
 await a.request('poll',{},401)
 console.log('PASS cancellation, state and code reuse, identity separation, link, unlink, authorization, replay, revoke, erase, logout')
}finally{server.kill()}
