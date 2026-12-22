"""Regression cases for independent FKs and the ER / translatER DDL paths."""
import os
import sqlite3
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(service_workers='block')
    page.goto(os.environ['TEST_URL']+'#/tools/translater')
    page.wait_for_function('()=>!!window.nkSchemaExport?.ddlOf')
    page.evaluate("""()=>{
      const key={name:'用户',attrs:[{name:'ID',pk:true,_type:'INT'}]}
      const ref=name=>({name,fk:true,_fk:{table:'用户',column:'ID',onDelete:'CASCADE'},_type:'INT'})
      const row={name:'Ordini città',attrs:[ref('from'),ref('to')]}
      const ddl=()=>nkSchemaExport.ddlOf([key,row],'test')
      if(ddl().split('FOREIGN KEY').length!==3||!ddl().includes('ON DELETE CASCADE'))throw Error(ddl())
      row.attrs[0].fk=false
      if(ddl().split('FOREIGN KEY').length!==2)throw Error(ddl())
      delete row.attrs[1]._fk
      if(!ddl().startsWith('-- ERROR'))throw Error('Missing target was not reported')
      key.attrs.push({name:'second',pk:true,_type:'INT'})
      row.attrs=[ref('first'),ref('second')]
      row.attrs.forEach(a=>a._fkGroup='pair')
      row.attrs[1]._fk.column='second'
      if(!ddl().includes('FOREIGN KEY ("first", "second")'))throw Error(ddl())
      row.attrs.reverse()
      if(!ddl().startsWith('-- ERROR'))throw Error('Wrong order')
    }""")
    page.evaluate("""async()=>{
      const worker=new Worker(new URL('assets/js/fd-worker.js',document.baseURI))
      const test=(text,atomic=true)=>new Promise((resolve,reject)=>{
        worker.onerror=reject
        worker.onmessage=({data})=>{if(data.progress==null)resolve(data)}
        worker.postMessage({text,names:['A','B','C','D','E'],seed:'AC',atomic})
      })
      const text='A → B\\nC → D\\nA,C → E'
      const {result:r}=await test(text)
      if(!r.superkey||r.keys.join()!=='A, C'||r.normal!=='1NF'||r.split.length!==3)throw Error(JSON.stringify(r))
      if((await test(text,false)).result.normal!=='?')throw Error('Atomicity assumption')
      if((await test('A → X')).error!=='invalid')throw Error('Unknown field')
      worker.terminate()
    }""")
    # Only execute the fixed in-memory fixture below.
    sql=page.evaluate("""()=> {
      const parent={name:'Parent',attrs:[{name:'key',pk:true,_type:'INT'}]}
      const child={name:'Child',attrs:[{name:'from',_type:'INT',fk:true,_fk:{table:'Parent',column:'key',onDelete:'CASCADE'}}]}
      const ddl=(dialect)=>nkSchemaExport.ddlOf([parent,child],'test',dialect)
      for (const dialect of ['PostgreSQL','MySQL','MariaDB','SQLite']){
        if(!ddl(dialect).includes('ON DELETE CASCADE')) throw Error(ddl(dialect))
      }
      return ddl('SQLite')
    }""")
    db=sqlite3.connect(':memory:')
    try:
        db.execute('PRAGMA foreign_keys=ON')
        db.executescript(sql)
        try:
            db.execute('INSERT INTO Child VALUES (42)')
        except sqlite3.IntegrityError:
            pass
        else:
            raise AssertionError('Orphan accepted')
        db.execute('INSERT INTO Parent VALUES (42)')
        db.execute('INSERT INTO Child VALUES (42)')
        db.execute('DELETE FROM Parent')
        assert not db.execute('SELECT * FROM Child').fetchall()
    finally:
        db.close()
    print('PASS SQLite enforcement and cascade, four dialect clauses')
    browser.close()
    print('PASS FK binding, order, stale references, quoting and grouping')
