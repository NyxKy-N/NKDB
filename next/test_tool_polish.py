"""Desktop-only feedback, navigation cleanup, settings persistence and touch layouts."""
import os
from playwright.sync_api import sync_playwright

base = os.environ['TEST_URL']
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    faults = []
    for width in (1600, 390):
        page = browser.new_page(viewport={'width': width, 'height': 870}, has_touch=width < 400, service_workers='block')
        page.on('pageerror', lambda e: faults.append(str(e)))
        page.set_default_timeout(10000)
        page.add_init_script("""localStorage.setItem('nkdb.motion.v1', JSON.stringify({mode:'full'}))""")
        page.goto(base+'#/tools/projects')
        page.wait_for_selector('.nk-project-actions')
        for route,selector in [('projects','#sort'),('report','#cover'),('er','#erCanvas'),
                               ('noer','#noerCanvas'),('ra','#raCanvas'),('translater','#trTables')]:
            page.evaluate("r=>location.hash='#/tools/'+r", route)
            page.wait_for_selector(selector)
            page.wait_for_function("key=>document.body.dataset.route===key", arg=route)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), (route,width)
            assert page.evaluate("""()=>Array.from(document.querySelectorAll('.dd-nav-pill .ddq>i'))
                .every(i=>getComputedStyle(i).display==='none')""")
            if route=='er':
                button=page.locator('.tool-bar [data-act="add-entity"]').first
                if width>1000:
                    button.hover()
                    page.wait_for_selector('.nk-action-mark')
                    page.emulate_media(reduced_motion='reduce')
                    page.wait_for_selector('.nk-action-mark', state='hidden')
                    page.emulate_media(reduced_motion='no-preference')
                else:
                    assert not page.locator('.nk-action-mark').count()
            if route=='translater':
                assert page.locator('[data-tr=copy]').count()==1
                assert not page.locator('.room-switch').is_visible()
                if width>1000:
                    page.locator('.tr-exports summary').click()
                    assert page.locator('[data-tr=download-md]').is_visible()
        page.goto(base+'#/tools/settings')
        page.wait_for_selector('.workspace-prefs #nickname')
        page.locator('.workspace-prefs #nickname').fill('Test name')
        # Force a delayed visual transition. A user can close the tab during it.
        assert page.evaluate("""() => {
          document.startViewTransition=()=>({ready:new Promise(()=>{}),finished:new Promise(()=>{}),skipTransition(){}})
          const input=document.querySelector('[data-pref=contrast]')
          input.click()
          return WS.json('prefs',{}).contrast===input.checked && WS.json('nickname')==='Test name'
        }""")
        page.keyboard.press('Escape')
        page.goto(base+'#/')
        page.frame_locator('#nk-landing').locator('#intro.active').wait_for()
        assert page.locator('.nk-action-mark,html[data-nk-motion]').count()==0
        page.close()
    assert not faults, faults
    browser.close()
    print('PASS desktop toolbar, touch routes, settings saved before transition and home teardown')
