"""Regression checks for the public history and About. TEST_URL must point to a test server."""

import os
from pathlib import Path

from playwright.sync_api import sync_playwright

base = os.environ["TEST_URL"]
output = Path(os.getenv("QA_OUTPUT", "desktop/dist"))


def check(b, name):
    errors = []
    p = b.new_page(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(10000)
    p.goto(base + "#/about")
    p.wait_for_selector(".info-page")
    p.wait_for_function(
        "document.querySelectorAll('.helper-list img').length===3 && [...document.querySelectorAll('.helper-list img')].every(i=>i.naturalWidth)"
    )
    assert not p.evaluate(
        "performance.getEntriesByType('resource').some(r=>r.name.endsWith('data/changelog.json'))"
    )
    assert p.locator(".info-page a[target=_blank]:not([rel~=noopener])").count() == 0
    p.locator('a[href="#/changelog"]').first.click()
    p.wait_for_selector(".release-list summary")
    assert p.locator(".release-list details[open]").count() == 1
    assert p.locator("details[open] [datetime]").first.is_visible()
    p.locator(".release-filters input").fill("1.5.13")
    assert p.locator(".release-list details").count() == 1
    p.locator(".release-list summary").click()
    p.locator(".release-list footer a").first.click()
    p.wait_for_url("**/#/changelog/1.5.13")
    p.wait_for_selector('[data-version="1.5.13"][open]')
    for _ in range(3):
        p.reload()
        p.wait_for_selector('[data-version="1.5.13"][open]')
        assert p.locator(".release-list details").count() == 1
    p.wait_for_function(
        "document.querySelector('.release-list details[open]').getBoundingClientRect().top < innerHeight"
    )
    p.locator(".to-latest").click()
    p.locator(".release-filters input").fill("2026")
    p.locator(".release-filters select").select_option("collaboration")
    assert p.locator(".release-list details").count() >= 4
    p.evaluate("DDB_I18N.setLang('it')")
    assert p.locator(".release-filters select").input_value() == "collaboration"
    p.locator(".to-latest").click()
    while p.locator(".more-releases").is_visible():
        p.locator(".more-releases").click()
    assert p.locator(".release-list details").count() == p.evaluate(
        "fetch('assets/data/changelog.json').then(r=>r.json()).then(d=>d.releases.length)"
    )
    p.locator(".release-filters input").fill("does-not-exist")
    assert not p.locator(".release-list details").count()
    p.locator(".to-latest").click()
    for w, h in [
        (360, 800),
        (390, 844),
        (768, 1024),
        (1024, 768),
        (1366, 768),
        (1440, 900),
        (1920, 1080),
        (2560, 1440),
        (3840, 2160),
    ]:
        p.set_viewport_size({"width": w, "height": h})
        for route, selector in [
            ("about", ".info-page"),
            ("changelog", ".release-page"),
        ]:
            p.evaluate("r=>location.hash='#/'+r", route)
            p.wait_for_selector(selector)
            for lang in ["zh", "it", "en"]:
                p.evaluate("l=>DDB_I18N.setLang(l)", lang)
                for theme in ["light", "dark", "contrast", "auto"]:
                    p.evaluate(
                        """m=>{WS.set('prefs',{auto:m==='auto',dark:m==='dark',contrast:m==='contrast'});WS.prefs()}""",
                        theme,
                    )
                    assert p.evaluate(
                        "document.documentElement.scrollWidth<=innerWidth+1"
                    ), (route, w, lang, theme)
                    if name == "chrome" and (w, lang, theme) in [
                        (1366, "zh", "light"),
                        (390, "it", "dark"),
                        (768, "en", "contrast"),
                    ]:
                        p.wait_for_timeout(280)
                        p.screenshot(
                            path=str(output / f"{route}-{w}-{lang}.png"),
                            full_page=route == "about",
                        )
        print(name, w, "OK")
    p.emulate_media(color_scheme="dark")
    p.wait_for_function("document.documentElement.dataset.theme==='dark'")
    if name == "chrome" and base.startswith("http://127.0.0.1"):
        p.evaluate("navigator.serviceWorker.ready.then(()=>true)")
        p.wait_for_function("!!navigator.serviceWorker.controller")
        p.context.set_offline(True)
        p.reload()
        p.wait_for_selector(".release-list")
        p.evaluate("location.hash='#/about'")
        p.wait_for_function(
            "[...document.querySelectorAll('.helper-list img')].length===3 && [...document.querySelectorAll('.helper-list img')].every(i=>i.naturalWidth)"
        )
        p.context.set_offline(False)
        print("offline OK")
    assert not errors, errors[:4]
    print("PASS", name)
    p.close()


with sync_playwright() as pw:
    for name in os.getenv("QA_BROWSERS", "chrome").split(","):
        b = (
            pw.chromium.launch(channel="chrome")
            if name == "chrome"
            else getattr(pw, name).launch()
        )
        check(b, name)
        b.close()
