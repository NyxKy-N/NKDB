"""Check lazy canvas dependencies and DOM retention in Chrome."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(os.environ["TEST_URL"])
    page.wait_for_selector(".ah-word")
    assert page.evaluate("!window.nkMap && !window.boardTools")
    page.evaluate("location.hash='#/tools/translater'")
    page.wait_for_function("!!DDB.tools.translater && !!DDB.tools.er")
    page.evaluate("location.hash='#/tools/er'")
    add = page.locator('[data-act="add-entity"]').first
    add.click()
    add.click()
    page.evaluate("window.original=document.querySelector('#erNodes [data-node]')")
    add.click()
    assert page.evaluate("original.isConnected && document.querySelectorAll('#erNodes [data-node]').length===3")
    page.locator('[data-tab="checks"]').click()
    page.wait_for_selector('#erTabChecks .insp')
    assert not errors, errors
    print("PASS lazy home, translatER to ER, stable nodes, deferred check panel")
    browser.close()
