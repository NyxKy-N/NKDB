import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {existsSync,readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const bundle=await build({stdin:{contents:['physical-design','chase-design','algebra-text','query-bridge','query-plan','tr-import','ddl-roundtrip','access-design'].map(n=>"export * from './"+n+".ts'").join('\n'),resolveDir:process.cwd()},bundle:true,format:'esm',write:false})
const {estimatePlan,equivalentByRules,preserveDDL,parseDDL,accessDesign,chaseDesign,reverseSchema,sqliteChanges,fromSql,toSql,parseAlgebra}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
assert.equal(chaseDesign(['A','B','C'],'A ->> B','A,B;A,C').lossless,true)
assert.equal(chaseDesign(['A','B','C'],'B -> A','A,B;A,C').lossless,false)
assert.equal(chaseDesign(['A','B','C'],'A -> B','A,B;A,C').lossless,true)
assert.throws(()=>chaseDesign(['A','B'],'X -> B','A,B'))
let id=0
const tables=[{name:'R',id:'r',attrs:[{id:'a',name:'A',pk:true}]},{name:'S',id:'s',attrs:[{id:'b',name:'B',fk:true,_fk:{table:'R',column:'A'}}]}]
const er=reverseSchema(tables,'sample',k=>k+(++id))
assert.equal(er.relationships.length,1)
assert.equal(er.relationships[0].participants[1].entityId,er.entities[0].id)
const after=structuredClone(tables)
after[1].attrs.push({id:'c',name:'C',_type:'TEXT'})
assert.match(sqliteChanges(tables,after),/ADD COLUMN "C" TEXT/)
assert.throws(()=>sqliteChanges(after,tables))
for(const q of ['SELECT DISTINCT A FROM R WHERE A > 3','SELECT A FROM R']){
  const tree=parseAlgebra(fromSql(q),kind=>({kind,children:[]}),[])
  assert.equal(toSql(tree,true),q)
}
assert.match(fromSql('SELECT * FROM R JOIN S ON R.A=S.B'),/⋈/)
assert.throws(()=>fromSql('SELECT * FROM R JOIN S'))
for(const f of ['sqlite-lab-worker.js','sql-wasm.wasm','sql-wasm.js']){
  assert.ok(existsSync('dist/assets/js/'+f))
  assert.ok(!existsSync('dist-exam/assets/js/'+f))
}
for(const f of ['translater','ra','noer'])assert.doesNotMatch(readFileSync('dist-exam/assets/js/'+f+'.js','utf8'),/sqlite-lab-worker|candidate4NFSplits|SQL → RA|Save workload|data-paradigm|Expanded CTE|qualified-inner|Mixed window types|Invalid window:/)
console.log('Chase, reverse schema, migration, SQL bridge and Exam checks passed')
const original="-- unchanged\nCREATE TABLE t(id INTEGER PRIMARY KEY, label VARCHAR(20) DEFAULT 'abc');\nCREATE VIEW v AS SELECT label FROM t;"
const parsed=parseDDL(original,[],k=>k+(++id),en=>en).tables
assert.equal(preserveDDL(original,parsed),original)
Object.assign(parsed[0].attrs[1],{_type:'VARCHAR(50)',_default:"'def'",_nn:true})
assert.equal(preserveDDL(original,parsed),original.replace("VARCHAR(20) DEFAULT 'abc'","VARCHAR(50) DEFAULT 'def' NOT NULL"))
parsed[0].attrs.push({id:'extra',name:'amount',_type:'INTEGER',_nn:true,_default:'0'})
assert.match(preserveDDL(original,parsed),/amount INTEGER DEFAULT 0 NOT NULL/)
parsed[0].attrs.pop()
parsed[0].attrs.pop()
assert.throws(()=>preserveDDL(original,parsed))
const parse=s=>parseAlgebra(fromSql(s),kind=>({kind,children:[]}),[])
const sqlite=(await import('sql.js')).default
const db=new (await sqlite()).Database()
db.run("CREATE TABLE R(A INTEGER);CREATE TABLE S(B INTEGER);INSERT INTO R VALUES(1),(1),(NULL),(2);INSERT INTO S VALUES(2),(3);")
for(const q of ['SELECT A * 2 AS doubled FROM R','SELECT A FROM R WHERE A IS NOT NULL ORDER BY A DESC','SELECT R.A, S.B FROM R LEFT JOIN S ON R.A=S.B','SELECT A, COUNT(*) AS n FROM R GROUP BY A ORDER BY A','SELECT COUNT(*) AS n FROM R','SELECT A FROM R UNION SELECT B FROM S','SELECT A FROM R EXCEPT SELECT B FROM S','SELECT A FROM R INTERSECT SELECT B FROM S']){
  const generated=toSql(parse(q),true)
  assert.deepEqual(db.exec(generated),db.exec(q),generated)
}
db.close()
const filtered=parse('SELECT * FROM R WHERE A=1')
assert.match(estimatePlan(filtered,{R:{rows:10000,indexes:['A']}}).method,/SEEK/)
assert.ok(equivalentByRules(filtered,parse('SELECT * FROM R WHERE A = 1 AND A = 1'),true))
assert.ok(!equivalentByRules(filtered,parse('SELECT DISTINCT * FROM R WHERE A = 1'),true))
const c={name:'R',fields:[{id:'a',name:'A',type:'string'},{id:'b',name:'B',type:'int'}]}
assert.equal(accessDesign([c],c,{mode:'Wide-column',key:'a',secondary:'b'}).clusteringKey,'B')
assert.ok(accessDesign([c],c,{mode:'KV',key:'a'}).warnings.length)
assert.equal(chaseDesign(['X','Y','Z'],'X ->> Y','X,Y;X,Z').suggestedRelations.length,2)
console.log('PASS source-preserving DDL, SQLite round trips, planner, normalization, workload and 4NF')
const dialectSamples=[
  'CREATE TABLE p (id INT PRIMARY KEY, label TEXT DEFAULT $$a;b$$); CREATE FUNCTION f() RETURNS void AS $body$ BEGIN PERFORM 1; END $body$ LANGUAGE plpgsql;',
  'CREATE TABLE \x60m\x60 (id INT AUTO_INCREMENT PRIMARY KEY, t TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB;',
  'CREATE TABLE maria (id INT PRIMARY KEY, label VARCHAR(50) CHARACTER SET utf8mb4) ENGINE=InnoDB ROW_FORMAT=DYNAMIC;',
  'CREATE TABLE [Orders] ([id] INT IDENTITY(1,1) PRIMARY KEY)\r\nGO\r\nCREATE VIEW [v] AS SELECT [id] FROM [Orders]\r\nGO\r\n',
  'CREATE TABLE t (id NUMBER(10) PRIMARY KEY, label VARCHAR2(100))\n/\nCOMMENT ON TABLE t IS \'abc\';',
  'CREATE TABLE s (id INTEGER PRIMARY KEY, label TEXT) STRICT; CREATE INDEX ix ON s(label) WHERE label IS NOT NULL;'
]
for(const source of dialectSamples){
 const {tables}=parseDDL(source,[],k=>k+(++id),en=>en)
 assert.equal(preserveDDL(source,tables),source)
 tables[0].attrs.push({id:'extra',name:'amount',_type:'INT',_nn:true,_default:'0'})
 const revised=preserveDDL(source,tables)
 assert.equal(revised.replace(',\n  amount INT DEFAULT 0 NOT NULL',''),source)
}
const engine=await build({entryPoints:['algebra-engine.ts'],absWorkingDir:process.cwd(),bundle:true,format:'esm',write:false})
const {evaluate}=await import('data:text/javascript;base64,'+Buffer.from(engine.outputFiles[0].contents).toString('base64'))
const examples=[
 'SELECT A, COUNT(*) OVER (ORDER BY A DESC RANGE BETWEEN 1 PRECEDING AND 0.5 FOLLOWING) AS c FROM R ORDER BY A',
 'SELECT A, LAG(A, 2) OVER (ORDER BY A) AS prev, LEAD(A, 0) OVER (ORDER BY A) AS cur FROM R',
 'WITH RECURSIVE x(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM x WHERE n < 4) SELECT * FROM x',
 'WITH RECURSIVE x(n) AS (SELECT -2 UNION ALL SELECT n + 1 FROM x WHERE n < 4) SELECT n FROM x ORDER BY n',
 'WITH RECURSIVE x(n,m) AS (SELECT 1, 2 UNION SELECT n + 1, m + 2 FROM x WHERE n < 4) SELECT * FROM x',
 'WITH RECURSIVE x(n) AS (SELECT 1 UNION SELECT n FROM x) SELECT * FROM x',
 'SELECT A, SUM(A) OVER (ORDER BY A ROWS BETWEEN 1 PRECEDING AND 1 FOLLOWING) AS total FROM R',
 'SELECT A, MAX(A) OVER (ORDER BY A ROWS BETWEEN 1 FOLLOWING AND UNBOUNDED FOLLOWING) AS mx FROM R',
 'SELECT A, COUNT(*) OVER (ORDER BY A GROUPS BETWEEN 1 PRECEDING AND CURRENT ROW) AS c FROM R',
 'SELECT A, MIN(A) OVER (ORDER BY A RANGE BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING) AS lo FROM R',
 'SELECT A, AVG(A) OVER (PARTITION BY A ORDER BY A ROWS 1 PRECEDING) AS av FROM R',
 'WITH base AS (SELECT A FROM R WHERE A IS NOT NULL), filtered AS (SELECT A FROM base WHERE A > 1) SELECT A FROM filtered',
 'WITH x AS (SELECT A FROM R) SELECT x.A FROM x JOIN S ON x.A=S.B',
 'SELECT A, ROW_NUMBER() OVER (PARTITION BY A ORDER BY A) AS rn FROM R',
 'SELECT A, RANK() OVER (ORDER BY A) AS r, DENSE_RANK() OVER (ORDER BY A) AS dr FROM R',
 'SELECT A, SUM(A) OVER (ORDER BY A) AS total FROM R',
 'SELECT A, AVG(A) OVER (ORDER BY A ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS avg_a FROM R',
 'SELECT A, LAG(A) OVER (ORDER BY A) AS prev, LEAD(A) OVER (ORDER BY A) AS next FROM R'
]
const oracle=new (await sqlite()).Database()
oracle.run('CREATE TABLE R(A INTEGER);CREATE TABLE S(B INTEGER);INSERT INTO R VALUES (NULL),(1),(1),(2);INSERT INTO S VALUES(2),(3)')
const data=JSON.stringify({R:[{A:null},{A:1},{A:1},{A:2}],S:[{B:2},{B:3}]})
const shadow=parseAlgebra(fromSql(examples.find(q=>q.startsWith('WITH RECURSIVE'))),kind=>({kind,children:[]}),[{name:'x',cols:'wrong',sources:[{id:'foreign'}]}])
assert.doesNotMatch(JSON.stringify(shadow),/foreign|wrong/)
assert.match(JSON.stringify(shadow),/"kind":"relation","children":\[\],"name":"x","cols":"n"/)
let repeated=examples.find(q=>q.startsWith('WITH RECURSIVE'))
const normalized=toSql(parse(repeated),true)
for(let i=0;i<20;i++)repeated=toSql(parse(repeated),true)
assert.equal(repeated,normalized)
for(const query of examples){
 const tree=parseAlgebra(fromSql(query),kind=>({kind,children:[]}),[{name:'R',cols:'A'},{name:'S',cols:'B'}])
 const expected=oracle.exec(query)[0].values
 assert.deepEqual(oracle.exec(toSql(parse(toSql(tree,true)),true))[0].values,expected,query)
 assert.deepEqual(oracle.exec(toSql(tree,true))[0].values,expected,query)
 assert.deepEqual(evaluate(tree,data,en=>en,{semantics:'bag'}).get(tree).rows,expected,query)
}
assert.throws(()=>fromSql('WITH RECURSIVE x AS (SELECT * FROM x) SELECT * FROM x'))
for(const bad of ['ROWS BETWEEN 2 FOLLOWING AND CURRENT ROW','ROWS UNBOUNDED FOLLOWING','ROWS 0.5 PRECEDING','ROWS -1 PRECEDING'])
 assert.throws(()=>fromSql('SELECT SUM(A) OVER (ORDER BY A '+bad+') AS v FROM R'))
assert.throws(()=>fromSql('WITH RECURSIVE x(n,m) AS (SELECT 1 UNION ALL SELECT n, m FROM x) SELECT * FROM x'))
const source='CREATE TABLE T (id INT PRIMARY KEY, qty INT DEFAULT 5 CONSTRAINT positive CHECK (qty > 0)); CREATE VIEW v AS SELECT qty FROM T;'
const edited=parseDDL(source,[],k=>k+(++id),en=>en).tables
delete edited[0].attrs[1]._default
edited[0].attrs[1]._check='qty >= 0'
assert.equal(preserveDDL(source,edited),source.replace('DEFAULT 5','').replace('qty >','qty >='))
assert.ok(equivalentByRules(parse('SELECT R.A FROM R JOIN S ON R.A=S.B'),parse('SELECT R.A FROM S JOIN R ON S.B=R.A'),true))
assert.ok(!equivalentByRules(parse('SELECT R.A FROM R LEFT JOIN S ON R.A=S.B'),parse('SELECT R.A FROM S JOIN R ON S.B=R.A'),true))
for(const bag of [true,false]){
 const q=parse('SELECT R.A FROM R JOIN S ON R.A=S.B JOIN T ON S.B=T.C')
 assert.ok(equivalentByRules(q,parse('SELECT R.A FROM R JOIN S ON R.A=S.B JOIN T ON R.A=T.C'),bag))
 assert.ok(!equivalentByRules(q,parse('SELECT R.A FROM R JOIN S ON R.A=S.B CROSS JOIN T'),bag))
 assert.ok(!equivalentByRules(parse('SELECT R.A FROM R WHERE R.A=R.A'),parse('SELECT R.A FROM R'),bag))
}
oracle.close()
console.log('PASS six source dialects, CTE, windows and join equivalence')
