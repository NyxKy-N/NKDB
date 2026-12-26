"""Exercise the staged login entry, endpoint feedback and scrolling hints."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import os

base=os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
dist=Path(__file__).resolve().parents[1]/'next/dist'
assert not (dist.parent/'dist-exam/assets/js/device-account.js').exists()
assert 'device-account.js' in (dist/'sw.js').read_text(encoding='utf8')
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    for lang,width,required in [('zh',390,'请输入'),('it',320,'Inserisci'),('en',1440,'Enter')]:
        ctx=browser.new_context(service_workers='block',locale=lang,viewport=dict(width=width,height=850),reduced_motion='reduce')
        p=ctx.new_page()
        p.set_default_timeout(10000)
        loads=[]
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.on('request',lambda r:loads.append(r.url) if 'device-account.js' in r.url else None)
        p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','"+lang+"');window.open=()=>{}")
        p.goto(base+'#/tools/projects')
        rail=p.locator('.ws-shell>aside')
        rail.wait_for()
        assert not loads
        if width<500:
            p.wait_for_selector('aside[data-more-right]')
            rail.evaluate("a=>a.scrollTo({left:a.scrollWidth,behavior:'instant'})")
            p.wait_for_selector('aside[data-more-left]:not([data-more-right])')
            assert rail.evaluate("a=>getComputedStyle(a).maskImage!=='none'")
        else:
            assert not rail.evaluate("a=>a.hasAttribute('data-more-right')")
        p.locator('.nk-project-menu summary').click()
        p.locator('.nk-project-menu [data-device-account]').click()
        for companion in [False,True]:
            if companion:
                p.evaluate("localStorage.removeItem('nkdb:account-origin:1')")
                p.goto(base+'companion/')
            field=p.locator('.nk-account input[type=url]')
            p.locator('.nk-providers').wait_for()
            if not p.locator('.nk-advanced').evaluate('e=>e.open'):
                assert not p.locator('.nk-account input[type=url]').is_visible()
                p.locator('.nk-advanced summary').click()
            p.locator('.nk-advanced input[type=checkbox]').check()
            field.wait_for()
            warning=p.locator('#nk-service-error')
            submit=p.locator('.nk-account button.btn--primary')
            submit.click()
            assert required in warning.inner_text() and field.evaluate('e=>document.activeElement===e'),(lang,companion,warning.inner_text())
            for invalid in ['abc','http://example.org','https://example.org/extra','https://name@example.org']:
                field.fill(invalid)
                submit.click()
                assert field.get_attribute('aria-invalid')=='true' and field.input_value()==invalid
                assert 'HTTPS' in warning.inner_text()
            field.fill('https://unavailable.invalid')
            assert warning.inner_text()==''
            p.route('https://unavailable.invalid/device',lambda r:r.abort())
            submit.click()
            warning.wait_for()
            assert field.input_value()=='https://unavailable.invalid' and 'HTTPS' not in warning.inner_text()
            field.fill('https://nkdb-fixture.invalid')
            p.route('https://nkdb-fixture.invalid/device',lambda r:r.fulfill(json={'url':'https://accounts.google.com/test'}))
            submit.click()
            p.locator('.nk-account input[type=password]').wait_for()
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert len(loads)==1 and not errors,(loads,errors)
        ctx.close()
        print('PASS',lang,width,'navigation, lazy load, validation, code form')
    browser.close()
