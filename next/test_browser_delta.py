"""Large browser recovery entries use one stable base, with isolated restoration."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    context=browser.new_context(service_workers='block')
    def projects():
        p=context.new_page()
        p.set_default_timeout(12000)
        p.goto(os.environ['TEST_URL']+'#/tools/projects')
        p.wait_for_selector('#sort')
        return p
    p=projects()
    p.evaluate("""()=>{
      window.saveFixture=name=>WS.save('er',{model:{name,entities:[],relationships:[],isas:[]},note:'A'.repeat(80000)})
      window.readFixture=()=>new Promise(resolve=>{
        const req=indexedDB.open('deepDB-studio')
        req.onsuccess=()=>{
          const d=req.result,s=d.transaction('files').objectStore('files')
          const prefix=WS.id+'/unsaved/'
          const rows=s.getAll(IDBKeyRange.bound(prefix,prefix+'\\uffff'))
          rows.onsuccess=()=>{d.close();resolve(rows.result)}
        }
      })
    }""")
    assert p.evaluate("saveFixture('old')")
    p.wait_for_selector('[data-recover-drafts]')
    p.wait_for_function("async()=> (await readFixture()).some(x=>x.text?.includes('old'))")
    p.evaluate("""()=>{
      window.oldRecovery=document.querySelector('[data-recover-drafts]')
      oldRecovery.focus()
    }""")
    assert p.evaluate("saveFixture('new')")
    p.wait_for_function("async()=> (await readFixture()).some(x=>x.middle==='new')")
    assert p.evaluate("async()=>{const a=await readFixture();return a.length===2&&a.some(x=>x.text?.includes('old'))}")
    # Wait for the next IndexedDB key read and verify that the same-count
    # update preserves the keyboard target as well as the recovery rows.
    p.evaluate("readFixture()")
    assert p.evaluate("oldRecovery.isConnected && document.activeElement===oldRecovery")
    p.close(run_before_unload=False)
    q=projects()
    q.locator('[data-recover-drafts]').click()
    # A pointer released while the sheet is still travelling can miss the button.
    q.locator('dialog.nk-drafts[open]').evaluate('d=>Promise.allSettled(d.getAnimations().map(a=>a.finished))')
    q.locator('dialog.nk-drafts[open] .nk-confirm').click()
    q.wait_for_function('WS.list().length===2')
    assert q.evaluate("WS.readProject(WS.list().find(p=>p.id!==WS.id).id).then(p=>p.data.er.model.name)")=='new'
    browser.close()
    print('PASS stable browser draft base, sparse splice, reopen and restore')
