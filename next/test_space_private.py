"""End-to-end browser to private-server test using disposable data and loopback only."""
import os
import secrets
import socket
import subprocess
import tempfile
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with socket.socket() as sock:
    sock.bind(('127.0.0.1', 0))
    port = sock.getsockname()[1]
url = f'http://127.0.0.1:{port}/'
token = secrets.token_hex(24)
with tempfile.TemporaryDirectory() as state, sync_playwright() as pw:
    env = {k: v for k, v in os.environ.items() if not k.startswith(('NKDB_', 'WEBDAV_', 'DEEPDB_', 'DATA_ROOT'))}
    env.update(NKDB_DATA_ROOT=state, WEB_ROOT=str(root/'next/dist'), PORT=str(port),
               BIND='127.0.0.1', NKDB_TOKEN=token)
    server = subprocess.Popen(['node', 'docker/server.cjs'], cwd=root, env=env)
    try:
        for i in range(100):
            with socket.socket() as s:
                if not s.connect_ex(('127.0.0.1', port)):
                    break
            time.sleep(.05)
        assert server.poll() is None
        browser = pw.chromium.launch(channel='chrome')
        cfg = dict(provider='private', url='/api/projects/', user='', password=token,
                   name='class_01', policy='smart', temporary=False, history='all')

        def go(page, pid):
            page.goto(url+'?project='+pid+'#/tools/projects')
            page.wait_for_function('!!window.NKStorage && !!window.nkSpaces')

        def connect(create):
            page = browser.new_page(service_workers='block', reduced_motion='reduce')
            page.set_default_timeout(10000)
            page.add_init_script("""localStorage.setItem('nkdb:workspace-tour:1','done')
                localStorage.setItem('nkdb:welcome:4','seen')""")
            go(page,'local')
            page.evaluate("WS.registry.change('local',{auto:false})")
            if create:
                page.evaluate("""async()=>{WS.save('notes',{left:0,right:0});await WS.saveLocal()}""")
            sid = page.evaluate("([c,newSpace])=>nkSpaces.connect('local',c,newSpace)", [cfg,create])
            if not create:
                pid = page.evaluate('s=>WS.registry.projects(s)[0].id', sid)
                go(page,pid)
            return page

        def edit(page, key, value):
            page.evaluate("""async ([k,v])=>{WS.save('notes',{...WS.get('notes'),[k]:v});await WS.saveLocal()}""", [key,value])
        def sync(page):
            page.evaluate("nkSpaces.sync(WS.workspaceId,'sync')")
        a, b = connect(True), connect(False)
        edit(a,'left',1)
        edit(b,'right',2)
        sync(a)
        sync(b)
        sync(a)
        for page in [a,b]:
            assert page.evaluate("WS.get('notes')")=={'left':1,'right':2}
            assert token not in page.evaluate("JSON.stringify([localStorage,sessionStorage])")
        # Trigger a real background sync after durable edits and reload the other client.
        a.evaluate("WS.registry.change(WS.workspaceId,{auto:true})")
        edit(a,'right',3)
        with a.expect_response(lambda r:r.request.method=='POST' and r.url.endswith('nkdbw_class_01') and r.ok):
            a.evaluate("window.dispatchEvent(new Event('online'))")
        a.wait_for_function("!document.querySelector('[data-space-status]')?.textContent.includes('…')")
        sync(b)
        assert b.evaluate("WS.get('notes').right")==3
        assert b.evaluate("WS.registry.active().cloud.provider")=='private'
        # An edit of the same field cannot silently resolve in either direction.
        edit(b,'right',4)
        edit(a,'right',5)
        sync(a)
        assert b.evaluate("nkSpaces.sync(WS.workspaceId,'sync').then(()=>0,e=>e.status)")==412
        assert b.evaluate("WS.get('notes').right")==4
        assert a.evaluate("WS.get('notes').right")==5
        browser.close()
        print('PASS private server, encrypted re-entry, independent edits, automatic upload, same-field conflict')
    finally:
        server.terminate()
        server.wait(timeout=10)
