"""Save checkpoints preserve the Projects view and only scale the page intentionally."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

base = os.getenv('TEST_URL', 'http://localhost:4174/').rstrip('/')
out = os.getenv('NKDB_RIM_FRAMES')
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    for w,h,theme in [(1440,900,"dark"),(1024,768,"light"),(390,844,"light")]:
        p = browser.new_page(viewport=dict(width=w,height=h), service_workers='block',has_touch=w==390)
        errors = []
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.set_default_timeout(6000)
        p.add_init_script("""
          localStorage.setItem('nkdb:welcome:4','seen')
          localStorage.setItem('nkdb:workspace-tour:1','done')
          localStorage.setItem('nkdb.motion.v1',JSON.stringify({mode:'full',saveEffect:'aurora'}))
        """)
        p.goto(base+'/#/tools/projects')
        p.wait_for_selector('#nk-save',state='attached')
        p.evaluate("theme=>DDB_BOOT.theme({dark:theme==='dark'})",theme)

        p.locator('#query').fill('My')
        p.wait_for_selector('[data-card]')
        p.locator('.ws-versions summary').first.click()
        p.wait_for_function('''()=>document.querySelector('.ws-versions[open]>div').textContent!=='…' ''')
        p.evaluate('''async()=>{
          await document.fonts.ready
          await Promise.allSettled(document.querySelector('#view').getAnimations({subtree:true}).filter(a=>a.playState==='running' && Number.isFinite(a.effect.getComputedTiming().endTime)).map(a=>a.finished))
          // Force a save before idle preparation, even on a fast test machine.
          const warm=Symbol.for('nkdb.aurora.prepare')
          if(typeof window[warm]==='function')window[warm]()
          window[warm]=null
          window.refs=[...document.querySelectorAll('#query,#nk-save,[data-card],.ws-versions[open]')]
          const main=document.querySelector('.ws-shell>section')
          main.scrollTop=70
          window.layout=()=>[...refs.flatMap(el=>[el.offsetLeft,el.offsetTop,el.offsetWidth]),main.scrollTop]
          window.oldLayout=layout()
          new MutationObserver((rows,obs)=>{
            const canvas=document.querySelector('.nk-save-aurora')
            if(!canvas)return
            obs.disconnect()
            window.filtersAtStart=document.querySelectorAll('#nk-wave-filter').length
            window.wave=canvas.getAnimations()[0]
            window.pulse=document.documentElement.getAnimations().find(a=>a.id==='nk-save-rebound')
            wave.pause()
            pulse.pause()
          }).observe(document.body,{childList:true})
        }''')
        p.evaluate("document.querySelector('#query').focus({preventScroll:true})")
        p.keyboard.press('Control+s')
        p.wait_for_function('!!window.pulse')
        assert p.evaluate('''()=>wave.effect.getTiming().delay===850 && pulse.effect.getTiming().duration===1125 &&
          wave.effect.getTiming().duration===1200 && refs.every(el=>el.isConnected) &&
          document.activeElement===document.querySelector('#query') && document.activeElement.value==='My' && refs.at(-1).open''')
        for ms in [0,187.5,750,843.75,850,900,925,975,1125,1300]:
            sample=p.evaluate('''async ms=>{
              pulse.currentTime=Math.min(ms,1125)
              wave.currentTime=ms
              await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
              return [parseFloat(getComputedStyle(document.documentElement).scale)||1,
                Number(getComputedStyle(wave.effect.target).opacity),oldLayout,layout(),
                document.querySelector('.nk-wave-lens').style.transform]
            }''',ms)
            scale,alpha,before,after,crest=sample
            if ms==850:rest=crest
            if ms in (900,925):assert crest!=rest
            if ms==975:assert crest!=rest
            assert before==after,(w,ms,before,after)
            if ms==187.5:assert .996<scale<1
            if ms==750:
                assert .97<scale<.995
                deepest=scale
            if ms==843.75:assert deepest+.55*(1-deepest)<scale<1
            if ms<=850:assert alpha==0
            if ms>=900:assert alpha>0
            if ms>=1125:assert scale==1
        assert p.evaluate('window.filtersAtStart===1')
        assert not p.locator('.nk-wave-warm,.nk-wave-sample').count()
        p.evaluate('pulse.finish();wave.finish()')
        p.wait_for_selector('.nk-save-aurora',state='detached')
        assert not errors,errors
        print(w,'PASS persistent search, history, scroll, layout and 275 ms overlap with synchronized water')
        p.close()
    browser.close()
