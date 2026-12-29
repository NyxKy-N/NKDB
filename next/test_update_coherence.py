"""Exercise generated shell updates on temporary loopback ports, with isolated release labels."""
import argparse
import base64
import hashlib
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import json
from pathlib import Path
import re
import subprocess
from threading import Thread
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright


class Releases(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        path = urlsplit(self.path).path.lstrip('/') or 'index.html'
        data = self.server.versions[self.server.generation].get(path)
        if self.path in ('/assets/js/retired.js?check=1','/api/probe','/companion/probe.js') or (
                path=='assets/js/retired.js' and self.headers.get('Authorization')):
            data=b'network fixture'
        if path == 'assets/js/ra.js' and self.server.interrupted:
            data = b'/* unauthorized partial deployment */'
        if data is None:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Type', {
            '.js':'application/javascript','.html':'text/html','.css':'text/css',
            '.wasm':'application/wasm','.json':'application/json','.png':'image/png'
        }.get(Path(path).suffix,'application/octet-stream'))
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def release(folder, generation):
    # Only loopback response bodies vary. Never change app files or its release number.
    files={f.relative_to(folder).as_posix():f.read_bytes() for f in folder.rglob('*') if f.is_file()}
    version='assets/js/version.js'
    original=files[version]
    label=re.search(rb"self.DEEPDB_VERSION = '([^']+)'", original)[1]
    revision=re.search(rb"self.NKDB_BUILD='([^']+)'", original)[1]
    worker=files['sw.js']
    assert original in worker
    old=re.search(rb'const integrity = (\{[^\n]+\})',worker)[1]
    integrity=json.loads(old)
    if generation==1:
        # A retired lazy path does not appear anywhere in the successor shell.
        path='assets/js/retired.js'
        files[path]=b'/* retired generation 1 */'
        integrity['./'+path]='sha256-'+base64.b64encode(hashlib.sha256(files[path]).digest()).decode()
        worker=worker.replace(b'const shell = [',b"const shell = ['./assets/js/retired.js',")
    if folder.name=='dist':
        # Exercise the actual Docker transformation, keeping the build's own digest.
        module=Path(__file__).resolve().parents[1]/'docker/private-server.cjs'
        files['assets/js/studio.js']=subprocess.check_output([
            'node','-e',"process.stdout.write(require(process.argv[1])(require('fs').readFileSync(0,'utf8')))",str(module)
        ],input=files['assets/js/studio.js'])
    marker=f'/* generation {generation} */'.encode()
    for path in (version,'assets/js/shell.js','assets/js/ra.js','assets/js/json-worker.js'):
        data=files[path]
        if path in (version,'assets/js/shell.js'):
            assert label in data
            data=data.replace(label,f'5.0.{generation}'.encode())
        else:
            if path=='assets/js/json-worker.js':
                data+=b"""\nfetch('ra.js').then(r=>r.text()).then(text=>postMessage(
                    [GENERATION,Number(text.match(/generation (\\d+)/)[1])])).catch(()=>postMessage('failed'))""".replace(
                        b'GENERATION',str(generation).encode())
            data+=b'\n'+marker
        if path==version:
            data=data.replace(revision, f'{generation:016x}'.encode())
        files[path]=data
        integrity['./'+path]='sha256-'+base64.b64encode(hashlib.sha256(data).digest()).decode()
    files['sw.js']=worker.replace(original,files[version]).replace(revision,f'{generation:016x}'.encode()).replace(
        old,json.dumps(integrity,separators=(',',':')).encode())
    return files


def exercise(browser,folder):
    with ThreadingHTTPServer(('127.0.0.1',0),Releases) as server:
        server.generation=1
        server.interrupted=False
        server.versions={i:release(folder,i) for i in [1,2,3]}
        # Fail only the fixture's cache write. Never fill or clear real storage.
        server.versions[3]['sw.js']=b"""
          const addStatic=Cache.prototype.add
          Cache.prototype.add=async function(request){
            if(request.url.endsWith('/assets/js/ra.js'))
              throw new DOMException('fixture','QuotaExceededError')
            return addStatic.call(this,request)
          }
        """ + server.versions[3]['sw.js']
        Thread(target=server.serve_forever,daemon=True).start()
        context=browser.new_context(locale='en-US')
        context.set_default_timeout(20000)
        context.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
          localStorage.setItem('nkdb:workspace-tour:1','done')
          localStorage.setItem('designerdb:v1:lang','en')""")
        try:
            base=f'http://127.0.0.1:{server.server_port}/'
            def visit(route):
                p=context.new_page()
                p.goto(base+'#/tools/'+route)
                p.locator('#sort' if route=='projects' else '#erCanvas').wait_for()
                p.wait_for_function('!!navigator.serviceWorker.controller')
                return p

            def check_assets(p,n):
                assert p.evaluate("""async n=>{for(const key of ['ra','json-worker']){
                  const r=await fetch('./assets/js/'+key+'.js',{cache:'no-store'})
                  if(!r.ok||!(await r.text()).endsWith('/* generation '+n+' */'))return false
                }return true}""",n)
                assert p.evaluate('DEEPDB_VERSION')==f'5.0.{n}'
                versions=p.evaluate("""()=>Promise.all(Array.from({length:3},()=>new Promise((resolve,reject)=>{
                    const worker=new Worker('./assets/js/json-worker.js')
                    const timer=setTimeout(()=>{worker.terminate();reject(Error('worker timeout'))},5000)
                    worker.onmessage=e=>{clearTimeout(timer);worker.terminate();resolve(e.data)}
                })))""")
                assert versions==[[n,n]]*3,(n,versions)
                if n==1:
                    retired=p.evaluate("fetch('./assets/js/retired.js').then(r=>r.ok?r.text():r.status)")
                    assert retired=='/* retired generation 1 */',retired

            a,b=visit('projects'),visit('er')
            errors=[]
            for p in (a,b):
                p.on('pageerror',lambda e:errors.append(type(e).__name__))
            b.locator('[data-act="add-entity"]').first.click()
            b.evaluate("window.originalView=document.querySelector('#view')")
            check_assets(b,1)
            server.generation=2
            server.interrupted=True
            install="""async()=>{
              const reg=await navigator.serviceWorker.ready
              await reg.update()
              const w=reg.installing||reg.waiting
              if(!w)throw Error('Missing update')
              return new Promise(ok=>{
                const check=()=>{if(['redundant','installed'].includes(w.state))ok(w.state)}
                w.addEventListener('statechange',check)
                check()
              })
            }"""
            state=a.evaluate(install)
            assert state=='redundant',state
            assert len(a.evaluate('caches.keys()'))==1
            check_assets(b,1)
            server.interrupted=False
            a.bring_to_front()
            a.evaluate("dispatchEvent(new Event('online'))")
            notice=a.locator('.site-update')
            button=notice.locator('button').first
            button.click()
            a.wait_for_function("!document.querySelector('.site-update button').disabled")
            assert 'other NKDB tabs' in notice.inner_text(),notice.inner_text()
            assert b.evaluate("originalView===document.querySelector('#view') && WS.get('er').model.entities.length===1")
            check_assets(b,1)
            check_assets(a,1)
            context.set_offline(True)
            check_assets(b,1)
            context.set_offline(False)
            b.close()
            # A waiting build with a different revision must not be activated,
            # even if it is labelled with exactly the same release number.
            status=a.evaluate("""async()=>{
              const reg=await navigator.serviceWorker.getRegistration()
              const channel=new MessageChannel()
              return new Promise((ok,no)=>{
                const timer=setTimeout(()=>no(Error('No activation reply')),8000)
                channel.port1.onmessage=e=>{
                  clearTimeout(timer);channel.port1.close();ok(e.data.status)
                }
                reg.waiting.postMessage({type:'NKDB_ACTIVATE',version:'5.0.2',
                  edition:self.NKDB_EDITION||'standard',revision:'ffffffffffffffff'},[channel.port2])
              })
            }""")
            assert status=='stale',status
            check_assets(a,1)
            a.evaluate("window.originalView=document.querySelector('#view');window.saveOriginal=WS.saveForUpdate;true")
            for refusal in ["async()=>{throw Error('quota')}","async()=>false","async()=>()=>false","async()=>undefined"]:
                a.evaluate(f"WS.saveForUpdate={refusal};true")
                button.click()
                a.wait_for_function("!document.querySelector('.site-update button').disabled")
                assert a.evaluate("originalView===document.querySelector('#view') && !originalView.inert")
                assert a.evaluate("navigator.serviceWorker.getRegistration().then(r=>!!r.waiting)")
            # Simulate fresh edits during the final version check after activation.
            a.evaluate("""()=>{
              window.rechecks=0
              WS.saveForUpdate=async()=>()=>++window.rechecks<3
            }""")
            button.click()
            a.wait_for_function("!document.querySelector('.site-update button').disabled")
            assert a.evaluate("rechecks===3 && !document.getElementById('view').inert")
            check_assets(a,1)
            assert a.evaluate("""async()=>{
                for(const key of ['./assets/js/retired.js?check=1','./api/probe','./companion/probe.js',
                                  './assets/js/retired.js']){
                  const headers=key==='./assets/js/retired.js'?{Authorization:'fixture'}:{}
                  if(await (await fetch(key,{headers})).text()!=='network fixture')return false
                }
                return true
            }""")
            fresh=visit('projects')
            check_assets(fresh,2)
            assert fresh.evaluate("fetch('./assets/js/retired.js').then(r=>r.status)") == 404
            fresh.close()
            context.set_offline(True)
            check_assets(a,1)
            context.set_offline(False)
            a.evaluate("WS.saveForUpdate=window.saveOriginal;true")
            with a.expect_navigation():
                button.click()
            a.locator('#sort').wait_for()
            check_assets(a,2)
            server.generation=3
            names=a.evaluate('caches.keys()')
            assert a.evaluate(install)=='redundant'
            assert a.evaluate('caches.keys()')==names
            check_assets(a,2)
            context.set_offline(True)
            a.reload()
            a.locator('#sort').wait_for()
            check_assets(a,2)
            assert not errors,errors
            print('PASS',folder.name,'partial install, mismatched worker, refused save and quota rejected, '
                  'other editor protected, concurrent worker fetches and retired paths pinned, '
                  'fresh tab isolated, bypasses, reload guarded, retry and offline')
        finally:
            context.close()
            server.shutdown()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('folders',type=Path,nargs='*')
    args=parser.parse_args()
    with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as browser:
        for folder in args.folders or [Path(__file__).parent/k for k in ('dist','dist-exam')]:
            exercise(browser,folder)
