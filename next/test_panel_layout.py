"""Desktop pane resize, keyboard focus, independent editors, compact isolation."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    page=browser.new_page(viewport={'width':1440,'height':920},service_workers='block',reduced_motion='reduce')
    page.set_default_timeout(6000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    def visit(tool):
        page.goto(os.environ['TEST_URL']+'#/tools/'+tool)
        page.wait_for_selector('body[data-route='+tool+'] .divider-left')
    def width(side):
        return round(page.locator('.tool-'+side).bounding_box()['width'])
    def wait_width(side,n):
        page.wait_for_function('''([s,n])=>Math.abs(document.querySelector('.tool-'+s).getBoundingClientRect().width-n)<2''',arg=[side,n])
    visit('er')
    for side,move in [('left',36),('right',-36)]:
        divider=page.locator('.divider-'+side)
        before=width(side)
        assert divider.get_attribute('aria-label')
        rect=divider.bounding_box()
        x,y=rect['x']+5,rect['y']+100
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x+move,y,steps=6)
        page.mouse.up()
        wait_width(side,before+36)
        divider.dblclick()
        wait_width(side,before)
        divider.press('ArrowRight' if side=='left' else 'ArrowLeft')
        wait_width(side,before+8)
    page.locator('.st-right').click()
    page.wait_for_selector('.rb-collapsed')
    page.set_viewport_size({'width':390,'height':844})
    page.wait_for_selector('.lb-collapsed')
    page.locator('.st-right').click()
    page.wait_for_selector('.tool-body:not(.rb-collapsed)')
    page.set_viewport_size({'width':1440,'height':920})
    page.wait_for_selector('.tool-body.rb-collapsed:not(.lb-collapsed)')
    visit('noer')
    wait_width('left',224)
    page.locator('.divider-left').press('Shift+ArrowRight')
    wait_width('left',256)
    visit('ra')
    wait_width('left',224)
    visit('translater')
    src=page.locator('.tr-src').first
    initial=src.bounding_box()['width']
    page.locator('.divider-left').press('ArrowRight')
    page.wait_for_function("n=>document.querySelector('.tr-src').getBoundingClientRect().width>n+6",arg=initial)
    visit('er')
    page.reload()
    page.wait_for_selector('.rb-collapsed')
    wait_width('left',232)
    page.locator('.st-right').click()
    wait_width('right',364)
    for lang,label in [('it','Larghezza dettagli'),('zh','详情栏宽度'),('en','Details width')]:
        page.evaluate("lang=>DDB_I18N.setLang(lang)",lang)
        page.wait_for_function("text=>document.querySelector('.divider-right')?.getAttribute('aria-label')===text",arg=label)
    assert not errors,errors
    browser.close()
    print('PASS two-sided drag, reset, keyboard, per-editor layout, mobile isolation and reload')
