"""Verify launch position and edge handoff on the pixels of a real save."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright

base=os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')
out=os.getenv('NKDB_EVIDENCE')
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    for w,h in [(1440,900),(390,844)]:
        page=browser.new_page(viewport=dict(width=w,height=h),has_touch=w==390,service_workers='block')
        page.set_default_timeout(10000)
        page.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
          localStorage.setItem('nkdb:workspace-tour:1','done')
          localStorage.setItem('nkdb.motion.v1','{"mode":"full","saveEffect":"aurora"}')""")
        page.goto(base+'/#/tools/projects')
        button=page.locator('#nk-save')
        button.wait_for()
        page.evaluate("""async()=>{await document.fonts.ready
          await Promise.allSettled(document.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished))}""")
        for key in [False,True]:
            page.evaluate("""()=>{window.anim=null
              new MutationObserver((rows,obs)=>{
                const el=document.querySelector('.nk-save-aurora')
                if(!el)return
                obs.disconnect()
                window.anim=el.getAnimations()[0]
                anim.pause()
              }).observe(document.body,{childList:true})}""")
            if key:
                x,y=w/2,h/2
                page.keyboard.press('Control+s')
            else:
                button.scroll_into_view_if_needed()
                box=button.bounding_box()
                x,y=int(box['x']+10),int(box['y']+12)
                (page.touchscreen.tap if w==390 else page.mouse.click)(x,y)
            page.wait_for_function('!!window.anim')
            samples=page.evaluate("""async ([x,y])=>{
              const el=anim.effect.target,ctx=el.getContext('2d')
              const read=(x,y)=>ctx.getImageData(x*el.width/innerWidth,y*el.height/innerHeight,1,1).data[3]
              async function frame(t){
                anim.currentTime=anim.effect.getTiming().delay+t*1200
                for(let i=0;i<3;i++)await new Promise(requestAnimationFrame)
              }
              await frame(.024)
              const start=[read(x,y),read(innerWidth/2,innerHeight/2),read(innerWidth/2,innerHeight-2)]
              await frame(.095)
              const edge=y<=Math.min(x,innerWidth-x)?read(x,2):read(x<innerWidth/2?2:innerWidth-2,y)
              const early=[edge,read(innerWidth/2,innerHeight-2),read(innerWidth/2,2)]
              await frame(.175)
              return [...start,...early,read(innerWidth/2,2),read(innerWidth/2,innerHeight-2)]
            }""",[x,y])
            print(w,key,x,y,samples,flush=True)
            assert samples[0]>230
            if key:
                assert samples[2:6]==[0,0,0,0] and min(samples[6:])>80
            else:
                assert samples[1]==0 and samples[3]>80 and samples[4]==0
            if out:page.screenshot(path=Path(out)/f"origin-{w}-{'key' if key else 'click'}.png")
            page.evaluate("anim.finish()")
            page.locator('.nk-save-aurora').wait_for(state='detached')
            assert page.locator('.nk-wave-lens,#nk-wave-filter').count()==0
        page.close()
    browser.close()
