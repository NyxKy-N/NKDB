import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import ts from 'typescript'
import {build} from 'esbuild'

const js=ts.transpileModule(readFileSync(new URL('./algebra-text.ts',import.meta.url),'utf8'),{
  compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}
}).outputText
const {formatAlgebra,parseAlgebra}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))

let seq=0
const create=kind=>({kind,children:[]})
const createWithId=kind=>({id:'n_'+(++seq),kind,name:'',cols:'',pred:'',map:'',cond:'',groupBy:'',aggs:'',children:[]})
const existing=[{name:'STUDENT',cols:'Name, Age'}]
const existingSnap=JSON.stringify(existing)
const parse=text=>parseAlgebra(text,create,existing)

/* ---- 1. Standard & Extended Operator Parsing + Round-Trip Serialization ---- */
const query=parse('π Name (σ Age > 18 (STUDENT))')
assert.equal(query.children[0].children[0].cols,'Name, Age')
assert.equal(parse('A UNION B * C').children[1].kind,'product')

const roundTripExprs=[
  'π_{Name}(σ_{Age > 18}(STUDENT))',
  '(A ⋈_{A.id=B.id} B)',
  '(A ⋈ B)',
  '(A ⟕ B)',
  '(A ⟕_{A.id=B.id} B)',
  '(A ⟖_{A.id=B.id} B)',
  '(A ⟗ B)',
  '(A ⋉ B)',
  '(A ⋉_{A.id=B.id} B)',
  '(A ⋊ B)',
  '(A ▷ B)',
  '(A ▷_{A.id=B.id} B)',
  '(A ÷ B)',
  'π_{name, price * qty AS total}(Orders)',
  'γ_{city; COUNT(*) AS n}(C)',
  'ρ_{B(x,y)}(A)',
  'τ_{score DESC, name ASC}(STUDENT)',
  'δ(STUDENT)',
  "σ_{Name = 'a)'}(A)"
]
for(const s of roundTripExprs){
  const tree=parse(s)
  assert.deepEqual(parse(formatAlgebra(tree,'ascii')),tree,'ASCII round-trip failed for '+s)
  assert.deepEqual(parse(formatAlgebra(tree,'unicode')),tree,'Unicode round-trip failed for '+s)
}
assert.equal(parse('A ⋈ B').kind,'njoin')
assert.equal(parse('A ⟕ B').kind,'ljoin')
assert.equal(parse('A ⟖ B').kind,'rjoin')
assert.equal(parse('A ⟗ B').kind,'fjoin')
assert.equal(parse('A ⋉ B').kind,'lsemi')
assert.equal(parse('A ⋊ B').kind,'rsemi')
assert.equal(parse('A ▷ B').kind,'anti')
assert.equal(parse('τ_{age DESC}(A)').kind,'sort')
assert.equal(parse('δ(A)').kind,'distinct')

assert.match(formatAlgebra(query,'mathml'),/&gt;/)
assert.ok(formatAlgebra(query,'latex').includes('\\pi'))
assert.ok(formatAlgebra(parse('A ⋉ B'),'latex').includes('\\ltimes'))
assert.ok(formatAlgebra(parse('A ⋊ B'),'latex').includes('\\rtimes'))
assert.ok(formatAlgebra(parse('A ▷ B'),'latex').includes('\\triangleright'))
assert.ok(formatAlgebra(parse('τ_{x DESC}(A)'),'latex').includes('\\tau'))
assert.ok(formatAlgebra(parse('δ(A)'),'latex').includes('\\delta'))
assert.ok(formatAlgebra(parse('A ⟕ B'),'mathml').includes('⟕'))

// Parse failures must throw cleanly without mutating existing catalog.
for(const s of ['A B','σ_{x}(A','A ⋈_{} B','A ⋈_{?} B','A JOIN B','('.repeat(100)+'A'+')'.repeat(100),'A;alert(1)']){
  assert.throws(()=>parse(s),'Expected parse failure for: '+s)
}
assert.equal(JSON.stringify(existing),existingSnap)

/* ---- 2. Extended Engine Evaluation, Column Lineage & Safe Equivalences ---- */
const bundle=await build({
  entryPoints:[fileURLToPath(new URL('./algebra-engine.ts',import.meta.url))],
  bundle:true,format:'esm',write:false
})
const {evaluate,inferSchema,traceColumnLineage,suggestEquivalences}=await import(
  'data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
const en=s=>s
const rel=(id,name,cols)=>({id,kind:'relation',name,cols,pred:'',map:'',cond:'',groupBy:'',aggs:'',children:[]})
const op=(id,kind,children,props={})=>({id,kind,name:'',cols:'',pred:'',map:'',cond:'',groupBy:'',aggs:'',children,...props})

const R=rel('r1','R','id,city,price,qty')
const S=rel('r2','S','id,course')
const data={
  R:[{id:1,city:'Rome',price:10,qty:2},{id:2,city:'Milan',price:20,qty:3},{id:3,city:'Rome',price:15,qty:1}],
  S:[{id:1,course:'DB'},{id:2,course:'AI'},{id:4,course:'OS'}]
}
const evalRows=(tree,d=data)=>evaluate(tree,JSON.stringify(d),en).get(tree).rows

// Natural join, outer joins, semi joins, anti join, sort, distinct, extended projection
assert.deepEqual(evalRows(op('n1','njoin',[R,S])),[[1,'Rome',10,2,'DB'],[2,'Milan',20,3,'AI']])
assert.equal(evalRows(op('n2','ljoin',[R,S])).length,3)
assert.deepEqual(evalRows(op('n2','ljoin',[R,S]))[2],[3,'Rome',15,1,null])
assert.equal(evalRows(op('n3','rjoin',[R,S])).length,3)
assert.deepEqual(evalRows(op('n3','rjoin',[R,S]))[2],[4,null,null,null,'OS'])
assert.equal(evalRows(op('n4','fjoin',[R,S])).length,4)
assert.deepEqual(evalRows(op('n5','lsemi',[R,S])).map(r=>r[0]),[1,2])
assert.deepEqual(evalRows(op('n6','rsemi',[R,S])).map(r=>r[0]),[1,2])
assert.deepEqual(evalRows(op('n7','anti',[R,S])).map(r=>r[0]),[3])
assert.deepEqual(evalRows(op('n8','project',[R],{cols:'city, price * qty AS total'})),[['Rome',20],['Milan',60],['Rome',15]])
assert.deepEqual(evalRows(op('n9','sort',[R],{cols:'price DESC, id ASC'})).map(r=>r[0]),[2,3,1])
assert.equal(evalRows(op('n10','distinct',[R])).length,3)
assert.deepEqual(inferSchema(op('n1','njoin',[R,S])).map(c=>c.name),['id','city','price','qty','course'])

/* ---- 3. Column Lineage Tracing ---- */
const renamedS=op('rn1','rename',[S],{map:'Courses(cid, topic)'})
const joined=op('j1','join',[R,renamedS],{cond:'R.id = Courses.cid'})
const extProj=op('p1','project',[joined],{cols:'city AS town, topic, price * qty AS revenue'})
const linTown=traceColumnLineage(extProj,'town')
assert.equal(linTown.found,true)
assert.deepEqual(linTown.origins,[{table:'R',nodeId:'r1',column:'city'}])
assert.equal(linTown.renames.length,1)
assert.equal(linTown.renames[0].to,'town')

const linTopic=traceColumnLineage(extProj,'topic')
assert.deepEqual(linTopic.origins,[{table:'S',nodeId:'r2',column:'course'}])
assert.ok(linTopic.renames.some(r=>r.nodeId==='rn1'&&r.to==='Courses.topic'))

const linRev=traceColumnLineage(extProj,'revenue')
assert.equal(linRev.origins.length,2)
assert.deepEqual(linRev.origins.map(o=>o.column).sort(),['price','qty'])

// Aggregation lineage
const grouped=op('g1','group',[R],{groupBy:'city',aggs:'SUM(price) AS total_price'})
const linAgg=traceColumnLineage(grouped,'total_price')
assert.equal(linAgg.found,true)
assert.deepEqual(linAgg.origins,[{table:'R',nodeId:'r1',column:'price'}])
assert.equal(linAgg.aggregationSources.length,1)

// Dropped column tracking
const linDropped=traceColumnLineage(extProj,'qty')
assert.equal(linDropped.found,false)
assert.equal(linDropped.projectionDrops.length,1)
assert.equal(linDropped.projectionDrops[0].nodeId,'p1')
assert.deepEqual(linDropped.origins,[{table:'R',nodeId:'r1',column:'qty'}])

/* ---- 4. Safe Equivalence Transformations ---- */
// 4a. Selection split
const splitTree=op('s1','select',[R],{pred:'price > 10 AND qty >= 2'})
const splitSnap=JSON.stringify(splitTree)
const splitSug=suggestEquivalences(splitTree)
assert.equal(JSON.stringify(splitTree),splitSnap) // pure!
assert.ok(splitSug.some(s=>s.rule==='selection-split'))
assert.deepEqual(evalRows(splitSug.find(s=>s.rule==='selection-split').after),evalRows(splitTree))

// 4b. Selection combine
const combTree=op('s1','select',[op('s2','select',[R],{pred:'qty >= 2'})],{pred:'price > 10'})
const combSug=suggestEquivalences(combTree)
assert.ok(combSug.some(s=>s.rule==='selection-combine'))
assert.deepEqual(evalRows(combSug.find(s=>s.rule==='selection-combine').after),evalRows(combTree))

// 4c. Safe selection pushdown across inner join / natural join / product
const pushInner=op('s1','select',[op('j1','join',[R,S],{cond:'R.id = S.id'})],{pred:'price > 12'})
const pushInnerSug=suggestEquivalences(pushInner)
assert.ok(pushInnerSug.some(s=>s.rule==='selection-pushdown'))
assert.deepEqual(evalRows(pushInnerSug.find(s=>s.rule==='selection-pushdown').after),evalRows(pushInner))

const pushNat=op('s1','select',[op('nj1','njoin',[R,S])],{pred:"course = 'DB'"})
assert.ok(suggestEquivalences(pushNat).some(s=>s.rule==='selection-pushdown'))

// 4d. EXPLICITLY BLOCKED unsafe pushdowns!
const blockedCases=[
  op('s1','select',[op('lj1','ljoin',[R,S],{cond:'R.id = S.id'})],{pred:"course = 'DB'"}),     // left outer join
  op('s1','select',[op('rj1','rjoin',[R,S],{cond:'R.id = S.id'})],{pred:'price > 10'}),         // right outer join
  op('s1','select',[op('fj1','fjoin',[R,S],{cond:'R.id = S.id'})],{pred:'price > 10'}),         // full outer join
  op('s1','select',[op('g1','group',[R],{groupBy:'city',aggs:'SUM(price) AS tot'})],{pred:'tot > 10'}), // grouping
  op('s1','select',[op('d1','division',[S,rel('r3','Needed','course')])],{pred:'id > 1'}),      // division
  op('s1','select',[op('df1','diff',[R,rel('r4','R2','id,city,price,qty')])],{pred:'price > 10'}), // set diff
  op('s1','select',[op('j1','join',[R,S],{cond:'R.id = S.id'})],{pred:'price IS NULL'}),        // NULL-unsafe
  op('s1','select',[op('j1','join',[R,S],{cond:'R.id = S.id'})],{pred:'R.id = S.id'})           // references both sides
]
for(const tree of blockedCases){
  const sug=suggestEquivalences(tree)
  assert.equal(sug.some(s=>s.rule==='selection-pushdown'),false,'Pushdown must be blocked for '+formatAlgebra(tree,'ascii'))
}

// 4e. Projection merge
const projMerge=op('p1','project',[op('p2','project',[R],{cols:'id, city, price'})],{cols:'city'})
const projSug=suggestEquivalences(projMerge)
assert.ok(projSug.some(s=>s.rule==='projection-merge'))
assert.deepEqual(evalRows(projSug.find(s=>s.rule==='projection-merge').after),evalRows(projMerge))

// Computed inner projection must NOT be merged away
const projComputed=op('p1','project',[op('p2','project',[R],{cols:'city, price * qty AS total'})],{cols:'total'})
assert.equal(suggestEquivalences(projComputed).some(s=>s.rule==='projection-merge'),false)

// 4f. Redundant double distinct removal
const dblDedup=op('d1','distinct',[op('d2','distinct',[R])])
const dedupSug=suggestEquivalences(dblDedup)
assert.ok(dedupSug.some(s=>s.rule==='redundant-distinct'))
assert.equal(dedupSug.find(s=>s.rule==='redundant-distinct').after.children[0].kind,'relation')

// Unused helper check
void createWithId
console.log('PASS designQT extended operators, lineage tracing, and safe equivalence transformations')
