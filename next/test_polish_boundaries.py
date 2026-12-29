"""Keyboard, viewport and cancelled-export checks in an isolated Chrome profile."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    p = browser.new_page(viewport=dict(width=390, height=844), service_workers='block')
    p.set_default_timeout(6000)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('designerdb:v1:lang','it')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      window.showSaveFilePicker=async()=>{window.cancelled=true; throw new DOMException('Cancel','AbortError')}""")
    base = os.environ['TEST_URL'] + '#/tools/'
    p.goto(base+'er')
    p.locator('.st-left').first.click()
    head = p.locator('.tool-left .m-acc-head').first
    head.wait_for()
    search = p.locator('.nk-outline-filter input')
    assert search.evaluate('e=>!!e.closest("[inert]")')
    head.press('Enter')
    assert not search.evaluate('e=>e.closest("[inert]")')
    search.focus()
    p.set_viewport_size(dict(width=1440,height=900))
    p.wait_for_function("!document.querySelector('.tool-left').inert && !document.querySelector('.tool-left [data-folded-title]')")
    assert not search.evaluate('e=>e.closest("[inert]")')
    p.set_viewport_size(dict(width=844,height=390))
    p.wait_for_function("document.querySelector('.m-acc-body').inert")
    assert head.evaluate('e=>document.activeElement===e')
    grip = p.locator('.tool-left .sheet-grip').first
    grip.focus()
    p.evaluate('''() => {
      const grip = document.activeElement
      for (let i=0;i<12;i++)
        grip.dispatchEvent(new KeyboardEvent('keydown',{key:i%2?'ArrowDown':'ArrowUp',bubbles:true}))
      const a=grip.parentElement.getAnimations().filter(x=>x.effect.getKeyframes().some(k=>k.translate))
      if(a.length>1)throw Error('queued sheet animations')
    }''')
    grip.press('Escape')
    assert p.locator('.st-left').first.evaluate('e=>document.activeElement===e')
    assert p.locator('.tool-left').evaluate('e=>e.inert && e.parentElement.classList.contains("lb-collapsed")')
    print('PASS collapsed panel, interrupted sheet movement and focus')
    for route, canvas in [('noer','#noerCanvas'), ('ra','#raCanvas'), ('er','#erCanvas')]:
        p.goto(base+route)
        p.wait_for_selector(canvas)
        p.wait_for_function("!document.querySelector('[data-shared-view]') && !window.nkMotion?.count()")
        zoom = p.locator('.zoom-chip').first.bounding_box()
        assert 0 < zoom['y'] and zoom['y']+zoom['height'] <= 391, (route,zoom)
        p.evaluate("window.cancelled=false")
        p.locator('[data-act=export-json]').first.evaluate('b=>b.click()')
        p.wait_for_function("window.cancelled")
        p.wait_for_timeout(180)
        assert not p.locator('.toast--ok,[data-nk-generated]').count(), route
    print('PASS landscape zoom visibility and JSON export cancellation')
    p.goto(base+'translater')
    p.wait_for_selector('#trTables')
    p.wait_for_timeout(480)
    field = p.locator('.tr-attr-input').first
    field.scroll_into_view_if_needed()
    field.click(timeout=3000)
    assert field.evaluate('e=>document.activeElement===e')
    print('PASS landscape schema input')
    p.goto(base+'er')
    p.wait_for_selector('#erCanvas')
    p.set_viewport_size(dict(width=320,height=640))
    p.wait_for_timeout(420)
    menu = p.locator('.dd-nav-pill').first.bounding_box()
    assert menu['x'] + menu['width'] <= 320.5, menu
    p.set_viewport_size(dict(width=1440,height=900))
    p.wait_for_timeout(400)
    p.evaluate("for(let i=0;i<8;i++) DDB.ui.toast('Test '+i,'info',5000)")
    p.evaluate("DDB.ui.toast('Test 0','info',1200)")
    assert p.locator('.toast').count()==8
    assert p.locator('.toast[data-front] span').inner_text()=='Test 0'
    p.wait_for_selector('.toast[data-front] .nk-toast-time', state='hidden')
    p.goto(base+'projects')
    p.wait_for_selector('#sort')
    assert p.locator('#toastHost .toast').count()==0
    p.evaluate("""async()=>{window.failed=false;window.showSaveFilePicker=async()=>({
        createWritable:async()=>({write:async()=>{throw Error('test')},close:async()=>{},abort:async()=>{window.failed=true}})})
        if(await DDB.io.download('example.json','{}','application/json')!==false||!window.failed)throw Error('write failure')}""")
    p.wait_for_selector('.toast--err')
    assert not p.locator('.toast--ok').count()
    print('PASS narrow header, toast promotion, route cleanup and failed write')
    assert not errors,errors
    browser.close()
