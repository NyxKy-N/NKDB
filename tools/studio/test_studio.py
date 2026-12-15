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
    print("canvas OK")
    page.evaluate("DDB.setSqlUnlocked(true)")
    route("bridge")
    assert "CREATE TABLE" in page.locator("#conversion").inner_text()
    route("sql")
    assert page.locator("#code").evaluate("el=>getComputedStyle(el).backdropFilter==='none'")
    page.locator("#code").fill(
        "CREATE TABLE Team(id INTEGER PRIMARY KEY); CREATE TABLE Member(id INTEGER PRIMARY KEY,name TEXT,team INTEGER NOT NULL REFERENCES Team(id)); INSERT INTO Team VALUES(1); INSERT INTO Member VALUES(1,'Lara',1); SELECT name FROM Member;"
    )
    action("run")
    page.get_by_text("Lara", exact=True).wait_for()
    page.locator("#code").fill("SELECT name FROM Member WHERE id=1")
    action("tree")
    page.wait_for_selector("[data-act=add-op]")
    route("sql")
    action("steps")
    page.get_by_text("Lara", exact=True).last.wait_for()
    action("ra")
    assert "SELECT DISTINCT" in page.locator("#code").input_value()
    print("SQL and RA OK")
    route("normalize")
    assert page.evaluate("WS.normal('ABC','A -> B').keys[0]") == "AC"
    assert page.evaluate("WS.normal('ABC','A -> B').lossless(['AB','AC'])")
    assert not page.evaluate("WS.normal('ABC','A -> B').lossless(['AB','BC'])")
    route("documents")
    action("compareDesign")
    assert "Embed" in page.locator("#result").inner_text()
    action("run")
    page.wait_for_function(
        "()=>document.querySelector('#result').textContent.includes('Ada')"
    )
    route("projects")
    action("snap")
    page.wait_for_selector('[data-do="restore:0"]')
    assert page.evaluate("WS.pack().then(x=>x.database.length>0&&x.history.length>0)")
    action("restore:0")
    page.wait_for_selector("[data-edit-name]")
    assert page.evaluate("WS.id!=='local'")
    print("restore OK")
    route("sql")
    page.locator("#code").fill("SELECT name FROM Member")
    action("run")
    page.get_by_text("Lara", exact=True).wait_for()
    action("reverse")
    page.wait_for_function(
        "()=>document.querySelectorAll('[data-edit-name]').length===3"
    )
    assert page.evaluate("WS.get('er').model.relationships.length") == 1
    route("report")
    assert "Member" in page.locator("#paperBody").inner_text()
    page.emulate_media(media="print")
    assert page.locator("#paperBody").is_visible()
    assert not errors, errors
    print("PASS: studio, projects, SQL reverse, report")
    browser.close()
