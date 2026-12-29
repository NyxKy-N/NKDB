"""Use the released and candidate workers on one origin, without clearing storage."""
from http.server import ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright
import argparse
from test_legacy_roundtrip import Files, ROOT, BASE, TAGS, SEED, compare, database

class WorkerFiles(Files):
    def send_error(self, code, *args, **kwargs):
        print(code, self.path,flush=True)
        super().send_error(code,*args,**kwargs)


def check(browser, server, tag):
    old = BASE / tag / 'next' / 'dist'
    current = ROOT / 'next' / 'dist'
    url = f'http://127.0.0.1:{server.server_port}/#/tools/projects'
    with browser.new_context() as context:
        context.add_init_script("""if(location.protocol==='http:'){
          localStorage.setItem('nkdb:welcome:4','seen')
          localStorage.setItem('nkdb:workspace-tour:1','done')
        }""")
        server.release = old
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(url)
        page.locator('#sort').wait_for()
        print('install',tag,flush=True)
        page.wait_for_function('!!navigator.serviceWorker.controller')
        expected = page.evaluate(SEED, database())['original']
        for directory, version in [(current,'5.'),(old,tag[1:]),(current,'5.')]:
            server.release = directory
            print('switch',version,flush=True)
            page.evaluate("""async()=>{
                const r=await navigator.serviceWorker.ready
                window.previous=navigator.serviceWorker.controller
                await r.update()
                window.updated=r
            }""")
            page.wait_for_function('!!updated.waiting || navigator.serviceWorker.controller!==previous')
            # 4.x cannot attest its generation. Retire every old window so
            # the browser can safely activate the fully installed worker.
            page.close()
            context.set_offline(True)
            page = context.new_page()
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.goto(url)
            page.locator('#sort').wait_for()
            actual = page.evaluate('window.DEEPDB_VERSION')
            assert (actual.startswith(version) if directory==current else actual==version), (actual, version)
            compare(expected, page.evaluate('WS.pack()'), 'offline reopen')
            if directory == current:
                compare(expected, page.evaluate('WS.upgradeBackup.exportProject(WS.id)'), 'original snapshot')
            print('PASS',tag,'offline reopen',actual,flush=True)
            context.set_offline(False)
        assert not errors,errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tags', nargs='+', choices=TAGS, default=TAGS)
    args = parser.parse_args()
    with ThreadingHTTPServer(('127.0.0.1',0),WorkerFiles) as server,sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        try:
            with pw.chromium.launch(channel='chrome') as browser:
                for tag in args.tags:
                    check(browser,server,tag)
        finally:
            server.shutdown()
