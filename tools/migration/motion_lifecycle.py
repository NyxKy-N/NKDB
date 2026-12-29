"""Use route events rather than delays to verify the real animation owners."""
import os
from playwright.sync_api import sync_playwright
base=os.environ.get('TEST_URL','http://127.0.0.1:4518/').rstrip('/')
with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as b:
    p=b.new_page(viewport=dict(width=1440,height=900),device_scale_factor=2,service_workers='block')
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('nkdb.motion.v1','{"mode":"full","saveEffect":"aurora"}')
        window.owners=new Set()
        requestAnimationFrame(function tick(){
          const state=window.nkMotion?.diagnostics()
          if(state?.gsap)owners.add('gsap')
          if(state?.motionReact)owners.add('motionReact')
          for(const name of state?.owners??[])owners.add(name)
          requestAnimationFrame(tick)
        })""")
    p.goto(base+'/#/tools/projects')
    p.locator('#sort').wait_for()
    p.wait_for_function("owners.has('gsap')")
    print("PASS GSAP page",p.evaluate('nkMotion.diagnostics()'),flush=True)
    p.goto(base+'/#/tools/er')
    p.locator('#erCanvas').wait_for()
    p.wait_for_function("owners.has('motionReact')")
    print("PASS Motion React",p.evaluate('nkMotion.diagnostics()'),flush=True)
    p.wait_for_function("!nkMotion.count()")
    p.locator('#nk-save').dispatch_event('nk:copied',dict(bubbles=True,cancelable=True))
    p.wait_for_function("owners.has('animejs')")
    p.wait_for_function("!document.querySelector('.nk-ack')")
    for mode in ['off','reduced','balanced','full']:
        p.evaluate("mode=>nkMotion.configure({mode,speed:1,saveEffect:'aurora',disabled:[]})",mode)
        p.keyboard.press('Control+s')
        p.wait_for_function("document.querySelector('#nk-save')?.dataset.savePhase==='saved'")
        if mode!='full':
            assert not p.locator('.nk-save-aurora').count()
        else:
            p.wait_for_function("nkMotion.diagnostics().gpu?.state==='PLAYING'")
            p.evaluate("nkMotion.configure({mode:'off',speed:1,saveEffect:'aurora',disabled:[]})")
            p.wait_for_function("nkMotion.count()===0&&!document.querySelector('.nk-save-aurora,.nk-wave-lens')")
        p.wait_for_function("document.querySelector('#nk-save')?.dataset.savePhase==='idle'")
    for rate in [.5,.75,1,1.25,1.5,2]:
        p.evaluate("speed=>nkMotion.configure({mode:'full',speed,saveEffect:'aurora',disabled:[]})",rate)
        p.keyboard.press("Control+s")
        p.locator('.nk-save-aurora').wait_for(state='attached')
        assert p.evaluate("""rate=>{
          const clock=document.querySelector('.nk-save-aurora').getAnimations()[0].effect.getTiming()
          return clock.delay===Math.round(850/rate)&&clock.duration===Math.round(1200/rate)
        }""",rate)
        p.evaluate("dispatchEvent(new Event('blur'))")
        assert not p.locator('.nk-save-aurora,.nk-wave-lens').count()
    print("PASS modes, rates, interrupts and copy",p.evaluate("Array.from(owners)"),flush=True)
    p.goto(base+'/#/tools/report')
    p.locator('#cover').wait_for()
    p.keyboard.press("Control+s")
    p.wait_for_function("nkMotion.diagnostics().gpu?.state==='PLAYING'")
    p.goto(base+'/#/tools/noer')
    p.locator('#noerCanvas').wait_for()
    assert not p.locator('.nk-save-aurora,.nk-wave-lens').count()
    assert not errors,errors
    print("PASS route cleanup")
