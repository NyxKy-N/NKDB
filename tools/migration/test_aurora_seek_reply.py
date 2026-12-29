"""Rewind the actual save clock as an in-flight bitmap arrives, before presentation."""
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
        window.probe={presented:false,terminated:false}
        const transfer=ImageBitmapRenderingContext.prototype.transferFromImageBitmap
        ImageBitmapRenderingContext.prototype.transferFromImageBitmap=function(image){
          if(image && image===window.obsolete)probe.presented=true
          return transfer.call(this,image)
        }
        const draw=CanvasRenderingContext2D.prototype.drawImage
        CanvasRenderingContext2D.prototype.drawImage=function(image,...params){
          if(image===window.obsolete)probe.presented=true
          return draw.call(this,image,...params)
        }
        window.Worker=class extends Worker{
          constructor(url,...params){
            const gpu=String(url).endsWith('aurora-gpu.js')
            if(!mode.startsWith('gpu') && gpu)throw Error('CPU fallback test')
            super(url,...params)
            if(!/aurora-(gpu|worker)\.js$/.test(String(url)))return
            if(gpu!==mode.startsWith('gpu'))return
            this.addEventListener('message',e=>{
              if(probe.injected||!e.data.bitmap||e.data.t<.15)return
              const rim=document.querySelector('.nk-save-aurora')
              const wave=rim?.getAnimations()[0]
              if(!wave||wave.playState!=='running')return
              probe.injected=e.data.t
              window.obsolete=e.data.bitmap
              if(mode.endsWith('messageerror')){
                e.stopImmediatePropagation()
                e.data.bitmap.close()
                const state=new MutationObserver(()=>{
                  if(rim.dataset.backend==='canvas'){
                    probe.fallback=true
                    state.disconnect()
                  }
                })
                state.observe(rim,{attributes:true,attributeFilter:['data-backend']})
                this.dispatchEvent(new MessageEvent('messageerror'))
                probe.immediate=probe.terminated
              }else{
                wave.currentTime=900
                probe.rewound=wave.currentTime
              }
              requestAnimationFrame(()=>{probe.closed=obsolete.width===0;probe.stopped=probe.terminated})
            },true)
          }
          terminate(){
            if(probe.injected)probe.terminated=true
            super.terminate()
          }
        }
    """.replace("MODE", mode))
    p.goto(os.getenv("TEST_URL", "http://127.0.0.1:4174").rstrip("/") + "/#/tools/er")
    p.locator("#erCanvas").wait_for()
    if mode.startswith("gpu"):
        p.wait_for_function("nkMotion.diagnostics().gpu?.state==='READY'")
    p.keyboard.press("Control+s")
    p.wait_for_function("probe.injected && probe.closed!==undefined")
    p.wait_for_function("!document.querySelector('.nk-save-aurora')")
    result = p.evaluate("probe")
    print(mode, result, errors, flush=True)
    p.context.close()
    return (not errors and result["closed"] and not result["presented"]
            and (result["immediate"] and result["stopped"] and result.get("fallback") if mode.endswith("messageerror") else
                 result["rewound"] < 850 + 1200 * result["injected"]))


if __name__ == "__main__":
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as chrome:
        results = [check(chrome, mode) for mode in ("gpu", "cpu", "messageerror", "gpu-messageerror")]
        assert all(results), results
