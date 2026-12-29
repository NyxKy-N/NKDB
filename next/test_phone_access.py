"""Use real isolated builds and local requests only. No account or project fixture needed."""
import os
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright


ANDROID = 'Mozilla/5.0 (Linux; Android 13; K) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36'
IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'


def scenario(browser, base, ua, phone, exam=False, model='', width=390, live_hints=False):
    origin = urlsplit(base)
    assert origin.hostname in {'localhost', '127.0.0.1'}
    context = browser.new_context(user_agent=ua, has_touch=True, is_mobile=True,
                                  viewport={'width': width, 'height': 844}, service_workers='block')
    try:
        page = context.new_page()
        errors, scripts = [], []
        page.on('pageerror', lambda e: errors.append(type(e).__name__))

        def intercept(route):
            request = route.request
            url = urlsplit(request.url)
            if url.netloc != origin.netloc:
                return route.abort()
            if request.resource_type == 'script':
                scripts.append(url.path.split('/')[-1])
            route.continue_()

        context.route('**/*', intercept)
        page.add_init_script("""(() => {
          localStorage.setItem('nkdb:welcome:4','seen')
          localStorage.setItem('nkdb:workspace-tour:1','done')
          if(%s)return
          Object.defineProperty(navigator,'userAgentData',{value:{
            mobile: %s, getHighEntropyValues:async()=>({model:%r})}})
        })()""" % (str(live_hints).lower(), 'true' if 'Android' in ua and 'Mobile' in ua else 'false', model))
        page.set_default_timeout(12000)
        page.goto(base + '#/tools/er?join=' + '0'*32 + '.' + '1'*32 if phone else base + '#/tools/er')
        if not phone:
            page.locator('#erCanvas').wait_for()
            assert page.evaluate('!!window.WS && !window.nkPhone')
            assert not errors, errors
            return
        goal = '#/' if exam else '#/login'
        page.wait_for_url('**/' + goal)
        page.locator('#nk-landing' if exam else '.nk-providers').wait_for()
        for path in ['tools/er', 'tools/translater', 'tools/noer', 'tools/ra', 'tools/projects',
                     'tools/report', 'tools/settings', 'account', 'devices', 'changelog']:
            page.evaluate("path=>{location.hash='#/'+path}", path)
            page.wait_for_function('goal=>location.hash===goal', arg=goal)
            assert not page.locator('.ws-shell,.view-tool,#nk-save,.nk-device-card').count()
        page.set_viewport_size({'width': 844, 'height': 390})
        page.reload()
        page.locator('#nk-landing' if exam else '.nk-providers').wait_for()
        if not exam:
            page.evaluate("location.hash='#/'")
            page.wait_for_function("document.querySelector('#nk-landing')?.nkLanding")
            page.evaluate("document.querySelector('#nk-landing').nkLanding.prepare('#/tools/ra')")
            assert page.locator('.nk-phone-notice').count() == 1
            page.evaluate("document.querySelector('#nk-landing').nkLanding.enter('#/tools/ra')")
            page.locator('.nk-providers').wait_for()
            page.go_back()
            page.locator('#nk-landing').wait_for()
            page.goto(base+'companion/#/devices')
            page.wait_for_url(base+'#/login')
            page.locator('.nk-providers').wait_for()
            assert not page.locator('[data-companion],.nk-device-card').count()
            page.goto(base+'?error=access_denied#/tools/ra')
            page.wait_for_url(base+'#/login')
            page.locator('.nk-providers').wait_for()
            assert not page.evaluate('!!location.search||!!window.nkPublicReturn')
        assert page.evaluate('window.nkPhone && !window.WS && !window.createNkRouter')
        assert not set(scripts).intersection({'next.js','er.js','ra.js','noer.js','translater.js',
                                              'studio.js','minimap.js','peerjs.min.js','recovery.js'})
        assert not exam or 'device-account.js' not in scripts
        assert not errors, errors
    finally:
        context.close()


if __name__ == '__main__':
    standard = os.environ.get('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
    restricted = os.environ.get('EXAM_URL','http://localhost:4519/').rstrip('/')+'/'
    with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
        for agent in [IPHONE, ANDROID]:
            scenario(browser, standard, agent, True)
            scenario(browser, restricted, agent, True, exam=True)
        scenario(browser, standard, ANDROID, True, live_hints=True)
        scenario(browser, standard, ANDROID, False, model='SM-F946B')
        scenario(browser, standard, ANDROID.replace(' Mobile',''), False, width=768)
        scenario(browser, standard, IPHONE.replace('iPhone','iPad'), False, width=768)
        print('PASS phone routes, login, landing, history, Exam, tablets and foldables')
