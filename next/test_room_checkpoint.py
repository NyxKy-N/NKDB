"""Exercise room checkpoint failure/retry in a disposable browser profile."""
import os, subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright

base=os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')
assert base in ('http://localhost:4174','http://127.0.0.1:4174')
broker=Path(__file__).resolve().parents[1]/'tools/collab/loopback.mjs'
with subprocess.Popen(['node',str(broker)],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True) as proc, sync_playwright() as pw:
    try:
        port=int(proc.stdout.readline())
        b=pw.chromium.launch(channel='chrome')
        p=b.new_page(service_workers='block')
        errors=[]
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.set_default_timeout(7000)
        p.add_init_script("""
        localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('designerdb:v1:lang','en')
        window.RTCPeerConnection=undefined
        window.WebSocket=class extends WebSocket{constructor(url,...args){super('ws://127.0.0.1:PORT',...args)}}
        window.blockRoom=true
        const proto=IDBObjectStore.prototype, put=proto.put, cursor=proto.openCursor
        proto.put=function(...args){
          if(this.transaction.db.name==='deepdb-rooms-v6' && blockRoom)
            throw new DOMException('simulated','QuotaExceededError')
          return put.apply(this,args)
        }
        proto.openCursor=function(...args){
          if(this.transaction.db.name==='deepdb-rooms-v6'){
            window.pruneAttempt=true
            this.transaction.abort()
            throw new DOMException('simulated','AbortError')
          }
          return cursor.apply(this,args)
        }
        """.replace('PORT',str(port)))
        p.goto(base+'/#/tools/er')
        p.locator('[data-act=live]').first.click()
        p.locator('.modal input').first.fill('Demo')
        p.locator('.modal .btn--primary').first.click()
        p.locator('.nk-room-pages nav button').nth(2).click()
        p.wait_for_function("document.querySelector('.nk-room-health')?.innerText.includes('Storage full')")
        assert p.evaluate("""async()=>{
          try{await WS.saveForUpdate();return false}catch{return true}
        }""")
        p.evaluate('window.blockRoom=false')
        p.wait_for_function("document.querySelector('.nk-room-health')?.innerText.includes('Saved locally')")
        assert p.evaluate('window.pruneAttempt')
        assert p.evaluate("""async()=>{
          const ready=await WS.saveForUpdate()
          return DDB.room.active && !DDB.room.guest && !WS.hasUnsaved() && ready()
        }""")
        assert not p.locator('.nk-room-health [data-warning]').count()
        assert p.evaluate("""()=>new Promise(resolve=>{
          const req=indexedDB.open('deepdb-rooms-v6')
          req.onsuccess=()=>{
            const db=req.result,read=db.transaction('snapshots').objectStore('snapshots').getAll()
            read.onsuccess=()=>{resolve(read.result.length===1 && read.result[0].data.byteLength>0);db.close()}
          }
        })""")
        assert not errors,errors
        print('PASS quota warning, automatic retry, aborted sweep isolation, persisted checkpoint and update guard')
        b.close()
    finally:
        proc.terminate()
