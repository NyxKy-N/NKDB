/** Run only in an empty, disposable, network-isolated Postgres container. */
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const container='nk-iso-pg'
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}}',container],{encoding:'utf8'}).trim(),'none')
function sql(input){
 return execFileSync('docker',['exec','-i',container,'psql','-XAtq','-v','ON_ERROR_STOP=1','-U','postgres'],{input,encoding:'utf8'}).trim()
}
const owner=crypto.randomUUID(),other=crypto.randomUUID(),sid=crypto.randomUUID(),sid2=crypto.randomUUID()
sql(`create role authenticated;create role anon;create role service_role;
 create schema auth;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key,user_id uuid);
 insert into auth.users values ('${owner}'),('${other}');
 insert into auth.sessions values ('${sid}','${owner}'),('${sid2}','${other}');`)
const migration=readFileSync('supabase/migrations/202612260001_control.sql','utf8')
sql(migration);sql(migration)
assert.equal(sql("select has_function_privilege('authenticated','public.nkdb_device_v2(uuid,text,jsonb)','execute') or has_schema_privilege('anon','nkdb_control','usage')"),'f')
let handle,uid=owner
globalThis.Deno={env:{get:()=> 'https://auth.invalid'},serve:fn=>handle=fn}
globalThis.fetch=async(url,options)=>{
 if(url.endsWith('/user'))return Response.json({id:uid,identities:[{provider:'github'}]})
 assert(url.endsWith('rpc/nkdb_device_v2'))
 const {p_owner,p_device,p_body}=JSON.parse(options.body)
 const val=Buffer.from(JSON.stringify(p_body)).toString('hex')
 return Response.json(JSON.parse(sql(`set role service_role;select public.nkdb_device_v2('${p_owner}','${p_device}',convert_from(decode('${val}','hex'),'utf8')::jsonb)`)))
}
await import('./functions/nkdb-device/index.ts')
const key=async()=>crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
const a=await key(),b=await key(),c=await key()
const enc=x=>Buffer.from(x).toString('base64url')
async function call(pair,op,extra={},status=200){
 const pub=enc(await crypto.subtle.exportKey('spki',pair.publicKey))
 const body={op,pub,at:Date.now(),nonce:crypto.randomUUID(),account:uid,...extra}
 const sig=enc(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,Buffer.from(JSON.stringify(body))))
 const auth='Bearer x.'+enc(JSON.stringify({session_id:uid===owner?sid:sid2}))+'.x'
 const r=await handle(new Request('https://edge.invalid',{method:'POST',headers:{authorization:auth},body:JSON.stringify({body,sig})}))
 assert.equal(r.status,status,op+' received '+r.status)
 return r.json()
}
const poll={active:true,observer:false,lan:true},nonce=crypto.randomUUID()
const first=await call(a,'poll',{...poll,nonce})
const one=first.devices[0].id
assert.equal(first.devices[0].status,'trusted')
await call(a,'poll',{...poll,nonce},409)
await call(a,'poll',{...poll,project:'forbidden'},400)
const pending=await call(b,'poll',poll)
assert.equal(pending.devices.length,1);assert.equal(pending.devices[0].status,'pending')
const two=pending.devices[0].id
await call(b,'revoke',{target:one},403)
const {code}=await call(b,'pair')
uid=other
assert.equal((await call(c,'poll',poll)).devices.length,1)
await call(c,'scan',{code},409)
await call(c,'approve',{target:two},409)
uid=owner
assert.equal((await call(a,'scan',{code})).id,two)
await call(a,'confirmPair',{code,target:two})
await call(a,'confirmPair',{code,target:two},409)
await call(a,'signal',{target:two,type:'offer',proof:'a'.repeat(86),session:crypto.randomUUID(),sdp:'v=0\r\nm=application test'})
assert.equal((await call(b,'poll',poll)).signals[0].from,one)
assert.equal((await call(b,'poll',poll)).signals.length,0)
await call(a,'revoke',{target:two})
await call(b,'poll',poll,403)
assert.notEqual(first.lan,(await call(a,'poll',poll)).lan)
sql(readFileSync('supabase/rollback/202612260001_control.sql','utf8'))
assert.equal(sql("select has_function_privilege('service_role','public.nkdb_device_v2(uuid,text,jsonb)','execute')"),'f')
sql(migration)
assert.equal((await call(a,'poll',poll)).devices.length,2)
console.log('PASS Auth stub + Edge + PostgreSQL: grants, signatures, replay, approvals, isolation, signal, revoke, rotation, rollback')
