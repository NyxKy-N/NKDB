"""A local reusable entity must survive reload and receive fresh IDs."""
import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome')
    p=b.new_page(service_workers='block',viewport={'width':1500,'height':920})
    p.set_default_timeout(10000)
    p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','en')")
    def respond(value):
        field=p.locator('dialog[open] input:not([type=search])').last
        field.fill(value)
        field.press('Enter')
        field.wait_for(state='detached')
    p.goto(os.environ['TEST_URL']+'#/tools/er')
    p.locator('[data-act=add-entity]').first.click()
    p.locator('[data-act=add-attr-sel]').first.click()
    p.locator('[data-board=tools]').click()
    p.get_by_text('Save selection',exact=True).click()
    respond('Reusable')
    p.locator('.nk-components').wait_for()
    p.locator('.nk-components button').last.click()
    p.evaluate("WS.snapshot('seed')")
    p.reload()
    p.locator('[data-board=tools]').click()
    p.get_by_text('Components',exact=True).click()
    panel=p.locator('.nk-components')
    panel.get_by_text('Duplicate',exact=True).click()
    assert panel.get_by_text('Rename',exact=True).count()==2
    panel.get_by_role('button',name='Favorite',exact=True).first.click()
    panel.get_by_role('button',name='Category',exact=True).first.click()
    respond('Example group')
    panel.get_by_role('button',name='Example group',exact=True).wait_for()
    panel.locator('input[type=search]').fill('example group')
    assert panel.get_by_text('Rename',exact=True).count()==1
    panel.locator('input[type=search]').fill('')
    panel.get_by_text('Rename',exact=True).last.click()
    respond('Reusable clone')
    panel.get_by_role('button',name='Reusable clone · 1',exact=True).wait_for()
    panel.locator('input[type=search]').fill('clone')
    assert panel.get_by_text('Rename',exact=True).count()==1
    p.locator('.nk-components button').first.click()
    p.wait_for_function("document.querySelectorAll('#erNodes [data-node]').length===2")
    rows=p.evaluate("()=>{dispatchEvent(new Event('nkdb:flush'));return WS.get('er').model.entities}")
    assert rows[0]['id']!=rows[1]['id'] and rows[0]['attributes'][0]['id']!=rows[1]['attributes'][0]['id']
    b.close()
    print('PASS component persistence and fresh entity/field IDs')
