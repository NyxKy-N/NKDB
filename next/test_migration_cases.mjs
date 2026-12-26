import {DatabaseSync} from 'node:sqlite'
import {buildSync} from 'esbuild'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const bundle=buildSync({absWorkingDir:process.cwd(),entryPoints:['migration-diff.ts'],bundle:true,write:false,platform:'node',define:{__EXAM__:'false'}})
const mod={}
new Function('module',bundle.outputFiles[0].text)(mod)
const diff=mod.exports.generateMigrationSql
const col=(id,name=id,extra={})=>({id,name,_type:'INT',...extra})
const table=(id,name=id,attrs=[col('x')])=>({id,name,attrs})
const db=new DatabaseSync(':memory:')
const rows=sql=>db.prepare(sql).all().map(row=>Object.values(row))
const a=table('a'),b=table('b')
db.exec('CREATE TABLE a(x INTEGER); INSERT INTO a VALUES(1); CREATE TABLE b(x INTEGER); INSERT INTO b VALUES(2)')
const swap=[table('a','b'),table('b','a')]
db.exec(diff([a,b],swap,'SQLite').sql)
assert.deepEqual(rows('SELECT * FROM a'),[[2]])
assert.deepEqual(rows('SELECT * FROM b'),[[1]])
const next=[table('a','c',[col('x','y'),col('z','x')]),table('b','a'),table('new','b')]
const pg=diff(swap,next)
assert.match(pg.sql,/CREATE TABLE "b"/)
assert.match(pg.sql,/ADD COLUMN "x"/)
db.exec(diff(swap,next,'SQLite').sql)
assert.deepEqual(rows('SELECT y,x FROM c'),[[1,null]])
db.exec('UPDATE c SET x=5')
const flipped=table('a','c',[col('x'),col('z','y')])
db.exec(diff([next[0]],[flipped],'SQLite').sql)
assert.deepEqual(rows('SELECT x,y FROM c'),[[1,5]])
const unique={...flipped,attrs:[col('x','x',{_uniq:true}),col('z','y')],_indexes:[{name:'iy',columns:['y']}]}
const migration=diff([flipped],[unique],'SQLite')
db.exec('INSERT INTO c VALUES(1,6)')
assert.throws(()=>db.exec(migration.sql),/UNIQUE/)
assert.deepEqual(rows('SELECT x,y FROM c ORDER BY y'),[[1,5],[1,6]])
db.exec('DELETE FROM c WHERE y=6')
db.exec(migration.sql)
assert.throws(()=>db.exec('INSERT INTO c VALUES(1,6)'),/UNIQUE/)
assert.equal(rows("SELECT count(*) FROM pragma_index_list('c') WHERE name='iy'")[0][0],1)
const generated={...unique,attrs:[unique.attrs[0],col('z','y',{_generated:{expr:'x+1',stored:true}})]}
for(const dialect of ['PostgreSQL','Oracle','SQL Server','MySQL','MariaDB']){
  const result=diff([unique],[generated],dialect)
  assert.ok(result.manual.length)
  assert.ok(result.sql.trim().split('\n').every(line=>line.startsWith('--')))
}
db.exec(diff([unique],[generated],'SQLite').sql)
assert.deepEqual(rows('SELECT x,y FROM c'),[[1,2]])
assert.equal(rows('PRAGMA foreign_keys')[0][0],1)
assert.ok(diff([a],[table('different','a')]).manual.length)
assert.equal(diff([{name:'a',attrs:[{name:'x',_type:'INT'}]}],[a]).statements.length,0)
db.exec('CREATE TRIGGER keep AFTER UPDATE ON c BEGIN SELECT 1; END')
assert.throws(()=>db.exec(diff([generated],[unique],'SQLite').sql),/CHECK/)
assert.equal(rows("SELECT count(*) FROM sqlite_schema WHERE name='keep'")[0][0],1)
const auto=table('seq','seq',[col('id','id',{pk:true,_auto:true}),col('val')])
const changed={...auto,attrs:[auto.attrs[0],col('val','val',{_uniq:true})]}
db.exec(diff([], [auto],'SQLite').sql)
db.exec('INSERT INTO seq VALUES(100,2); DELETE FROM seq;')
db.exec(diff([auto],[changed],'SQLite').sql)
db.exec('INSERT INTO seq(val) VALUES(3)')
assert.deepEqual(rows('SELECT id FROM seq'),[[101]])
const compound=table('pair','pair',[col('second','second',{pk:true}),col('first','first',{pk:true})])
db.exec(diff([],[compound],'SQLite').sql)
assert.deepEqual(rows("SELECT name FROM pragma_table_info('pair') ORDER BY pk"),[['second'],['first']])
const dangling=table('child','child',[col('ref','ref',{fk:true,_fk:{table:'missing',column:'id'}})])
assert.ok(diff([],[dangling]).manual.some(reason=>reason.includes('unresolved reference')))
for(const generatedDef of [{expr:'x+2',stored:true},{expr:'x+1',stored:false}]){
  const modified={...generated,attrs:[unique.attrs[0],col('z','y',{_generated:generatedDef})]}
  assert.ok(diff([generated],[modified]).manual.length)
}
db.close()
console.log('PASS migration identity, cycles, SQLite rebuild, rollback, generated columns and legacy IDs')
