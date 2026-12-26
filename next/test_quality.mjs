import assert from 'node:assert/strict'
import {buildSync} from 'esbuild'
import {fileURLToPath} from 'node:url'

const bundle=buildSync({
  stdin:{contents:['ddl-merge','er-schema','er-extraction','tr-import','schema-export','ddl-roundtrip','noer-schema','algebra-engine','semantic-diff','migration-diff','query-window','query-bridge','algebra-text']
    .map(name=>"export * from './"+name+".ts'").join('\n'),resolveDir:fileURLToPath(new URL('.',import.meta.url))},
  bundle:true,format:'cjs',platform:'node',write:false,define:{__EXAM__:'false'}
})
const mod={}
new Function('module','require',bundle.outputFiles[0].text)(mod,process.getBuiltinModule('module').createRequire(import.meta.url))
const {guessType,inferType,generateSampleDocument,validateDocument,evaluate,parseDDL}=mod.exports
const en=x=>x
const col=f=>({id:'c',name:'C',fields:[{name:'v',...f}]})
const sample=col({type:'array',itemType:'string',minItems:26})
const emoji=col({type:'string',maxLength:1})
const R={kind:'relation',name:'R',cols:'x',children:[]}
const sort={kind:'sort',cols:'x ASC',children:[R]}
const rows=evaluate(sort,JSON.stringify({R:[{x:'a'},{x:'Z'}]}),en).get(sort).rows
console.log(['candidateName','corporateName','holidayName','updatedBy'].map(guessType),generateSampleDocument(sample).v.length,validateDocument(emoji,{v:'🙂'}).ok,rows)
const {planDdl}=mod.exports
for(const [type,names] of Object.entries({
 'VARCHAR(255)':['candidateName','corporateName','holidayName','updatedBy','created_by','PRICE_CODE','nome','手机','birthPlaceName','email','phoneNumber','名称','indirizzo'],
 DATE:['birthDate','日期','dataNascita','created_on'],
 TIMESTAMP:['createdAt','updated_at','更新时间'],
 'DECIMAL(10,2)':['prezzo','totalPrice','rate','金额'],
 BOOLEAN:['isOn','isEnabled','isActive','has_access','是否启用'],
 INT:['dataCount','dataVersion','dataSize','customerID','ID','customerId2','qty','orderCount','数量','quantità'],
 UUID:['ownerUUID','uuid'],BIGINT:['snowflakeId']
}))for(const name of names)assert.equal(guessType(name),type,name)
assert.equal(inferType('createdAt','TEXT'),'TEXT')
assert.deepEqual(rows,[['Z'],['a']])
assert.equal(generateSampleDocument(sample).v.length,26)
for(const v of ['🙂','𠀋','ù','中'])assert(validateDocument(emoji,{v}).ok)
assert(!validateDocument(emoji,{v:'e\u0301'}).ok)
for(const f of [
 {type:'number',minimum:3,exclusiveMaximum:3.01},
 {type:'integer',exclusiveMinimum:2.2,maximum:5,multipleOf:2},
 {type:'array',itemType:'integer',uniqueItems:true,minItems:26},
 {type:'timestamp',maximum:100},
 {type:'array',itemType:'integer',exclusiveMinimum:0,uniqueItems:true,minItems:26},
 {type:'array',itemType:'date',uniqueItems:true,minItems:32},
 {type:'array',itemType:'boolean',defaultValue:false,uniqueItems:true,minItems:2},
 {type:'array',itemType:'binary',uniqueItems:true,minItems:4},
 {type:'string',minLength:16,maxLength:16},
 {type:'string',example:'🙂x',maxLength:1},
 {type:'array',itemType:'object',minItems:3,children:[{name:'a',type:'string',format:'email'}]}
]){
 const c=col(f)
 assert(validateDocument(c,generateSampleDocument(c)).ok)
}
for(const f of [{type:'string',minLength:1e10},{type:'array',minItems:1e10},{type:'integer',minimum:2,maximum:1},{type:'array',itemType:'boolean',uniqueItems:true,minItems:3}]){
 assert.throws(()=>generateSampleDocument(col(f)))
}
for(const limits of [{nodes:4},{bytes:5},{signal:AbortSignal.abort()},{ms:0}])assert.throws(()=>generateSampleDocument(sample,undefined,limits))
assert(!validateDocument(col({type:'number',multipleOf:0.1}),{v:0.31}).ok)
assert(validateDocument(col({type:'number',multipleOf:0.1}),{v:0.3}).ok)
let seq=0
const parse=sql=>parseDDL(sql,[],p=>p+(++seq),en).tables
const scoped=parse('CREATE TABLE north.inventory(id INT PRIMARY KEY);')
assert.throws(()=>planDdl(scoped,parse('CREATE TABLE south.inventory(id INT PRIMARY KEY);'),'merge',en))
const deep={}
deep.child=deep
assert.equal(validateDocument(sample,deep).ok,false)
const old=parse('CREATE TABLE p(id INT PRIMARY KEY);CREATE TABLE q(id INT PRIMARY KEY);CREATE TABLE c(n INT REFERENCES p(id), CONSTRAINT second FOREIGN KEY(n) REFERENCES q(id) ON DELETE RESTRICT);')
const incoming=parse('CREATE TABLE p(id INT PRIMARY KEY);CREATE TABLE q(id INT PRIMARY KEY);CREATE TABLE c(n INT REFERENCES p(id), CONSTRAINT second FOREIGN KEY(n) REFERENCES q(id) ON DELETE CASCADE ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED);')
const original=JSON.stringify(old)
const plan=planDdl(old,incoming,'merge',en)
assert(plan.conflict)
const mixed=structuredClone(incoming)
mixed[2].attrs[0]._default='7'
const individual=planDdl(old,mixed,'merge',en)
assert.equal(individual.conflicts.length,2)
const choice=planDdl(old,mixed,'merge',en,'keep',{[individual.conflicts[1].id]:'incoming'})
assert.equal(choice.tables[2].attrs[0]._default,undefined)
assert.equal(choice.tables[2].foreignKeys[0].onDelete,'CASCADE')
assert.deepEqual(plan.errors,[])
assert.match(plan.lines.join(' '),/RESTRICT.*CASCADE/)
const fk=plan.tables[2].foreignKeys[0]
assert.equal(fk.id,old[2].foreignKeys[0].id)
assert.equal(fk.refTableId,old[1].id)
assert.equal(fk.onDelete,'CASCADE')
assert.equal(fk.onUpdate,'CASCADE')
assert(fk.initiallyDeferred&&fk.deferrable)
assert.equal(planDdl(old,incoming,'merge',en,'keep').tables[2].foreignKeys[0].onDelete,'RESTRICT')
assert.equal(JSON.stringify(old),original)
assert.throws(()=>planDdl(old,incoming,'append',en))
assert.equal(planDdl(old,incoming,'replace',en).tables[0].id,incoming[0].id)
assert.equal(planDdl([],incoming,'append',en).tables.length,3)
const {DatabaseSync}=await import('node:sqlite')
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE R(x TEXT)')
const data=[null,'Z','a','🙂','Z','\ue000','é','e\u0301','中']
for(const x of data)db.prepare('INSERT INTO R VALUES (?)').run(x)
const tree={kind:'project',children:[sort],cols:'x, ROW_NUMBER() OVER (ORDER BY x) AS rn, RANK() OVER (ORDER BY x) AS r, DENSE_RANK() OVER (ORDER BY x) AS dr'}
const actual=evaluate(tree,JSON.stringify({R:data.map(x=>({x}))}),en,{semantics:'bag'}).get(tree).rows
assert.deepEqual(actual,db.prepare('SELECT x,ROW_NUMBER() OVER (ORDER BY x),RANK() OVER (ORDER BY x),DENSE_RANK() OVER (ORDER BY x) FROM R ORDER BY x').all().map(row=>Object.values(row)))
db.close()
console.log('PASS ER, noER constraints and budgets, DDL rules and SQLite Unicode ranking')

const {documentSchema,windowValues,semanticDiff,ddlOf,parseAlgebra,fromSql,toSql}=mod.exports
for(const factor of [0.1,0.5,1.5,2.25]){
 const model=col({type:'array',itemType:'integer',minimum:0,uniqueItems:true,minItems:5,multipleOf:factor})
 assert.equal(new Set(generateSampleDocument(model).v).size,5)
}
assert(!validateDocument(col({type:'mixed',enumValues:[1]}),{v:null}).ok)
assert(!validateDocument(col({type:'array',itemType:'mixed',enumValues:[1]}),{v:[null]}).ok)
assert.equal(documentSchema(col({type:'array',itemType:'date',format:'date'}).fields,false,new Map()).properties.v.items.format,'date')
for(const key of ['maxLength','minimum','uniqueItems','additionalProperties','multipleOf']){
 const snap=value=>({noer:{model:{collections:[col({type:'string',[key]:value})]}}})
 assert(semanticDiff(snap(1),snap(2),en).counts.byTool.noer>0,key)
}
assert.throws(()=>parse('CREATE TABLE bad(x INT PRIMARY KEY,y INT PRIMARY KEY);'),/PRIMARY KEY/)
const typed=parse('CREATE TABLE app.people(x VARCHAR(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin CHECK (x IS NOT NULL) CONSTRAINT named CHECK (x <> 1) CHECK (x <> 2));')
const ddl=ddlOf(typed,'example','MySQL')
assert.match(ddl,/CHARACTER SET utf8mb4 COLLATE utf8mb4_bin/)
assert.equal(ddl.match(/CHECK /g).length,3)
assert.match(ddl,/CONSTRAINT .named./)
const named=parse('CREATE TABLE x(v INT CONSTRAINT positive CHECK (v > 0) CHECK (v < 10));')
assert.equal(named[0].attrs[0]._checkName,'positive')
assert.match(ddlOf(named,'example','PostgreSQL'),/CONSTRAINT "positive" CHECK \(v > 0\)/)
assert.match(ddl,/CREATE TABLE .app.\..people./)
for(const fn of ['SUM','AVG'])assert.throws(()=>windowValues(fn+'(x) OVER ()',[[1e308],[1e308]],()=>0),/overflow/)
const sampleRows=JSON.stringify({R:[1,1,1,2].map(x=>({x})),S:[1,1,3].map(x=>({x}))})
for(const [op,expected] of Object.entries({UNION:[1,2,3],INTERSECT:[1],EXCEPT:[2],'UNION ALL':[1,1,1,2,1,1,3],'INTERSECT ALL':[1,1],'EXCEPT ALL':[1,2]})){
 const tree=parseAlgebra(fromSql('SELECT x FROM R '+op+' SELECT x FROM S'),kind=>({kind,children:[]}),[])
 const table=evaluate(tree,sampleRows,en,{semantics:'bag'}).get(tree)
 assert.deepEqual(table.rows.flat(),expected,op)
 if(!op.endsWith(' ALL')||op==='UNION ALL')assert(toSql(tree,true).includes(op))
 else assert.throws(()=>toSql(tree,true),/dialect/)
}
console.log('PASS constraint diff, unique fractions, Mixed enum, SQL sets, windows, scoped DDL and CHECK')
