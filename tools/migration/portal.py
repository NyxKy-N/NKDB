"""Compare the entire portal toolbar with 4.5, including nested menu actions."""
import os
from playwright.sync_api import sync_playwright
def inspect(browser,port,w,h):
    p=browser.new_page(viewport=dict(width=w,height=h),service_workers='block',locale='en')
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.set_default_timeout(12000)
    p.goto(f'http://127.0.0.1:{port}/')
    home=p.frame_locator('#nk-landing')
    home.locator('#intro.active').wait_for()
    p.locator('#nk-welcome footer button:last-child').click()
    p.locator('#nk-welcome').wait_for(state='detached')
    home.locator('select').select_option(index=2)
    f=p.locator('#nk-landing').element_handle().content_frame()
    f.evaluate('go("#get",true)')
    f.evaluate('lenis.scrollTo(portal,{immediate:true,offset:-innerHeight*.8})')
    p.locator('#sort').wait_for()
    f.wait_for_function('loaded')
    p.evaluate('document.fonts.ready')
    p.evaluate("window.original=document.querySelector('.ws-shell')")
    measure="""()=>[...document.querySelectorAll('.nk-project-actions button,.nk-export summary')].map(b=>{
        const s=getComputedStyle(b)
        return [b.dataset.do,b.textContent,b.offsetWidth,b.offsetHeight,s.font,s.padding,s.borderRadius,s.display]
    })"""
    before=p.evaluate(measure)
    assert before
    for progress in [0,.45,.2,.9]:
        f.evaluate('d=>lenis.scrollTo(dock.offsetTop+d*(dock.offsetHeight-innerHeight),{immediate:true})',progress)
        assert p.evaluate("document.querySelector('#view').inert")
    home.locator('#portal').evaluate('a=>a.click()')
    p.wait_for_url('**/#/tools/projects')
    p.wait_for_function("!document.querySelector('#view').inert")
    assert p.evaluate("original===document.querySelector('.ws-shell')")
    after=p.evaluate(measure)
    p.go_back()
    home.locator('#intro.active').wait_for()
    assert home.locator('select').input_value()=='IT'
    assert not errors,errors
    p.close()
    return before,after
with sync_playwright() as pw:
    with pw.chromium.launch(channel='chrome') as browser:
        for w,h in [(527,1224),(1440,900)]:
            old=inspect(browser,int(os.getenv("BASE_PORT","4517")),w,h)
            new=inspect(browser,4518,w,h)
            assert old==new,(w,[(a,b) for a,b in zip(old[0],new[0]) if a!=b])
            print(w,'PASS frozen and current controls',len(new[0]),'reversal, identity and return')
