"""Exercise route teardown, settings, teaching and interrupted feedback on the real web build."""
import os
from playwright.sync_api import sync_playwright

base=os.environ['TEST_URL']
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    p=browser.new_page(viewport={'width':1366,'height':768},service_workers='block')
    p.set_default_timeout(22000)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
    p.goto(base)
    p.frame_locator('#nk-landing').locator('#intro.active').wait_for()
    assert not p.evaluate("!!window.nkMotion")
    p.goto(base+'#/tools/settings')
    p.click('.nk-motion-options summary')
    mode=p.locator('[data-motion-control=mode]')
    speed=p.locator('[data-motion-control=speed]')
    for setting in ('off','reduced','balanced','full'):
        mode.select_option(setting)
        assert p.evaluate('document.documentElement.dataset.motion')==setting
    for rate in ('0.5','2','1.25'):
        speed.select_option(rate)
        assert p.evaluate('nkMotion.read().speed')==float(rate)
    effects=p.locator('[data-effect]').evaluate_all('els=>els.map(el=>el.dataset.effect)')
    assert sorted(effects)==sorted('page nodes camera edges layout hover dialog cursor collaboration toast teaching decoration shared parallax'.split()),effects
    for feature in ('shared','parallax'):
        control=p.locator('[data-effect='+feature+']')
        control.uncheck()
        assert not p.evaluate('k=>nkMotion.enabled(k)',feature)
        control.check()
        assert p.evaluate('k=>nkMotion.enabled(k)',feature)
    for profile in ('saving','compatibility','fast','balanced','auto'):
        p.locator('[data-performance]').select_option(profile)
        assert p.evaluate("localStorage.getItem('nkdb.performance.v1')")==profile
    p.locator('[data-effect=cursor]').uncheck()
    p.emulate_media(reduced_motion='reduce')
    p.wait_for_function("document.documentElement.dataset.motion==='reduced'")
    p.emulate_media(reduced_motion='no-preference')
    p.wait_for_function("document.documentElement.dataset.motion==='full'")
    p.keyboard.press('Escape')
    p.reload()
    p.wait_for_selector('#sort')
    assert p.evaluate("nkMotion.read().speed===1.25&&!nkMotion.enabled('cursor')")
    p.evaluate("""async()=>{
      const frame=()=>new Promise(r=>requestAnimationFrame(r))
      const trigger=document.querySelector('[data-nav-pill] [data-menu-trigger]')
      for(let i=0;i<100;i++){
        trigger.click();trigger.click()
        const el=DDB.ui.modal({title:'Test '+i,body:'<span>OK</span>'})
        if(i%5===0)await frame()
        el.querySelector('[data-close]').click()
      }
      if(document.querySelector('#modalHost .modal'))throw Error('orphan dialog')
      const toast=()=>DDB.ui.toast('Testing','info',1200)
      toast();toast()
      if(document.querySelectorAll('#toastHost .toast').length!==1)throw Error('duplicate toast')
      document.querySelector('#toastHost .x').click()
      const routes=['about','tools/er','tools/noer','tools/translater','tools/ra','tools/projects','changelog']
      for(let i=0;i<100;i++){
        const key=routes[i%routes.length]
        location.hash='#/'+key
        const until=performance.now()+8000
        do{
          await frame()
          if(performance.now()>until)throw Error('route '+key)
        }while(document.body.dataset.route!==(key==='about'?'changelog':key.split('/').pop()))
      }
    }""")
    p.wait_for_function("nkMotion.count()===0&&!document.querySelector('.nk-motion-shell,.nk-highlight')",timeout=3000)
    assert p.evaluate("nkMotion.count()===0&&!document.querySelector('.nk-motion-shell,.nk-highlight')")
    p.goto(base+'#/tools/ra')
    p.locator('[data-kind=relation]').first.click()
    p.locator('#raTabInsp [data-bind=name]').fill('Orders')
    p.locator('[data-tour=start]').click()
    assert p.locator('.nk-tour output').is_visible() and 'Orders' in p.locator('.nk-tour output').inner_text()
    p.locator('[data-tour=close]').click()
    assert p.locator('.nk-tour-marker').count()==0
    p.goto(base+'#/tools/er')
    p.wait_for_selector('#erCanvas')
    p.evaluate("""()=>{
      const click=k=>document.querySelector('[data-act="'+k+'"]').click()
      click('add-entity');click('undo');click('redo')
      for(let i=0;i<20;i++)document.querySelector('[data-tab=checks]')?.click()
      nkMotion.configure({mode:'off',speed:1,disabled:[]})
      DDB.ui.toast('Instant','ok')
    }""")
    assert p.evaluate('nkMotion.count()===0')
    p.set_viewport_size({'width':390,'height':844})
    p.goto(base+'#/tools/projects')
    p.wait_for_selector('#sort')
    p.goto(base+'#/')
    p.frame_locator('#nk-landing').locator('#intro.active').wait_for()
    assert p.evaluate("!document.documentElement.hasAttribute('data-nk-motion')&&!nkMotion.count()")
    assert not errors,errors[:8]
    print('PASS 100 routes, menus, dialogs, cancellation, settings, lesson, off and home isolation')
    browser.close()
