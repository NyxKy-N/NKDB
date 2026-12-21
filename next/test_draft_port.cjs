const assert=require('node:assert/strict')
const build=require('esbuild').buildSync({entryPoints:[require('path').join(__dirname,'draft-port.ts')],write:false,bundle:true,format:'cjs',platform:'browser'})
const mod={exports:{}}
new Function('module','exports',build.outputFiles[0].text)(mod,mod.exports)
const {draftPort}=mod.exports
let raw='old',limit=5242880
const storage=()=>({getItem(){return raw},setItem(k,v){
  if(v.length>limit)throw new DOMException('Full','QuotaExceededError')
  raw=v
}})
const key='designerdb:v1:draft:er'
const text=JSON.stringify({name:'实体😀'.repeat(1400000)})
const a=draftPort(storage()),b=draftPort(storage())
assert.equal(a.getItem(key),'old')
a.setItem(key,text)
assert.ok(raw.startsWith('NKDB-DRAFT-1:'))
assert.equal(b.getItem(key),text)
const saved=raw
limit=1
assert.throws(()=>a.setItem(key,text+' '),{name:'QuotaExceededError'})
assert.equal(raw,saved)
raw=saved.slice(0,-40)
assert.throws(()=>a.getItem(key))
assert.throws(()=>b.setItem(key,'x'))
assert.equal(raw,saved.slice(0,-40))
limit=5242880
raw=saved
a.setItem(key,'old')
assert.equal(raw,'old')
assert.equal(b.getItem(key),'old')
assert.throws(()=>a.setItem('ordinary',text))
console.log('PASS quota rollback, Unicode, cold load, cross-reader refresh and damaged draft guard')

// A second workspace can leave less quota than the nominal origin limit.
limit=300000
const smaller=JSON.stringify({name:'payload'.repeat(200000)})
a.setItem(key,smaller)
assert.ok(raw.startsWith('NKDB-DRAFT-1:'))
assert.equal(b.getItem(key),smaller)

// Verify the historical checksum independently of the new block reducer.
let lo=1,hi=0
for(const x of Buffer.from(smaller)){lo=(lo+x)%65521;hi=(hi+lo)%65521}
assert.equal(raw.split(':')[2],(hi*65536+lo).toString(16))
console.log('PASS historical compressed draft checksum')
