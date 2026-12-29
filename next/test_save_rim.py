"""Sample the save rim on an isolated local project in Chrome."""
import os
from io import BytesIO
from PIL import Image, ImageChops
from pathlib import Path
from playwright.sync_api import sync_playwright

base = os.getenv('TEST_URL', 'http://localhost:4174/').rstrip('/')
out = os.getenv('NKDB_RIM_FRAMES')
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    for w,h,theme in [(1024,768,'dark'), (390,844,'light'), (1440,900,'light')]:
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
        p.keyboard.press('Control+s')
        rim = p.locator('.nk-save-aurora')
        rim.wait_for()
        assert rim.evaluate("""el=>{
          window.rim=el
          window.effects=el.getAnimations({subtree:true})
          // Sample the whole save at one instant. The root transform moves
          // the viewport edge independently of the canvas opacity animation.
          window.rebound=document.documentElement.getAnimations().find(a=>a.id==='nk-save-rebound')
          rebound?.pause()
          for(const a of effects)a.playbackRate=0
          return effects.length===1 && effects[0].effect.getTiming().duration===1200
            && el instanceof HTMLCanvasElement && el.width*el.height<=2710000
        }""")
        def seek(t):
            return p.evaluate("""async t=>{
              const time=effects[0].effect.getTiming().delay+t*1200
              effects[0].currentTime=time
              if(rebound)rebound.currentTime=Math.min(time,rebound.effect.getTiming().duration)
              await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
              const c=rim.getContext('2d'), w=rim.width, h=rim.height
              const read=(x,y)=>c.getImageData(x,y,1,1).data[3]
              return [read(w/2,h-2),read(2,h/2),read(w/2,1),read(w/2,h/2),Number(getComputedStyle(rim).opacity)]
            }""",t)
        assert seek(0)[-1]==0
        start=seek(.10)
        # The keyboard launch now radiates from the viewport centre.
        assert start[:3]==[0,0,0] and start[3]>80,start
        contact=seek(.175)
        assert contact[0]>80 and contact[2]>80 and abs(contact[0]-contact[2])<10,contact
        # Both branches cross the workspace as the rim approaches the sides.
        seek(.25)
        assert rim.evaluate('''el=>el.getContext("2d").getImageData(el.width/2,el.height/2,1,1).data[3]>45''')
        mid=seek(.45)
        assert mid[1]>80 and mid[2]>0 and mid[3]==0 and mid[-1]>.8,mid
        # A desynchronized canvas can have valid pixels but no composited
        # output. Compare the same paused scene with only the rim hidden.
        def edge():
            return Image.open(BytesIO(p.screenshot(clip=dict(x=0,y=h//2-24,width=12,height=48)))).convert('RGB')
        assert p.evaluate("Number.parseFloat(getComputedStyle(document.documentElement).scale || '1')===1 || getComputedStyle(document.documentElement).scale==='none'")
        shown=edge()
        rim.evaluate("el=>el.style.visibility='hidden'")
        hidden=edge()
        rim.evaluate("el=>el.style.removeProperty('visibility')")
        delta=ImageChops.difference(shown,hidden)
        assert sum(max(delta.getpixel((x,y)))>20 for x in range(delta.width) for y in range(delta.height))>=48,(w,delta.getbbox())
        p.keyboard.press('Control+s')
        p.wait_for_selector('#nk-save[data-nk-saved]',state='attached')
        assert rim.evaluate("el=>el===window.rim")
        if out and w==1024:
            for i in range(34):
                seek(i/33)
                p.screenshot(path=Path(out)/f'{i:02}.png')
        end=seek(.85)
        assert end[2]>80 and end[3]==0 and 0<end[-1]<mid[-1],end
        assert 0<seek(.94)[-1]<.6
        p.emulate_media(reduced_motion='reduce')
        rim.wait_for(state='detached')
        p.keyboard.press('Control+s')
        p.wait_for_selector('#nk-save[data-save-phase=saved]',state='attached')
        assert rim.count()==0 and p.locator(".nk-wave-lens").count()==0 and not errors,errors
        print('PASS rim, repeat, reduced',w,theme,flush=True)
        p.close()
    browser.close()
