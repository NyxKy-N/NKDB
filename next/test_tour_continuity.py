"""Outside interactions, cross-route continuity and interruption in a live workspace."""
import os
from playwright.sync_api import sync_playwright
base=os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    for w in [390,1440]:
        p=browser.new_page(viewport=dict(width=w,height=850),has_touch=w==390,service_workers='block')
        p.set_default_timeout(9000)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
          localStorage.setItem('nkdb.motion.v1',JSON.stringify({mode:'full',speed:.5}))""")
        p.goto(base+'#/tools/projects')
        tour=p.locator('.nk-workspace-tour')
        tour.wait_for()
        tour.evaluate('el=>window.originalTour=el')
        p.evaluate("""()=>{
          const ring=document.querySelector('.nk-workspace-tour-target')
          window.tourFrames=[]
          function sample(){
            if(!originalTour.isConnected)return
            if(originalTour.hasAttribute('data-moving')){
              const style=getComputedStyle(ring)
              const matrix=new DOMMatrix(style.transform)
              tourFrames.push([ring.isConnected,style.boxShadow!=='none',matrix.a,matrix.d,
                getComputedStyle(document.getElementById('view')).opacity])
            }
            requestAnimationFrame(sample)
          }
          sample()
        }""")
        click=p.touchscreen.tap if w==390 else p.mouse.click
        click(5,830)
        p.locator('.nk-project-menu summary').click()
        assert not p.locator('.nk-project-menu[open]').count()
        assert tour.get_attribute('data-step')=='1'
        def step(n):
            p.locator(f'.nk-workspace-tour[data-step="{n}"]').wait_for()
            assert tour.evaluate('el=>el===originalTour')
        def settled():
            p.wait_for_selector('.nk-workspace-tour:not([data-moving])')
            assert not p.locator('.nk-tour-old').count()
        for i in [2,3,4]:
            p.keyboard.press('ArrowRight')
            step(i)
            if i<4:settled()
        p.wait_for_function("""()=>{const el=originalTour.querySelector('.nk-tour-body')
          return originalTour.hasAttribute('data-moving')&&+el.style.opacity>.1&&+el.style.opacity<1}""")
        p.keyboard.press('ArrowLeft')
        step(3)
        settled()
        for i in [4,5,6]:
            p.keyboard.press('ArrowRight')
            step(i)
            settled()
        click(w-8,790)
        step(6)
        frames=p.evaluate('tourFrames')
        assert frames and all(f==[True,True,1,1,'1'] for f in frames),[f for f in frames if f!=[True,True,1,1,'1']][:3]
        print('Stable spotlight frames',w,len(frames),flush=True)
        assert p.url.endswith('#/tools/er')
        p.keyboard.press('Escape')
        tour.wait_for(state='detached')
        assert not p.locator('.nk-workspace-tour-target,.nk-tour-pointer,.nk-tour-old').count()
        assert not errors,errors
        print('PASS outside, reverse, ER, cleanup',w,flush=True)
        p.close()
    # Replay from another route, then advance while the first entrance is still live.
    p=browser.new_page(viewport=dict(width=1440,height=900),service_workers='block')
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('nkdb.motion.v1',JSON.stringify({mode:'full',speed:.5}))""")
    p.goto(base+'#/login')
    p.locator('.nk-providers').wait_for()
    p.goto(base+'#/tools/tour')
    p.locator('.nk-workspace-tour[data-step="1"]').wait_for()
    p.keyboard.press('ArrowRight')
    p.locator('.nk-workspace-tour[data-step="2"]').wait_for()
    assert p.evaluate("""()=>{
      const view=document.getElementById('view')
      const ring=document.querySelector('.nk-workspace-tour-target')
      return getComputedStyle(view).opacity==='1'&&getComputedStyle(ring).opacity==='1'&&
        ![...view.getAnimations(),...ring.getAnimations()].some(a=>['nk-page-fade','nk-tour-entry','nk-sibling'].includes(a.id))
    }""")
    print('PASS immediate advance during replay')
    p.close()
    browser.close()
