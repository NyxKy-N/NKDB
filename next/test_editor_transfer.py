"""Exercise the actual host, menus, hidden editor cache and draft boundaries."""
import os
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

base = os.environ.get('TEST_URL', 'http://localhost:4174/').rstrip('/')+'/'
if urlsplit(base).hostname not in {'localhost','127.0.0.1'}:
    raise ValueError('Local test origin required')

with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    context = browser.new_context(service_workers='block', reduced_motion='reduce',
                                  viewport={'width':1440,'height':900})
    context.route('**/*',lambda r:r.continue_() if urlsplit(r.request.url).netloc==urlsplit(base).netloc else r.abort())
    page=context.new_page()
    page.set_default_timeout(12000)
    errors=[]
    page.on('pageerror', lambda exc:errors.append(type(exc).__name__))
    page.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('designerdb:v1:lang','en')""")
    page.goto(base+'#/tools/projects')
    page.locator('#sort').wait_for()
    assert page.evaluate("""()=>WS.save('er',{model:{name:'Library',entities:[{
      id:'e',name:'Orders',x:200,y:200,fks:[],attributes:[{id:'k',name:'id',key:true,type:'INT'}]
    }],relationships:[],isas:[]}})""")
    page.evaluate("DDB.setSqlUnlocked(true)")
    def enter():
        page.evaluate("location.hash='#/tools/er'")
        page.locator('#erCanvas').wait_for()
        page.locator('[data-tab=schema]').click()
        page.locator('[data-act=send-noer]').wait_for()
    def locale(lang):
        counts=page.evaluate("""async lang=>{
          dispatchEvent(new Event('nkdb:flush'))
          const counts={write:0,change:0}
          const save=DDB.draft.save,change=DDB.room.change
          DDB.draft.save=(...args)=>{counts.write++;return save(...args)}
          DDB.room.change=(...args)=>{counts.change++;return change(...args)}
          try{
            DDB_I18N.setLang(lang)
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
            dispatchEvent(new Event('nkdb:flush'))
            return counts
          }finally{DDB.draft.save=save;DDB.room.change=change}
        }""",lang)
        assert counts=={'write':0,'change':0},counts
    for attempt in range(2):
        enter()
        page.locator('[data-act=send-noer]').click()
        page.locator('#noerCanvas').wait_for()
        preview=page.locator('[data-er-preview]')
        preview.wait_for()
        assert preview.count()==1 and 'Orders' in preview.inner_text()
        assert page.evaluate("!window.DDB_NOER_HANDOFF && !sessionStorage.getItem('nkdb:noer-handoff')")
        page.locator('[data-er-cancel]' if not attempt else '[data-er-apply]').click()
        preview.wait_for(state='detached')
        counts=page.evaluate("""()=>{
          dispatchEvent(new Event('nkdb:flush'))
          return DDB.draft.load('noer')?.model?.collections?.length||0
        }""")
        assert counts==attempt,counts
        locale('it' if not attempt else 'en')
        enter()
        page.locator('[data-act=send-translater]').click()
        page.locator('#trTables').wait_for()
        page.wait_for_function("document.querySelector('#trSrc')?.textContent.includes('Orders')")
        assert page.evaluate("!window.DDB_TR_HANDOFF")
        locale('zh')
        page.evaluate("location.hash='#/tools/noer'")
        page.locator('#noerCanvas').wait_for()
        assert not preview.count()
    assert not errors,errors
    context.close()
    print('PASS isolated cross-tool transfer, cancel, cached return and locale without draft writes')
