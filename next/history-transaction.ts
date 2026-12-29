import {beforeHistoryChange,mirrorHistory} from './history-mirror'
export type HistoryTiming={
  historyRequested?:number, historyRead?:number, historyProcessed?:number, historyCommitted?:number
}
export type DatabaseCapture={accept:(bytes:unknown)=>void,timing?:HistoryTiming}

// For a local web checkpoint, read both records in the same transaction.
// IDB runs requests in issue order, so the first result is available during
// the second success handler. Keep validation and the put synchronous there.
export function transactHistory<T,Row>(
  db:IDBDatabase,pid:string,
  change:(stored:Row[])=>{result?:T,next?:unknown[]},
  capture?:DatabaseCapture,protect=false,checkpoint=false
){
  return new Promise<{result?:T,write:boolean}>((resolve,reject)=>{
    const timing=capture?.timing
    if(timing)timing.historyRequested=performance.now()
    const tx=db.transaction('files','readwrite')
    const store=tx.objectStore('files'),key=pid+'/history'
    const database=capture?store.get(pid+'/db'):undefined
    const compare=protect?beforeHistoryChange(store,pid):undefined
    const history=store.get(key)
    let result:T|undefined,write:IDBRequest<IDBValidKey>|undefined,error:unknown
    history.onsuccess=()=>{
      try{
        if(timing)timing.historyRead=performance.now()
        if(database?.error)throw database.error
        if(capture&&database)capture.accept(database.result)
        const current=compare?.(history.result)
        const update=change(history.result||[])
        result=update.result
        if(update.next){
          write=store.put(update.next,key)
          if(protect)mirrorHistory(store,pid,update.next,checkpoint?
            (update.next[0] as {obj?:import('./history-mirror').Current})?.obj:current)
        }
        if(timing)timing.historyProcessed=performance.now()
      }catch(e){error=e;tx.abort()}
    }
    tx.onabort=()=>reject(error||tx.error||new DOMException('History transaction aborted','AbortError'))
    tx.oncomplete=()=>{
      // Another listener may have prevented the default transaction abort.
      if(history.error||write?.error)return reject(history.error||write?.error)
      if(timing)timing.historyCommitted=performance.now()
      resolve({result,write:!!write})
    }
  })
}
