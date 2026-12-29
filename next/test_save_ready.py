"""The first route-ready event can arrive before Chrome presents a frame."""
import os
from playwright.sync_api import sync_playwright

base = os.environ.get("TEST_URL", "http://localhost:4174/").rstrip("/")
with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser:
    for route in ["ra","translater","er","noer","projects","report"]:
        page = browser.new_page(service_workers="block", viewport=dict(width=1440,height=900), device_scale_factor=2)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.add_init_script("""
        localStorage.setItem("nkdb:welcome:4","seen")
        localStorage.setItem("nkdb:workspace-tour:1","done")
        localStorage.setItem("nkdb.motion.v1",JSON.stringify({mode:"full",saveEffect:"aurora"}))
        window.readyResult=null
        window.addEventListener("nk:route-ready",()=>queueMicrotask(()=>{
          window.flushes=0
          window.successToasts=[]
          const notify=DDB.ui.toast
          DDB.ui.toast=function(text,kind,...args){
            if(kind==='ok')successToasts.push(text)
            return notify.call(this,text,kind,...args)
          }
          window.tabOption=document.querySelector("#ws-tab-switch option")
          addEventListener("nkdb:flush",()=>flushes++)
          const event=new KeyboardEvent("keydown",{ctrlKey:true,key:"s",cancelable:true,bubbles:true})
          window.readyResult=[!!document.querySelector("#nk-save"),!window.dispatchEvent(event)]
        }),{once:true})
        """)
        page.goto(base+"/#/tools/"+route)
        page.wait_for_function("window.readyResult!==null")
        assert page.evaluate("readyResult")==[True,True],route
        page.wait_for_selector(".nk-save-aurora",state="attached")
        assert page.evaluate("""()=>{
          const c=document.querySelector(".nk-save-aurora")
          return c.width*c.height>=2090000 && c.getAnimations().length===1
        }"""),route
        assert page.evaluate("successToasts.length===0"),(route,page.evaluate("successToasts"))
        assert page.locator("#nk-save-state").get_attribute("role")=="status"
        assert page.evaluate("flushes") == 1, (route,page.evaluate("flushes"))
        assert page.evaluate("!tabOption || tabOption===document.querySelector('#ws-tab-switch option')"),route
        page.evaluate("dispatchEvent(new Event('blur'))")
        assert not page.locator(".nk-save-aurora,.nk-wave-lens,.nk-wave-surface").count()
        assert not errors,errors
        print("PASS",route,"before first rendering opportunity")
        page.close()
