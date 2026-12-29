"""Compare the actual painted editor and unscaled RGBA at identical save times."""
from io import BytesIO
from pathlib import Path
import os, sys
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

settled="--settled" in sys.argv
out = Path("test-results/refactor5")/("save-settled" if settled else "save-visual")
out.mkdir(parents=True, exist_ok=True)
ports = {"before":os.environ.get("BASE_PORT","4521"), "after":os.environ.get("AFTER_PORT","4518")}
times = (750, 970, 1150, 1390, 1870)
with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser:
    for route in ["er", "ra"]:
        original = {}
        for variant, port in ports.items():
            p = browser.new_page(viewport={"width":1440,"height":900}, device_scale_factor=2,
                                 locale="en",color_scheme="dark", service_workers="block")
            errors = []
            p.on("pageerror", lambda e:errors.append(str(e)))
            p.add_init_script("""
              localStorage.setItem("nkdb:welcome:4","seen")
              localStorage.setItem("nkdb:workspace-tour:1","done")
              localStorage.setItem("nkdb.motion.v1",JSON.stringify({mode:"full"}))
              window[Symbol.for("nkdb.aurora.prepare")]=()=>{}
            """)
            p.goto(f"http://127.0.0.1:{port}/#/tools/{route}")
            p.locator("#nk-save").wait_for()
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
                  const pixels=c.getContext("2d").getImageData(0,0,c.width,c.height)
                  const hash=await crypto.subtle.digest("SHA-256",pixels.data)
                  return [c.width,c.height,Array.from(new Uint8Array(hash))]
                }""", ms)
                data=p.screenshot(path=out/f"{route}-{variant}-{ms}.png")
                frame=Image.open(BytesIO(data)).convert("RGB")
                if variant=="before":
                    original[ms]=(digest,frame)
                else:
                    ref,old=original[ms]
                    delta=ImageChops.difference(frame,old)
                    print(route,ms,"same rim",ref==digest,"screen difference",delta.getbbox(),flush=True)
                    assert ref==digest,(route,ms,"RGBA")
            p.evaluate("window.dispatchEvent(new Event('blur'))")
            assert not p.locator(".nk-save-aurora,.nk-wave-lens,.nk-wave-surface").count()
            assert not errors,errors
            p.close()
