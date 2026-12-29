"""Verify dense overview and layout preview on isolated projects."""
import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    for profile in ("fast","compatibility"):
        page=browser.new_page(service_workers="block")
        page.add_init_script("""{
          const get=HTMLCanvasElement.prototype.getContext
          HTMLCanvasElement.prototype.getContext=function(...args){
            const ctx=get.apply(this,args)
            if(args[0]==='webgl2'&&ctx&&!this.isConnected)window.lastMarkerContext=ctx
            return ctx
          }
        }""")
        errors=[];kernels=[]
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.on("response",lambda r: kernels.append(r.status) if r.url.endswith("/relax.wasm") else None)
        page.goto(os.environ["TEST_URL"]+"#/about")
        page.wait_for_selector(".release-page")
        page.evaluate("""profile=>{
          localStorage.setItem('nkdb.performance.v1',profile)
          const entities=Array.from({length:2500},(_,i)=>({id:'e'+i,name:'E'+i,x:420*(i%20),y:300*Math.floor(i/20),attributes:[],fks:[]}))
          if(!WS.save('er',{model:{name:'Profile',entities,relationships:[],isas:[]},view:{x:50,y:50,s:.35}}))throw Error('save')
          location.hash='#/tools/er'
        }""",profile)
        layer=page.locator('canvas[data-markers]').first
        layer.wait_for(state='attached',timeout=15000)
        mode=layer.get_attribute('data-markers')
        if profile=='compatibility':
            assert mode=='canvas',mode
        if mode=='webgl2':
            assert page.evaluate("""()=>{
              const ext=window.lastMarkerContext?.getExtension("WEBGL_lose_context")
              if(!ext)return false
              window.lostMarkerContext=window.lastMarkerContext
              ext.loseContext()
              return true
            }""")
            page.wait_for_selector('canvas[data-markers=canvas]',state='attached',timeout=3000)
            page.wait_for_selector('canvas[data-markers=webgl2]',state='attached',timeout=5000)
            assert page.evaluate('lastMarkerContext!==lostMarkerContext&&!lastMarkerContext.isContextLost()')
            print("PASS context loss, Canvas fallback and restored GL",flush=True)
        print(profile,mode,flush=True)
        page.locator('[data-act=layout]').first.click()
        dialog=page.locator('.nk-layout-preview')
        dialog.locator('select').select_option('smart')
        dialog.locator('button:enabled').last.wait_for()
        page.wait_for_function("document.querySelector('.nk-layout-preview button:disabled')===null")
        dialog.get_by_role('button',name='Cancel').click()
        assert page.evaluate("async()=> (await WS.pack()).data.er.model.entities.length===2500")
        assert not errors,errors
        assert (200 in kernels if profile=="fast" else not kernels),kernels
        print("layout responses",kernels,flush=True)
        page.close()
    browser.close()
