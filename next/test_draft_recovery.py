"""Unconfirmed writes survive a renderer exit without replacing another tab."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    context=browser.new_context(service_workers='block')
    context.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
    def projects():
        p=context.new_page()
        p.set_default_timeout(12000)
        p.goto(os.environ['TEST_URL']+'#/tools/projects')
        p.wait_for_selector('#sort')
        return p
    p=projects()
    assert p.evaluate("WS.save('er',{model:{name:'unsaved',entities:[],relationships:[],isas:[]}})")
    p.wait_for_selector('[data-recover-drafts]')
    p.close(run_before_unload=False)
    q=projects()
    q.locator('[data-recover-drafts]').click()
    # A pointer released while the sheet is still travelling can miss the button.
    q.locator('dialog.nk-drafts[open]').evaluate('d=>Promise.allSettled(d.getAnimations().map(a=>a.finished))')
    q.locator('dialog.nk-drafts[open] .nk-confirm').click()
    q.wait_for_function('WS.list().length===2')
    assert q.evaluate("WS.readProject(WS.list().find(p=>p.id!==WS.id).id).then(p=>p.data.er.model.name)")=='unsaved'
    assert q.evaluate("WS.get('er').model.name")=='unsaved'
    assert q.evaluate("WS.save('er',{model:{name:'newer',entities:[],relationships:[],isas:[]}})")
    q.wait_for_function("document.querySelector('[data-recover-drafts]')?.textContent.endsWith('(2)')")
    q.evaluate("WS.snapshot('confirm only this window')")
    q.wait_for_function("document.querySelector('[data-recover-drafts]')?.textContent.endsWith('(1)')")
    q.locator('[data-recover-drafts]').click()
    q.locator('dialog.nk-drafts[open]').evaluate('d=>Promise.allSettled(d.getAnimations().map(a=>a.finished))')
    q.locator('dialog.nk-drafts[open] .nk-discard').click()
    q.locator('dialog.nk-removal .btn--danger').click()
    q.wait_for_function("!document.querySelector('dialog p button')")
    assert q.evaluate("WS.get('er').model.name")=='newer'
    assert q.evaluate("WS.save('er',{model:{name:'unconfirmed',entities:[],relationships:[],isas:[]}})")
    other=projects()
    assert other.evaluate("WS.save('er',{model:{name:'concurrent',entities:[],relationships:[],isas:[]}})")
    assert q.evaluate("WS.snapshot('stale').then(()=>0,e=>e.status)")==412
    assert other.evaluate("WS.get('er').model.name")=='concurrent'
    print('PASS per-window recovery, restore copy, checkpoint and discard isolation')
    browser.close()
