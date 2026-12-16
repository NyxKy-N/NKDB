import os
from playwright.sync_api import sync_playwright

base = os.environ["TEST_URL"]
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    errors = []

    def tab(link):
        p = b.new_page(viewport=dict(width=1480, height=900), service_workers="block")
        p.set_default_timeout(60000)
        p.on("dialog", lambda d: (print(d.message[:48]), d.accept()))
        p.on("pageerror", lambda e: (errors.append(str(e)), print("ERR", str(e)[:160])))
        p.on("console", lambda m: print(m.text[:100]) if m.type == "warning" else None)
        p.goto(link)
        return p

    def go(p, k):
        p.locator('.room-switch a[href="#/tools/' + k + '"]').click()
        p.wait_for_selector("body[data-route=" + k + "] .room-switch:visible")
        p.wait_for_timeout(300)
        assert p.locator(".room-switch:visible a").count() == 4
        assert p.locator(".dd-nav-pill .ddq-tool:visible").count() == 0

    h = tab(base + "#/tools/er")
    h.locator("[data-act=add-entity]").first.click()
    h.locator("[data-act=live]").click()
    link = h.locator(".collab-panel input").input_value()
    h.locator(".collab-panel button").last.click()
    a, c, d = [tab(link) for _ in range(3)]
    for p in (a, c, d):
        p.wait_for_selector("[data-edit-name]")
    print("4 joined")
    go(a, "translater")
    go(c, "noer")
    go(d, "ra")
    a.locator("[data-table-name]").first.fill("COURSE")
    a.locator("[data-table-name]").first.press("Tab")
    a.locator("[data-attr-input]").first.fill("code,title")
    a.locator("[data-attr-input]").first.press("Enter")
    c.locator("[data-act=add-col]").first.click()
    c.locator(".noer-node [data-act=add-field]").first.click()
    d.locator("[data-kind=select]").first.click()
    h.locator("[data-act=add-entity]").first.click()
    a.wait_for_function("document.querySelectorAll('#trSrc .tr-src-block').length===2")
    print("live ER source OK")

    def verify(p):
        go(p, "translater")
        p.wait_for_function(
            "document.querySelector('[data-table-name]')?.value==='COURSE' && document.querySelectorAll('.tr-chip').length>=2"
        )
        print("tables OK")
        go(p, "noer")
        p.wait_for_selector(".noer-field")
        print("collections OK")
        go(p, "ra")
        p.wait_for_function("document.querySelectorAll('.ra-node').length>=2")
        print("tree OK")

    verify(h)
    late = tab(link)
    late.wait_for_selector("[data-edit-name]")
    verify(late)
    late.reload()
    late.wait_for_selector("body[data-route=ra] .room-switch:visible")
    late.wait_for_function("document.querySelectorAll('.ra-node').length>=2")
    print("reload OK")
    h.locator("[data-room]").click()
    h.locator(".collab-panel button").nth(1).click()
    c.locator("[data-act=add-col]").first.click()
    go(late, "noer")
    late.wait_for_function("document.querySelectorAll('.noer-node').length===2")
    h.locator("[data-room]").click()
    h.wait_for_selector(".room-switch:visible")
    go(h, "noer")
    h.wait_for_function("document.querySelectorAll('.noer-node').length===2")
    print("handoff and rejoin OK")
    go(late, "ra")
    late.locator("[data-room]").click()
    late.locator(".collab-panel button").nth(1).click()
    assert late.locator(".ra-node").count() <= 1
    late.wait_for_selector(".room-switch:visible", state="hidden")
    assert late.locator(".dd-nav-pill .ddq-tool").count() == 4
    assert not errors, errors
    print("PASS")
