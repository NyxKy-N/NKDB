"""Loopback-only diagnostic for default shared Service Worker preload cost."""
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import json
from pathlib import Path
from threading import Thread,Lock
from time import monotonic
from playwright.sync_api import sync_playwright

class Meter(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        self.directory=str(self.server.folder)
        super().do_GET()
    def copyfile(self,source,output):
        start=source.tell()
        super().copyfile(source,output)
        with self.server.lock:
            self.server.payload+=source.tell()-start
            self.server.transfers+=1

def sample(browser,folder,phone):
    options=dict(viewport={'width':1440,'height':900})
    if phone:
        options=dict(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,
          user_agent='Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36')
    ctx=browser.new_context(**options)
    with ThreadingHTTPServer(('127.0.0.1',0),Meter) as server:
        server.folder, server.transfers, server.payload,server.lock=folder,0,0,Lock()
        Thread(target=server.serve_forever,daemon=True).start()
        try:
            page=ctx.new_page()
            begin=monotonic()
            page.goto(f'http://127.0.0.1:{server.server_port}/', wait_until='domcontentloaded')
            page.frame_locator('#nk-landing').locator('#intro.active').wait_for()
            intro=monotonic()-begin
            page.wait_for_function('!!navigator.serviceWorker.controller')
            ready=monotonic()-begin
            result=page.evaluate(r"""async()=>{
              const list=await caches.keys()
              if(list.length!==1)throw Error('wrong cache count')
              const c=await caches.open(list[0])
              let bytes=0,editors=0,entries=0
              for(const req of await c.keys()){
                const size=(await (await c.match(req)).arrayBuffer()).byteLength
                bytes+=size
                entries++
                if(/\/(er|ra|noer|translater)\.js$/.test(req.url))editors+=size
              }
              return {bytes,editors,entries,phone:Boolean(window.nkPhone),workspace:Boolean(window.WS)}
            }""")
            assert result['phone']==phone
            if phone:assert not result['workspace']
            print(json.dumps(dict(build=folder.name,heroMs=round(intro*1000),controlMs=round(ready*1000),
               bodyBytes=server.payload, transfers=server.transfers,**result)),flush=True)
        finally:
            ctx.close()
            server.shutdown()

if __name__=='__main__':
    with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as browser:
        for folder in ('dist','dist-exam'):
            for phone in (True,False):
                sample(browser,Path(__file__).resolve().parents[2]/'next'/folder,phone)
