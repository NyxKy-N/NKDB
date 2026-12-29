"""Compare the actual painted editor and GPU bitmap at identical save times."""
from io import BytesIO
from pathlib import Path
import os
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

settled=True
dark=os.getenv("GPU_VISUAL_DARK")=="1"
explicit_theme=os.getenv("GPU_VISUAL_THEME")
if explicit_theme is not None and explicit_theme not in ("light","dark"):
    raise ValueError("GPU_VISUAL_THEME must be light or dark")
if explicit_theme and not os.getenv("GPU_VISUAL_DIR"):
    raise ValueError("Select a fresh output directory for an explicit theme")
mismatches=[]
out = Path("test-results/refactor5")/os.environ.get("GPU_VISUAL_DIR","three-visual-dark" if dark else "three-visual")
out.mkdir(parents=True, exist_ok=not explicit_theme)
ports = {"before":os.environ.get("BASE_PORT","4523"), "after":os.environ.get("AFTER_PORT","4518")}
times = (0,187.5,375,750,843.75,850,875,900,925,975,1050,1125,1250,1450,1650,1850,2050)
with sync_playwright() as pw:
    browser = None
    for route in ["er", "ra"]:
        original = {}
        for variant, port in ports.items():
            if variant=="before" and (out/f"{route}-before-2050.png").exists():
                for ms in times:
                    original[ms]=Image.open(out/f"{route}-before-{ms}.png").convert("RGB")
                continue
            # The repeat study must compare the first render in two separate
            # processes. A fresh BrowserContext still shares Chrome's GPU process.
            if browser is None or explicit_theme:
                if browser is not None:
                    browser.close()
                browser = pw.chromium.launch(channel="chrome")
            p = browser.new_page(viewport={"width":1440,"height":900}, device_scale_factor=2,
                                 locale="en",color_scheme="dark", service_workers="block")
            errors = []
            p.on("pageerror", lambda e:errors.append(str(e)))
            p.add_init_script("""
              localStorage.setItem("nkdb:welcome:4","seen")
              localStorage.setItem("nkdb:workspace-tour:1","done")
              localStorage.setItem("nkdb.motion.v1",JSON.stringify({mode:"full",saveEffect:"aurora"}))
              window[Symbol.for("nkdb.aurora.prepare")]=()=>{}
            """)
            p.goto(f"http://127.0.0.1:{port}/#/tools/{route}")
            p.locator("#nk-save").wait_for()
            if explicit_theme:
                # Match the legacy OS preference, overriding only the app theme.
                p.evaluate("dark=>DDB_BOOT.theme({auto:false,dark,contrast:false})",explicit_theme=="dark")
                p.wait_for_function("!document.documentElement.classList.contains('theme-switching')")
                theme_state="""()=>{const r=document.documentElement
                  return [r.dataset.theme,getComputedStyle(r).colorScheme,r.classList.contains('ws-dark'),
                    r.classList.contains('ws-contrast'),matchMedia('(prefers-color-scheme: dark)').matches]}"""
                expected=[explicit_theme,explicit_theme,explicit_theme=="dark",False,True]
                actual=p.evaluate(theme_state)
                print("theme",route,variant,browser.version,actual,flush=True)
                assert actual==expected,(actual,expected)
            elif dark:
                p.evaluate("DDB_BOOT.theme({dark:true,contrast:false})")
                assert p.evaluate("document.documentElement.dataset.theme==='dark'")
            p.evaluate("""async()=>{
              await document.fonts.ready
              await Promise.allSettled(document.getAnimations().filter(a=>Number.isFinite(a.effect.getComputedTiming().endTime)).map(a=>a.finished))
              new MutationObserver((items,o)=>{
                const c=document.querySelector(".nk-save-aurora")
                if(!c)return
                o.disconnect()
                window.canvasEl=c
                window.wave=c.getAnimations()[0]
                window.press=document.documentElement.getAnimations().find(a=>a.id==="nk-save-rebound")
                wave.pause()
                press.pause()
              }).observe(document.body,{childList:true})
            }""")
            p.keyboard.press("Control+s")
            p.wait_for_function("!!window.wave && !!window.press")
            p.evaluate("Promise.all([wave.ready,press.ready]).then(()=>true)")
            if settled:
                # The checkmark and shortcut HUD have clocks independent of
                # the paused sweep. Compare the full page after they retire.
                p.locator('#nk-save[data-save-phase="idle"]').wait_for()
                p.locator("#toastHost > *").first.wait_for(state="detached")
                p.wait_for_function("""!document.getAnimations().some(a=>
                    a.playState==='running' && Number.isFinite(a.effect.getComputedTiming().endTime))""")
            for ms in times:
                digest = p.evaluate("""async t=>{
                  wave.currentTime=t
                  press.currentTime=Math.min(1125,t)
                  for(let i=0;i<4;i++)await new Promise(requestAnimationFrame)
                  const c=canvasEl
                  // Freeze the live DOM at the reference time. Replace just the
                  // compatibility seek bitmap with an exact-time GPU sample.
                  // This harness never submits a page image to the worker.
                  if(window.nkMotion.diagnostics&&t>850&&t<2050){
                    const pool=window[Symbol.for("nkdb.aurora.gpu")]
                    if(!pool?.current?.available)throw Error('GPU unavailable')
                    const bitmap=await new Promise((resolve,reject)=>{
                      const lease=pool.current,previous=lease.receive
                      const id=100000+t,progress=(t-850)/1200
                      const timer=setTimeout(()=>fail('GPU seek timed out'),10000)
                      function restore(){clearTimeout(timer);lease.receive=previous}
                      function fail(message){restore();reject(Error(message))}
                      lease.receive=data=>{
                        if(data.id!==id||data.t!==progress||!data.bitmap||!lease.available){
                          data.bitmap?.close()
                          fail('GPU seek reply does not match request at '+t)
                          return
                        }
                        restore()
                        resolve(data.bitmap)
                      }
                      // The frozen pool returned void after posting. Both versions
                      // must deliver the exact bitmap before a frame can pass.
                      try{
                        if(lease.send(id,progress)===false)fail('GPU seek rejected at '+t)
                      }catch(error){restore();reject(error)}
                    })
                    const ctx=c.getContext("2d")
                    ctx.save();ctx.resetTransform();ctx.globalAlpha=1;ctx.globalCompositeOperation="copy"
                    ctx.drawImage(bitmap,0,0);ctx.restore();bitmap.close()
                    await new Promise(requestAnimationFrame)
                  }

                  if(!c.isConnected||wave.playState!=='paused'||press.playState!=='paused'||
                     wave.currentTime!==t||press.currentTime!==Math.min(1125,t))
                    throw Error('Unstable paused clocks at '+t+' ms: '+[wave.currentTime,press.currentTime])
                  return [c.width,c.height,getComputedStyle(document.documentElement).scale,
                          getComputedStyle(c).opacity,wave.currentTime,press.currentTime,
                          window.nkMotion.diagnostics&&t>850&&t<2050?'gpu-seek':'native']
                }""", ms)
                if explicit_theme:
                    actual=p.evaluate(theme_state)
                    assert actual==expected,(route,variant,ms,actual,expected)
                    print("sample",route,variant,ms,digest,flush=True)
                # The capture command can span several compositor frames. Keep
                # the original capture options, but verify the sampled interval
                # at both ends instead of trusting the pre-capture clock alone.
                p.evaluate("window.shotFocus=document.activeElement")
                data=p.screenshot(path=out/f"{route}-{variant}-{ms}.png")
                after=p.evaluate("""() => {
                    if(!canvasEl.isConnected||wave.playState!=='paused'||press.playState!=='paused'||
                       document.activeElement!==window.shotFocus||document.hidden)
                        throw Error('Paused save lost its surface, clock, visibility or focus during capture')
                    delete window.shotFocus
                    return [canvasEl.width,canvasEl.height,getComputedStyle(document.documentElement).scale,
                            getComputedStyle(canvasEl).opacity,wave.currentTime,press.currentTime]
                }""")
                assert after==digest[:6],(route,variant,ms,"capture changed",digest,after)
                if explicit_theme:
                    actual=p.evaluate(theme_state)
                    assert actual==expected,(route,variant,ms,actual,expected)
                frame=Image.open(BytesIO(data)).convert("RGB")
                assert frame.size==(2880,1800),(route,variant,ms,frame.size)
                if variant=="before":
                    original[ms]=frame
                else:
                    delta=ImageChops.difference(frame,original[ms])
                    delta.save(out/f"{route}-diff-{ms}.png")
                    print(route,ms,digest,"difference",delta.getbbox(),delta.getextrema(),flush=True)
                    if (ms<=850 or ms==2050) and delta.getbbox():mismatches.append((route,ms,delta.getbbox()))
            p.evaluate("window.dispatchEvent(new Event('blur'))")
            assert not p.locator(".nk-save-aurora,.nk-wave-lens,.nk-wave-surface").count()
            assert not errors,errors
            p.close()
    if browser is not None:
        browser.close()

assert not mismatches,mismatches
