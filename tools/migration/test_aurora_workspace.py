"""A completed save can prime other editors without extending the GL lease."""
import os
from playwright.sync_api import sync_playwright


base = os.getenv('TEST_URL', 'http://127.0.0.1:4518/').rstrip('/')
with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    page = browser.new_page(viewport=dict(width=1440, height=900), device_scale_factor=2,
                            service_workers='block')
    errors = []
    page.on('pageerror', lambda e: errors.append(type(e).__name__))
    page.add_init_script("""
        localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('nkdb.motion.v1','{"mode":"full","saveEffect":"aurora"}')
        Object.defineProperty(navigator,'hardwareConcurrency',{value:8})
        Object.defineProperty(navigator,'deviceMemory',{value:8})
        window.pool=()=>window[Symbol.for('nkdb.aurora.gpu')]
        window.prepared=()=>window[Symbol.for('nkdb.aurora.prepare')]
        window.probe={warm:0,ack:0,closed:0}
        new MutationObserver(list=>{
          for(const row of list)for(const e of row.addedNodes)
            if(e.matches?.('.nk-wave-warm'))probe.warm++
        }).observe(document,{childList:true,subtree:true})
        const Native=Worker
        window.Worker=class extends Native{
          constructor(url,...args){
            super(url,...args)
            if(!String(url).includes('aurora-gpu'))return
            this.addEventListener('message',e=>{
              if(e.data.state==='DISPOSED')probe.ack++
            })
            this.terminate=()=>{probe.closed++;super.terminate()}
          }
        }
    """)
    page.goto(base + '/#/tools/er')
    page.locator('#erCanvas').wait_for()
    page.locator('#nk-save').wait_for()
    # Isolate route reuse from the separate cold-start test. Let the first
    # route settle. A speculative pass can be skipped on a busy machine.
    page.wait_for_function("""()=>typeof prepared()!=='function' && !nkMotion.count()
        && !document.getAnimations().some(a=>a.playState==='running' &&
          Number.isFinite(a.effect?.getComputedTiming().endTime))""")
    page.keyboard.press('Control+s')
    page.wait_for_function("""()=>pool()?.info.state==='IDLE' && pool().info.frames>0
        && !pool().current && prepared()===true""")
    page.evaluate("""()=>{window.saved=pool().info.created;probe.warm=probe.closed=probe.ack=0}""")
    for route, selector in [('projects', '#sort'), ('translater', '#trSrc')]:
        page.goto(base + '/#/tools/' + route)
        page.locator(selector).wait_for()
        page.locator('#nk-save').wait_for()
        page.wait_for_function("""()=>prepared()===true && !nkMotion.count() &&
          !document.getAnimations().some(a=>a.playState==='running' &&
            Number.isFinite(a.effect?.getComputedTiming().endTime))""")
        assert page.evaluate('pool()?.info.created===saved && !pool().current')
    page.wait_for_function('()=>!pool()', timeout=80000)
    result = page.evaluate('probe')
    print(result, errors)
    assert result == dict(warm=0, ack=1, closed=1) and not errors
