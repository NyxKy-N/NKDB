"""Use disposable local contexts and actual Web Locks and IndexedDB commits."""
import os
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


base = os.environ.get("TEST_URL", "http://localhost:4174/").rstrip("/") + "/"
url = urlsplit(base)
if url.scheme != "http" or url.hostname not in {"localhost", "127.0.0.1"} or url.username or url.query or url.fragment:
    raise SystemExit("Local fixture server required")

with sync_playwright() as pw:
    for engine in ("chrome", "firefox", "webkit"):
        browser = pw.chromium.launch(channel="chrome") if engine == "chrome" else getattr(pw, engine).launch()
        errors = []
        page = browser.new_page(service_workers="block", reduced_motion="reduce")
        page.on("pageerror", lambda exc: errors.append(type(exc).__name__))
        page.set_default_timeout(12000)
        page.add_init_script("""
          localStorage.setItem('nkdb:workspace-tour:1','done')
          localStorage.setItem('nkdb:welcome:4','seen')
        """)
        page.goto(base + "#/tools/projects")
        page.locator("#nk-save").wait_for()
        page.evaluate("""async()=>{
          WS.registry.change('local',{auto:false})
          await WS.file(WS.id+'/db', Uint8Array.of(7,8))
          WS.save('notes',{text:'first'})
          window.reads=[]
          const get=IDBObjectStore.prototype.get
          IDBObjectStore.prototype.get=function(key){
            if(this.name==='files' && this.transaction.mode==='readwrite' &&
                (key===WS.id+'/history'||key===WS.id+'/db'))reads.push([key,this.transaction])
            return get.call(this,key)
          }
          await new Promise(held=>{
            window.reservation=navigator.locks.request('nkdb:catalog',()=>new Promise(release=>{
              window.unlock=release
              held()
            }))
          })
          window.clock={}
          window.pending=WS.saveLocal('controlled',clock)
        }""")
        page.wait_for_function("""async()=> (await navigator.locks.query()).pending.some(q=>q.name==='nkdb:catalog')""")
        assert page.evaluate("""()=>!reads.length && WS.hasUnsaved() && clock.acquired===undefined""")
        assert page.evaluate("""async()=>{
          unlock()
          await reservation
          await pending
          const marks=['requested','acquired','historyRequested','historyRead','historyProcessed','historyCommitted','persisted']
          if(!marks.every((key,i)=>Number.isFinite(clock[key])&&(!i||clock[key]>=clock[marks[i-1]])))return false
          if(reads.length!==2||reads[0][0]!==WS.id+'/db'||reads[1][0]!==WS.id+'/history'||
             reads[0][1]!==reads[1][1])return false
          const rows=await WS.file(WS.id+'/history')
          return rows.length===1 && rows[0].obj.database===btoa(String.fromCharCode(7,8))
            && rows[0].obj.data.notes.text==='first' && !WS.hasUnsaved()
        }""")
        assert page.evaluate("""async()=>{
          WS.save('notes',{text:'retry'})
          const put=IDBObjectStore.prototype.put
          let cancelled=false
          try{
            IDBObjectStore.prototype.put=function(value,key){
              const req=put.call(this,value,key)
              if(key===WS.id+'/history'){cancelled=true;this.transaction.abort()}
              return req
            }
            if(await WS.saveLocal('controlled').then(()=>true,()=>false))return false
          }finally{IDBObjectStore.prototype.put=put}
          const before=await WS.file(WS.id+'/history')
          if(!cancelled||!WS.hasUnsaved()||WS.get('notes').text!=='retry'||before.length!==1||
              before[0].obj.data.notes.text!=='first'||document.querySelector('.nk-save-aurora'))return false
          await WS.saveLocal('controlled')
          await WS.saveLocal('controlled')
          const rows=await WS.file(WS.id+'/history')
          return !WS.hasUnsaved() && rows.length===2 && rows[0].obj.data.notes.text==='retry'
            && rows[0].obj.database===before[0].obj.database
        }""")
        page.reload()
        page.locator("#nk-save").wait_for()
        assert page.evaluate("""async()=>WS.get('notes').text==='retry'&&
          (await WS.file(WS.id+'/history')).length===2""")
        assert not errors, errors
        browser.close()
        print("PASS", engine, "catalogue lock, database and history transaction, abort, retry, dedup and reopen", flush=True)
