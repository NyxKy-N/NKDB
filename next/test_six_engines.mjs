/** Fixed fixtures only. No user-provided SQL, database names or endpoints. */
import {build} from 'esbuild'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import initSqlJs from 'sql.js'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const bundle=await build({stdin:{contents:"export * from './tr-import';export * from './ddl-roundtrip'",resolveDir:process.cwd()},bundle:true,format:'esm',write:false})
const {parseDDL,preserveDDL}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
let id=0
function fixture(type){
 const src='CREATE TABLE nk_fixture (a INT NOT NULL, b INT NOT NULL, qty '+type+' DEFAULT 4, PRIMARY KEY (b,a));'
 const {tables}=parseDDL(src,[],k=>k+(++id),en=>en)
 tables[0].attrs[2]._default='7'
 tables[0].attrs.push({id:'extra',name:'amount',_type:'INT',_nn:true,_default:'3'})
 const ddl=preserveDDL(src,tables)
 assert.equal(ddl,src.replace('DEFAULT 4','DEFAULT 7,\n  amount INT DEFAULT 3 NOT NULL'))
 return ddl+"\nINSERT INTO nk_fixture(a,b) VALUES (1,2);\nSELECT 'NK_OK' FROM nk_fixture WHERE qty=7 AND amount=3 AND a=1 AND b=2;"
}
const sql=fixture('INT')
const db=new (await initSqlJs()).Database()
assert.equal(db.exec(sql)[0].values[0][0],'NK_OK')
db.close()
console.log('PASS SQLite')
function exec(bin,args,input){
 return execFileSync(bin,args,{encoding:'utf8',input,timeout:45000,stdio:['pipe','pipe','pipe']})
}
const docker=(...args)=>exec('docker',args).trim()
const engines=[
 ['PostgreSQL','postgres:16-alpine','POSTGRES_HOST_AUTH_METHOD=trust',['psql','-U','postgres','-v','ON_ERROR_STOP=1']],
 ['MariaDB','mariadb:11','MARIADB_ALLOW_EMPTY_ROOT_PASSWORD=1',['mariadb','-uroot']],
 ['MySQL','mysql:8.4','MYSQL_ALLOW_EMPTY_PASSWORD=yes',['mysql','-uroot']],
 ['Oracle','gvenzl/oracle-free:23-slim-faststart','ORACLE_RANDOM_PASSWORD=yes',['sqlplus','-s','/ as sysdba']]
]
async function run([name,image,env,cmd]){
 if(name==='SQLServer'){
  const result=exec('sqlcmd',['-S','.\\SQLEXPRESS','-E','-l','5','-b','-d','tempdb','-Q',sql.replaceAll('nk_fixture','#nk_fixture')])
  assert.match(result,/NK_OK/)
 }else{
  // Oracle needs a private address for IPC. The internal bridge has no uplink.
  const network=name==='Oracle'?docker('network','create','--internal','nk-db-'+randomUUID()):'none'
  let cid
  try{
   cid=docker('run','--pull=never','-d','--network',network,'--shm-size=1g','--name','nk-fixture-'+randomUUID(),'-e',env,image)
   const oracle=name==='Oracle',mysql=cmd[0]==='mysql'||cmd[0]==='mariadb'
   const input=oracle?'WHENEVER SQLERROR EXIT FAILURE\nALTER SESSION SET CONTAINER=FREEPDB1;\n'+fixture('NUMBER(10)')+'\nEXIT\n':(mysql?'CREATE DATABASE nk; USE nk;\n':'')+sql+'\n'
   for(let i=0;i<100;i++){
    if(docker('inspect','--format','{{.State.Running}}',cid)!=='true')throw Error('Database stopped during startup')
    const logs=docker('logs',cid)
    if(oracle?logs.includes('DATABASE IS READY TO USE'):mysql?/init process done/i.test(logs):/init process complete/i.test(logs)){
     if(oracle)break
     try{
      assert.match(exec('docker',['exec','-i',cid,...cmd],'SELECT 1;\n'),/\b1\b/)
      break
     }catch(e){if(i===99)throw e}
    }
    if(i===99)throw Error('Database readiness timed out')
    await wait(1000)
   }
   const result=exec('docker',['exec','-i',cid,...cmd],input)
   assert.match(result,/NK_OK/)
  }finally{
   if(cid)docker('rm','-fv',cid)
   if(network!=='none')docker('network','rm',network)
  }
 }
 console.log('PASS',name)
}
for(const engine of [['SQLServer'],...engines]){
 if(process.argv[2]&&engine[0]!==process.argv[2])continue
 try{await run(engine)}catch(e){process.exitCode=1;console.error('FAIL',engine[0],String(e.stderr||e.stdout||e.message).slice(-400))}
}
