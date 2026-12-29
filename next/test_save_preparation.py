"""Exercise the actual save shortcut in a fresh, isolated full-motion context."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    page = browser.new_page(service_workers='block', viewport={'width': 1440, 'height': 900})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("""
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
    """)
    page.goto(os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')+'/#/tools/projects')
    page.locator('#nk-save').wait_for()
    page.evaluate("""async()=>{
      WS.registry.change('local',{auto:false})
      WS.save('notes',{text:'held write'})
      window.samples=[]
      new MutationObserver(list=>{
        for(const row of list)for(const e of row.addedNodes)if(e.matches?.('.nk-save-aurora')){
          const timing=window[Symbol.for('nkdb.aurora.timing')]
          samples.push({persisted:timing.persisted,confirmed:timing.confirmed,mounted:timing.mounted,
            stroke:nkMotion.diagnostics().owners.includes('animejs')})
        }
      }).observe(document.body,{childList:true})
      await new Promise(resolve=>navigator.locks.request('nkdb:catalog',()=>new Promise(release=>{
        window.unlockSave=release
        resolve()
      })))
    }""")
    page.keyboard.press('Control+s')
    page.wait_for_function("document.querySelector('#nk-save').dataset.savePhase==='saving'")
    assert page.evaluate("""()=>!samples.length&&WS.hasUnsaved()&&
      !document.querySelector('.nk-save-aurora,[data-nk-saved]')&&
      !nkMotion.diagnostics().owners.includes('animejs')""")
    page.evaluate("unlockSave()")
    for n in (1, 2):
        if n == 2:
            page.keyboard.press('Control+s')
        page.wait_for_function("n=>samples.length===n",arg=n)
        sample = page.evaluate("samples.at(-1)")
        assert sample['stroke'] and sample['persisted']<=sample['confirmed']<=sample['mounted'],sample
        page.wait_for_function("""()=>!document.querySelector('.nk-save-aurora')&&
          !nkMotion.diagnostics().owners.includes('animejs')&&!WS.hasUnsaved()""")
    assert page.evaluate("""()=>samples.length===2&&JSON.parse(
      localStorage.getItem(DDB.draft.key('notes'))).data.text==='held write'""")
    assert not errors,errors
    print('PASS held write, real confirmation order, first check, replay and release')
