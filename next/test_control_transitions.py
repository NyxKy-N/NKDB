"""Exercise merged select surfaces, modal return flights and gallery controls in packaged NKDB."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
base=os.getenv("TEST_URL","http://localhost:4174/").rstrip("/")+"/"
out=Path(os.getenv("NKDB_EVIDENCE","test-results/controls"))
out.mkdir(parents=True,exist_ok=True)
errors=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    p=browser.new_page(viewport=dict(width=1440,height=900),service_workers="block")
    p.set_default_timeout(5000)
    p.on("pageerror",lambda e:errors.append(str(e)))
    p.on("console",lambda m:errors.append(m.text) if m.type=="error" else None)
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('designerdb:v1:lang','en')
      localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')""")
    def shot(name):
        p.screenshot(path=out/(name+'.png'))
    def check(control,name):
        s=p.locator(control) if isinstance(control,str) else control
        s.evaluate("e=>{for(let a=e.parentElement;a;a=a.parentElement)if(a.matches('details'))a.open=true}")
        s.evaluate("e=>e.scrollIntoView({block:'center'})")
        p.wait_for_timeout(360)
        s.click()
        menu=p.locator('.nk-select-list.joined')
        menu.wait_for()
        p.wait_for_timeout(275)
        title=menu.locator('.nk-select-head')
        a=s.bounding_box()
        b=title.bounding_box()
        assert abs(b['y']-a['y'])<=2 and b['width']>=a['width']-3,(name,a,b)
        assert title.inner_text().strip()==s.evaluate("e=>e.selectedOptions[0].label")
        assert menu.locator('[aria-selected=true]').count()==1
        assert s.evaluate("e=>getComputedStyle(e).opacity")== '0'
        shot(name)
        p.keyboard.press('End')
        p.keyboard.press('Home')
        if name=='sort':title.click()
        else:p.keyboard.press('Escape')
        menu.wait_for(state='detached')
        assert s.evaluate("e=>document.activeElement===e&&!e.hasAttribute('data-nk-covered')")
        print(name,round(b['width']),round(b['height']),flush=True)
    def flight(sel,name,exit=False):
        result=p.evaluate("""([sel,exit])=>{
          const el=document.querySelector(sel)
          const a=el.getAnimations().find(x=>x.id==='nk-dialog-'+(exit?'exit':'enter'))
          if(!a)return null
          const t=a.effect.getTiming().duration
          a.pause()
          const poses=[.05,.32,.6,.98].map(f=>{
            a.currentTime=t*f
            const s=getComputedStyle(el)
            return [s.transform,s.clipPath]
          })
          a.currentTime=t*.52
          window.heldFlight=a
          return [t,new Set(poses.map(x=>x[0])).size,new Set(poses.map(x=>x[1])).size]
        }""",[sel,exit])
        assert result and result[1:]==[4,4],(name,result)
        print(name,result,flush=True)
        shot(name)
        p.evaluate("heldFlight.play()")
        p.wait_for_timeout(450)
    p.goto(base+'#/tools/projects')
    p.wait_for_selector('#sort')
    p.wait_for_timeout(520)
    shot('projects')
    check('#card-view','cards')
    check('#sort','sort')
    p.locator('.nk-space-trigger').click()
    flight('.nk-spaces-dialog','local-enter')
    p.keyboard.press('Escape')
    flight('.nk-spaces-dialog','local-exit',True)
    p.locator('.nk-project-menu summary').click()
    p.locator('[data-project-settings]').click()
    flight('.modal','settings-enter')
    selects=p.locator('.workspace-prefs select')
    for i,name in enumerate(['performance','mode','speed','interval']):check(selects.nth(i),name)
    p.locator('.modal [data-close]').click()
    flight('.modal','settings-exit',True)
    p.locator('aside a[href="#/tools/report"]').click()
    p.wait_for_selector('#outlang')
    for control in ['outlang','paper','orientation']:check('#'+control,control)
    p.locator('.nk-project-menu summary').click()
    p.locator('.nk-project-options a[href="#/changelog"]').click()
    p.wait_for_selector('.log-heading h1')
    p.wait_for_timeout(685)
    shot('changelog')
    p.evaluate("scrollTo(0,320)")
    p.wait_for_timeout(360)
    # The retired About model is no longer mounted. Exercise the live
    # changelog's scroll and return action, including its final position.
    assert p.evaluate("scrollY>0 && document.querySelector('.log-heading h1').getBoundingClientRect().top<0")
    shot('changelog-scroll')
    p.locator('.to-latest').click()
    p.wait_for_function("scrollY===0 && document.activeElement===document.querySelector('.release-list summary')")
    for w,h in [(960,720),(390,844)]:
        p.set_viewport_size(dict(width=w,height=h))
        p.evaluate("window.scrollTo(0,0)")
        p.wait_for_timeout(340)
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        shot('changelog-'+str(w))
    p.set_viewport_size(dict(width=1440,height=900))
    p.goto(base)
    p.wait_for_selector('#nk-landing')
    p.locator('#nk-intro').wait_for(state='hidden')
    f=p.frames[1]
    # 'loaded' belongs to the bottom workspace portal, which is lazy.
    f.wait_for_selector('#intro.active')
    f.wait_for_function("typeof go==='function' && typeof lenis!=='undefined'")
    for section,sel in [('lib','.pill'),('tools','.pill'),('edit','#reset'),('team','.pill'),('export','.pill')]:
        f.evaluate('key=>go("#"+key,true)',section)
        p.wait_for_timeout(460)
        c=f.locator('#'+section+' '+sel)
        for i in range(4 if section=='tools' else 1):
            if section=='tools':f.locator('.tool').nth(i).hover()
            p.mouse.move(2,2)
            p.wait_for_timeout(420)
            before=c.evaluate("e=>getComputedStyle(e,'::before').clipPath")
            c.hover()
            p.wait_for_timeout(170)
            mid=c.evaluate("e=>getComputedStyle(e,'::before').clipPath")
            shot(section+str(i))
            p.wait_for_timeout(320)
            after=c.evaluate("e=>getComputedStyle(e,'::before').clipPath")
            c.screenshot(path=out/(section+str(i)+'-hover.png'))
            print(section,i,c.inner_text(),mid,flush=True)
            assert len({before,mid,after})==3,(before,mid,after)
    print("errors",errors,flush=True)
    assert not errors
    browser.close()
