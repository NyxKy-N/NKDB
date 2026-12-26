import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    p=browser.new_page(service_workers='block',viewport={'width':1440,'height':900})
    p.set_default_timeout(6000)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','en')")
    p.goto(os.environ['TEST_URL']+'#/tools/noer')
    p.wait_for_function('()=>!!window.DDB?.setSqlUnlocked')
    p.evaluate('DDB.setSqlUnlocked(true)')
    def open_editor(mode):
        p.locator('.dd-file-sum').first.click()
        p.locator('[data-act=paradigm][data-mode="'+mode+'"]').click()
        p.locator('[data-paradigm] form').wait_for()
    for mode in ['KV','Wide-column','Graph']:
        open_editor(mode)
        name='Example'+mode.replace('-','')
        host=p.locator('[data-paradigm]')
        host.get_by_label('Name',exact=True).fill(name)
        if mode=='Graph':
            host.get_by_text('+ Edge',exact=True).click()
            assert 'edge1' in host.locator('pre').inner_text()
        host.get_by_text('Save model',exact=True).click()
        host.wait_for(state='hidden')
        open_editor(mode)
        host.get_by_label('Model',exact=True).select_option(label=name)
        assert name in host.locator('pre').inner_text()
        p.keyboard.press('Escape')
        host.wait_for(state='hidden')
        print('PASS',mode)
    assert not errors,errors
    browser.close()
