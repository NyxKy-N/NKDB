"""Panel toggle hit areas, keyboard state, swap orientation and drawer clearance."""
import os
from playwright.sync_api import sync_playwright


def verify(page, side, expanded):
    toggle = page.locator('.st-'+side)
    assert toggle.get_attribute('aria-expanded') == str(expanded).lower()
    assert toggle.evaluate("""btn => {
        const panel = document.getElementById(btn.getAttribute('aria-controls'))
        const r = btn.getBoundingClientRect(), box = panel.getBoundingClientRect()
        const min = innerWidth <= 1024 ? 44 : 36
        const hits = document.elementFromPoint(r.x+r.width/2, r.y+r.height/2)
        return btn.contains(hits) && r.width >= min && r.height >= min &&
            panel.inert === (btn.getAttribute('aria-expanded')==='false') &&
            (panel.inert || box.bottom <= r.top || box.right <= r.left ||
             box.left >= r.right || box.top >= r.bottom)
    }"""), (side, expanded, page.viewport_size)


with sync_playwright() as pw:
    for engine in ('chromium','firefox','webkit'):
        browser = getattr(pw,engine).launch(**({'channel':'chrome'} if engine=='chromium' else {}))
        p = browser.new_page(viewport={'width':1440,'height':900},
                             service_workers='block',reduced_motion='reduce')
        errors=[]
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.set_default_timeout(7000)
        p.goto(os.environ['TEST_URL']+'#/tools/er')
        p.wait_for_selector('.st-right')
        p.evaluate("nkMotion.configure({mode:'off',speed:1,disabled:[]})")
        for side in ('left','right'):
            verify(p,side,True)
            btn=p.locator('.st-'+side)
            btn.press('Enter')
            verify(p,side,False)
            btn.press('Space')
            verify(p,side,True)
        p.locator('.nk-layout-open').click()
        p.locator('[data-dock=swap]').click()
        assert p.locator('.st-left').bounding_box()['x'] > p.locator('.st-right').bounding_box()['x']
        assert p.locator('.st-left .side-glyph').evaluate("e=>getComputedStyle(e).transform.startsWith('matrix(-1')")
        for width in (1024,768,641,375):
            p.set_viewport_size({'width':width,'height':840})
            p.wait_for_selector('.lb-collapsed.rb-collapsed',state='attached')
            for side in ('left','right'):
                verify(p,side,False)
                btn=p.locator('.st-'+side)
                btn.click()
                p.wait_for_function("s=>getComputedStyle(document.querySelector('.tool-'+s)).visibility==='visible'",arg=side)
                verify(p,side,True)
                btn.click()
        p.goto(os.environ['TEST_URL']+'#/tools/ra')
        p.wait_for_selector('body[data-route=ra] .m-quick')
        for lang in ('it','en','zh'):
            p.evaluate('lang=>DDB_I18N.setLang(lang)',lang)
            for width in (320,375,640):
                p.set_viewport_size({'width':width,'height':820})
                q=p.locator('.m-quick').bounding_box()
                a=p.locator('.st-left').bounding_box()
                b=p.locator('.st-right').bounding_box()
                assert a['x']+a['width'] < q['x'] and q['x']+q['width'] < b['x'], (width,a,q,b)
        assert not errors,errors
        browser.close()
        print('PASS',engine,'keyboard, swap, panel clearance and three-language operator dock')
