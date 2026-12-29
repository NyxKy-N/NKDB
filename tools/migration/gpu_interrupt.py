"""Cold/warm takeover, resize and background recovery. Only isolated Chrome data."""
from playwright.sync_api import sync_playwright
base="http://127.0.0.1:4518/#/tools/"
with sync_playwright() as pw,pw.chromium.launch(channel="chrome") as b:
    ctx=b.new_context(viewport=dict(width=1440,height=900),device_scale_factor=2,service_workers="block")
    ctx.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
      window.stats=()=>nkMotion.diagnostics().gpu
      window.mounted=0
      window.Worker=class extends Worker{
        set onmessage(handler){
          super.onmessage=handler && (event=>{
            handler.call(this,event)
            if(event.data.state==='COMPILING'&&!window.takeover){
              window.takeover={at:stats().created,state:stats().state}
              dispatchEvent(new KeyboardEvent('keydown',{key:'s',ctrlKey:true,cancelable:true,bubbles:true}))
            }
          })
        }
      }
      new MutationObserver(list=>{
        for(const row of list)for(const e of row.addedNodes)if(e.matches?.('.nk-save-aurora'))mounted++
      }).observe(document,{subtree:true,childList:true})
    """)
    errors=[]
    def create(route):
        page=ctx.new_page()
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.goto(base+route)
        page.locator('#nk-save').wait_for()
        return page
    def save(p,reason):
        before=p.evaluate("mounted")
        p.keyboard.press("Control+s")
        p.wait_for_function("document.querySelector('.nk-save-aurora')?.dataset.backend==='three'")
        assert p.evaluate("mounted")==before+1
        print(reason,p.evaluate("[devicePixelRatio,innerWidth,stats().epoch,stats().frames]"),flush=True)
    p=create("er")
    p.wait_for_function("!!window.takeover",polling=100)
    p.wait_for_function("document.querySelector('.nk-save-aurora')?.dataset.backend==='three'")
    print("takeover timestamps",p.evaluate("[takeover,stats().created]"))
    assert p.evaluate("takeover.state==='COMPILING'&&takeover.at===stats().created")
    print("PASS takeover while compiling",flush=True)
    for i in range(4):p.keyboard.press("Control+s")
    p.locator('.nk-save-aurora').wait_for(state="detached")
    assert p.evaluate("mounted")==1
    print("PASS rapid feedback count",flush=True)
    p.wait_for_function("stats().state==='DISPOSED'",polling=250,timeout=75000)
    save(p,"after idle disposal")
    p.set_viewport_size(dict(width=1024,height=768))
    p.wait_for_function("stats().state==='DISPOSED'")
    save(p,"after resize")
    cd=ctx.new_cdp_session(p)
    cd.send('Emulation.setDeviceMetricsOverride',dict(width=1024,height=768,deviceScaleFactor=1.25,mobile=False))
    p.locator('.nk-save-aurora').wait_for(state='detached')
    save(p,"after DPR change")
    assert p.locator('.nk-save-aurora').evaluate("e=>e.width===1280&&e.height===960")
    cd.send('Page.setWebLifecycleState',{'state':'frozen'})
    cd.send('Page.setWebLifecycleState',{'state':'active'})
    p.bring_to_front()
    p.locator('.nk-save-aurora').wait_for(state='detached')
    save(p,"after page lifecycle resume")
    p.goto(base+'ra')
    p.locator('#raCanvas').wait_for()
    save(p,"after route change")
    p.close()
    ctx.add_init_script("window.takeover={}")
    second=create("report")
    save(second,"new tab")
    second.close()
    assert not errors,errors
    print("PASS stable process interruptions and new tab")
