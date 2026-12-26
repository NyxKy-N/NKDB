// One disposable, in-memory database per run. Never opens project storage.
importScripts('sql-wasm.js')
self.onmessage=async({data})=>{
  let db
  try{
    const SQL=await initSqlJs({locateFile:()=>new URL('sql-wasm.wasm',location.href).href})
    db=new SQL.Database()
    db.run('PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; PRAGMA max_page_count=8192')
    const output=[]
    let remaining=200
    for(const stmt of db.iterateStatements(data)){
      const cols=stmt.getColumnNames()
      if(cols.length>128)throw Error('Result exceeds 128 columns')
      if(cols.length)output.push(cols)
      while(stmt.step()){
        if(!remaining--)throw Error('Result exceeds 200 rows. Use LIMIT.')
        output.push(stmt.get().map(v=>v instanceof Uint8Array?'BLOB '+v.length:String(v??'NULL').slice(0,500)))
      }
      if(output.length>400)throw Error('Too many results')
    }
    const violations=db.exec('PRAGMA foreign_key_check')
    if(violations.length)throw Error('Foreign key check failed')
    postMessage(output.length?output.map(row=>row.join(' │ ')).join('\n'):'SQLite · OK')
  }catch(e){postMessage(String(e))}
  finally{db?.close()}
}
