/** Verify format interoperability using an isolated, in-memory workspace. */
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'

const bundle=await build({entryPoints:[fileURLToPath(new URL('./recovery-backup.ts',import.meta.url))],
  bundle:true,format:'esm',write:false})
const {createBackup}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const original={name:'Città · 项目',format:'deepDB/2',database:'AQID',history:[{at:123,label:'Save'}],
  data:{er:{model:{entities:[{id:'P',name:'Persona'}],relationships:[]}},ra:{root:{id:'query'}}}}
const rows=[]
const WS={
  kinds:['er','ra','noer','translater'],t:en=>en,base64:data=>Buffer.from(data).toString('base64'),
  create:async(name,project,route,migration)=>{
    assert.equal(route,null)
    const id=String(rows.length)
    rows.push({id,...structuredClone(project),name,migration})
    return id
  },
  list:()=>rows,readProject:async id=>rows[id],meta:(fields,id)=>Object.assign(rows[id],fields)
}
const DDB={ui:{toast(){}}}
const fresh=createBackup({WS,DDB})
const src=readFileSync(new URL('../assets/js/recovery.js',import.meta.url),'utf8')
const fixture=src.slice(src.indexOf('  const {t, pack'),src.indexOf('  function section'))
const previous=runInNewContext(fixture+'\n;({encode,unpack,migrate})',
  {WS,DDB,crypto,TextEncoder,TextDecoder,atob,navigator:{}})
const copy=value=>JSON.parse(JSON.stringify(value))
for(const password of ['','密码-ç-test']){
  const old=await previous.encode(original,password)
  const updated=await fresh.encode(original,password)
  assert.equal(old.format,updated.format)
  assert.deepEqual(copy(await fresh.unpack(old,password)),original)
  assert.deepEqual(copy(await previous.unpack(updated,password)),original)
  if(password)await assert.rejects(fresh.unpack(updated,'invalid'))
  else{
    assert.deepEqual(copy(updated),copy(old))
    await assert.rejects(fresh.unpack({...updated,hash:'invalid'}))
  }
}
assert.deepEqual(await fresh.unpack(original),original)
const id=await previous.migrate(original,0)
assert.equal(await fresh.migrate(original,0),id)
assert.equal(rows.length,1)
rows[0].deleted=true
const imported=await fresh.migrate(original,0)
assert.notEqual(imported,id)
assert.equal(await previous.migrate(original,0),imported)
const recovered=rows[await fresh.restore(original)]
assert.equal(recovered.name,original.name+' · Recovered')
assert.deepEqual(recovered.history,original.history)
for(const invalid of [{name:''},{data:[]},{data:{unknown:{}}},{history:Array(31).fill({})},{format:'unknown'}])
  await assert.rejects(fresh.restore({...original,...invalid}))
assert.equal(rows.length,3)
const partial=createBackup({WS:{...WS,readProject:async()=>({...original,history:[]})},DDB})
await assert.rejects(partial.restore(original))
console.log('PASS plain and password backups both directions, migration identity, trash isolation, copy and readback verification')
