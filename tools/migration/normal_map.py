"""Decode and compare every displacement texel with a frozen browser build."""
from playwright.sync_api import sync_playwright
from PIL import Image
from io import BytesIO
from base64 import b64decode
import os
with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser:
    for w,h in [(1440,900),(1024,768),(390,844)]:
        expected = []
        for port in [int(os.getenv("BASE_PORT","4524")),4518]:
            page = browser.new_page(viewport=dict(width=w,height=h),device_scale_factor=2,service_workers="block")
            page.add_init_script("""
              localStorage.setItem('nkdb:welcome:4','seen')
              localStorage.setItem('nkdb:workspace-tour:1','done')
              localStorage.setItem('nkdb.motion.v1','{"mode":"full","saveEffect":"aurora"}')
              window[Symbol.for('nkdb.aurora.prepare')]=()=>{}
              window.allocations=0
              const get=HTMLCanvasElement.prototype.getContext
              HTMLCanvasElement.prototype.getContext=function(...args){
                if(this.width===192&&this.height===96)allocations++
                return get.apply(this,args)
              }
            """)
            page.goto(f"http://127.0.0.1:{port}/#/tools/er")
            page.locator("#nk-save").wait_for()
            for i in [0,1]:
                if i:page.locator("#nk-save").click(force=True)
                else:page.keyboard.press("Control+s")
                page.wait_for_function("""document.querySelector('#nk-wave-filter feImage')?.hasAttribute('href')""")
                url=page.locator('#nk-wave-filter feImage').get_attribute('href')
                image=Image.open(BytesIO(b64decode(url.split(',')[1]))).convert("RGBA")
                assert image.size==(192,96)
                if port==4518:
                    assert image.tobytes()==expected[i]
                    if w==1440:assert page.evaluate("allocations")==0
                else:expected.append(image.tobytes())
                page.evaluate("dispatchEvent(new Event('blur'))")
            page.close()
        print("PASS",w,h,"two gestures, all RGBA samples")
