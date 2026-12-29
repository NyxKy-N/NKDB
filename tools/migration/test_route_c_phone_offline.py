"""Verify compact offline installs and same-origin tablet promotion."""
from argparse import ArgumentParser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


WEB = Path(__file__).resolve().parents[2] / "next"
ANDROID = ("Mozilla/5.0 (Linux; Android 13; K) AppleWebKit/537.36 "
           "Chrome/131.0 Mobile Safari/537.36")
TOOLS = ("er", "translater", "noer", "ra")
INVITE = "?join=" + "0" * 32 + "." + "1" * 32
PROBE = """
if (window === window.top) {
  localStorage.setItem('nkdb:welcome:4','seen')
  localStorage.setItem('nkdb:workspace-tour:1','done')
  const forbidden='.ws-shell,.view-tool,#nk-save,.nk-device-card,#erCanvas,#trSrc,#noerCanvas,#raCanvas'
  const scripts=new Set(['shell','next','studio','workspace','live','router','core','app','er','er-schema',
    'noer','ra','translater','minimap','sync.min','peerjs.min','recovery'].map(n=>'/assets/js/'+n+'.js'))
  let exposed=false
  new MutationObserver(records=>{
    for (const row of records) for (const node of row.addedNodes) {
      if (node.matches?.(forbidden) || node.querySelector?.(forbidden)) exposed=true
    }
  }).observe(document,{subtree:true,childList:true})
  window.handsetState=()=>({
    blocked: window.nkPhone===true && document.documentElement.dataset.phoneOnly==='1',
    workspace: exposed || !!document.querySelector(forbidden) || !!window.WS ||
      !!window.createNkRouter || !!window.nkBackground,
    loaded: performance.getEntriesByType('resource')
      .filter(e=>e.initiatorType==='script'||e.initiatorType==='link')
      .map(e=>new URL(e.name).pathname)
      .filter(path=>scripts.has(path))
  })
}
"""


class Fixture(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def exercise(browser, folder, exam):
    assert (folder / "sw.js").is_file()
    handler = partial(Fixture, directory=str(folder))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}/"
        context = browser.new_context(user_agent=ANDROID, is_mobile=True, has_touch=True,
                                      viewport={"width": 390, "height": 844},
                                      service_workers="allow")
        context.set_default_timeout(20000)
        context.add_init_script(PROBE)
        errors = []

        def tab():
            page = context.new_page()
            page.on("pageerror", lambda exc: errors.append(type(exc).__name__))
            page.on("websocket", lambda _: errors.append("unexpected websocket"))
            return page

        def check(page, home=False):
            target = "#/" if home or exam else "#/login"
            page.wait_for_function("target=>location.hash===target&&!location.search", arg=target)
            if target == "#/":
                page.frame_locator("#nk-landing").locator("#intro.active").wait_for()
            else:
                page.locator(".nk-providers").wait_for()
                assert page.locator(".nk-provider").count() == 2
            assert page.evaluate("!!navigator.serviceWorker.controller && !navigator.onLine")
            state = page.evaluate("handsetState()")
            assert state == {"blocked": True, "workspace": False, "loaded": []}, state
            assert not errors, errors

        try:
            page = tab()
            page.goto(base + "#/")
            page.wait_for_function("!!navigator.serviceWorker.controller")
            assert page.evaluate("""async exam=>{
              const reg=await navigator.serviceWorker.ready
              const cached=async name=>!!(await caches.match(new URL('assets/js/'+name+'.js',reg.scope)))
              return reg.active.scriptURL===navigator.serviceWorker.controller.scriptURL &&
                reg.active.scriptURL.endsWith('/sw.js?profile=phone') && await cached('phone-shell') &&
                !(await Promise.all(['shell','workspace','er','translater','ra','noer','edge-worker','sql-wasm'].map(cached))).some(Boolean) &&
                (await cached('device-account'))===!exam
            }""", exam)
            size="""async()=>{
              const keys=await caches.keys()
              if(keys.length!==1)throw Error('wrong cache count')
              const c=await caches.open(keys[0])
              let bytes=0
              for(const req of await c.keys())bytes+=(await (await c.match(req)).arrayBuffer()).byteLength
              return bytes
            }"""
            compact=page.evaluate(size)
            page.close()
            context.set_offline(True)
            for name in TOOLS:
                page = tab()
                response = page.goto(base + "index.html?project=fixture#/tools/" + name + INVITE)
                assert response and response.ok and response.from_service_worker
                assert urlsplit(response.url).hostname == "127.0.0.1"
                check(page)
                response = page.reload()
                assert response and response.ok and response.from_service_worker
                check(page)
                page.close()
            page = tab()
            response = page.goto(base + "#/")
            assert response and response.ok and response.from_service_worker
            check(page, home=True)
            for name in (*TOOLS, "projects", "report", "settings"):
                page.evaluate("key=>{location.hash='#/tools/'+key}", name)
                check(page)
            page.evaluate("location.hash='#/login'")
            check(page)
            page.evaluate("location.hash='#/'")
            check(page, home=True)
            # Start with missing hints, then let a tablet supply its model.
            # Offline correction keeps the phone shell functional. Online
            # correction must install every editor before taking control.
            context.add_init_script("""if(!localStorage.getItem('mock-handset'))Object.defineProperty(navigator,'userAgentData',{
              value:{mobile:true,getHighEntropyValues:async()=>({formFactors:['Tablet']})}
            })""")
            page.reload()
            check(page, home=True)
            context.set_offline(False)
            page.goto(base + "index.html#/tools/projects")
            page.wait_for_selector('#sort')
            page.wait_for_function("""()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/sw.js') &&
              navigator.serviceWorker.controller.state==='activated'""")
            full=page.evaluate(size)
            assert 0<compact<full
            print(folder.name,'phone',compact,'full',full)
            context.set_offline(True)
            page.reload()
            page.wait_for_selector('#sort')
            assert page.evaluate("!!window.WS && !window.nkPhone")
            # The full cache must also serve the smaller entry without a
            # network round-trip if hints disappear on the next visit.
            page.evaluate("localStorage.setItem('mock-handset','1')")
            page.reload()
            check(page)
            assert not errors, errors
        finally:
            context.close()
            server.shutdown()
    print("PASS", folder.name, "handset offline direct links, reloads and hash navigation")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--standard-dir", type=Path, default=WEB / "dist")
    parser.add_argument("--exam-dir", type=Path, default=WEB / "dist-exam")
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser:
        exercise(browser, args.standard_dir, False)
        exercise(browser, args.exam_dir, True)
