"""RC smoke matrix. Set NKDB_BROWSERS=chrome,msedge,firefox,webkit to run all sequentially."""
import os
from playwright.sync_api import sync_playwright

ROUTES = {"home": "body", "er": "#erCanvas", "translater": "#trSrc",
          "noer": "#noerCanvas", "ra": "#raCanvas", "report": "#cover", "projects": "#sort"}
SURFACES = {"light": "#f7f8fa", "dark": "#16171e", "contrast": "#fff", "darkContrast": "#000"}


def exercise(browser, lang):
    ctx = browser.new_context(service_workers="block", viewport={"width": 1366, "height": 850})
    try:
        page = ctx.new_page()
        page.set_default_timeout(12000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.add_init_script(f"localStorage.setItem('designerdb:v1:lang','{lang}')")
        page.goto(os.environ["TEST_URL"])
        page.wait_for_function("!!window.WS")
        for route, selector in ROUTES.items():
            if route != "home":
                page.evaluate("r=>location.hash='#/tools/'+r", route)
            page.wait_for_function("r=>document.body.dataset.route===r", arg=route)
            page.locator(selector).first.wait_for(state="visible")
            assert page.evaluate("document.documentElement.lang.split('-')[0]") == lang
            for mode, color in SURFACES.items():
                page.evaluate("""mode=>{
                  WS.set('prefs',{dark:mode.startsWith('dark'),contrast:mode.toLowerCase().includes('contrast')})
                  WS.prefs()
                }""", mode)
                page.wait_for_function("""c=>getComputedStyle(document.documentElement)
                    .getPropertyValue('--surface').trim()===c""", arg=color)
            assert not errors, (lang, route, errors)
        page.locator("[data-hdr-settings]").first.evaluate("button=>button.click()")
        panel = page.locator(".workspace-prefs")
        panel.wait_for(state="visible")
        panel.locator("input").first.wait_for(state="attached")
        assert {"en": "High contrast", "it": "Contrasto alto", "zh": "高对比度"}[lang] in panel.text_content()
        page.keyboard.press("Escape")
        panel.wait_for(state="hidden")
        assert not errors, (lang, errors)
    finally:
        ctx.close()


with sync_playwright() as pw:
    for name in os.getenv("NKDB_BROWSERS", "chrome").split(","):
        browser = (pw.chromium.launch(channel=name) if name in ("chrome", "msedge")
                   else getattr(pw, name).launch())
        try:
            for language in ("en", "it", "zh"):
                exercise(browser, language)
                print("PASS", name, language, "7 routes, settings, 4 themes", flush=True)
        finally:
            browser.close()
