import {transport as createServer} from './http.ts'
import {DatabaseSync} from 'node:sqlite'
import {createHash,randomBytes,randomUUID,verify,createPublicKey} from 'node:crypto'
import {readFileSync} from 'node:fs'
import type {SQLInputValue} from 'node:sqlite'

type Provider=keyof typeof providers
type Login={provider:Provider,client:string,secret:string,verifier:string,redirect:string,pub:string,link?:string,exp:number}
type Claim=Pick<Login,'provider'|'pub'|'link'|'exp'>&{subject:string,profile:{name:string,email:string}}
type Pair={code:string,account:string,device:string,exp:number}
type Signal={from:string,to:string,account:string,type:string,sdp:string,session:string,proof:string,exp:number}
type Session={token:string,account:string,device:string,status:string,expires:number,pub:string}
type Message={ticket?:string,sig?:string,body:Record<string,unknown>&{op:string}}
function message(input:unknown):Message{
 requireThat(!!input&&typeof input==='object'&&'body' in input)
 const {body}=input
 requireThat(!!body&&typeof body==='object'&&'op' in body&&typeof body.op==='string')
 requireThat(!('ticket' in input)||input.ticket==null||typeof input.ticket==='string')
 requireThat(!('sig' in input)||typeof input.sig==='string')
 return input as Message
}


const token=()=>randomBytes(32).toString('base64url')
const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('base64url')
function requireThat(ok:unknown,status=400):asserts ok{if(!ok)throw Object.assign(Error(),{status})}
const providers={
 google:['https://accounts.google.com/o/oauth2/v2/auth','https://oauth2.googleapis.com/token','https://openidconnect.googleapis.com/v1/userinfo','openid email profile'],
 github:['https://github.com/login/oauth/authorize','https://github.com/login/oauth/access_token','https://api.github.com/user','read:user']
}
function validKey(pub:unknown){
 requireThat(typeof pub==='string')
 const key=createPublicKey({type:'spki',format:'der',key:Buffer.from(pub,'base64url')})
 requireThat(key.asymmetricKeyDetails?.namedCurve==='prime256v1'&&key.export({type:'spki',format:'der'}).toString('base64url')===pub)
 return key
}
export function service(config=process.env){
 const origin=config.PUBLIC_ORIGIN||'http://127.0.0.1:8790'
 requireThat(new URL(origin).origin===origin&&/^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost):)/.test(origin))
 const clients=new Set((config.CLIENT_ORIGINS||'http://localhost:4174').split(','))
 const db=new DatabaseSync(config.ACCOUNT_DB||'accounts.sqlite')
 db.exec(readFileSync(new URL('schema.sql',import.meta.url),'utf8'))
 const get=<T=Record<string,SQLInputValue>>(sql:string,...args:SQLInputValue[])=>db.prepare(sql).get(...args) as T|undefined
 const run=(sql:string,...args:SQLInputValue[])=>db.prepare(sql).run(...args)
 const all=(sql:string,...args:SQLInputValue[])=>db.prepare(sql).all(...args)
 const pairing=new Map<string,Pair>(),states=new Map<string,Login>(),claims=new Map<string,Claim>()
 const mail=new Map<string,Signal>(),limits=new Map<string,{count:number,exp:number}>()
 const clean=()=>{
   for(const map of [pairing,states,claims,mail,limits])for(const [k,v] of map)if(v.exp<=Date.now())map.delete(k)
   run('DELETE FROM sessions WHERE expires<?',Date.now())
   run('DELETE FROM nonces WHERE expires<?',Date.now())
 }
 const timer=setInterval(clean,15000).unref()
 function consume<T extends {exp:number}>(map:Map<string,T>,key:unknown){
   requireThat(typeof key==='string',401)
   const item=map.get(key);map.delete(key)
   requireThat(item&&item.exp>Date.now(),401)
   return item
 }
 function authorize(msg:Message){
   const {ticket,body,sig}=msg
   requireThat(ticket&&sig,401)
   const id=hash(ticket)
   const s=get<Session>('SELECT s.*,d.status,d.pub FROM sessions s JOIN devices d ON s.account=d.account AND s.device=d.id WHERE s.token=?',id)
   requireThat(s&&s.status!=='revoked'&&s.expires>Date.now(),401)
   requireThat(body.binding===id&&body.v===1&&body.aud===origin&&typeof body.at==='number'&&typeof body.nonce==='string'&&Number.isSafeInteger(body.at)&&Math.abs(Date.now()-body.at)<90000&&/^[a-f0-9-]{36}$/.test(body.nonce),401)
   requireThat(verify('sha256',Buffer.from(JSON.stringify(body)),{key:validKey(s.pub),dsaEncoding:'ieee-p1363'},Buffer.from(sig,'base64url')),401)
   requireThat(run('INSERT OR IGNORE INTO nonces VALUES(?,?,?)',id,body.nonce,Date.now()+181000).changes,409)
   run('UPDATE sessions SET expires=min(untilAt,?) WHERE token=?',Date.now()+86400000*7,id)
   return s
 }
 function operate(msg:Message){
   const {body}=msg
   const {op}=body
   const provider=body.provider as Provider
   if(op==='begin'){
     requireThat(typeof provider==='string'&&Object.hasOwn(providers,provider)&&typeof body.pub==='string')
     const prefix=provider.toUpperCase()
     const client=config[prefix+'_CLIENT_ID'], secret=config[prefix+'_CLIENT_SECRET']
     requireThat(client&&secret,503)
     const link=msg.ticket?authorize(msg):null
     if(link)requireThat(link.status==='trusted',403)
     validKey(body.pub)
     requireThat(states.size<100&&claims.size<100,429)
     const state=token(),verifier=token(),redirect=origin+'/callback/'+provider
     states.set(state,{provider,client,secret,verifier,redirect,pub:body.pub,link:link?.token,exp:Date.now()+300000})
     const [auth,,,scope]=providers[provider]
     return {url:auth+'?'+new URLSearchParams({response_type:'code',client_id:client,redirect_uri:redirect,scope,state,code_challenge:hash(verifier),code_challenge_method:'S256'})}
   }
   if(op==='redeem'){
     requireThat(typeof body.code==='string'&&msg.sig)
     const claim=consume(claims,hash(body.code))
     const {provider,subject,pub,profile,link}=claim
     requireThat(body.pub===pub&&verify('sha256',Buffer.from(JSON.stringify(body)),{key:validKey(pub),dsaEncoding:'ieee-p1363'},Buffer.from(msg.sig,'base64url')),401)
     const identity=get<{account:string}>('SELECT account FROM identities WHERE provider=? AND subject=?',provider,subject)
     if(link){
       const s=authorize(msg)
       requireThat(s.token===link&&s.status==='trusted'&&!identity,409)
       run('INSERT INTO identities VALUES(?,?,?)',provider,subject,s.account)
       return {linked:true}
     }
     let account=identity?.account
     if(!account){
       account=randomUUID()
       run('INSERT INTO accounts VALUES(?,?)',account,Date.now())
       run('INSERT INTO identities VALUES(?,?,?)',provider,subject,account)
     }
     const device=hash(Buffer.from(pub,'base64url'))
     const first=!get('SELECT 1 FROM devices WHERE account=?',account)
     const known=get('SELECT status FROM devices WHERE account=? AND id=?',account,device)
     requireThat(known?.status!=='revoked',403)
     requireThat(known||get<{n:number}>('SELECT count(*) n FROM devices WHERE account=?',account)!.n<32,429)
     if(!known)run('INSERT INTO devices VALUES(?,?,?,?,?,?,?,?,?,?)',account,device,pub,String(body.name).slice(0,60),String(body.os).slice(0,32),provider,first?'trusted':'pending',Date.now(),first?Date.now():null,0)
     const ticket=token()
     run('INSERT INTO sessions VALUES(?,?,?,?,?,?)',hash(ticket),account,device,provider,Date.now()+604800000,Date.now()+2592000000)
     return {ticket,account,device,profile}
   }
   const s=authorize(msg)
   const {account,device}=s
   const target=body.target
   if(['confirmPair','approve','revoke','signal'].includes(op))requireThat(typeof target==='string')
   const bound=all('SELECT provider FROM identities WHERE account=?',account).map(x=>x.provider)
   if(op==='pair'){
     requireThat(s.status==='pending',403)
     const code=token()
     pairing.set(s.token,{code:hash(code),account,device,exp:Date.now()+120000})
     return {code}
   }
   if(op==='scan'||op==='confirmPair'){
     requireThat(s.status==='trusted'&&typeof body.code==='string'&&body.code.length===43,403)
     const digest=hash(body.code)
     const match=[...pairing].find(([,v])=>v.account===account&&v.code===digest&&v.exp>Date.now())
     requireThat(match,409)
     const [key,v]=match
     const pending=get("SELECT id,name,os FROM devices WHERE account=? AND id=? AND status='pending'",account,v.device)
     requireThat(pending&&get('SELECT 1 FROM sessions WHERE token=? AND expires>?',key,Date.now()),409)
     if(op==='scan')return pending
     requireThat(typeof target==='string'&&target===v.device,409)
     run("UPDATE devices SET status='trusted',approved=? WHERE account=? AND id=?",Date.now(),account,target)
     pairing.delete(key)
     return {}
   }
   if(op==='logout'){run('DELETE FROM sessions WHERE token=?',s.token);return {}}
   if(op==='poll'){
     if(!body.observer)run('UPDATE devices SET seen=? WHERE account=? AND id=?',body.active?Date.now():0,account,device)
     const devices=all('SELECT * FROM devices WHERE account=?',account).filter(d=>s.status==='trusted'||d.id===device)
     const signals=[]
     for(const [k,m] of mail)if(body.active&&m.account===account&&m.to===device){
       if(m.exp>Date.now()&&devices.some(d=>d.id===m.from&&d.status==='trusted'))signals.push(m)
       mail.delete(k)
     }
     let lan
     if(body.lan&&s.status==='trusted'){
       run('INSERT OR IGNORE INTO lan_keys VALUES (?,?)',account,token())
       lan=get('SELECT secret FROM lan_keys WHERE account=?',account)!.secret
     }
     return {devices,bound,signals,lan,now:Date.now()}
   }
   requireThat(s.status==='trusted',403)
   if(op==='unlink'){
     requireThat(bound.length>1&&bound.includes(provider))
     run('DELETE FROM identities WHERE account=? AND provider=?',account,provider)
     run('DELETE FROM sessions WHERE account=? AND provider=?',account,provider)
   }else if(op==='erase'){
     run('DELETE FROM accounts WHERE id=?',account)
     for(const [id,m] of mail)if(m.account===account)mail.delete(id)
   }else if(op==='rename'){
     requireThat(typeof body.name==='string'&&body.name.trim()&&body.name.length<=60)
     run('UPDATE devices SET name=? WHERE account=? AND id=?',body.name,account,device)
   }else if(op==='approve'||op==='revoke'){
     requireThat(typeof target==='string'&&target!==device)
     if(op==='approve')requireThat(run("UPDATE devices SET status='trusted',approved=? WHERE account=? AND id=? AND status='pending'",Date.now(),account,target).changes,409)
     else{
       run('DELETE FROM lan_keys WHERE account=?',account)
       run("UPDATE devices SET status='revoked' WHERE account=? AND id=?",account,target)
       run('DELETE FROM sessions WHERE account=? AND device=?',account,target)
       for(const [id,m] of mail)if(m.account===account&&(m.from===target||m.to===target))mail.delete(id)
     }
   }else if(op==='signal'){
     requireThat(typeof target==='string'&&target!==device&&get("SELECT 1 FROM devices WHERE account=? AND id=? AND status='trusted'",account,target),403)
     const {type,sdp,session,proof}=body
     requireThat(typeof type==='string'&&typeof session==='string'&&['offer','answer'].includes(type)&&typeof sdp==='string'&&sdp.startsWith('v=0')&&sdp.includes('m=application ')&&sdp.length<24576&&typeof proof==='string'&&proof.length<128&&/^[a-f0-9-]{36}$/.test(session))
     requireThat(mail.size<512,429)
     mail.set([account,device,target].join(':'),{from:device,to:target,account,type,sdp,session,proof,exp:Date.now()+60000})
   }else requireThat(false)
   return {}
 }
 const server=createServer(async(req,reply)=>{
   reply.header('Cache-Control','no-store')
   reply.header('Referrer-Policy','no-referrer')
   reply.header('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'")
   reply.header('X-Content-Type-Options','nosniff')
   try{
     const url=new URL(req.url||'/',origin)
     const addr=req.socket.remoteAddress??'unknown'
     const limit=limits.get(addr)||{count:0,exp:Date.now()+60000}
     limits.set(addr,limit);requireThat(++limit.count<=600,429)
     if(req.method==='GET'&&url.pathname.startsWith('/callback/')){
       const st=consume(states,url.searchParams.get('state'))
       requireThat(st.redirect===origin+url.pathname&&url.searchParams.getAll('code').length===1)
       const [,endpoint,who]=providers[st.provider]
       const response=await fetch(endpoint,{method:'POST',headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000),body:new URLSearchParams({grant_type:'authorization_code',code:url.searchParams.get('code')!,client_id:st.client,client_secret:st.secret,redirect_uri:st.redirect,code_verifier:st.verifier})})
       const data=await response.json()
       requireThat(response.ok&&data.access_token,401)
       const info=await fetch(who,{headers:{Authorization:'Bearer '+data.access_token},signal:AbortSignal.timeout(15000)})
       const user=await info.json(),subject=user.sub||user.id
       requireThat(info.ok&&subject,401)
       const code=token()
       claims.set(hash(code),{provider:st.provider,pub:st.pub,link:st.link,subject:String(subject),profile:{name:user.name||user.login,email:user.email||''},exp:Date.now()+120000})
       reply.header('Content-Type','text/plain; charset=utf-8')
       return reply.send('NKDB — Paste only in your own app / Incolla solo nella tua app / 仅粘贴到自己的 NKDB。120 s\n\n'+code)
     }
     requireThat(url.pathname==='/device'&&req.headers.origin&&clients.has(req.headers.origin),403)
     reply.header('Access-Control-Allow-Origin',req.headers.origin)
     reply.header('Access-Control-Allow-Headers','Content-Type')
     reply.header('Access-Control-Allow-Methods','POST')
     if(req.method==='OPTIONS')return reply.send()
     requireThat(req.method==='POST'&&req.headers['content-type']==='application/json')
     let raw=''
     req.setEncoding('utf8')
     for await(const part of req){raw+=part;requireThat(raw.length<32768,413)}
     db.exec('BEGIN IMMEDIATE')
     let value
     try{value=operate(message(JSON.parse(raw)));db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}
     reply.header('Content-Type','application/json')
     return reply.send(value)
   }catch(e){
     const code=e instanceof Error&&'status' in e&&typeof e.status==='number'?e.status:400
     return reply.code(code).send('NKDB '+code)
   }
 })
 server.on('close',()=>{clearInterval(timer);db.close()})
 return server
}
