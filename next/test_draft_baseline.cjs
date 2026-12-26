const assert = require('node:assert/strict')
const vm = require('node:vm')
const {join} = require('node:path')
const {buildSync} = require('esbuild')
const code = buildSync({entryPoints:[join(__dirname,'workspace-controller.ts')],define:{__EXAM__:'false',__NEXT__:'true'},write:false,bundle:true,format:'iife'}).outputFiles[0].text
const key = k=>'designerdb:v1:draft:'+k
const model = name=>({model:{name}})
const legacy = name=>JSON.stringify({data:model(name)})
const noop = ()=>{}
function workspace(){
  const files=new Map([[key('er'),legacy('A')]])
  const storage={
    getItem(k){
      const raw=files.get(k)??null
      this.afterRead?.(k)
      return raw
    },
    setItem(k,v){
      files.set(k,v)
      this.afterWrite?.(k)
    },
    removeItem:k=>files.delete(k)
  }
  const ctx={
    URLSearchParams,Event,TextEncoder,TextDecoder,crypto:require('node:crypto').webcrypto,
    IDBKeyRange:{bound:noop},MutationObserver:class {observe(){}},
    matchMedia:()=>({addEventListener:noop}),setInterval:noop,setTimeout:noop,clearTimeout:noop,
    addEventListener:noop,dispatchEvent:noop,location:{search:''},
    document:{body:{dataset:{}},addEventListener:noop,querySelector:noop,documentElement:{lang:'en',classList:{toggle:noop},style:{setProperty:noop}}},
    sessionStorage:{getItem:noop,setItem:noop},localStorage:storage,DDB_BOOT:{theme:noop},
    DDB:{room:{guest:true},ui:{toast:noop},store:{save:noop},util:{uid:()=>'fork'},
      draft:{key,load:k=>JSON.parse(storage.getItem(key(k)))?.data,clear:k=>{storage.removeItem(key(k));return true}}}
  }
  ctx.window=ctx
  vm.runInNewContext(code,ctx)
  return {files,storage,ws:ctx.WS,draft:ctx.DDB.draft}
}

async function main(){
  for(const hook of ['afterRead','afterWrite']){
    const {files,storage,ws}=workspace()
    storage[hook]=k=>{
      if(k!==key('er'))return
      files.set(k,legacy('B'))
      delete storage[hook]
    }
    assert.equal(ws.get('er').model.name,'A')
    if(hook==='afterWrite')assert.equal(ws.save('er',model('first')),true)
    assert.equal(ws.save('er',model('second')),false)
    assert.equal(files.get(key('er')),legacy('B'))
    assert.equal(JSON.parse(files.get(key('er:fork'))).data.model.name,'second')
  }
  for(const bad of ['', '{', '{}', '{"data":false}', '{"data":null}', 'NKDB-DRAFT-1:0:bad:x']){
    const {files,ws,draft}=workspace()
    files.set(key('er:other'),bad)
    await assert.rejects(ws.readProject('other'),e=>e.name==='SyntaxError'||/Unreadable draft|Invalid compressed/.test(e.message))
    files.set(key('er'),bad)
    assert.equal(ws.get('er'),null)
    assert.throws(()=>ws.data())
    assert.equal(ws.save('er',model('new')),false)
    assert.equal(draft.clear('er'),false)
    assert.equal(files.get(key('er')),bad)
  }
  const {ws,storage,files}=workspace()
  assert.equal(ws.get('er').model.name,'A')
  assert.equal(ws.save('er',model('new')),true)
  assert.equal(ws.data().er.model.name,'new')
  assert.deepEqual(Object.keys(JSON.parse(files.get(key('er')))),['kind','data','savedAt'])
  storage.afterRead=k=>{if(k===key('er'))throw Error('Storage unavailable')}
  assert.equal(ws.save('er',model('lost')),false)
  assert.equal(JSON.parse(files.get(key('er'))).data.model.name,'new')
  console.log('PASS draft baseline races, damaged local and other workspace records, legacy envelopes and read failures')
}
main().catch(e=>{console.error(e);process.exitCode=1})
