"""Verify refraction separately from colour on an isolated project, across engines."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

base = os.getenv('TEST_URL', 'http://localhost:4174/').rstrip('/')
out = os.getenv('NKDB_RIM_FRAMES')
with sync_playwright() as pw:
 for engine in ['chromium','firefox','webkit']:
    browser=getattr(pw,engine).launch(**({'channel':'chrome'} if engine=='chromium' else {}))
    for w,h,theme in [(1100,740,'dark'),(390,844,'light')]:
        p = browser.new_page(viewport=dict(width=w,height=h), service_workers='block',has_touch=w==390)
        errors = []
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.set_default_timeout(6000)
        p.add_init_script("""
          localStorage.setItem('nkdb:welcome:4','seen')
          localStorage.setItem('nkdb:workspace-tour:1','done')
          localStorage.setItem('nkdb.motion.v1',JSON.stringify({mode:'full'}))
        """)
        p.goto(base+'/#/tools/projects')
        p.wait_for_selector('#nk-save',state='attached')
        p.evaluate("theme=>DDB_BOOT.theme({dark:theme==='dark'})",theme)
        p.wait_for_function('''()=>document.fonts.status==='loaded' &&
          !document.querySelector("#view").getAnimations().some(a=>a.playState==='running'&&Number.isFinite(a.effect.getComputedTiming().endTime))''')
        p.keyboard.press('Control+s')
        rim = p.locator('.nk-save-aurora')
        rim.wait_for()
        assert rim.evaluate("""el=>{
          window.rim=el
          window.effects=el.getAnimations({subtree:true})
          for(const a of effects)a.playbackRate=0
          return effects.length===1 && effects[0].effect.getTiming().duration===1200
            && el instanceof HTMLCanvasElement && el.width*el.height<=2710000
        }""")


        p.evaluate('''()=>{rim.style.visibility='hidden'
          const probe=document.createElement('div')
          probe.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:8000;background:repeating-linear-gradient(white 0 8px,black 8px 10px)'
          probe.id='grid'
          document.querySelector('#view').append(probe)
        }''')
        from PIL import Image,ImageChops
        from io import BytesIO
        def frame(t):
            p.evaluate('''async t=>{effects[0].currentTime=effects[0].effect.getTiming().delay+1200*t
             await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))))}''',t)
            return Image.open(BytesIO(p.screenshot())).convert('RGB')
        p.evaluate('''()=>document.documentElement.getAnimations().find(a=>a.id==='nk-save-rebound')?.finish()''')
        a=frame(0)
        b=frame(.25)
        c=frame(.38)
        boxes=[ImageChops.difference(a,f).getbbox() for f in [b,c]]
        print(engine,w,boxes,p.evaluate('[getComputedStyle(view).filter,view.getBoundingClientRect().height,window.devicePixelRatio]'),errors,flush=True)
        assert all(box and box[1]>0 and box[3]<h for box in boxes),boxes
        assert boxes[1][1]<boxes[0][1] and boxes[1][3]<boxes[0][3]
        # A shifted flat band cannot bend a stripe across multiple columns.
        assert any(b.crop((0,y,w,y+1)).getextrema()[0]==(0,255) for y in range(boxes[0][1],boxes[0][3]))
        assert ImageChops.difference(a,frame(.93)).getbbox() is None
        assert not errors,errors
        if out:
            b.save(Path(out)/f'{engine}-{w}-grid.png')
        p.evaluate("grid.remove();rim.style.visibility='visible'")
        screen=frame(.25)
        if out:screen.save(Path(out)/f'{engine}-{w}.png')
        p.evaluate('window.dispatchEvent(new Event("blur"))')
        assert not p.locator('.nk-refracting,.nk-wave-lens,.nk-save-aurora').count()
        p.close()
    browser.close()
