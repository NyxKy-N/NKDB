"""Exercise browser project tabs, offline navigation and ER placement."""
import os
from playwright.sync_api import sync_playwright

base=os.environ["TEST_URL"]
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    ctx=browser.new_context()
    p=ctx.new_page()
    errors=[]
    p.on("pageerror",lambda e: errors.append(str(e)))
    p.set_default_timeout(10000)
    p.goto(base+"#/tools/projects")
    p.wait_for_selector(".ws-tabs")
    p.wait_for_function("!!navigator.serviceWorker.controller")
    assert p.evaluate("caches.match(new URL('assets/vendor/word.js',location.href)).then(Boolean)")
    pid=p.evaluate("WS.create('Other',{},null)")
    p.reload()
    p.wait_for_selector(".ws-tabs")
    ctx.set_offline(True)
    with ctx.expect_page() as info:
        p.locator('[data-do="tab:'+pid+'"]').evaluate("el=>el.click()")
    q=info.value
    q.set_default_timeout(8000)
    add=q.locator('[data-act=add-entity]').first
    add.wait_for()
    assert q.evaluate("WS.id")==pid
    assert p.locator("#ws-tab-switch option").count()==2
    for _ in range(5):
        add.click()
    q.wait_for_timeout(450)
    nodes=q.evaluate("WS.get('er').model.entities")
    for i,a in enumerate(nodes):
        for other in nodes[:i]:
            assert abs(a["x"]-other["x"])>=190 or abs(a["y"]-other["y"])>=100
    assert not p.evaluate("WS.get('er')")
    p.locator('[data-do="untab:'+pid+'"]').click()
    assert p.locator("#ws-tab-switch").is_hidden()
    assert not errors,errors
    print("PASS offline project tabs, isolation, word cache, 5 non-overlapping entities")
    browser.close()
