"""Local-only browser classification probes. No physical device claims."""
import json
import os
from argparse import ArgumentParser
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from route_c_boot_diagnostics import watch_boot


ANDROID = 'Mozilla/5.0 (Linux; Android 13; K) AppleWebKit/537.36 Mobile Safari/537.36'
DESKTOP = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'
IPAD = 'Mozilla/5.0 (iPad; CPU OS 16_2 like Mac OS X) Mobile/15E148'
CASES = [
    ('denied', ANDROID, {}, True),
    ('late', ANDROID, {'formFactors':['Foldable']}, True),
    ('desktop-mobile', DESKTOP, {'formFactors':['Desktop','Mobile']}, True),
    ('desktop-model', DESKTOP, {'formFactors':['Desktop'],'model':'Pixel 9 Pro'}, True),
    ('desktop-tablet', DESKTOP, {'formFactors':['Tablet','Mobile']}, False),
    ('linux-phone', DESKTOP, {'formFactors':['Mobile']}, True),
    ('linux-desktop', DESKTOP, {'formFactors':['Desktop']}, False),
    ('linux-fold', DESKTOP, {'formFactors':['Mobile'],'model':'HUAWEI Pura X'}, False),
    ('ipad', IPAD, {}, False),
    ('posture', ANDROID, {}, False),
    ('foldable', ANDROID, {'model':'vivo XFold3 Pro'}, False),
    ('pad', ANDROID, {'model':'vivo Pad3'}, False),
    ('similar', ANDROID, {'model':'Mate Xtreme'}, True),
]


def scenario(browser, base, exam, case):
    kind, ua, answer, blocked = case
    print('Exam' if exam else 'standard', kind, flush=True)
    origin = urlsplit(base)
    assert origin.scheme == 'http' and origin.hostname in {'localhost','127.0.0.1'}
    assert not origin.username and not origin.password and not origin.query and not origin.fragment
    context = browser.new_context(user_agent=ua, viewport={'width':390,'height':844},
                                  has_touch=True, reduced_motion='reduce', service_workers='block')
    try:
        page = context.new_page()
        errors, scripts = [], []
        page.on('pageerror', lambda e: errors.append(type(e).__name__))
        def intercept(route):
            url = urlsplit(route.request.url)
            if url.netloc != origin.netloc:
                return route.abort()
            if route.request.resource_type == 'script':
                scripts.append(url.path.split('/')[-1])
            route.continue_()
        context.route('**/*', intercept)
        page.set_default_timeout(12000)
        page.add_init_script("""(() => {
            const [kind,answer,mobile]=%s
            localStorage.setItem('nkdb:welcome:4','seen')
            localStorage.setItem('nkdb:workspace-tour:1','done')
            if(kind==='posture')Object.defineProperty(navigator,'devicePosture',{value:{type:'folded'}})
            window.hintQueries=0
            Object.defineProperty(navigator,'userAgentData',{value:{
              mobile,platform:kind.startsWith('linux-')?'Linux':'Android',getHighEntropyValues:async()=>{
                hintQueries++
                if(kind==='denied')throw new Error('test permission denied')
                if(kind==='late')await new Promise(resolve=>window.releaseHints=resolve)
                return answer
              }
            }})
        })()""" % json.dumps([kind,answer,ua==ANDROID]))
        report = watch_boot(page)
        target = ('#nk-landing' if exam else '.nk-providers') if blocked else '#erCanvas'
        try:
            page.goto(base.rstrip('/')+'/#/tools/er')
            page.locator(target).wait_for()
        except Exception:
            report(target)
            raise
        if kind == 'late':
            page.evaluate("releaseHints()")
        for width, height in ((844,390),(390,300),(320,568)):
            page.set_viewport_size(dict(width=width,height=height))
            page.evaluate("()=>new Promise(requestAnimationFrame)")
            assert page.evaluate('window.nkPhone') == blocked
            assert page.evaluate("window.NKDB_EDITION==='exam'") == exam
            assert page.evaluate('!!window.WS') != blocked
        assert page.evaluate('hintQueries') == (0 if kind in ('ipad','posture') else 1)
        if blocked:
            assert not set(scripts).intersection({'next.js','er.js','studio.js','minimap.js','peerjs.min.js','recovery.js'})
            assert not exam or 'device-account.js' not in scripts
        assert not errors, errors
    finally:
        context.close()


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Assertions required')
    parser = ArgumentParser()
    parser.add_argument('--engine', choices=('chrome','msedge','firefox','webkit'), default='chrome')
    engine = parser.parse_args().engine
    with sync_playwright() as pw:
        if engine == 'msedge' and os.getenv('NKDB_EDGE_EXECUTABLE'):
            selected = pw.chromium.launch(executable_path=os.environ['NKDB_EDGE_EXECUTABLE'])
        elif engine in ('chrome','msedge'):
            selected = pw.chromium.launch(channel=engine)
        else:
            selected = getattr(pw, engine).launch()
        with selected as browser:
            print(engine, browser.version, flush=True)
            for exam, base in [(False,os.getenv('TEST_URL','http://localhost:4174/')),
                               (True,os.getenv('EXAM_URL','http://localhost:4519/'))]:
                for case in CASES:
                    scenario(browser,base,exam,case)
    print('PASS', 2*len(CASES), 'local phone and exemption scenarios')
