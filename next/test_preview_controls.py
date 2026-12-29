"""Check live report pagination and release filtering using isolated local data."""
import os
from playwright.sync_api import sync_playwright,expect

base=os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')+'/#/'
with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as browser:
    for mode,width in [('full',1440),('reduced',390)]:
        p=browser.new_page(locale='zh-CN',service_workers='block',viewport=dict(width=width,height=880))
        p.set_default_timeout(10000)
        errors=[]
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.add_init_script('''localStorage.setItem('nkdb:welcome:4','seen')
          localStorage.setItem('nkdb:workspace-tour:1','done')
          localStorage.setItem('designerdb:v1:lang','zh')
          localStorage.setItem('nkdb.motion.v1',JSON.stringify({mode:"'''+mode+'''"}))''')
        p.goto(base+'tools/report')
        if mode=='full':
            save=p.locator('#nk-save')
            save.wait_for()
            p.wait_for_function('()=>window.nkMotion&&!nkMotion.count()')
            save.evaluate('''el=>el.addEventListener("transitionrun",e=>{
              if(e.propertyName!=="--nk-press-depth"||e.pseudoElement!=="::before")return
              const motion=el.getAnimations({subtree:true}).find(a=>a.transitionProperty===e.propertyName)
              if(!motion)return
              motion.pause()
              motion.currentTime=motion.effect.getTiming().duration/2
              window.middle=Number(getComputedStyle(el,"::before").getPropertyValue(e.propertyName))
              motion.play()
            })''')
            save.hover()
            p.wait_for_function('()=>window.middle>0&&window.middle<1')
            p.wait_for_function('''()=>getComputedStyle(document.querySelector("#nk-save"),"::before")
              .getPropertyValue("--nk-press-depth")==="1"''')
            assert save.evaluate('el=>getComputedStyle(el).backdropFilter==="none"')
            p.mouse.move(1,1)
            p.wait_for_function('''()=>getComputedStyle(document.querySelector("#nk-save"),"::before")
              .getPropertyValue("--nk-press-depth")==="0"''')
            print("PASS first save hover, intermediate frame and reverse",flush=True)
        stage=p.locator('#paperBody')
        notes=p.locator('#manualNotes')
        notes.fill(('An example paragraph. '*14+'\n')*56)
        p.locator('[data-do=pages]').click()
        p.wait_for_function('()=>!nkMotion.count()')
        pages=int(p.locator('#sheetPicker').get_attribute('max'))
        assert pages>=3,pages
        p.evaluate('''()=>{window.reportBefore=document.querySelector('#paperBody').innerHTML
          window.writes=0
          const save=WS.save
          WS.save=function(name,...args){if(name==='report')writes++;return save.call(this,name,...args)}
        }''')
        def settled(index):
            p.wait_for_function('''n=>{
              const e=document.querySelector('#paperBody'),total=+document.querySelector('#sheetPicker').max
              return !nkMotion.count()&&document.querySelector('#sheetNumber').textContent===n+' / '+total&&
                 Math.abs(e.scrollLeft-(e.scrollWidth-e.clientWidth)*(n-1)/(total-1))<2
            }''',arg=index)
        p.locator('[data-do=nextSheet]').click()
        settled(2)
        if mode=='full':
            p.evaluate('''()=>document.querySelector('[data-do=nextSheet]').click()''')
            p.wait_for_function('''()=>{const e=document.querySelector('#paperBody')
              return e.scrollLeft>1.05*e.clientWidth&&e.scrollLeft<1.98*e.clientWidth}''')
            p.evaluate('''()=>document.querySelector('[data-do=prevSheet]').click()''')
            settled(2)
            p.set_viewport_size(dict(width=390,height=880))
            p.wait_for_function("document.querySelector('#paperBody').clientWidth<390")
            settled(2)
        stage.focus()
        stage.press('Home')
        settled(1)
        p.locator('#sheetPicker').press('End')
        settled(int(p.locator('#sheetPicker').get_attribute('max')))
        assert p.locator('[data-do=nextSheet]').is_disabled()
        assert p.evaluate("!writes&&document.querySelector('#paperBody').innerHTML===reportBefore")
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        p.locator('[data-do=pages]').click()
        expect(p.locator('#pageControls')).to_be_hidden()
        assert stage.evaluate('e=>!e.hasAttribute("tabindex")&&!e.classList.contains("nk-paged")')
        print('PASS preview controls, resize, keyboard, report unchanged',mode,flush=True)
        p.set_viewport_size(dict(width=width,height=880))
        p.goto(base+'changelog')
        p.locator('.release-list[data-loaded]').wait_for()
        p.wait_for_function('()=>!nkMotion.count()')
        p.evaluate('''()=>{window.kept=document.querySelector('[data-version="4.5.0"]')
          window.exiting=0
          new MutationObserver(rows=>{
            for(const r of rows)for(const e of r.addedNodes)if(e.matches?.('.release-retiring')&&e.inert)exiting++
          }).observe(document.querySelector('.release-list'),{childList:true})
        }''')
        field=p.locator('.release-filters input')
        field.fill('v4.5.0')
        assert p.evaluate('kept.isConnected&&kept.open')
        if mode=='full':assert p.evaluate('exiting>0')
        field.fill('no-such-release')
        field.fill('v4.5.0')
        p.wait_for_function("()=>!nkMotion.count()&&!document.querySelector('.release-retiring')")
        expect(p.locator('.release-list details')).to_have_count(1)
        p.locator('.to-latest').click()
        p.wait_for_function('()=>!nkMotion.count()')
        assert p.locator('.release-list details').count()==10
        assert not errors,errors
        print('PASS retained release, interruption and exit cleanup',mode,flush=True)
        p.close()
