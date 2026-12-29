// Private browser storage. Nothing in this module contacts a server.
const enc=new TextEncoder()
export const bytes=s=>enc.encode(s)
export function b64(raw){
 let s=''
 for(let i=0;i<raw.length;i+=8192)s+=String.fromCharCode(...raw.subarray(i,i+8192))
 return btoa(s).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}
export const un64=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
export const hash=async raw=>b64(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)))
const curve={name:'ECDSA',namedCurve:'P-256'},algorithm={name:'ECDSA',hash:'SHA-256'}
export const sign=async(key,obj)=>key==='android'?NKCompanion.sign(JSON.stringify(obj)):b64(new Uint8Array(await crypto.subtle.sign(algorithm,key,bytes(JSON.stringify(obj)))))
export async function verify(pub,obj,proof){
 const key=await crypto.subtle.importKey('spki',un64(pub),curve,false,['verify'])
 ensure(await crypto.subtle.verify(algorithm,key,un64(proof),bytes(JSON.stringify(obj))))
}
export function ensure(ok,code='INVALID'){if(!ok)throw Error(code)}
export async function store(name){
 const db=await new Promise((ok,no)=>{
   const open=indexedDB.open('nkdb-device-1:'+name,1)
   open.onupgradeneeded=()=>open.result.createObjectStore('records')
   open.onsuccess=()=>ok(open.result)
   open.onerror=()=>no(open.error)
 })
 db.onversionchange=()=>db.close()
 function tx(mode,fn,guard){
   return new Promise((ok,no)=>{
    const t=db.transaction('records',mode,{durability:'strict'})
    const records=t.objectStore('records')
    let r,failure
    t.oncomplete=()=>ok(r?.result)
    t.onabort=()=>no(failure||t.error||Error('ABORT'))
    function abort(error){
      failure=error
      t.abort()
    }
    function write(){
      try{
        guard?.()
        r=fn(records)
        // The channel may close while IndexedDB processes the write.
        // The success callback is still inside the abortable transaction.
        if(guard)r.onsuccess=()=>{try{guard()}catch(e){abort(e)}}
      }catch(e){abort(e)}
    }
    // A transaction may queue behind another tab. Check policy when
    // granted access, not only when the caller initially requested it.
    if(guard)records.getKey('').onsuccess=write
    else write()
   })
 }
 return {
   get:k=>tx('readonly',s=>s.get(k)),
   list:prefix=>tx('readonly',s=>s.getAll(IDBKeyRange.bound(prefix,prefix+'\uffff'))),
   put:(k,v,guard)=>tx('readwrite',s=>s.put(v,k),guard),
   prune:(rows,blocks)=>tx('readwrite',s=>{
     for(const r of rows)s.put({...r,compact:true},'r:'+r.id)
     for(const id of blocks)s.delete('b:'+id)
   }),
   clear:()=>tx('readwrite',s=>s.clear()),
   del:k=>tx('readwrite',s=>s.delete(k)),
   commit:(rev,link,guard)=>tx('readwrite',s=>{
     const added=s.add(rev,'r:'+rev.id)
     return link?s.put(link,'l:'+link.local):added
   },guard),
   close:()=>db.close()
 }
}
export async function identity(db){
 if(window.NKCompanion){
   const pub=NKCompanion.publicKey()
   return {pub,id:await hash(un64(pub)),key:'android'}
 }
 return navigator.locks.request('nkdb-sync-key',async()=>{
   let item=await db.get('key')
   if(!item){
     const key=await crypto.subtle.generateKey(curve,false,['sign','verify'])
     const pub=b64(new Uint8Array(await crypto.subtle.exportKey('spki',key.publicKey)))
     item={pub,key:key.privateKey,id:await hash(un64(pub))}
     await db.put('key',item)
   }
   return item
 })
}
const max=32*1024*1024,blockSize=8192
export async function validBlock(raw,id){
 return raw instanceof Uint8Array&&raw.length>0&&raw.length<=blockSize&&await hash(raw)===id
}
const idOk=s=>typeof s==='string'&&/^[\w-]{43}$/.test(s)
const uuid=s=>typeof s==='string'&&/^[0-9a-f-]{36}$/.test(s)
async function transform(input,compress){
 const stream=new Blob([input]).stream().pipeThrough(compress?new CompressionStream('gzip'):new DecompressionStream('gzip'))
 const reader=stream.getReader(),parts=[]
 let size=0
 try{
   for(;;){
     const r=await reader.read()
     if(r.done)break
     size+=r.value.length
     ensure(size<=max,'SIZE')
     parts.push(r.value)
   }
 }finally{await reader.cancel()}
 return new Uint8Array(await new Blob(parts).arrayBuffer())
}
function validate(obj){
 ensure(obj?.format==='deepDB/2'&&typeof obj.name==='string'&&obj.name.trim()&&obj.name.length<=512&&obj.data&&typeof obj.data==='object'&&!Array.isArray(obj.data))
 const stack=[[obj,0]]
 while(stack.length){
   const [item,depth]=stack.pop()
   ensure(depth<=96&&!Object.hasOwn(item,'__proto__')&&!Object.hasOwn(item,'constructor')&&!Object.hasOwn(item,'prototype'))
   for(const value of Object.values(item))if(value&&typeof value==='object')stack.push([value,depth+1])
 }
 ensure(!obj.history||Array.isArray(obj.history)&&obj.history.length<=80)
 ensure(!obj.database||typeof obj.database==='string'&&obj.database.startsWith('U1FMaXRlIGZvcm1hdCAz'))
 for(const [key,field] of [['er','entities'],['noer','collections']]){
   const model=obj.data[key]?.model
   if(model)ensure(Array.isArray(model[field]))
 }
 if(obj.data.translater?.tables)ensure(Array.isArray(obj.data.translater.tables)&&obj.data.translater.tables.every(t=>Array.isArray(t.attrs)))
 window.WS?.check?.(obj)
}
export function heads(revs){
 // A header sent before an interrupted transfer must never hide an existing tip.
 const byId=new Map(revs.map(r=>[r.id,r]))
 const parents=new Set(revs.filter(r=>!r.compact).flatMap(r=>r.meta.parents))
 for(const id of parents)if(byId.get(id)?.compact)for(const p of byId.get(id).meta.parents)parents.add(p)
 return revs.filter(r=>!r.compact&&!parents.has(r.id))
}
export function lineage(revs,project){
 return revs.filter(r=>r.meta.project===project)
}
export function verifyStored(saved,expected){
 ensure(saved?.id===expected.id&&saved.proof===expected.proof&&
   JSON.stringify(saved.meta)===JSON.stringify(expected.meta),'INTEGRITY')
}
export async function vault(account,who,endpoint){
 const db=await store(endpoint+":"+account)
 async function read({meta,compact}){
   ensure(!compact,'ARCHIVED')
   const parts=[]
   for(const id of meta.blocks){
     const raw=await db.get('b:'+id)
     ensure(await validBlock(raw,id),'INTEGRITY')
     parts.push(raw)
   }
   const data=await transform(new Blob(parts),false)
   ensure(data.length===meta.size&&await hash(data)===meta.content,'INTEGRITY')
   const obj=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data))
   validate(obj)
   return obj
 }
 async function authenticate(r,devices){
   const m=r.meta
   ensure(!Object.keys(r).some(k=>!['meta','id','proof'].includes(k)))
   ensure(m.v===1&&m.schema===1&&m.account===account&&uuid(m.project)&&uuid(m.operation)&&idOk(m.content))
   ensure(Number.isSafeInteger(m.size)&&m.size>0&&m.size<=max&&Array.isArray(m.blocks)&&m.blocks.length<=max/blockSize&&m.blocks.every(idOk))
   ensure(typeof m.deleted==='boolean'&&Array.isArray(m.parents)&&new Set(m.parents).size===m.parents.length&&m.parents.length<=32&&m.parents.every(idOk))
   ensure(await hash(bytes(JSON.stringify(m)))===r.id)
   const author=devices.find(d=>d.id===m.origin&&d.status==='trusted')
   ensure(author&&await hash(un64(author.pub))===m.origin,'TRUST')
   await verify(author.pub,m,r.proof)
   for(const parent of m.parents){
     const p=await db.get('r:'+parent)
     ensure(p?.meta.project===m.project,'PARENT')
   }
 }
 async function commit(rev,link,beforeWrite){
   await read(rev)
   // Decompression and validation are asynchronous. Re-evaluate the live
   // receive policy immediately before opening the write transaction.
   beforeWrite?.()
   try{await db.commit(rev,link,beforeWrite)}catch(e){if(e.name!=='ConstraintError'||link)throw e}
   const saved=await db.get('r:'+rev.id)
   verifyStored(saved,rev)
   await read(saved)
   return saved
 }
 async function publish(obj,project,parents,deleted=false,local){
   validate(obj)
   const raw=bytes(JSON.stringify(obj))
   ensure(raw.length<=max,'SIZE')
   const content=await hash(raw)
   if(parents.length===1){
     const prev=await db.get('r:'+parents[0])
     ensure(prev?.meta.project===project)
     if(prev.meta.content===content&&prev.meta.deleted===deleted)return prev
   }
   const packed=await transform(raw,true),blocks=[]
   for(let i=0;i<packed.length;i+=blockSize){
     const part=packed.slice(i,i+blockSize),id=await hash(part)
     if(!await validBlock(await db.get('b:'+id),id))await db.put('b:'+id,part)
     blocks.push(id)
   }
   const meta={account,project,origin:who.id,parents,v:1,schema:1,operation:crypto.randomUUID(),deleted,blocks,size:raw.length,content}
   const id=await hash(bytes(JSON.stringify(meta)))
   const rev={id,meta,proof:await sign(who.key,meta)}
   return commit(rev,local?{local,project,base:id}:undefined)
 }
 // Called under the account write lock before new offers are scheduled.
 async function trim(peers,keep=30){
   if(!peers.length||!Number.isInteger(keep)||keep<2)return 0
   const rows=ordered(await db.list('r:')),links=await db.list('l:')
   const receipts=new Set((await db.list('ack:')).map(a=>a.peer+':'+a.id))
   const protect=new Set(links.map(l=>l.base))
   const children=new Map()
   for(const r of rows){
     if(r.meta.parents.length!==1||r.meta.deleted){
       protect.add(r.id)
       for(const p of r.meta.parents)protect.add(p)
     }
     for(const p of r.meta.parents)children.set(p,(children.get(p)||0)+1)
   }
   const remove=new Set()
   for(const project of new Set(rows.map(r=>r.meta.project))){
     const group=lineage(rows,project)
     if(heads(group).length!==1)continue
     for(const r of group.filter(x=>!x.compact).slice(0,-keep)){
       if(protect.has(r.id)||children.get(r.id)!==1||!peers.every(id=>receipts.has(id+':'+r.id)))continue
       if((await read(r)).history?.some(h=>h.pinned))continue
       remove.add(r)
     }
   }
   if(!remove.size)return 0
   const orphan=new Set([...remove].flatMap(r=>r.meta.blocks))
   for(const r of rows)if(!r.compact&&!remove.has(r))for(const id of r.meta.blocks)orphan.delete(id)
   await db.prune(remove,orphan)
   return remove.size
 }
 return {db,read,publish,authenticate,commit,trim,all:()=>db.list('r:')}
}
export function ordered(list){
 const sorted=[],seen=new Set(),pending=new Map(list.map(r=>[r.id,r]))
 while(pending.size){
   const size=pending.size
   for(const [id,r] of pending)if(r.meta.parents.every(p=>seen.has(p))){
     sorted.push(r);seen.add(id);pending.delete(id)
   }
   ensure(pending.size<size,'PARENT')
 }
 return sorted
}
