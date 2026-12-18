"""Interactive home preview. Run with TEST_URL pointed at the local site."""
import os
import base64
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    for width,height,touch in [(1366,768,False),(390,844,True),(844,390,True)]:
        page=browser.new_page(viewport=dict(width=width,height=height),has_touch=touch,
                              service_workers='block',reduced_motion='no-preference')
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.set_default_timeout(5500)
        page.goto(os.environ['TEST_URL']+'#/')
        page.wait_for_selector('.ah-word')
        page.wait_for_function("!document.querySelector('.ah-glyph')")
        assert page.locator('.ah-word').inner_text()=='NK.DB'
        if not touch:
            # Negative letter spacing must not clip the outer edge of the B.
            db=page.locator('.ah-word-db')
            bounds=db.bounding_box()
            bounds['width']+=40
            def edge():
                img=base64.b64encode(page.screenshot(clip=bounds)).decode()
                return page.evaluate("""async src=>{
                    const im=new Image();im.src='data:image/png;base64,'+src;await im.decode();
                    const c=document.createElement('canvas');c.width=im.width;c.height=im.height;
                    const ctx=c.getContext('2d');ctx.drawImage(im,0,0);
                    const d=ctx.getImageData(0,0,c.width,c.height).data;
                    let right=0;
                    for(let i=0;i<d.length;i+=4)if(d[i+2]>d[i]+70)right=Math.max(right,(i/4)%c.width);
                    return right;
                }""",img)
            original=edge()
            db.hover()
            page.wait_for_timeout(800)
            assert original>0 and abs(edge()-original)<=1
        page.evaluate("document.querySelector('#works').scrollIntoView({behavior:'instant'})")
        page.wait_for_timeout(300)
        for i in [3,1,2,0]:
            btn=page.locator(f'[data-jump="{i}"]')
            (btn.tap if touch else btn.click)()
            page.wait_for_function("i=>document.querySelector('.ah-slide.on').dataset.idx===String(i)",arg=i)
            page.wait_for_timeout(700)
            assert btn.get_attribute('aria-current')=='true'
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        if not touch:
            btn.press('ArrowRight')
            page.wait_for_selector('[data-jump="1"][aria-current=true]')
            page.evaluate("window.scrollTo({top:document.body.scrollHeight,behavior:'instant'})")
            page.wait_for_timeout(1450)
            key=page.locator('.ah-key').first
            rect=key.bounding_box()
            page.mouse.move(rect['x']+rect['width']/2,rect['y']+rect['height']/2)
            page.mouse.down()
            assert key.evaluate("el=>el.classList.contains('is-dragging')")
            page.mouse.move(rect['x']+320,rect['y']-90,steps=10)
            page.mouse.up()
            assert not key.evaluate("el=>el.classList.contains('is-dragging')")
            page.mouse.move(10,10)
            page.wait_for_timeout(1400)
            assert abs(key.bounding_box()['x']-rect['x'])<1
            for w in (870,1024,1366):
                page.set_viewport_size(dict(width=w,height=height))
                page.wait_for_timeout(140)
                assert page.evaluate('''() => {
                  const caps=[...document.querySelectorAll('.ah-key')].map(e=>e.getBoundingClientRect());
                  const range=document.createRange();
                  return caps.every((b,i)=>b.width>=28&&b.right<=innerWidth&&(!i||b.left>caps[i-1].right))&&
                    [...document.querySelectorAll('.ah-fcols a')].every(a=>{
                      range.selectNodeContents(a);
                      return range.getBoundingClientRect().right<caps[0].left;
                    });
                }'''),w
        page.evaluate("document.documentElement.dataset.motion='off';scrollTo({top:180,behavior:'instant'})")
        page.wait_for_timeout(220)
        assert page.locator('.ah-word').evaluate("e=>new DOMMatrix(getComputedStyle(e).transform).m42===0")
        page.evaluate("document.documentElement.dataset.motion='on';scrollTo({top:220,behavior:'instant'})")
        page.wait_for_timeout(220)
        assert page.locator('.ah-word').evaluate("e=>new DOMMatrix(getComputedStyle(e).transform).m42<0")
        page.locator('.ah-nav-left .ah-pill').click()
        page.wait_for_selector('body[data-route=er]')
        page.go_back()
        page.wait_for_selector('.ah-word')
        assert not errors,errors
        print('PASS',width,height)
        page.close()
    browser.close()
