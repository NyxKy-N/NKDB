import {describe,expect,it,vi} from 'vitest'
import {transactHistory,type HistoryTiming} from '../history-transaction'

// Keep request success and transaction completion independently controlled.
function fixture(){
  const history={result:['earlier'],onsuccess:()=>{},error:null as Error|null}
  const database={result:Uint8Array.of(7,8),error:null as Error|null}
  const written={error:null as Error|null}
  const get=vi.fn((key:string)=>key==='sample/db'?database:history)
  const put=vi.fn(()=>written)
  const tx={
    objectStore:vi.fn(()=>({get,put})),error:new Error('transaction aborted'),
    oncomplete:()=>{},onabort:()=>{},abort:vi.fn(():void=>tx.onabort())
  }
  const transaction=vi.fn(()=>tx)
  const db={transaction} as unknown as IDBDatabase
  const timing:HistoryTiming={}
  const accept=vi.fn()
  const change=vi.fn((rows:string[])=>({result:0,next:['current',...rows]}))
  const capture={timing,accept}
  return {db,transaction,tx,get,put,database,history,written,timing,capture,change}
}

describe('manual checkpoint transaction',()=>{
  it('reads the same project in one transaction and waits for durable completion',async()=>{
    const f=fixture()
    const done=vi.fn()
    const pending=transactHistory(f.db,'sample',f.change,f.capture).then(done)
    expect(f.transaction).toHaveBeenCalledOnce()
    expect(f.transaction).toHaveBeenCalledWith('files','readwrite')
    expect(f.get.mock.calls).toEqual([['sample/db'],['sample/history']])
    expect(f.capture.accept).not.toHaveBeenCalled()
    f.history.onsuccess()
    expect(f.capture.accept).toHaveBeenCalledWith(f.database.result)
    expect(f.put).toHaveBeenCalledWith(['current','earlier'],'sample/history')
    await Promise.resolve()
    expect(done).not.toHaveBeenCalled()
    expect(f.timing.historyCommitted).toBeUndefined()
    f.tx.oncomplete()
    await pending
    expect(done).toHaveBeenCalledWith({result:0,write:true})
    const t=f.timing
    expect(t.historyRequested!).toBeLessThanOrEqual(t.historyRead!)
    expect(t.historyRead!).toBeLessThanOrEqual(t.historyProcessed!)
    expect(t.historyProcessed!).toBeLessThanOrEqual(t.historyCommitted!)
  })

  it('does not read the database or rewrite a retained history-only result',async()=>{
    const f=fixture()
    const pending=transactHistory(f.db,'sample',()=>({result:-1}))
    expect(f.get.mock.calls).toEqual([['sample/history']])
    f.history.onsuccess()
    f.tx.oncomplete()
    await expect(pending).resolves.toEqual({result:-1,write:false})
    expect(f.put).not.toHaveBeenCalled()
  })

  it('aborts on stale draft validation without changing history',async()=>{
    const f=fixture()
    f.capture.accept.mockImplementation(()=>{throw Error('stale')})
    const pending=transactHistory(f.db,'sample',f.change,f.capture)
    f.history.onsuccess()
    await expect(pending).rejects.toThrow('stale')
    expect(f.tx.abort).toHaveBeenCalledOnce()
    expect(f.change).not.toHaveBeenCalled()
    expect(f.put).not.toHaveBeenCalled()
  })

  it('does not substitute empty database bytes when reading fails',async()=>{
    const f=fixture()
    f.database.error=Error('read failed')
    const pending=transactHistory(f.db,'sample',f.change,f.capture)
    f.history.onsuccess()
    await expect(pending).rejects.toThrow('read failed')
    expect(f.put).not.toHaveBeenCalled()
  })

  it('rejects a late abort even after the history put was accepted',async()=>{
    const f=fixture()
    const pending=transactHistory(f.db,'sample',f.change,f.capture)
    f.history.onsuccess()
    f.tx.onabort()
    await expect(pending).rejects.toThrow('transaction aborted')
    expect(f.timing.historyCommitted).toBeUndefined()
  })

  it('rejects a failed write if another listener prevented abort',async()=>{
    const f=fixture()
    const pending=transactHistory(f.db,'sample',f.change,f.capture)
    f.history.onsuccess()
    f.written.error=Error('quota')
    f.tx.oncomplete()
    await expect(pending).rejects.toThrow('quota')
    expect(f.timing.historyCommitted).toBeUndefined()
  })
})
