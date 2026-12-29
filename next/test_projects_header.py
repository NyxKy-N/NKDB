"""Projects owns its navigation. No inherited editor bar or phantom vertical gap."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

base = os.environ.get('TEST_URL', 'http://localhost:4174/').rstrip('/') + '/'
out = os.getenv('NKDB_EVIDENCE')
with sync_playwright() as pw:
    for name in os.getenv('BROWSERS', 'chrome,firefox,webkit').split(','):
        browser = pw.chromium.launch(channel='chrome') if name=='chrome' else getattr(pw,name).launch()
        page = browser.new_page(service_workers='block', reduced_motion='reduce')
        page.set_default_timeout(9000)
        page.add_init_script("localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('nkdb:welcome:4','seen')")
        errors=[]
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(base+'#/tools/projects')
        menu=page.locator('.nk-project-menu summary')
        panel=page.locator('.nk-project-options')
        for w,h,lang in [(1366,800,'zh'),(375,812,'it'),(844,390,'en'),(320,568,'zh'),(1024,768,'en')]:
            page.set_viewport_size(dict(width=w,height=h))
            menu.wait_for()
            page.wait_for_selector('[data-save-slot] #nk-save')
            assert not page.locator('.app-header').is_visible()
            rect=page.locator('.ws-shell').bounding_box()
            assert rect['y']==0 and abs(rect['height']-h)<=1,(name,w,rect)
            menu.click()
            panel.locator('[data-set-lang="'+lang+'"]').click()
            page.wait_for_selector('.nk-project-menu [data-set-lang="'+lang+'"][aria-pressed=true]',state='attached')
            panel.wait_for(state='hidden')
            if out and name=='chrome' and w in (1366,375):
                page.screenshot(path=Path(out)/f'projects-{w}.png')
            menu.press('Enter')
            panel.wait_for()
            box=panel.bounding_box()
            assert box['x']>=0 and box['x']+box['width']<=w+1 and box['y']+box['height']<=h+1,(name,w,box)
            if out and name=='chrome' and w in (1366,375):
                page.screenshot(path=Path(out)/f'menu-{w}.png')
            menu.press('Escape')
            panel.wait_for(state='hidden')
            menu.click()
            page.locator('.ws-shell h1').click()
            panel.wait_for(state='hidden')
            print(name,w,lang,'OK',flush=True)
        menu.click()
        panel.locator('[data-project-settings]').click()
        page.locator('.workspace-prefs').wait_for()
        page.keyboard.press('Escape')
        page.locator('.workspace-prefs').wait_for(state='hidden')
        page.locator('.ws-shell aside a[href="#/tools/er"]').click()
        page.wait_for_selector('#erCanvas')
        page.wait_for_selector('.app-header #nk-save')
        page.locator('.nk-navigation summary').click()
        page.locator('.nk-fly a[href="#/tools/projects"]').click()
        page.locator('.nk-export summary').click()
        # Exercise the browser download path without an OS save dialog.
        page.evaluate("delete window.showSaveFilePicker")
        with page.expect_download() as download:
            page.locator('.nk-export-options [data-do=export]').click()
        assert download.value.failure() is None
        assert download.value.suggested_filename.endswith('.nkdb')
        assert download.value.path().stat().st_size>0
        page.locator('.nk-export-options').wait_for(state='hidden')
        menu.click()
        panel.locator('a[href="#/changelog"]').click()
        page.wait_for_selector('.release-page')
        page.go_back()
        menu.click()
        panel.locator('a[href="#/"]').click()
        page.frame_locator('#nk-landing').locator('#intro.active').wait_for()
        assert not errors,errors
        print(name,'passed',flush=True)
        browser.close()
