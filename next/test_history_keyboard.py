"""Real input, cross-tab preference propagation and undo after a blur."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    ctx=browser.new_context(service_workers="block")
    page=ctx.new_page()
    page.set_default_timeout(6000)
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(os.environ["TEST_URL"]+"#/tools/translater")
    page.locator('[data-tr="add-table"]').first.click()
    field=page.locator("[data-table-name]").last
    field.fill("RENAMED")
    page.wait_for_function("WS.get('translater')?.tables?.at(-1)?.name==='RENAMED'")
    field.blur()
    field.fill("")
    field.blur()
    page.wait_for_function("WS.get('translater')?.tables?.at(-1)?.name===''")
    page.keyboard.press("Control+z")
    page.wait_for_function("WS.get('translater')?.tables?.at(-1)?.name==='RENAMED'")
    page.keyboard.press("Control+Shift+z")
    page.wait_for_function("WS.get('translater')?.tables?.at(-1)?.name===''")
    other=ctx.new_page()
    other.goto(os.environ["TEST_URL"]+"#/about")
    other.evaluate("localStorage.setItem('nkdb.motion.v1',JSON.stringify({mode:'off'}))")
    page.wait_for_function("document.documentElement.dataset.motion==='off'")
    assert not errors,errors
    browser.close()
    print("PASS unblurred draft, blank name, undo and redo, preference sync")
