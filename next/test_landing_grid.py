"""Exercise the landing demo and its optional dot plane on three browser engines."""
from playwright.sync_api import sync_playwright
import os
url=os.environ.get("TEST_URL","http://localhost:4174/").rstrip('/')+'/assets/landing/index.html'
with sync_playwright() as pw:
 for name in ['chrome','firefox','webkit']:
    b=pw.chromium.launch(channel='chrome') if name=='chrome' else getattr(pw,name).launch()
    for w,h in [(1440,900),(375,820)]:
        page=b.new_page(viewport=dict(width=w,height=h),service_workers="block")
        page.set_default_timeout(8000)
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.goto(url)
        page.wait_for_selector('#intro.active')
        page.evaluate("go('#edit',true)")
        page.wait_for_selector('#edit.active')
        page.wait_for_function("""()=>economy ? !document.querySelector('#diagram canvas') :
           document.querySelectorAll('#diagram canvas').length===1""")
        node=page.locator('#diagram button').first
        line=page.locator('#diagram path').first
        before=line.get_attribute('d')
        node.drag_to(page.locator('#diagram'),target_position=dict(x=105,y=150))
        assert before!=line.get_attribute('d'),(name,w,'drag')
        page.locator('#reset').click()
        # Reset is a reversible GSAP tween. Check its actual endpoint.
        page.wait_for_function("() => !resetting || resetting.progress()===1")
        assert before==line.get_attribute('d')
        node.press('ArrowRight')
        assert before!=line.get_attribute('d')
        page.set_viewport_size(dict(width=w+80,height=h))
        page.wait_for_function("""()=>economy||document.querySelector('#diagram canvas').width===document.querySelector('#diagram').clientWidth""")
        page.evaluate("go('#intro',true)")
        page.wait_for_selector('#intro.active')
        assert not page.locator('#diagram canvas').count()
        assert not errors,errors
        print(name,w,'PASS pointer drag, reset, keyboard, resize, release',flush=True)
        page.close()
    b.close()
