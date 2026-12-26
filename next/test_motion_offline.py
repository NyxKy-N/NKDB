"""Cold tool navigation after the homepage installs the offline app shell."""
import os
from playwright.sync_api import sync_playwright

base = os.environ['TEST_URL']
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    context = browser.new_context(service_workers='allow')
    p = context.new_page()
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.set_default_timeout(12000)
    p.goto(base)
    p.frame_locator('#nk-landing').locator('#intro.active').wait_for()
    assert not p.evaluate('!!window.nkMotion')
    p.wait_for_function('!!navigator.serviceWorker.controller')
    assert p.evaluate("async()=>!!await caches.match(new URL('assets/js/motion.js',location.href))")
    context.set_offline(True)
    for route, selector in [
        ('tools/projects','#sort'), ('tools/er','#erCanvas'), ('tools/translater','#trSrc'),
        ('tools/noer','#noerCanvas'), ('tools/ra','#raCanvas'), ('tools/report','#cover'),
        ('tools/settings','.nk-motion-options'), ('about','.release-list summary'),
        ('changelog','.release-list'), ('','#nk-landing')
    ]:
        p.goto(base+'#/'+route)
        if route=='tools/projects':
            p.reload()
        p.locator(selector).first.wait_for()
        if route:
            assert p.evaluate('!!window.nkMotion'),route
        print('PASS offline',route or 'home')
    p.frame_locator('#nk-landing').locator('#intro.active').wait_for()
    assert not p.evaluate("document.documentElement.hasAttribute('data-nk-motion')")
    assert not errors,errors
    browser.close()
