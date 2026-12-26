/** Differential oracle only. The production TS module never loads or rewrites legacy sources. */
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {createHash} from 'node:crypto'
import {runInNewContext} from 'node:vm'

const built = await build({entryPoints:[fileURLToPath(new URL('./recovery-merge.ts', import.meta.url))],
  bundle:true, format:'esm', write:false})
const {createRecoveryMerge, problem} = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].contents).toString('base64'))
const source = readFileSync(new URL('../assets/js/recovery.js', import.meta.url), 'utf8')
const fixture = source.slice(source.indexOf('  function fingerprint(obj)'), source.indexOf('  async function saveTag'))
const kinds = ['er', 'translater', 'noer', 'ra']
const hash = async raw => createHash('sha256').update(raw).digest('base64')
const services = {kinds, check() {}}
function baseline(digest) {
  return runInNewContext(fixture + '\n;({mergeProject,fingerprint})', {WS:services, crypto:{subtle:!!digest}, digest})
}
const modern = createRecoveryMerge(services)
const legacy = baseline()
assert.equal(problem(428).status, 428)
for (const digest of [undefined, hash]) {
  const next = createRecoveryMerge({...services, digest}), old = baseline(digest)
  for (const project of [{data:{}}, {data:{ra:null,er:{name:'学生'},unrelated:true},database:'AQID',history:[{}]},
    {data:{ra:{root:1},translater:{},noer:{},er:{x:'città'}}}]) {
    assert.equal(await next.fingerprint(project), await old.fingerprint(project))
  }
}

const entity = (id, x=0, name=id, attributes=[]) => ({id, x, name, attributes})
const er = (entities, relationships=[]) => ({data:{er:{model:{entities, relationships}}}})
const attrs = ids => er([entity('e',0,'e',[...ids].map(id=>({id})))])
let count=0
function compare(base, local, remote, resolve=false) {
  const original = JSON.stringify([base, local, remote])
  const outcome = api => {
    const choices = []
    const choose = (path, l, r) => { choices.push([path,l,r]); return r }
    try {
      const result = api.mergeProject(base, local, remote, resolve ? choose : undefined)
      return JSON.stringify({result, choices})
    } catch (error) {
      assert.equal(error.status,412)
      return 412
    }
  }
  assert.equal(outcome(modern), outcome(legacy))
  assert.equal(JSON.stringify([base, local, remote]), original)
  count++
}

const base = er([entity('a')])
const local = {...er([entity('a',0,'ours',[entity('c')]),entity('x')]), name:'local',history:[1]}
const remote = er([entity('a',18,'a',[entity('d')]),entity('y')])
compare(base,local,remote)
compare(base,local,er([]))
compare(base,er([]),er([entity('a')],[{id:'r',participants:[{entityId:'a'}]}]))
for (const resolve of [true,false]) {
  compare(base, local, er([entity('a',0,'theirs')]), resolve)
  compare(base, {...local,database:'one'}, {...remote,database:'two'}, resolve)
  compare({data:{ra:{x:null}}}, {data:{ra:{x:1}}}, {data:{ra:{x:false}}}, resolve)
}
for (const a of ['AB', 'ABC', 'AXB', 'AXYB', 'AYXB', 'AXXB', 'BA', 'A', 'B', 'XYAB', 'BY', 'AXBY']) {
  for (const b of ['AB', 'ABC', 'AXB', 'AXYB', 'AYXB', 'AXXB', 'BA', 'A', 'B', 'XYAB', 'BY', 'AXBY'])
    compare(attrs('AB'), attrs(a), attrs(b))
}
const nested = (v, n) => ({data:Array.from({length:n}).reduce(x=>({child:x}),v)})
for(const n of [59,60,61]) compare(nested(0,n),nested(1,n),nested(2,n),true)
compare({data:{}}, {data:JSON.parse('{"__proto__":1}')}, {data:{other:true}})
compare({data:{ra:[1]}}, {data:{ra:[2]}}, {data:{ra:[3]}})
assert.throws(()=>createRecoveryMerge({kinds,check(){throw Error('refused')}}).mergeProject(base,local,remote),/refused/)
console.log('PASS recovery merge',count,'differential cases, both fingerprint formats and validation hook')

{
 const rows=(...ids)=>({data:{translater:{tables:ids.map(id=>({id,name:id}))}}})
 const base=rows('a','b','c'),local=rows('b','a','c'),remote=rows('a','x','c','b')
 remote.data.translater.tables[0].name='new'
 assert.throws(()=>modern.mergeProject(base,local,remote))
 const merged=modern.mergeProject(base,local,remote,undefined,()=> 'left')
 assert.deepEqual(merged.data.translater.tables.map(r=>r.name),['b','new','x','c'])
 const keys=(...columns)=>({data:{translater:{columns}}})
 assert.deepEqual(modern.mergeProject(keys('a','b'),keys('b','a'),keys('a','c'),undefined,()=> 'right').data.translater.columns,['a','c'])
 console.log('PASS order conflict preserves concurrent additions, edits and composite column order')
}
