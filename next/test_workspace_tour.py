"""First-use, replay, keyboard, small screens and installation isolation."""
import os
from playwright.sync_api import sync_playwright

base=os.environ.get('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    for lang,width,label in [('zh',1440,'创建第一个项目'),('it',375,'Il tuo primo progetto'),('en',768,'Your first project')]:
        page=browser.new_page(viewport=dict(width=width,height=820),service_workers='block',reduced_motion='reduce')
        page.set_default_timeout(10000)
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.add_init_script(f"localStorage.setItem('designerdb:v1:lang','{lang}')")
        page.goto(base+'#/tools/projects')
        tour=page.locator('.nk-workspace-tour')
        tour.wait_for()
        assert tour.locator('h2').inner_text()==label
        for index,group in enumerate([1,1,1,2,2,3,3,3,4,4,5,5,6,6,6]):
            page.locator(f'.nk-workspace-tour[data-step="{index+1}"]').wait_for()
            assert tour.locator('small').inner_text().endswith(f'{group} / 6')
            assert tour.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
            box=tour.bounding_box()
            assert 0<=box['x'] and box['x']+box['width']<=width and 0<=box['y'] and box['y']+box['height']<=820
            assert page.locator('.nk-workspace-tour-target').count()==1
            if index==1:
                page.keyboard.press('ArrowLeft')
                assert tour.locator('h2').inner_text()==label
                tour.locator('footer button:last-child').click()
            tour.locator('footer button:last-child').click()
        tour.wait_for(state='detached')
        assert page.evaluate("localStorage.getItem('nkdb:workspace-tour:1')==='done'")
        page.goto(base+'#/tools/projects')
        page.reload()
        page.locator('#sort').wait_for()
        page.wait_for_timeout(800)
        assert not tour.count()
        # A previous completion must not suppress an explicit cross-page replay.
        page.locator('.nk-project-menu summary').click()
        assert not page.locator('.nk-project-menu a[href="#/tools/tour"]').count()
        page.keyboard.press('Escape')
        page.goto(base+'#/tools/tour')
        tour.locator('small').filter(has_text='1 / 6').wait_for()
        page.keyboard.press('Escape')
        tour.wait_for(state='detached')
        page.goto(base+'#/tools/settings')
        page.locator('details:has(.ws-guide)>summary').click()
        page.locator('[data-workspace-tour]').click()
        tour.wait_for()
        page.keyboard.press('Escape')
        tour.wait_for(state='detached')
        assert not page.locator('.nk-workspace-tour-target').count()
        assert not errors,errors
        print('PASS workspace tour',lang,width)
        page.close()
    browser.close()
