"""Visual geometry, policy and interruption checks using an isolated login page."""
import os
from playwright.sync_api import sync_playwright

base = os.environ.get('TEST_URL', 'http://localhost:4174/').rstrip('/') + '/'
titles = [('en', 'Your projects.', 'Wherever you are.'),
          ('zh', '你的项目，', '随处接续。'), ('it', 'I tuoi progetti.', 'Ovunque tu sia.')]
with sync_playwright() as pw:
    for name in ['chrome', 'firefox', 'webkit']:
        browser = pw.chromium.launch(channel=name) if name == 'chrome' else getattr(pw, name).launch()
        for lang, first, second in titles:
            errors = []
            p = browser.new_page(viewport=dict(width=1440, height=900), locale=lang, service_workers='block')
            p.set_default_timeout(12000)
            p.on('pageerror', lambda e: errors.append(str(e)))
            p.on('response', lambda r: errors.append(r.status) if r.status >= 400 else None)
            p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
                localStorage.setItem('nkdb:workspace-tour:1','done')
                localStorage.setItem('designerdb:v1:lang',navigator.language.slice(0,2))
                localStorage.setItem('nkdb.motion.v1','{"mode":"full","speed":1}')""")
            p.goto(base+'#/login')
            p.locator('.nk-providers').wait_for()
            assert p.locator('.nk-hero-title span').text_content() == first
            assert p.locator('.nk-hero-title em').text_content() == second
            assert not p.locator('.nk-login-deck,.nk-login-art').count()
            assert p.locator('.nk-prints[aria-hidden=true] svg').count() >= 4
            p.evaluate("""async()=>{await document.fonts.ready;await Promise.allSettled(document.getAnimations().filter(
                       a=>isFinite(a.effect.getComputedTiming().endTime)).map(a=>a.finished))}""")
            for w,h in [(1440,900),(1280,720),(1920,1080),(390,844),(844,390),(820,1180),(320,640)]:
                p.set_viewport_size(dict(width=w,height=h))
                result=p.evaluate("""async()=>{
                  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
                  const rect=s=>document.querySelector(s).getBoundingClientRect()
                  const form=rect('.nk-account-body'),head=rect('.app-header')
                  return [document.documentElement.scrollWidth-innerWidth,
                     (form.left+form.width/2)/innerWidth,
                     (form.top+form.bottom-head.bottom-innerHeight)/2,
                     rect('.nk-providers').bottom,
                     [...document.querySelectorAll('.nk-hero-title span,.nk-hero-title em')].every(e=>e.scrollWidth<=e.clientWidth+4)]
                }""")
                assert result[0]<=0 and result[3]<=h and result[4],(name,lang,w,result)
                if w>=1280:
                    assert .775<result[1]<.81 and abs(result[2])<=1,(name,lang,w,result)
            p.set_viewport_size(dict(width=1440,height=900))
            if name=='chrome':
                sheet=p.locator('.nk-account-body')
                box=sheet.bounding_box()
                p.mouse.move(150,90)
                p.wait_for_function("parseFloat(document.querySelector('.nk-print').style.translate)<-3")
                assert box==sheet.bounding_box()
                p.locator('.nk-advanced summary').focus()
                for key in ['Enter','Enter','Space']:
                    p.keyboard.press(key)
                p.locator('.nk-advanced input[type=checkbox]').check()
                p.locator('input[type=url]').focus()
                for zoom in [1.25,1.5,2]:
                    assert p.evaluate("""v=>{document.documentElement.style.zoom=v
                      return document.activeElement.type==='url'&&document.documentElement.scrollWidth<=innerWidth}""",zoom)
                p.evaluate("document.documentElement.style.zoom=1")
                p.goto(base+'#/tools/projects')
                p.wait_for_selector('#nk-save',state='attached')
                rim=p.locator('.nk-save-aurora')
                for event in ['blur','nkdb:write-failed','pagehide']:
                    p.keyboard.press('Control+s')
                    rim.wait_for(state='attached')
                    p.evaluate('event=>window.dispatchEvent(new Event(event))',event)
                    rim.wait_for(state='detached')
            assert not errors,errors
            print(name,browser.version,lang,'PASS')
            p.close()
        browser.close()
