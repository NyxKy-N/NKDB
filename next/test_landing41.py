"""Production integration. No separate storage owner, no navigation on hover."""
import os
from playwright.sync_api import sync_playwright
base=os.environ.get('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    for w,h in [(527,1224),(1440,900)]:
        page=browser.new_page(viewport=dict(width=w,height=h),service_workers='block')
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.on('response',lambda r: errors.append((r.status,r.url)) if r.status>=400 else None)
        page.set_default_timeout(7000)
        page.goto(base)
        landing=page.frame_locator('#nk-landing')
        landing.locator('#intro.active').wait_for()
        page.locator('#nk-welcome footer button:last-child').click()
        page.locator('#nk-welcome').wait_for(state='detached')
        assert len(page.frames)==2
        logo=landing.locator('header .logo')
        sizes=logo.evaluate('''async e=>{
          const img=e.querySelector('.nk-brand-mark')
          await img.decode()
          await e.ownerDocument.fonts.ready
          return [img.naturalWidth,img.clientWidth,img.clientHeight,e.offsetHeight,e.closest('header').offsetHeight]
        }''')
        assert sizes[:3]==([64,26,26] if w>760 else [64,0,0]),sizes
        assert sizes[3]<=32 and sizes[4]<=60,sizes
        landing.locator('select').select_option(index=2)
        assert page.evaluate('DDB_I18N.lang')=='it'
        landing.locator('#portal').wait_for(state='attached')
        f=page.locator('#nk-landing').element_handle().content_frame()
        f.evaluate('go("#get",true)')
        f.evaluate('lenis.scrollTo(portal,{immediate:true,offset:-innerHeight*.8})')
        page.locator('#sort').wait_for()
        assert not page.locator('#nk-welcome').count()
        assert len(page.frames)==2
        logo=landing.locator('header .logo')
        sizes=logo.evaluate('''async e=>{
          const img=e.querySelector('.nk-brand-mark')
          await img.decode()
          await e.ownerDocument.fonts.ready
          return [img.naturalWidth,img.clientWidth,img.clientHeight,e.offsetHeight,e.closest('header').offsetHeight]
        }''')
        assert sizes[:3]==([64,26,26] if w>760 else [64,0,0]),sizes
        assert sizes[3]<=32 and sizes[4]<=60,sizes
        f.wait_for_function('loaded')
        brand=landing.locator('.end')
        before=brand.evaluate('el=>getComputedStyle(el).color')
        brand.hover()
        assert before==brand.evaluate('el=>getComputedStyle(el).color')
        assert brand.locator('em').evaluate('el=>getComputedStyle(el).color')!=before
        page.evaluate('window.projectsRef=document.querySelector(".ws-shell")')
        # The portal uses the live, inert workspace, including its toolbar CSS.
        dimensions="""()=>[...document.querySelectorAll('.nk-project-actions > button,.nk-export summary,.nk-project-actions [data-do=erReport]')]
          .filter(b=>b.offsetWidth).map(b=>[b.textContent,b.offsetWidth,b.offsetHeight,getComputedStyle(b).font,getComputedStyle(b).padding])"""
        assert page.evaluate("document.documentElement.hasAttribute('data-nk-motion')")
        preview=page.evaluate(dimensions)
        assert preview and len(set(b[2] for b in preview))==1,preview
        assert len(set(tuple(b[3:]) for b in preview))==1,preview
        for d in [0,.45,.2,.9]:
            f.evaluate("d=>lenis.scrollTo(dock.offsetTop+d*(dock.offsetHeight-innerHeight),{immediate:true})",d)
            assert page.evaluate("document.querySelector('#view').inert")
        landing.locator('#portal').evaluate('a=>a.click()')
        page.wait_for_url('**/#/tools/projects')
        assert page.evaluate("window.projectsRef===document.querySelector('.ws-shell') && !document.querySelector('#view').inert")
        assert len(page.frames)==1
        assert page.evaluate(dimensions)==preview
        assert page.evaluate("!document.querySelector('#view').style.transform")
        page.go_back()
        landing.locator('#intro.active').wait_for()
        assert landing.locator('select').input_value()=='IT'
        assert landing.locator('header .pill').get_attribute('target')=='_top'
        landing.locator('header .pill').click()
        page.locator('#sort').wait_for()
        page.goto(base+'#/classic')
        landing.locator('#intro.active').wait_for()
        assert page.url.endswith('#/') and page.locator('.ah-word').count()==0
        assert page.evaluate("!performance.getEntriesByType('resource').some(e=>e.name.includes('home-alt'))")
        assert not errors,errors
        print('PASS',w,'language, footer, reversal, stable project identity, back, links and old bookmark redirect')
        page.close()
    browser.close()
