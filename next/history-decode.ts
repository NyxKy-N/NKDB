export function decodeHistory(value:string){
  return decodeRows(JSON.parse(value))
}
export function decodeRows({pool,rows}:{pool:unknown[],rows:import('./project-services').HistoryRow[]}){
  if(!Array.isArray(pool)||!Array.isArray(rows))throw Error('Invalid project history')
  for(const row of rows){
    const database=row.obj?.database
    if(!database||typeof database!=='object'||!('pool' in database))continue
    const i=database.pool
    if(i!==undefined){
      if(typeof i!=='number'||!Number.isInteger(i)||typeof pool[i]!=='string')throw Error('Invalid history reference')
      const {pool:reference,...metadata}=database
      row.obj!.database={...metadata,value:pool[i]}
    }
  }
  return rows
}
