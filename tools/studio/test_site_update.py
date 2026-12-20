"""Exercise update consent with a real service worker and a temporary version endpoint."""
import http.server
import os
from functools import partial
import threading
from playwright.sync_api import sync_playwright


class Handler(http.server.SimpleHTTPRequestHandler):
    version = "3.0.0"

    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path.split("?")[0] == "/assets/js/version.js":
            content = f"self.DEEPDB_VERSION = '{self.version}';".encode()
            if os.getenv("NKDB_UPDATE_BUILD"):
                content += b" self.NKDB_NEXT=true;"
            self.send_response(200)
            self.send_header("Content-Type", "application/javascript")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(content)
        else:
            super().do_GET()


http.server.ThreadingHTTPServer.request_queue_size = 128
with http.server.ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=os.environ.get("NKDB_UPDATE_BUILD","."))) as server, sync_playwright() as pw:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(channel="chrome")
    p = browser.new_page()
    p.set_default_timeout(12000)
    p.goto(f"http://127.0.0.1:{server.server_port}/#/tools/er")
    p.wait_for_function("navigator.serviceWorker.getRegistration().then(r=>!!r?.active)")
    p.wait_for_function("!!navigator.serviceWorker.controller")
    p.locator('[data-act="add-entity"]').first.click()
    notice = p.locator(".site-update")
    check = "window.dispatchEvent(new Event('online'))"
    if os.getenv("NKDB_UPDATE_BUILD"):
        Handler.version = "4.0.0-alpha.1"
        p.evaluate(check)
        p.wait_for_timeout(500)
        assert not notice.count()
    Handler.version = "3.0.1"
    p.evaluate(check)
    notice.locator("button").last.click()
    p.evaluate(check)
    p.wait_for_timeout(300)
    assert not notice.count()
    assert p.evaluate("DEEPDB_VERSION") == "3.0.0"
    Handler.version = "3.0.2"
    p.evaluate(check)
    p.evaluate("window.originalSave=WS.saveForUpdate; WS.saveForUpdate=async()=>{throw Error('quota')};true")
    notice.locator("button").first.click()
    p.wait_for_function("!document.querySelector('.site-update button').disabled")
    assert p.evaluate("DEEPDB_VERSION") == "3.0.0"
    assert p.evaluate("!document.getElementById('view').inert")
    p.evaluate("WS.saveForUpdate=window.originalSave;true")
    with p.expect_navigation(timeout=40000):
        notice.locator("button").first.click()
    p.wait_for_function("window.DEEPDB_VERSION==='3.0.2' && window.WS")
    assert p.evaluate("WS.pack().then(d=>d.history.some(v=>v.label!=='Auto' && v.obj.data.er.model.entities.length===1))")
    assert p.evaluate("WS.get('er').model.entities.length") == 1
    if os.getenv("NKDB_UPDATE_BUILD"):
        Handler.version = "4.0.0-rc.2"
        beta=browser.new_page()
        beta.goto(f"http://127.0.0.1:{server.server_port}/#/tools/er")
        beta.wait_for_selector("#erCanvas")
        assert beta.evaluate("DEEPDB_VERSION")=="4.0.0-rc.2"
        Handler.version = "4.0.0"
        beta.evaluate(check)
        beta.wait_for_selector(".site-update")
        beta.close()
    print("PASS later, failed save, service worker activation, version snapshot and reload")
    browser.close()
    server.shutdown()
