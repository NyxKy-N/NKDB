"""Check interpolated tracks, not just class names or animation counts."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    p=browser.new_page(viewport={'width':2560,'height':1200},service_workers='block',reduced_motion='no-preference')
    p.set_default_timeout(10000)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    def route(tool):
        p.goto(os.environ['TEST_URL']+'#/tools/'+tool)
        p.wait_for_selector('body[data-route='+tool+'] .nk-layout-open')
    def panels(id):
        p.locator('.nk-layout-open').click()
        p.locator('[data-dock='+id+']').click()
    def verify(side):
        for hidden in [True,False]:
            p.evaluate('()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)))')
            out=p.evaluate("""([side,hidden])=>{
              const pane=document.querySelector(side==='source'?'.tr-src':'.tool-'+side)
              const dock=pane.parentElement
              const read=()=>pane.getBoundingClientRect().width
              const before=read()
              if(side==='source'){
                document.querySelector('.nk-layout-open').click()
                document.querySelector('[data-dock=source]').click()
              }else document.querySelector('.st-'+side).click()
              const anim=dock.getAnimations().find(a=>a.transitionProperty==='grid-template-columns')
              if(!anim)throw Error('missing track transition '+side+' '+dock.className)
              anim.pause()
              anim.currentTime=anim.effect.getTiming().duration*.32
              const during=read()
              anim.finish()
              const after=read()
              return {before,during,after,hidden:pane.inert}
            }""",[side,hidden])
            a,m,b=[out[k] for k in ('before','during','after')]
            assert (b<m<a if hidden else a<m<b) and out['hidden']==hidden,(side,out)
    for tool in ('er','noer','ra','translater'):
        route(tool)
        p.evaluate("nkMotion.configure({mode:'full',speed:1,disabled:[]})")
        for side in (['source'] if tool=='translater' else ['left','right']):
            verify(side)
        if tool=='er':
            panels('swap')
            verify('left')
            panels('reset')
    route('er')
    for width in (1440,3840):
        p.set_viewport_size({'width':width,'height':1100})
        p.evaluate("nkMotion.configure({mode:'auto',speed:1,disabled:[]})")
        verify('right')
    for mode in ('reduced','off'):
        p.evaluate("m=>nkMotion.configure({mode:m,speed:1,disabled:[]})",mode)
        assert p.evaluate("""()=>{const btn=document.querySelector('.st-left'),node=document.querySelector('.tool-left')
           btn.click();const a=node.offsetWidth;btn.click();return !a&&node.offsetWidth>0}""")
    panels('performance')
    p.locator('[data-act=add-entity]').first.click()
    p.wait_for_function("""()=>Array.from(document.querySelectorAll('.nk-perf dd')).slice(0,2).filter(n=>n.textContent.endsWith(' ms')).length===2""")
    p.locator('.nk-perf header button').first.click()
    p.wait_for_selector('.nk-perf-left')
    p.keyboard.press('Escape')
    assert p.evaluate("!document.querySelector('.nk-perf')&&!window.nkRenderSample")
    panels('performance')
    route('noer')
    assert p.evaluate("!document.querySelector('.nk-perf')&&!window.nkRenderSample")
    assert not errors,errors
    browser.close()
    print('PASS 1440/2560/3840, four tools, swapped tracks, reduced/off, performance sampling and teardown')
