const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store'
}
const reply = (data: unknown, status = 200) => Response.json(data, { headers: cors, status })
const encode = (raw: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(raw))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')
const decode = (x: string) => Uint8Array.from(atob(x.replaceAll('-','+').replaceAll('_','/')), c => c.charCodeAt(0))
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)).buffer)
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const fields: Record<string,string[]> = {
  poll:['active','observer','lan','name','os'], approve:['target'], revoke:['target'], rename:['name'],
  signal:['session','target','type','sdp','proof'], pair:[], scan:['code'], confirmPair:['code','target'], erase:[]
}
const url = Deno.env.get('SUPABASE_URL')!
const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
Deno.serve(async (req:Request) => {
  if(req.method==='OPTIONS')return new Response(null,{headers:cors})
  if(req.method!=='POST'||!req.body)return reply({},405)
  const authorization=req.headers.get('authorization')||''
  if(!/^Bearer [\w.-]+$/.test(authorization))return reply({},401)
  try {
    const reader=req.body.getReader(),decoder=new TextDecoder()
    let raw='',size=0
    for(;;){
      const {value,done}=await reader.read()
      if(done)break
      if((size+=value.length)>32768){await reader.cancel();return reply({},413)}
      raw+=decoder.decode(value,{stream:true})
    }
    const {body:b,sig}=JSON.parse(raw+decoder.decode())
    const {op,pub,nonce,account,at}=b
    if(!Object.hasOwn(fields,op)||!uuid.test(account)||!uuid.test(nonce)||!Number.isSafeInteger(at)||
       Math.abs(Date.now()-at)>90000||typeof pub!=='string'||pub.length!==122||typeof sig!=='string'||sig.length!==86||
       Object.keys(b).some(k=>!['op','pub','nonce','account','at',...fields[op]].includes(k)))return reply({},400)
    if(fields[op].includes('target')&&!/^[\w-]{43}$/.test(b.target))return reply({},400)
    if([b.name,b.os].some(x=>x!==undefined&&(typeof x!=='string'||x.length>96||/[\x00-\x1f]/.test(x)))||
       (op==='rename'&&!b.name?.trim()))return reply({},400)
    if(op==='poll'&&[b.active,b.lan,b.observer].some(x=>typeof x!=='boolean'))return reply({},400)
    if(op==='signal'&&(!['answer','offer'].includes(b.type)||!uuid.test(b.session)||!/^[\w-]{86}$/.test(b.proof)||
      typeof b.sdp!=='string'||!b.sdp.startsWith('v=0')||!b.sdp.includes('m=application ')||b.sdp.length>=24576))return reply({},400)
    const bytes=decode(pub),enc=new TextEncoder()
    const key=await crypto.subtle.importKey('spki',bytes,{name:'ECDSA',namedCurve:'P-256'},false,['verify'])
    if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,decode(sig),enc.encode(JSON.stringify(b))))return reply({},403)
    const device=encode(await crypto.subtle.digest('SHA-256',bytes))
    const user=await fetch(url+'/auth/v1/user',{headers:{authorization,apikey:Deno.env.get('SUPABASE_ANON_KEY')!},signal:AbortSignal.timeout(5000)})
    if(!user.ok)return reply({},user.status>=500?503:user.status)
    const profile=await user.json()
    if(profile.id!==account||!profile.identities?.some((i:{provider:string})=>['google','github'].includes(i.provider)))return reply({},403)
    // Only read claims after Auth has validated this bearer. The RPC checks the session is still live.
    b.sid=JSON.parse(decoder.decode(decode(authorization.split('.')[1]))).session_id
    if(!uuid.test(b.sid))return reply({},401)
    const code=op==='pair'?random():b.code
    if(op==='pair'||fields[op].includes('code')){
      if(!/^[\w-]{43}$/.test(code))return reply({},400)
      b.digest=encode(await crypto.subtle.digest('SHA-256',enc.encode(code)))
      delete b.code
    }
    if(b.lan)b.secret=random()
    const rpc=await fetch(url+'/rest/v1/rpc/nkdb_device_v2',{
      method:'POST',headers:{apikey:service,authorization:'Bearer '+service,'Content-Type':'application/json'},
      body:JSON.stringify({p_owner:account,p_device:device,p_body:b}),signal:AbortSignal.timeout(5000)
    })
    if(!rpc.ok)return reply({},503)
    const result=await rpc.json()
    if(result.error)return reply({},result.error)
    return reply(op==='pair'?{code}:result)
  } catch(e) {return reply({},e instanceof SyntaxError?400:503)}
})
