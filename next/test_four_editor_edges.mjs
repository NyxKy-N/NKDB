import assert from 'node:assert/strict'
import {buildSync} from 'esbuild'
import {fileURLToPath} from 'node:url'

const bundle=buildSync({
  stdin:{contents:['er-extraction','tr-import','schema-export','ddl-roundtrip','noer-schema','algebra-engine','semantic-diff','migration-diff']
    .map(name=>"export * from './"+name+".ts'").join('\n'),resolveDir:fileURLToPath(new URL('.',import.meta.url))},
  bundle:true,format:'cjs',platform:'node',write:false,define:{__EXAM__:'false'}
})
const mod={}
new Function('module','require',bundle.outputFiles[0].text)(mod,process.getBuiltinModule('module').createRequire(import.meta.url))
const {semanticDiff,flattenComposite,parseDDL,ddlOf,checkDdlOrder,inferDocuments,documentSchema,validateDocument,evaluate,optimizeAlgebra,generateMigrationSql}=mod.exports
let seq=0
const uid=k=>k+(++seq),t=s=>s

const owner={id:'a',name:'Person',attributes:[{id:'p',name:'profile',composite:true,children:[
  {id:'addr',name:'addresses',multi:true,min:1,max:'5',composite:true,children:[{id:'city',name:'city',multi:false,nocard:true}]}
]}]}
const model={entities:[owner],relationships:[]}
const before=structuredClone(model)
assert.match(flattenComposite(model,owner,'p',t).error,/addresses/)
assert.deepEqual(model,before)
owner.attributes[0].children[0].multi=false
assert.equal(flattenComposite(model,owner,'p',t).apply()[0].id,'city')

const parse=s=>parseDDL(s,[],uid,t).tables
const tables=parse('CREATE TABLE t(note TEXT,a INT,b INT,PRIMARY KEY(b,a)); CREATE TABLE child(x INT,y INT,FOREIGN KEY(x,y) REFERENCES t(b,a));')
const saved=JSON.parse(JSON.stringify(tables))
assert.deepEqual(saved[0].attrs.map(a=>a.name),['note','a','b'])
for(const dialect of ['PostgreSQL','SQLite','MySQL','MariaDB','SQL Server','Oracle']){
  const sql=ddlOf(saved,'',dialect)
  assert.deepEqual(checkDdlOrder(sql,saved),[],dialect)
}
const other=structuredClone(saved[0])
other.attrs[1]._pkOrder=0
other.attrs[2]._pkOrder=1
assert.deepEqual(checkDdlOrder(ddlOf(saved),[other]),['t'])
assert.match(generateMigrationSql([saved[0]],[other]).sql,/PRIMARY KEY \("a", "b"\)/)
const trSnapshot=t=>({translater:{tables:[t]}})
assert.ok(semanticDiff(trSnapshot(saved[0]),trSnapshot(other)).changes.some(c=>c.entityType==='pk'))
const legacy=structuredClone(other)
legacy.attrs.forEach(a=>delete a._pkOrder)
assert.match(ddlOf([legacy]),/PRIMARY KEY \("a", "b"\)/)
assert.throws(()=>parse('CREATE TABLE t(a INT,b INT,PRIMARY KEY(b,a));CREATE TABLE c(x INT,y INT,FOREIGN KEY(x,y) REFERENCES t(a,b));'))

const doc={scores:[1,null,3],mixed:[1,'x',null],objects:[{id:1},null],empty:[],nested:[[1],[2]]}
const fields=JSON.parse(JSON.stringify(inferDocuments([doc],uid).fields))
const valid=obj=>validateDocument({fields},obj).ok
assert.ok(valid(doc))
assert.ok(!valid({scores:null}))
assert.ok(!valid({scores:['1']}))
assert.ok(!valid({mixed:[true]}))
assert.ok(!valid({nested:[1]}))
for(const mongo of [false,true]){
  const output=documentSchema(fields,mongo,new Map())
  const schema=(mongo?output.$jsonSchema:output).properties
  const key=mongo?'bsonType':'type'
  assert.deepEqual(schema.scores.items[key],[mongo?'int':'integer','null'])
  assert.deepEqual(schema.objects.items[key],['object','null'])
  assert.equal(schema.mixed.items.anyOf.length,3)
}
const noSnapshot=fields=>({noer:{model:{collections:[{id:'test',name:'test',fields}]}}})
const tightened=structuredClone(fields)
tightened[0].itemNullable=false
assert.ok(semanticDiff(noSnapshot(fields),noSnapshot(tightened)).changes.some(c=>c.severity==='breaking'))
assert.ok(!validateDocument({fields:tightened},doc).ok)
const source=JSON.stringify({R:[1,1,1,null,null].map(x=>({x})),S:[1,1,null,2].map(x=>({x}))})
const relation=name=>({kind:'relation',name,cols:'x',children:[]})
for(const [kind,bag,set] of [['union',9,3],['intersect',3,2],['diff',2,0]]){
  const root={kind,children:[relation('R'),relation('S')]}
  for(const semantics of ['bag','set']){
    const rows=q=>evaluate(q,source,t,{semantics}).get(q).rows
    assert.equal(rows(root).length,semantics==='bag'?bag:set)
    const wrap=child=>({kind:'project',cols:'x',children:[child]})
    const tree=wrap(wrap(root))
    const result=optimizeAlgebra(tree)
    assert.deepEqual(rows(result.tree),rows(tree))
    assert.ok(result.steps.includes('projection-merge'))
  }
}
console.log('PASS four editors: nested groups, six DDL round trips, document validation and bag/set optimization')
