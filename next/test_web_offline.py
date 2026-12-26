"""Install and interrupt real standard and Exam workers on temporary loopback ports."""
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from time import monotonic,sleep
from playwright.sync_api import sync_playwright

class Fixture(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
    def __init__(self,*args,**kwargs):
        super().__init__(*args,directory=str(root),**kwargs)
    def do_GET(self):
        if self.path=='/sw.js':
            body=(root/'sw.js').read_bytes().replace(b'v40-',f'v40-test{revision}-'.encode())
            self.send_response(200)
            self.send_header('Content-Type','application/javascript')
            self.send_header('Cache-Control','no-store')
            self.end_headers()
            self.wfile.write(body)
            return
        if self.path=='/README.md':
            attempts.append(revision)
            if revision==2 or len(attempts)==1:
                self.send_error(503)
                return
        sleep(.025)
        super().do_GET()

with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome')
 for edition in ['dist','dist-exam']:
    revision=1
    attempts=[]
    root=Path(__file__).parent/edition
    server=ThreadingHTTPServer(('127.0.0.1',0),Fixture)
    Thread(target=server.serve_forever,daemon=True).start()
    url=f'http://127.0.0.1:{server.server_port}/'
    c=b.new_context()
    p=c.new_page()
    p.set_default_timeout(30000)
    start=monotonic()
    p.goto(url+'#/tools/projects')
    p.locator('#sort').wait_for()
    p.wait_for_function('!!navigator.serviceWorker.controller')
    names=p.evaluate('caches.keys()')
    assert len(names)==1 and attempts==[1,1],(names,attempts)
    print(edition,'install with retry',round(monotonic()-start,2),names,flush=True)
    revision=2
    state=p.evaluate("""async()=>{const r=await navigator.serviceWorker.ready
      const end=new Promise(resolve=>r.addEventListener('updatefound',()=>{
       const worker=r.installing
       worker.onstatechange=()=>{if(['redundant','installed'].includes(worker.state))resolve(worker.state)}
      },{once:true}))
      await r.update()
      return end
    }""")
    assert state=='redundant' and p.evaluate('caches.keys()')==names,(state,attempts)
    c.set_offline(True)
    for path in ['?utm_source=review','index.html?lang=it','?project=local','','index.html']:
        t=c.new_page()
        t.goto(url+path+'#/tools/projects')
        t.locator('#sort').wait_for()
        t.reload()
        t.locator('#sort').wait_for()
        assert t.url.startswith(url+path)
        t.close()
    keys=p.evaluate('''async()=> (await (await caches.open((await caches.keys())[0])).keys()).map(k=>k.url)''')
    assert not any('?' in k for k in keys)
    assert any('sql-wasm.wasm' in k for k in keys)==(edition=='dist')
    assert not p.evaluate("""async()=>{try{await fetch('/api/test?x=1');return true}catch{return false}}""")
    print('PASS',edition,len(keys),'failed update isolated, five offline entries, no query cached, API excluded',flush=True)
    c.set_offline(False)
    revision=3
    p.evaluate('''async()=>{
      const r=await navigator.serviceWorker.ready
      await r.update()
      if(!r.waiting)await new Promise((resolve,reject)=>{
        const worker=r.installing
        if(!worker)return reject(Error('missing pending update'))
        worker.onstatechange=()=>{
          if(worker.state==='installed')resolve()
          if(worker.state==='redundant')reject(Error('install failed'))
        }
      })
      const swap=new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',()=>resolve(true),{once:true}))
      r.waiting.postMessage({type:'NKDB_ACTIVATE'})
      await swap
    }''')
    p.wait_for_function("async()=>{const keys=await caches.keys();return keys.length===1&&keys[0].includes('test3-')}")
    c.set_offline(True)
    p.reload()
    p.locator('#sort').wait_for()
    print('PASS',edition,'successful retry activated and reloaded offline',flush=True)
    c.close()
    server.shutdown()
    server.server_close()
 b.close()
