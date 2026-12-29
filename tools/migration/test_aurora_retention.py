"""Verify that a cold save's presenter can be collected during GPU reuse."""
import os
from playwright.sync_api import sync_playwright


base = os.getenv('TEST_URL', 'http://127.0.0.1:4518/').rstrip('/')
with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    page = browser.new_page(viewport=dict(width=1440, height=900), device_scale_factor=2,
                            locale='en-US', service_workers='block')
    session = page.context.new_cdp_session(page)
    page.add_init_script("""
        localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('nkdb.motion.v1','{"mode":"full","saveEffect":"aurora"}')
        window.pool=()=>window[Symbol.for('nkdb.aurora.gpu')]
    """)
    page.goto(base + '/#/tools/er')
    page.locator('#erCanvas').wait_for()
    page.wait_for_function("""()=>!document.getAnimations().some(a=>
        a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime))
        && !window.nkMotion?.count()
        && typeof window[Symbol.for('nkdb.aurora.prepare')]!=='function'""")
    # Force only the initial condition. The new lease and its idle timer must
    # survive through the GC check, with no route changes or manual cleanup.
    page.evaluate("()=>{pool()?.close()}")
    page.keyboard.press('Control+s')
    page.wait_for_function('()=>!!pool()?.current?.receive')
    page.evaluate("""()=>{
        const owner=pool(), lease=owner.current
        if(owner.generation!==1 || lease.warm)throw Error('cold first lease required')
        window.ownerRef=new WeakRef(owner)
        window.presenterRefs=[lease.receive,lease,document.querySelector('.nk-save-aurora')]
            .map(value=>new WeakRef(value))
    }""")
    page.wait_for_function("""()=>window[Symbol.for('nkdb.aurora.timing')]?.finished===true
        && pool()?.info.state==='IDLE' && !pool().current""")
    session.send('HeapProfiler.collectGarbage')
    result = page.evaluate("""()=>({
        samePool:!!pool() && ownerRef.deref()===pool(),
        submitted:pool()?.info.frames>0,
        retained:presenterRefs.map(ref=>!!ref.deref())
    })""")
    print(result)
    assert result == dict(samePool=True, submitted=True, retained=[False, False, False])
