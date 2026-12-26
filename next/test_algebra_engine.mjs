/** Exercise the real compiled evaluator without a browser or saved project. */
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'

const bundle=await build({entryPoints:[fileURLToPath(new URL('./algebra-engine.ts',import.meta.url))],bundle:true,format:'esm',write:false})
const {evaluate}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const en=s=>s
const relation=(name,cols)=>({kind:'relation',name,cols,children:[]})
const op=(kind,children,props={})=>({kind,children,...props})
const R=relation('R','id,city,score'),S=relation('S','id,course')
const data={R:[{id:1,city:'A',score:40},{id:2,city:'B',score:90},{id:3,city:'A',score:null},{id:1,city:'A',score:40}],
  S:[{id:1,course:'DB'},{id:2,course:'DB'},{id:1,course:'IT'},{id:4,course:'AI'}]}
const calc=(n,d=data)=>evaluate(n,JSON.stringify(d),en)
const result=(n,d)=>calc(n,d).get(n)
const rows=(n,d)=>result(n,d).rows
const join=op('join',[R,S],{cond:'S.id = R.id'})
const selection=op('select',[join],{pred:"(S.course = 'DB' OR S.course = 'AI') AND NOT S.id=4"})
const projection=op('project',[selection],{cols:'city'})
const unchanged=JSON.stringify(projection)
const steps=calc(projection)
assert.equal(JSON.stringify(projection),unchanged)
assert.deepEqual([...steps.keys()],[R,S,join,selection,projection])
assert.equal(steps.get(R).rows.length,3)
assert.deepEqual(steps.get(join).join,{pairs:12,probes:3,matches:3})
assert.deepEqual(steps.get(selection).pushdown,{left:false,before:7,after:5})
assert.deepEqual(steps.get(projection).rows,[['A'],['B']])
assert.deepEqual(result(op('select',[join],{pred:'score ≥ 50'})).pushdown,{left:true,before:7,after:5})
assert.equal(result(op('select',[join],{pred:'S.id = R.id'})).pushdown,undefined)
assert.deepEqual(rows(op('select',[R],{pred:'NOT score = 40 ∨ score IS NULL'})),[[2,'B',90],[3,'A',null]])
assert.deepEqual(rows(op('select',[R],{pred:'score IS NOT NULL ∧ score <> 90'})),[[1,'A',40]])
assert.equal(rows(op('product',[R,S])).length,12)
assert.equal(rows(op('join',[R,S],{cond:'S.id < R.id'})).length,5)
const renamed=op('rename',[S],{map:'课程(编号,课程名)'})
assert.deepEqual(rows(op('project',[renamed],{cols:'课程.课程名'})),[['DB'],['IT'],['AI']])
const courses=op('project',[S],{cols:'course'}),required=relation('Needed','course')
const subset={...data,Needed:[{course:'IT'},{course:'DB'}]}
assert.deepEqual(rows(op('union',[required,courses]),subset),[['IT'],['DB'],['AI']])
assert.deepEqual(rows(op('intersect',[courses,required]),subset),[['DB'],['IT']])
assert.deepEqual(rows(op('diff',[courses,required]),subset),[['AI']])
assert.deepEqual(rows(op('division',[S,required]),subset),[[1]])
assert.deepEqual(rows(op('division',[S,required]),{...data,Needed:[]}),[[1],[2],[4]])
const group=op('group',[R],{groupBy:'city',aggs:'COUNT(*) AS n, COUNT(score) AS m, AVG(score), SUM(score), MIN(score), MAX(score)'})
assert.deepEqual(rows(group),[['A',2,1,40,40,40,40],['B',1,1,90,90,90,90]])
assert.deepEqual(rows({...group,groupBy:''},{R:[]}),[[0,0,null,null,null,null]])
assert.throws(()=>rows({...group,aggs:'COUNT(*) AS city'}),/unique aliases/)
assert.throws(()=>rows({...selection,pred:'id=1'}),/Ambiguous/)
assert.throws(()=>rows({...selection,pred:'score = 1; alert(42)'}),/condition/)
assert.throws(()=>rows({...selection,pred:'score = "x"'}),/different types/)
assert.throws(()=>rows({...selection,pred:'score = 1'.repeat(301)}),/condition/)
assert.throws(()=>rows(op('slot',[])),/Complete the tree/)
assert.throws(()=>rows(op('union',[R,S])),/schemas/)
assert.throws(()=>rows(R,{R:[{id:1}]}),/columns/)
assert.throws(()=>rows(R,{R:[{id:1,city:{},score:0}]}),/invalid value/)
assert.throws(()=>rows(R,{R:[{id:1,city:'x',score:0},{id:'1',city:'x',score:0}]}),/Mixed column/)
const big=Array.from({length:250},(_,id)=>({id}))
const A=relation('A','id'),B=relation('B','id')
assert.throws(()=>rows(op('product',[A,B]),{A:big,B:big}),/smaller teaching dataset/)
assert.equal(rows(op('join',[A,B],{cond:'A.id=B.id'}),{A:big,B:big}).length,250)
assert.deepEqual(rows(op('join',[A,B],{cond:'A.id=B.id'}),{A:[{id:null}],B:[{id:null}]}),[])
assert.throws(()=>evaluate(R,'{',(_,it)=>it),/JSON non valido/)
assert.throws(()=>evaluate(R,'[]',(_,it,zh)=>zh),/请使用关系名/)
console.log('PASS designQT all operators, set and null semantics, comparison, malformed data and limits')
const {optimizeAlgebra}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const pair=op('distinct',[op('distinct',[R])])
const optimized=optimizeAlgebra(pair)
assert.deepEqual(optimized.steps,['redundant-distinct'])
for(const semantics of ['bag','set']){
 const run=n=>evaluate(n,JSON.stringify(data),en,{semantics}).get(n).rows
 assert.deepEqual(run(optimized.tree),run(pair))
}
// Exercise the entire plan, including intermediate rows and optimizer equivalence.
const grouped=op('group',[selection],{groupBy:'city',aggs:'COUNT(*) AS total'})
const ranked=op('project',[grouped],{cols:'city, total, DENSE_RANK() OVER (ORDER BY total DESC) AS place'})
const ordered=op('sort',[ranked],{cols:'place ASC, city ASC'})
const chain=op('distinct',[op('distinct',[ordered])])
for(const semantics of ['bag','set']){
 const run=tree=>evaluate(tree,JSON.stringify(data),en,{semantics})
 const steps=run(chain)
 assert(steps.get(join).rows.length>=steps.get(selection).rows.length)
 assert.equal(steps.get(grouped).rows.length,2)
 const expected=semantics==='set'?[['A',1,1],['B',1,1]]:[['A',2,1],['B',1,2]]
 assert.deepEqual(steps.get(ordered).rows,expected)
 const {tree,steps:rules}=optimizeAlgebra(chain)
 assert(rules.length)
 assert.deepEqual(run(tree).get(tree).rows,steps.get(chain).rows)
}
console.log('PASS JOIN, selection, grouping, dense rank, stable sorting and optimization')
