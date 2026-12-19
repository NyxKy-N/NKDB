"""Regression cases for failed draft writes, history overhead and invalid bindings."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    p = browser.new_page(service_workers="block")
    p.set_default_timeout(12000)
    requests = []
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))

    def server(route):
        req = route.request
        requests.append(req.method)
        status = 201 if req.method == "POST" else 304 if req.headers.get("if-none-match") else 404
        route.fulfill(status=status, headers={"X-NKDB-Sync": "1", "ETag": '"1"'})

    p.route("**/api/projects/**", server)
    p.goto(os.environ["TEST_URL"] + "#/tools/projects")
    p.locator("#token").wait_for(state="attached")
    assert p.evaluate("""async () => {
      const pid='cancel-test', ctl=new AbortController();
      const pending=NKStorage.connectPrivate(pid,{},'/api/projects/', '"1"',await WS.syncSnapshot(),ctl.signal);
      ctl.abort();
      try { await pending; return false; }
      catch(e) { return e.name==='AbortError' && !sessionStorage.getItem('nkdb:private:'+pid)
        && !await WS.file(pid+'/private-base'); }
    }""")
    p.select_option("#card-view", "list")
    p.wait_for_selector(".ws-cards.ws-list")
    size = p.evaluate("""async () => {
      WS.save('notes',{text:'base'});
      const bytes=new Uint8Array(1048576);
      bytes[0]=65;
      await WS.file(WS.id+'/db',bytes);
      for(let i=0;i<24;i++)await WS.snapshot('point '+i);
      const full=await WS.pack(), sync=await WS.syncSnapshot();
      if('history' in sync || full.history.length<24 ||
         !full.history.every(row=>row.obj.database===full.database))throw Error('history');
      return [JSON.stringify(full).length,JSON.stringify(sync).length];
    }""")
    assert size[0] > 33554432 and size[1] < 1500000, size
    p.locator("#token").evaluate("e => e.closest('details').open = true")
    p.fill("#token", "t"*30)
    p.fill("#room", "test")
    p.click('[data-do="push"]')
    p.wait_for_function("document.querySelector('#server-status').innerText.includes('Synced')")
    assert p.evaluate("""() => {
      const orig=Storage.prototype.setItem;
      try {
        Storage.prototype.setItem=()=>{throw new DOMException('quota','QuotaExceededError')};
        return !WS.save('notes',{text:'newer'});
      } finally {Storage.prototype.setItem=orig;}
    }""")
    before = len(requests)
    p.evaluate("NKStorage.syncPrivate()")
    assert len(requests)==before
    assert "write failed" in p.inner_text("#server-status")
    assert p.evaluate("WS.save('notes',{text:'newer'})")
    p.evaluate("NKStorage.syncPrivate()")
    assert requests[-1]=="POST" and "Synced" in p.inner_text("#server-status")
    p.evaluate("WS.file(WS.id+'/private-base',null)")
    p.reload()
    p.wait_for_function("document.querySelector('#server-status')?.textContent.includes('reconnect')")
    assert not p.locator("#cloud-state").count()
    assert not errors, errors
    print("PASS history and sync sizes",size,"quota failure, retry, stale session")
    browser.close()
