'''Same-version builds on an isolated loopback scope with two open tabs.'''
import base64
import hashlib
import json
import re
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright
from test_update_coherence import Releases


def edition(dist, origin, number):
    files={f.relative_to(dist).as_posix():f.read_bytes() for f in dist.rglob('*') if f.is_file()}
    worker=files['sw.js']
    previous=re.search(rb"NKDB_BUILD='([^']+)'",worker)[1]
    revision=f'{number:016x}'.encode()
    manifest=re.search(rb'const integrity = (\{[^\n]+\})',worker)[1]
    integrity=json.loads(manifest)
    worker=worker.replace(previous,revision).replace(b'http://localhost:4174',origin.encode())
    for name in ('index.html','assets/js/version.js','assets/js/ra.js'):
        data=files[name].replace(previous,revision).replace(b'http://localhost:4174',origin.encode())
        if name.endswith('ra.js'):
            data+=b'\n/* fixture '+revision+b' */'
        files[name]=data
        digest='sha256-'+base64.b64encode(hashlib.sha256(data).digest()).decode()
        integrity['./'+name]=digest
        if name=='index.html':
            integrity['./']=digest
    files['sw.js']=worker.replace(manifest,json.dumps(integrity,separators=(',',':')).encode())
    return files


def verify(p,n):
    p.locator('#sort').wait_for()
    p.wait_for_function('!!navigator.serviceWorker.controller')
    got=p.evaluate('''async()=> {
      const file=async name=>(await fetch('./assets/js/'+name+'.js')).text()
      const js=await file('version'),lazy=await file('ra')
      return [js.match(/NKDB_BUILD='([^']+)'/)[1],lazy.match(/fixture ([0-9]+)/)[1]]
    }''')
    assert got==[f'{n:016x}']*2,got
    assert p.evaluate("localStorage.getItem('nk-local-test')")== 'preserve'
    print('PASS coherent revision',n,flush=True)


with ThreadingHTTPServer(('127.0.0.1',0),Releases) as server,sync_playwright() as pw:
    origin=f'http://localhost:{server.server_port}'
    server.interrupted=False
    server.versions={i:edition(Path(__file__).parent/'dist',origin,i) for i in [1,2,3]}
    server.generation=1
    Thread(target=server.serve_forever,daemon=True).start()
    with pw.chromium.launch(channel='chrome') as browser:
        ctx=browser.new_context()
        ctx.set_default_timeout(16000)
        ctx.add_init_script('''if(location.protocol==='http:'){localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')}''')
        errors=[]
        ctx.on('weberror',lambda e: errors.append(str(e.error)))
        p=ctx.new_page()
        url=origin+'/#/tools/projects'
        p.goto(url)
        p.locator('#sort').wait_for()
        p.evaluate("localStorage.setItem('nk-local-test','preserve')")
        verify(p,1)
        project=p.evaluate('WS.id')
        old=ctx.new_page()
        old.goto(url)
        verify(old,1)
        old.evaluate("document.querySelector('#query').value='keep unsaved text'")
        for n in (2,3):
            server.generation=n
            p.reload(wait_until='commit')
            verify(p,n)
            assert p.evaluate('WS.id')==project
            verify(old,1)
            assert old.locator('#query').input_value()=='keep unsaved text'
        ctx.set_offline(True)
        p.reload(wait_until='commit')
        verify(p,3)
        assert p.evaluate('WS.id')==project
        p.goto(origin+'/#/tools/ra')
        p.locator('#raCanvas').wait_for()
        print('PASS reload, offline navigation and other tab',errors)
        assert not errors,errors
    server.shutdown()