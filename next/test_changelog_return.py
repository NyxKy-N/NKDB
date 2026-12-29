"""Verify per-entry changelog destinations in isolated browser contexts."""
import os

from playwright.sync_api import sync_playwright


base = os.environ.get('TEST_URL', 'http://localhost:4174/').rstrip('/') + '/'
with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    errors = []

    def fresh():
        page = browser.new_page(service_workers='block', locale='en-US')
        page.set_default_timeout(12000)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.add_init_script("""
            localStorage.setItem('nkdb:welcome:4','seen')
            localStorage.setItem('nkdb:workspace-tour:1','done')
        """)
        return page

    p = fresh()
    back = p.locator('.nk-info-back')
    for key, selector in [('er', '#erCanvas'), ('translater', '#trSrc'), ('noer', '#noerCanvas'),
                          ('ra', '#raCanvas'), ('projects', '#sort'), ('report', '#cover')]:
        target = '#/tools/' + key
        p.goto(base + target)
        p.locator(selector).first.wait_for()
        menu = '.nk-project-menu' if key in ('projects', 'report') else '.nk-navigation'
        p.locator(menu + ' summary').first.click()
        p.locator(menu + ' a[href="#/changelog"]').click()
        back.wait_for()
        assert back.get_attribute('href') == target, (key, back.inner_text())
        if key == 'er':
            version = p.locator('.release-list details[open] footer a').first
            href = version.get_attribute('href')
            version.click()
            p.wait_for_url(base + href)
            p.wait_for_function("document.querySelectorAll('.release-list details').length===1")
            p.reload()
            assert back.get_attribute('href') == target
            p.locator('.to-latest').click()
            p.wait_for_url(base + '#/changelog')
            p.evaluate("DDB_I18N.setLang('it')")
            assert back.get_attribute('aria-label').endswith('designER') and back.evaluate("el=>el.classList.contains('nk-back')")
        back.click()
        p.locator(selector).first.wait_for()
        assert p.url.endswith(target)
        if key == 'ra':
            p.go_back()
            assert back.get_attribute('href') == target
            p.go_forward()
            p.locator(selector).first.wait_for()
        print('PASS return', key)
    p.close()

    p = fresh()
    p.goto(base + '#/changelog/4.0.0')
    assert p.locator('.nk-info-back').get_attribute('href') == '#/tools/projects'
    p.goto(base + '#/')
    home = p.frame_locator('#nk-landing')
    home.locator('#intro.active').wait_for()
    home.locator('[data-app][href$="#/changelog"]').press('Enter')
    p.wait_for_function("location.hash==='#/changelog'")
    p.reload()
    assert p.locator('.nk-info-back').get_attribute('href') == '#/'
    p.locator('.nk-info-back').click()
    home.locator('#intro.active').wait_for()
    print('PASS direct link and home')
    p.close()

    p = fresh()
    p.route('**/assets/data/changelog.json', lambda request: request.abort())
    p.goto(base + '#/tools/noer')
    p.locator('#noerCanvas').wait_for()
    p.goto(base + '#/changelog')
    p.locator('.nk-info-back').click()
    p.locator('#noerCanvas').wait_for()
    assert not errors, errors
    print('PASS offline load failure')
    p.close()

    # Hold the catalogue write until after the browser has selected the
    # log entry. Resuming the guard must preserve both history entries.
    p = fresh()
    p.add_init_script('''addEventListener('hashchange',()=>{
      if(window.detectBack)window.traversed=true
    },true)''')
    p.goto(base+'#/tools/ra')
    p.locator('#raCanvas').wait_for()
    p.goto(base+'#/changelog')
    p.locator('.nk-info-back').click()
    p.locator('#raCanvas').wait_for()
    p.evaluate("""async()=>{
      WS.registry.change('local',{auto:false})
      WS.save('notes',{text:'held local navigation'})
      await new Promise(resolve=>navigator.locks.request('nkdb:catalog',()=>new Promise(release=>{
        window.unlockSave=release
        resolve()
      })))
    }""")
    p.keyboard.press('Control+s')
    p.wait_for_function("document.querySelector('#nk-save').dataset.savePhase==='saving'")
    p.evaluate("""()=>{window.detectBack=true
      window.forwardKey=navigation.currentEntry.key
      window.logKey=navigation.entries()[navigation.currentEntry.index-1].key
    }""")
    p.go_back()
    p.wait_for_function("window.traversed===true")
    assert p.locator('#raCanvas').is_visible()
    p.evaluate("unlockSave()")
    p.locator('.nk-info-back').wait_for()
    assert p.evaluate("""()=>navigation.canGoForward && navigation.currentEntry.key===logKey
      && history.state.nkLogFrom==='ra'""")
    p.go_forward()
    p.locator('#raCanvas').wait_for()
    assert p.url.endswith('#/tools/ra') and p.evaluate("navigation.currentEntry.key===forwardKey")
    assert not errors,errors
    assert p.evaluate("""()=>!WS.hasUnsaved() && JSON.parse(
      localStorage.getItem(DDB.draft.key('notes'))).data.text==='held local navigation'""")
    print("PASS back during save, original forward entry and saved contents")
    p.close()
