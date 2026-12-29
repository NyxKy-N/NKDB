"""Exercise generated workers on three sibling local mounts, never user storage."""
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright


WEB = Path(__file__).resolve().parents[2]/'next'
MOUNTS = {'standard':'dist','exam':'dist-exam','second':'dist'}


class Fixture(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass

    def do_GET(self):
        path=urlsplit(self.path).path
        name,sep,relative=path.lstrip('/').partition('/')
        if not sep or name not in MOUNTS:
            self.send_error(404)
            return
        self.directory=str(WEB/MOUNTS[name])
        self.path='/'+relative
        if relative=='assets/js/er.js' and self.server.interrupted:
            data=b'/* interrupted deployment */'
            self.send_response(200)
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Type','application/javascript')
            self.end_headers()
            self.wfile.write(data)
            return
        return super().do_GET()


def exercise(browser,server):
    base=f'http://127.0.0.1:{server.server_port}/'
    context=browser.new_context()
    errors=[]
    def visit(path):
        page=context.new_page()
        page.on('pageerror',lambda e: errors.append(type(e).__name__))
        page.goto(base+path)
        page.locator('#sort').wait_for()
        page.wait_for_function('!!navigator.serviceWorker.controller')
        return page
    try:
        scopes={}
        for name in MOUNTS:
            page=visit(name+'/#/tools/projects')
            scopes[name]=page
            if name=='standard':
                page.evaluate("""async()=>{
                  for(const key of ['nkdb-older-unscoped','companion-unowned']){
                    const cache=await caches.open(key)
                    await cache.put('/sentinel',new Response('untouched'))
                  }
                }""")
            if name!='exam':
                page.evaluate("""async()=>{
                  const reg=await navigator.serviceWorker.register('./companion/sw.js',{scope:'./companion/'})
                  if(reg.active?.state==='activated')return
                  const worker=reg.installing||reg.waiting||reg.active
                  await new Promise((ok,no)=>{
                    const timer=setTimeout(()=>no(Error('companion activation timed out')),30000)
                    function check(){
                      if(worker.state==='activated'){clearTimeout(timer);ok()}
                      if(worker.state==='redundant'){clearTimeout(timer);no(Error('companion installation'))}
                    }
                    worker.addEventListener('statechange',check)
                    check()
                  })
                }""")
        catalog=scopes['standard'].evaluate("""async()=>{
          const out=[]
          for(const name of await caches.keys()){
            const cache=await caches.open(name)
            out.push((await cache.keys()).map(req=>new URL(req.url).pathname))
          }
          return out
        }""")
        assert catalog.count(['/sentinel'])==2
        for name in MOUNTS:
            prefix='/'+name+'/'
            entries=[paths for paths in catalog if prefix+'index.html' in paths]
            assert len(entries)==1
            paths=entries[0]
            assert all(p.startswith(prefix) for p in paths)
            assert prefix+'assets/js/relax.wasm' in paths
            for file in ('sql-wasm.wasm','device-account.js','fd-worker.js','er-schema.js'):
                assert (prefix+'assets/js/'+file in paths)==(name!='exam')
            assert sum(prefix+'companion/index.html' in row for row in catalog)==int(name!='exam')
        server.interrupted=True
        page=scopes['standard']
        assert page.evaluate("""async()=>{
          const r=await fetch('./assets/js/er.js',{cache:'no-store'})
          return r.ok&&!(await r.text()).includes('interrupted deployment')
        }""")
        context.set_offline(True)
        for name in MOUNTS:
            page=visit(name+'/index.html?project=local#/tools/projects')
            for editor,selector in [('er','#erCanvas'),('ra','#raCanvas'),('noer','#noerCanvas'),
                                    ('translater','#trTables')]:
                page.evaluate("k=>location.hash='#/tools/'+k",editor)
                page.locator(selector).wait_for(state='attached')
            page.close()
        assert not errors,errors
    finally:
        context.close()


if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),Fixture) as server:
        server.interrupted=False
        Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as browser:
                exercise(browser,server)
            print('PASS sibling worker scopes, interrupted deployment and offline editors')
        finally:server.shutdown()
