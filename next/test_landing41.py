"""Production integration. No separate storage owner, no navigation on hover."""
import os
from playwright.sync_api import sync_playwright
base=os.environ.get('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    for w,h in [(527,1224),(1440,900)]:
        page=browser.new_page(viewport=dict(width=w,height=h),service_workers='block')
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.on('response',lambda r: errors.append((r.status,r.url)) if r.status>=400 else None)
        page.set_default_timeout(7000)
        page.goto(base)
        landing=page.frame_locator('#nk-landing')
        landing.locator('#intro.active').wait_for()
        page.locator('#nk-welcome footer button:last-child').click()
        assert len(page.frames)==2
        landing.locator('select').select_option(index=2)
        assert page.evaluate('DDB_I18N.lang')=='it'
        f=page.frames[1]
        f.evaluate('go("#get",true)')
        f.evaluate('lenis.scrollTo(portal,{immediate:true,offset:-innerHeight*.8})')
        page.locator('#sort').wait_for()
        assert not page.locator('#nk-welcome').count()
        assert len(page.frames)==2
        f.wait_for_function('loaded')
        brand=landing.locator('.end')
        before=brand.evaluate('el=>getComputedStyle(el).color')
        brand.hover()
        assert before==brand.evaluate('el=>getComputedStyle(el).color')
        assert brand.locator('em').evaluate('el=>getComputedStyle(el).color')!=before
        page.evaluate('window.projectsRef=document.querySelector(".ws-shell")')
        for d in [0,.45,.2,.9]:
            f.evaluate("d=>lenis.scrollTo(dock.offsetTop+d*(dock.offsetHeight-innerHeight),{immediate:true})",d)
            assert page.evaluate("document.querySelector('#view').inert")
        landing.locator('#portal').evaluate('a=>a.click()')
        page.wait_for_url('**/#/tools/projects')
        assert page.evaluate("window.projectsRef===document.querySelector('.ws-shell') && !document.querySelector('#view').inert")
        assert len(page.frames)==1
        page.go_back()
        landing.locator('#intro.active').wait_for()
        assert landing.locator('select').input_value()=='IT'
        assert landing.locator('header .pill').get_attribute('target')=='_top'
        landing.locator('header .pill').click()
        page.locator('#sort').wait_for()
        page.goto(base+'#/classic')
        page.locator('.ah-word').wait_for()
        assert not errors,errors
        print('PASS',w,'language, footer, reversal, stable project identity, back, links and classic')
        page.close()
    browser.close()
