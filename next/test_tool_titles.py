"""Exercise both directions of the shared tool title animation through the real menu."""
import os
from playwright.sync_api import sync_playwright

base = os.environ.get('TEST_URL', 'http://localhost:4174/').rstrip('/')
with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    p = browser.new_page(service_workers='block', viewport=dict(width=1440, height=900))
    p.set_default_timeout(10000)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script("""
        localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
        const animate=Element.prototype.animate
        Element.prototype.animate=function(frames, opts){
          const a=animate.call(this,frames,opts)
          if(this.dataset.sharedView || a.id==='nk-tool-title'){
            a.pause()
            a.currentTime=a.effect.getTiming().duration*.35
          }
          return a
        }
    """)
    p.goto(base+'/#/tools/er')
    p.locator('#erCanvas').wait_for()
    trigger = p.locator('[data-menu-trigger]')
    trigger.press('Enter')
    p.locator('.nk-nav-options a[aria-current=page]').press('Enter')
    p.wait_for_function("document.activeElement?.matches('[data-menu-trigger]') && !document.querySelector('.nk-navigation').open")
    for key, sign in [('translater',1),('noer',1),('ra',1),('er',-1)]:
        p.locator('[data-menu-trigger]').click()
        p.locator(f'.nk-nav-options a[href="#/tools/{key}"]').click()
        layer = p.locator(f'[data-shared-view="{key}"]')
        layer.wait_for(state='attached')
        # Allow layout and the localized mode badge to settle while held.
        p.evaluate('()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
        assert layer.evaluate("""(el,sign)=>{
          const title=document.querySelector('#view .tool-title')
          const a=title.getAnimations().find(x=>x.id==='nk-tool-title')
          const b=title.getBoundingClientRect(),r=el.getBoundingClientRect()
          return a && Math.sign(parseFloat(a.effect.getKeyframes()[0].translate))===sign &&
            el.inert && Math.abs(r.width-b.width)<1 && Math.abs(r.y-b.bottom-3)<1 &&
            getComputedStyle(view).opacity==='1' && getComputedStyle(view).transform==='none'
        }""",sign), key
        if key=='noer':
            p.keyboard.press('Escape')
        else:
            p.evaluate("""()=>document.getAnimations().filter(a=>a.id==='nk-tool-title'||
              a.effect.target?.dataset?.sharedView).forEach(a=>a.play())""")
        layer.wait_for(state='detached')
        assert not p.evaluate("document.getAnimations().some(a=>a.id==='nk-tool-title')")
        print('PASS',key,sign)
    assert not errors, errors
