"""Cold settings and a failed dependency must not leave the router unusable."""
import os
from playwright.sync_api import sync_playwright

base = os.environ["TEST_URL"]
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    for start in ("#/classic", "#/about"):
        page = browser.new_page(service_workers="block")
        page.set_default_timeout(12000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(base+start)
        if start=="#/classic":
            page.frame_locator('#nk-landing').locator('#intro.active').wait_for()
            page.locator('#nk-welcome footer button:last-child').click()
            page.frame_locator('#nk-landing').locator('footer [href$="#/tools/settings"]').evaluate("a=>a.click()")
        else:
            page.locator("[data-hdr-settings]").first.evaluate("b=>b.click()")
        page.locator(".workspace-prefs [data-pref=contrast]").wait_for(state="attached")
        page.keyboard.press("Escape")
        page.locator(".workspace-prefs").wait_for(state="hidden")
        page.evaluate("location.hash='#/tools/projects'")
        page.locator("#sort").wait_for()
        assert not errors, errors
        page.close()
    page = browser.new_page(service_workers="block")
    page.set_default_timeout(12000)
    requests=[]
    page.on("request", lambda r: requests.append(r.url.split("?")[0].split("/")[-1]))
    page.route("**/next.js*",lambda route:route.abort(),times=1)
    page.goto(base+"#/tools/projects")
    page.wait_for_selector(".err-note")
    assert "studio.js" not in requests
    page.locator("#view button").first.click()
    page.locator("#sort").wait_for()
    assert requests.count("next.js")==2 and requests.count("studio.js")==1
    browser.close()
    print("PASS cold settings from home and About, dependent script retry")
