"""Anonymous route guards, cross-page tour, menus and Companion offline shell."""
from playwright.sync_api import sync_playwright
base='http://localhost:4174/'
with sync_playwright() as pw:
 for kind, width in [('chrome',1440),('webkit',390)]:
    browser=pw.chromium.launch(channel='chrome') if kind=='chrome' else pw.webkit.launch()
    ctx=browser.new_context(viewport=dict(width=width,height=820),locale='en-US',reduced_motion='reduce')
    p=ctx.new_page()
    p.set_default_timeout(10000)
    p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('designerdb:v1:lang','en')")
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.goto(base+'#/tools/projects')
    p.locator('.nk-workspace-tour[data-step="1"]').wait_for()
    steps=['tools/projects','login','tools/er','tools/translater','tools/noer','tools/ra']
    targets=[
        ['[data-do=new]','[data-do=import]','.nk-project-menu summary'],
        ['.nk-account .nk-providers','.nk-login-layout .nk-offline'],
        ['[data-act=add-entity]','[data-act=add-attr-sel]','[data-act=add-rel]'],
        ['[data-tr=add-table]','[data-tr=done]'],
        ['[data-act=add-col]','[data-act=ref-mode]'],
        [f'[data-kind={op}],[data-quick-op={op}]' for op in ('relation','select','project')]
    ]
    n=0
    for i,slug in enumerate(steps):
        p.wait_for_url(base+'#/'+slug)
        tour=p.locator('.nk-workspace-tour')
        for selector in targets[i]:
            n+=1
            p.locator(f'.nk-workspace-tour[data-step="{n}"] small').filter(has_text=f'{i+1} / 6').wait_for()
            assert tour.evaluate('el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1')
            p.wait_for_function("""selector=>{
              const ring=document.querySelector('.nk-workspace-tour-target')?.getBoundingClientRect()
              const card=document.querySelector('.nk-workspace-tour')?.getBoundingClientRect()
              if(!ring||!card||card.bottom>innerHeight+1||card.top<0||!(card.top>=ring.bottom||card.bottom<=ring.top))return false
              return [...document.querySelectorAll(selector)].some(e=>{
                const r=e.getBoundingClientRect()
                return r.width>0&&r.height>0&&Math.abs(r.x-ring.x-4)<2&&Math.abs(r.y-ring.y-4)<2&&
                Math.abs(r.width+8-ring.width)<2&&Math.abs(r.height+8-ring.height)<2&&
                e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
              })
            }""",arg=selector)
            if n==1:
                p.locator('[data-do=new]').click()
                p.locator('dialog[open]').wait_for()
                tour.wait_for(state='hidden')
                p.keyboard.press('Escape')
                tour.wait_for()
                assert tour.get_attribute('data-step')=='1'
            if n==3:
                p.locator('.nk-project-menu summary').click()
                tour.wait_for(state='hidden')
                p.keyboard.press('Escape')
                tour.wait_for()
            if n==6:
                tour.locator('footer button').first.click()
                p.wait_for_url(base+'#/login')
                tour.locator('footer button').last.click()
                p.wait_for_url(base+'#/tools/er')
            if n==3 and kind=='chrome':
                p.locator('.nk-project-menu summary').click()
                p.locator('.nk-project-menu [data-device-account]').click()
            else:
                tour.locator('footer button').last.click()
    assert n==15
    tour.wait_for(state='detached')
    assert not p.locator('.nk-workspace-tour-target').count()
    p.locator('[data-menu-trigger]').click()
    p.locator('.nk-navigation [data-device-account]').click()
    p.wait_for_url(base+'#/login')
    for slug in ['account','devices']:
        p.goto(base+'#/'+slug)
        p.wait_for_url(base+'#/login')
        p.wait_for_selector('.nk-account[data-page=login] .nk-providers')
        assert not p.locator('.nk-device-card').count()
    assert not errors,errors
    print('PASS',kind,width,'tour, back, menu and redirects',flush=True)
    p.goto(base+'companion/')
    p.wait_for_selector('.nk-providers')
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    if kind=='chrome':
        p.evaluate('navigator.serviceWorker.ready.then(r=>r.scope)')
        p.wait_for_function("navigator.serviceWorker.controller?.scriptURL.endsWith('/companion/sw.js')")
        ctx.set_offline(True)
        p.reload()
        p.wait_for_selector('.nk-providers')
        assert p.evaluate("caches.keys().then(k=>k.some(n=>n.startsWith('companion-')))")
        ctx.set_offline(False)
    print('PASS Companion',kind,'offline' if kind=='chrome' else 'layout')
    browser.close()
