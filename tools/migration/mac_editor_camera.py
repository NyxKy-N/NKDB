"""Verify manual camera positioning survives save, reload, exit and restart."""
import argparse
from math import isclose
import os
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright
from mac_editor_web import visit, change


def camera(page, tool):
    return page.locator(f'#{tool}World').evaluate("""world=>{
        const m=new DOMMatrixReadOnly(getComputedStyle(world).transform)
        return {x:m.e,y:m.f,s:m.a}
    }""")


def check(page, base, tool):
    errors=[]
    page.on('pageerror',lambda error: errors.append(str(error)))
    page.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('designerdb:v1:lang','en')""")
    visit(page,base,tool)
    custom={}
    def position():
        start=camera(page,tool)
        box=page.locator(f'#{tool}Canvas').bounding_box()
        x,y=box['x']+220,box['y']+196
        page.mouse.move(x,y)
        page.mouse.down()
        # designER also needs x=y=0 to stay valid at exactly 100% zoom.
        dx,dy=(-start['x'],-start['y']) if tool=='er' else (68,47)
        page.mouse.move(x+dx,y+dy,steps=12)
        page.mouse.up()
        page.wait_for_function("""([tool,start])=>{
            const m=new DOMMatrixReadOnly(getComputedStyle(document.getElementById(tool+'World')).transform)
            return Math.abs(m.e-start.x)>10 && Math.abs(m.f-start.y)>10
        }""",arg=[tool,start])
        custom.update(camera(page,tool))
        if tool=='er':
            assert custom=={'x':0,'y':0,'s':1},custom
    change(page,tool,True,before_save=position)
    page.wait_for_function('document.fonts.status==="loaded" && !window.nkMotion?.count()')
    shown=camera(page,tool)
    visit(page,base,'projects')
    page.reload()
    page.locator('#sort').wait_for()
    packed=page.evaluate('WS.pack()')
    initial=packed['history'][0]['obj']['data'][tool]
    current=packed['data'][tool]
    records=page.evaluate('WS.rollbackHistory.list()')
    print(tool,'custom',custom,'manual save',initial['view'],'reopened',shown,'after exit',current['view'],'rollback entries',len(records),flush=True)
    for view in (shown,initial['view'],current['view']):
        assert all(isclose(view[k],custom[k],abs_tol=0.01) for k in ('x','y','s')),view
    assert initial==current,(initial,current)
    assert not records,records
    assert not errors,errors
    print('PASS',tool,'saved camera unchanged and no false rollback record')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine',choices=('chromium','webkit'),default='webkit')
    parser.add_argument('--base',default=os.getenv('TEST_URL','http://localhost:4174/'))
    args=parser.parse_args()
    if not __debug__ or urlparse(args.base).hostname not in ('localhost','127.0.0.1'):
        raise SystemExit('Run with assertions enabled against localhost')
    with sync_playwright() as pw:
        browser=pw.webkit.launch() if args.engine=='webkit' else pw.chromium.launch(channel='chrome')
        failed=[]
        try:
            for tool in ('er','noer','ra'):
                with browser.new_context(viewport={'width':1600,'height':1000},service_workers='block',locale='en-US') as ctx:
                    page=ctx.new_page()
                    page.set_default_timeout(12000)
                    try:
                        check(page,args.base.rstrip('/')+'/',tool)
                    except Exception as exc:
                        print('FAIL',tool,repr(exc),flush=True)
                        failed.append(tool)
        finally:
            browser.close()
        if failed:
            raise SystemExit('Camera regressions: '+', '.join(failed))
