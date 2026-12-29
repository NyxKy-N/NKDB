"""Exhaust timed idle opportunities and explicitly release a real idle slot."""
import os
from playwright.sync_api import sync_playwright


with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    for action in ('resume', 'abort', 'save'):
        page = browser.new_page(viewport=dict(width=1440, height=900), service_workers='block')
        errors = []
        page.on('pageerror', lambda e: errors.append(type(e).__name__))
        page.add_init_script("""
        localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('nkdb.motion.v1','{"mode":"full","saveEffect":"aurora"}')
        Object.defineProperty(navigator,'hardwareConcurrency',{value:8})
        const request=window.requestIdleCallback, cancel=window.cancelIdleCallback
        window.probe={timeouts:0,canceled:0,warms:0,handle:null}
        new MutationObserver(list=>{
          for(const row of list)for(const e of row.addedNodes)if(e.matches?.('.nk-wave-warm'))probe.warms++
        }).observe(document,{childList:true,subtree:true})
        window.requestIdleCallback=(cb,o)=>{
          if(o?.timeout===320){
            probe.callback=cb
            return request(()=>{probe.timeouts++;cb({didTimeout:true,timeRemaining:()=>0})},{timeout:1})
          }
          if(!o&&cb===probe.callback&&!probe.released){
            if(probe.handle!==null)throw Error('duplicate idle request')
            probe.handle=-1
            probe.resume=()=>{
              if(probe.handle===null)throw Error('idle request canceled')
              probe.handle=null
              probe.released=true
              request(cb)
            }
            return -1
          }
          return request(cb,o)
        }
        window.cancelIdleCallback=id=>{
          if(id===-1){probe.canceled++;probe.handle=null}
          else cancel(id)
        }
        """)
        page.goto(os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')+'/#/tools/projects')
        page.locator('#nk-save').wait_for()
        page.wait_for_function('probe.handle===-1',timeout=6000)
        assert page.evaluate('probe.timeouts===3&&probe.warms===0')
        if action=='resume':
            page.evaluate('probe.resume()')
            page.wait_for_function("window[Symbol.for('nkdb.aurora.prepare')]===true",timeout=6000)
            assert page.evaluate('probe.warms===1')
        else:
            if action=='save':
                page.keyboard.press('Control+s')
                page.locator('.nk-save-aurora').wait_for()
            else:
                page.evaluate("window.dispatchEvent(new Event('blur'))")
            page.wait_for_function('probe.handle===null')
            assert page.evaluate('probe.canceled===1&&probe.warms===0')
        assert not errors,errors
        page.close()
        print('PASS deferred preparation',action,flush=True)
