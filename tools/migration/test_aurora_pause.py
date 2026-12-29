"""Pause on the exact clock tick sent to a Worker. Use isolated synthetic data."""
import os
from playwright.sync_api import sync_playwright


def check(browser, mode):
    p = browser.new_page(viewport={"width": 1280, "height": 800}, service_workers="block")
    p.set_default_timeout(12000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script(r"""
        localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('nkdb.motion.v1','{"mode":"full","saveEffect":"aurora"}')
        window.mode='MODE'
        window.probe={}
        window.Worker=class extends Worker{
          constructor(url,...params){
            const gpu=String(url).endsWith('aurora-gpu.js')
            if(mode==='cpu'&&gpu)throw Error('CPU fallback test')
            super(url,...params)
            this.checkPause=mode==='gpu'?gpu:String(url).endsWith('aurora-worker.js')
          }
          postMessage(data,...params){
            super.postMessage(data,...params)
            if(!this.checkPause||probe.time||!(data?.t>.15))return
            const rim=document.querySelector('.nk-save-aurora')
            const wave=rim?.getAnimations()[0]
            const backend=mode==='gpu'?'three':'canvas-worker'
            if(!wave||wave.playState!=='running'||rim.dataset.backend!==backend)return
            probe.time=wave.currentTime
            wave.pause()
            wave.currentTime=probe.time
            requestAnimationFrame(()=>requestAnimationFrame(()=>{
              probe.frozen=wave.currentTime===probe.time&&wave.playState==='paused'
              probe.presenter=rim.dataset.backend
              wave.play()
              requestAnimationFrame(function follow(){
                if(!rim.isConnected)return
                if(rim.dataset.backend===backend)probe.resumed=true
                else requestAnimationFrame(follow)
              })
            }))
          }
        }
    """.replace('MODE', mode))
    p.goto(os.getenv("TEST_URL", "http://127.0.0.1:4174").rstrip("/") + "/#/tools/projects")
    p.locator("#nk-save").wait_for()
    if mode == "gpu":
        p.wait_for_function("nkMotion.diagnostics().gpu?.state==='READY'")
    p.keyboard.press("Control+s")
    p.wait_for_function("probe.frozen!==undefined")
    p.wait_for_function("!document.querySelector('.nk-save-aurora')")
    result = p.evaluate("probe")
    print(mode, result, errors, flush=True)
    p.context.close()
    return not errors and result["frozen"] and result["presenter"] == "canvas" and result.get("resumed")


if __name__ == "__main__":
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as chrome:
        results = [check(chrome, mode) for mode in ("gpu", "cpu")]
        assert all(results), results
