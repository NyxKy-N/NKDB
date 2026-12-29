"""Check the rendered glass layers in Chrome, including the layout picker and opaque fallbacks."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

base = os.getenv('TEST_URL', 'http://localhost:4174/').rstrip('/') + '/'
out = Path(os.getenv('NKDB_EVIDENCE', 'test-results/glass-layout'))
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    p = browser.new_page(viewport=dict(width=1440, height=900), service_workers='block')
    p.set_default_timeout(6000)
    p.add_init_script("""localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
        localStorage.setItem('designerdb:v1:lang','en')""")
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)

    def verify(selector, opaque=False):
        el = p.locator(selector).first
        el.wait_for()
        p.wait_for_timeout(410)
        alpha, blur = el.evaluate("""e=>{
            const s=getComputedStyle(e), c=document.createElement('canvas').getContext('2d')
            c.fillStyle=s.backgroundColor
            c.fillRect(0,0,1,1)
            return [c.getImageData(0,0,1,1).data[3],s.backdropFilter]
        }""")
        print(selector, alpha, blur, flush=True)
        if opaque:
            assert alpha == 255 and blur == 'none'
        else:
            assert 180 <= alpha <= 230 and 'blur(' in blur

    def layout(name):
        p.locator('.nk-layout-open').click()
        p.mouse.move(20, 600)
        verify('.nk-layout-menu')
        assert p.locator('.nk-layout-open').get_attribute('aria-expanded') == 'true'
        assert p.locator('.nk-layout-menu [data-dock]').evaluate_all("""rows=>rows.length>=5 &&
            rows.every(row=>row.querySelector('svg[aria-hidden=true]') &&
                getComputedStyle(row).backdropFilter==='none' && row.scrollWidth<=row.clientWidth+1)""")
        p.screenshot(path=out/(name+'.png'), clip=dict(x=500, y=230, width=440, height=440))

    def esc():
        p.keyboard.press('Escape')
        p.wait_for_timeout(420)

    p.goto(base+'#/tools/er')
    verify('.app-header')
    layout('layout')
    p.locator('[data-dock=swap]').click()
    p.wait_for_selector('.nk-dock.nk-swapped')
    p.wait_for_selector('.nk-layout-menu', state='hidden')
    p.evaluate('DDB_BOOT.theme({dark:true,contrast:false})')
    layout('layout-dark')
    assert p.locator('[data-dock=swap]').get_attribute('aria-pressed') == 'true'
    p.locator('[data-dock=reset]').click()
    p.wait_for_selector('.nk-layout-menu', state='hidden')
    assert not p.locator('.nk-swapped').count()
    p.evaluate('DDB_BOOT.theme({dark:false,contrast:true})')
    p.locator('.nk-layout-open').click()
    verify('.nk-layout-menu', opaque=True)
    esc()
    assert p.locator('.nk-layout-open').get_attribute('aria-expanded') == 'false'
    p.evaluate('DDB_BOOT.theme({dark:false,contrast:false})')
    p.locator('.dd-file-sum').click()
    verify('.nk-morph')
    p.locator('.nk-drill').click()
    verify('.nk-cascade')
    verify('.nk-morph')
    esc()
    p.locator('#erZoom select').click()
    verify('.nk-select-list')
    esc()
    p.locator('.nk-layout-open').click()
    p.locator('[data-dock=performance]').click()
    verify('.nk-perf')
    # Read the first exit frame before the animated monitor is removed.
    assert p.evaluate("""()=>{
        const monitor=document.querySelector('.nk-perf')
        const before=getComputedStyle(monitor).backgroundColor
        monitor.querySelector('header button:last-child').click()
        return monitor.classList.contains('nk-perf-exit') && getComputedStyle(monitor).backgroundColor===before
    }""")
    p.wait_for_selector('.nk-perf-exit', state='detached')
    p.locator('.tool-left .nk-grab').click()
    verify('.nk-floating')
    p.goto(base+'#/tools/projects')
    p.locator('#sort').click()
    verify('.nk-select-list')
    esc()
    p.locator('.nk-project-menu summary').click()
    verify('.nk-morph')
    p.locator('[data-project-settings]').click()
    verify('.modal')
    setting = p.locator('.workspace-prefs select').first
    setting.evaluate("e=>{for(let a=e.parentElement;a;a=a.parentElement)if(a.matches('details'))a.open=true}")
    setting.scroll_into_view_if_needed()
    setting.click()
    verify('.nk-select-list')
    esc()
    assert not p.locator('.nk-select-list').count()
    slider = p.locator('.modal input[type=range]:visible').first
    slider.scroll_into_view_if_needed()
    slider.hover()
    p.mouse.down()
    verify('.nk-track-value')
    assert p.locator('.nk-track-value').inner_text() == slider.input_value()
    p.mouse.up()
    p.wait_for_selector('.nk-track-value', state='detached')
    session = p.context.new_cdp_session(p)
    session.send('Emulation.setEmulatedMedia', {'features': [
        {'name':'prefers-reduced-transparency', 'value':'reduce'}]})
    verify('.modal', opaque=True)
    assert not errors, errors
    browser.close()
