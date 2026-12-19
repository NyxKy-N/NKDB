"""Run against a temporary deepDB server with Chromium and Python Playwright."""

import os
from playwright.sync_api import sync_playwright

url = os.getenv("TEST_URL", "http://127.0.0.1:8832/")
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    page = browser.new_page(
        viewport=dict(width=1460, height=950), service_workers="block"
    )
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on(
        "dialog", lambda d: d.accept("Coursework") if d.type == "prompt" else d.accept()
    )
    page.set_default_timeout(12000)
    page.add_init_script("localStorage.setItem('designerdb:v1:lang','en')")

    def route(k):
        page.goto(url + "#/tools/" + k, wait_until="domcontentloaded")
        page.wait_for_timeout(650)
        if errors:
            raise AssertionError(errors)

    def action(key):
        target = page.locator('[data-do="' + key + '"]').first
        if not target.is_visible():
            target.locator('xpath=ancestor::details').locator('summary').first.click()
        page.locator('[data-do="' + key + '"]').first.click()
        page.wait_for_timeout(320)

    def er(key):
        page.locator('[data-act="' + key + '"]:visible').first.click()
        page.wait_for_timeout(250)

    route("er")
    er("add-entity")
    er("add-attr-sel")
    er("add-child")
    er("sel-child")
    page.locator("[data-act=attr-card]").select_option("multi1")
    page.mouse.click(830, 700)
    page.locator("[data-edit-name]").first.dispatch_event("dblclick")
    page.keyboard.type("Customer")
    page.keyboard.press("Enter")
    page.wait_for_timeout(450)
    assert page.evaluate("WS.get('er').model.entities[0].name") == "Customer"
    assert page.evaluate(
        "WS.get('er').model.entities[0].attributes[0].children[0].multi"
    )
    page.locator("[data-node][data-ntype=entity]").first.click(
        modifiers=["Shift"], force=True
    )
    page.keyboard.press("Control+c")
    page.keyboard.press("Control+v")
    assert page.locator("[data-edit-name]").count() == 2
    page.keyboard.press("Control+k")
    page.locator('.ws-dialog input').fill("Customer")
    page.locator('.ws-dialog a.ws-match').first.wait_for()
    page.keyboard.press('Enter')
    assert not page.locator('.ws-dialog[open]').count()
    print("canvas and palette OK")
    for removed in ("sql","normalize","documents","bridge","learn","preferences"):
        page.evaluate("k=>location.hash='#/tools/'+k",removed)
        page.wait_for_selector("body[data-route=projects]")
        assert not page.locator('.ws-shell aside [href="#/tools/'+removed+'"]').count()
    page.locator("[data-hdr-settings]").evaluate("el=>el.click()")
    page.wait_for_selector(".workspace-prefs #nickname")
    page.locator(".workspace-prefs #nickname").fill("Test user")
    page.locator(".workspace-prefs [data-pref=contrast]").check()
    assert page.evaluate("WS.json('prefs',{}).contrast && WS.json('nickname')==='Test user'")
    page.locator(".modal [data-close]").click()
    page.wait_for_selector(".workspace-prefs",state="detached")
    route("projects")
    action("snap")
    page.locator('.ws-active .ws-versions summary').first.click()
    page.wait_for_selector('[data-do="restore:0:local"]')
    page.evaluate("WS.save('notes',{text:'after version'})")
    action("graph:0:local")
    if page.locator("dialog.ws-compare canvas").count():
        page.wait_for_selector("dialog.ws-compare canvas[data-drawn='2']")
    else:
        assert page.locator("dialog.ws-compare svg g").count()==2
    page.locator("dialog.ws-compare button").click()
    action("diff:0:local")
    assert "after version" in page.locator("[data-diff] pre").inner_text()
    assert page.evaluate("WS.pack().then(x=>x.history.length>0)")
    action("restore:0:local")
    page.wait_for_selector("[data-edit-name]")
    assert page.evaluate("WS.id==='local' && WS.list().length===1 && !WS.get('notes')")
    assert page.evaluate("WS.pack().then(x=>x.history.some(h=>h.recovery && h.obj.data.notes.text==='after version'))")
    print("restore OK")
    route("report")
    assert "Customer" in page.locator("#paperBody").inner_text()
    page.emulate_media(media="print")
    assert page.locator("#paperBody").is_visible()
    assert not errors, errors
    print("PASS: studio, projects, settings, report")
    browser.close()
