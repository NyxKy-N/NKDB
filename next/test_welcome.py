"""Exercise the actual landing shell with fresh isolated browser storage."""
from playwright.sync_api import sync_playwright
import os
base=os.environ.get('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    for w,lang in [(1440,'en'),(390,'zh'),(768,'it')]:
        p=browser.new_page(viewport=dict(width=w,height=810),service_workers="block",
                           reduced_motion="reduce" if lang=='it' else 'no-preference')
        errors=[]
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.set_default_timeout(9000)
        p.add_init_script(f"""localStorage.setItem('designerdb:v1:lang','{lang}')""")
        p.goto(base,wait_until='domcontentloaded')
        d=p.locator('#nk-welcome')
        d.wait_for()
        assert d.get_attribute('lang')==lang,d.inner_text()[:100]
        version=p.evaluate('DEEPDB_VERSION')
        assert version in d.locator('article > small').inner_text() and '3.x →' not in d.inner_text()
        assert d.locator('#nk-heading').inner_text()=={'zh':'欢迎使用 NKDB','en':'Welcome to NKDB','it':'Benvenuto in NKDB'}[lang]
        assert d.locator('details').count()==4 and d.locator('li').count()==4
        assert d.locator('details[open]').count()==1
        assert d.evaluate('d=>d.scrollWidth<=d.clientWidth+1 && d.getBoundingClientRect().bottom<=innerHeight')
        d.locator('footer button').first.click()
        assert d.locator('details[open]').count()==4
        d.locator('select').select_option('zh')
        assert all(text in d.inner_text() for text in ['迁移','导出备份','当前设备','检查','报告'])
        assert d.locator('details[open]').count()==4
        assert d.locator('article').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        if lang=='en':
            p.keyboard.press('Escape')
        else:
            d.locator('footer button').last.click()
        d.wait_for(state='detached')
        p.reload(wait_until='domcontentloaded')
        p.wait_for_timeout(1750)
        assert not d.count() and not p.locator('#nk-intro').is_visible()
        p.goto(base+'#/changelog/4.0.0')
        entry=p.locator('details[data-version="4.0.0"]')
        entry.wait_for()
        assert 'Tauri' in entry.inner_text()
        assert not errors,errors
        print('PASS',w,lang,'first visit, language, dismissal, reload, history')
        p.close()
    browser.close()
