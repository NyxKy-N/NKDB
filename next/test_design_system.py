"""Run against the staged app with isolated Chromium storage and no OAuth traffic."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

base = os.environ.get('TEST_URL', 'http://localhost:4174/').rstrip('/') + '/'
widths = (320, 360, 390, 400, 430, 768, 820, 1024, 1280, 1366, 1440, 1920, 2560, 3840)
errors = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    for lang in ('zh', 'it', 'en'):
        p = browser.new_page(locale=lang, service_workers='block', reduced_motion='reduce')
        p.on('pageerror', lambda e: errors.append(str(e)[:120]))
        p.on('console', lambda m: errors.append(m.type) if m.type == 'error' else None)
        p.on('response', lambda r: errors.append(r.status) if r.status >= 400 else None)
        p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
            localStorage.setItem('nkdb:workspace-tour:1','done')
            localStorage.setItem('designerdb:v1:lang',navigator.language.split('-')[0])""")
        p.goto(base+'#/login')
        buttons = p.locator('.nk-providers button')
        try:
            buttons.first.wait_for(timeout=12000)
        except Exception:
            print(lang,p.url,p.title(),errors,p.locator('body').inner_text()[:100])
            raise
        assert buttons.count() == 2
        for accent in ['green', 'blue', 'purple']:
            p.evaluate('value=>DDB_BOOT.applyAccent(value)', accent)
            icon = p.locator('link[rel=icon]').get_attribute('href')
            assert icon == 'assets/img/nkdb-64.png', icon
        assert p.request.get(base+icon).body() == (Path(__file__).resolve().parents[1]/icon).read_bytes()
        for w in widths:
            p.set_viewport_size(dict(width=w, height=844))
            result = p.evaluate("""async()=>{
              await document.fonts.ready
              const list=[...document.querySelectorAll('.nk-providers button')]
              return [document.documentElement.scrollWidth-innerWidth,
                list.every(el=>el.offsetHeight>=48 && el.scrollWidth<=el.clientWidth+1 &&
                  el.querySelector('svg').clientWidth===21 && el.getBoundingClientRect().right<=innerWidth),
                getComputedStyle(list[0]).borderTopColor,getComputedStyle(list[0]).backgroundColor]
            }""")
            assert result[0] <= 0 and result[1] and result[2] != result[3], (lang,w,result)
        print(lang,len(widths),'widths, icon and providers PASS')
        p.set_viewport_size(dict(width=390, height=844))
        for dark in (True,False):
            for contrast in (True,False):
                p.evaluate('opts=>DDB_BOOT.theme(opts)', dict(dark=dark,contrast=contrast))
                buttons.first.focus()
                assert buttons.first.evaluate("e=>e===document.activeElement && e.offsetWidth>0")
        p.emulate_media(forced_colors='active')
        buttons.last.focus()
        assert buttons.last.evaluate("e=>e===document.activeElement")
        p.emulate_media(forced_colors='none')
        for route,target in [('projects','.ws-shell'),('er','.tool-bar'),('translater','.tool-bar'),('noer','.tool-bar'),('ra','.tool-bar')]:
            p.goto(base+'#/tools/'+route)
            p.reload()
            p.locator(target).first.wait_for()
            for w in (390,1024,1440,1920):
                p.set_viewport_size(dict(width=w,height=844))
                delta=p.evaluate('document.documentElement.scrollWidth-innerWidth')
                assert delta<=0,(lang,route,w,delta)
        p.close()
    browser.close()
    assert not errors,errors
    print('PASS 3 languages, theme focus, project center, four editors, no console or response errors')
