"""Settings links should use the existing dialog and return to Projects."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    page=browser.new_page(service_workers='block')
    page.set_default_timeout(12000)
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(os.environ["TEST_URL"]+'#/tools/settings')
    page.wait_for_selector('.workspace-prefs',state='attached')
    assert page.url.endswith('#/tools/projects')
    assert page.locator('.workspace-prefs').count()==1
    page.keyboard.press('Escape')
    page.wait_for_selector('.workspace-prefs',state='hidden')
    assert page.locator('#sort').is_visible()
    assert not errors,errors
    browser.close()
    print('PASS settings deep link and close')
