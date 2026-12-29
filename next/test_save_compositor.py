"""A live editor lens follows the WAAPI timebase, including seeks and cleanup."""
import os
from playwright.sync_api import sync_playwright

base = os.environ.get("TEST_URL","http://localhost:4174/").rstrip("/")
with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser:
    for route in ["er", "ra", "noer", "translater"]:
        page = browser.new_page(viewport={"width":1440,"height":900}, device_scale_factor=2,service_workers="block")
        errors = []
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.set_default_timeout(10000)
        page.add_init_script("""
        localStorage.setItem("nkdb:welcome:4","seen")
        localStorage.setItem("nkdb:workspace-tour:1","done")
        localStorage.setItem("nkdb.motion.v1",JSON.stringify({mode:"full",saveEffect:"aurora"}))
        Object.defineProperty(navigator,'hardwareConcurrency',{value:8})
        window[Symbol.for('nkdb.aurora.prepare')]=()=>{}
        window.paired=null
        const animate=Element.prototype.animate
        Element.prototype.animate=function(frames,options){
          const a=animate.call(this,frames,options)
          if(a.id==='nk-save-refraction'){
            window.lens=this
            window.glow=document.querySelector('.nk-save-aurora').getAnimations()[0]
            // Two pending null start times are not proof of synchrony.
            Promise.all([a.ready,glow.ready]).then(()=>{
              window.paired=[a.startTime!=null && a.startTime===glow.startTime,
                a.effect.getTiming().duration,frames.length]
              glow.pause()
              glow.currentTime=1150
            })
          }
          return a
        }
        """)
        page.goto(base+"/#/tools/"+route)
        page.locator("#nk-save").wait_for()
        page.keyboard.press("Control+s")
        page.wait_for_function("!!paired")
        same, duration, count = page.evaluate("paired")
        assert page.evaluate("lens.style.willChange==='transform, opacity'"),route
        assert same and duration==1432 and count>=181,(route,same,duration,count)
        page.wait_for_function("""!lens.getAnimations().length&&getComputedStyle(lens).opacity==='1'
          && getComputedStyle(lens).backdropFilter.includes('nk-wave-filter')""")
        page.evaluate("glow.currentTime=1550")
        page.wait_for_function("getComputedStyle(lens).backdropFilter==='none'")
        page.evaluate("glow.currentTime=1110")
        page.wait_for_function("getComputedStyle(lens).opacity==='1'")
        page.evaluate("dispatchEvent(new Event('blur'))")
        assert page.evaluate("""!document.querySelector('.nk-save-aurora,.nk-wave-lens,#nk-wave-filter')
          && !lens.style.willChange && !lens.isConnected
          && !document.getAnimations().some(a=>a.id.startsWith('nk-save-'))""")
        assert not errors,errors
        print("PASS",route,"shared timebase, live crest, seek, reverse, cleanup")
        page.close()
