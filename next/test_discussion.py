"""Nested validation, per-author editing and reply preservation."""
from playwright.sync_api import sync_playwright
import os
with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome')
    p=b.new_page(viewport={'width':1550,'height':930},service_workers='block')
    p.set_default_timeout(12000)
    p.goto(os.environ['TEST_URL']+'#/about')
    p.wait_for_selector('.release-page')
    p.evaluate("""()=>{
      WS.set('nickname','Ada')
      const a={id:'a',name:'Address',composite:true,children:[{id:'one',name:'City'},{id:'two',name:'CITY'}]}
      WS.save('er',{model:{name:'Check',entities:[{id:'e',name:'Customer',x:200,y:200,attributes:[a],fks:[]}],relationships:[],isas:[]}})
      location.hash='#/tools/er'
    }""")
    p.locator('[data-tab=checks]').click()
    p.locator('#erTabChecks .cgo[data-attr-id=two]').click()
    p.locator('[data-board=tools]').click()
    p.get_by_text('Add note',exact=True).click()
    field=p.locator('dialog[open] input:not([type=search])').last
    field.fill('Question')
    field.press('Enter')
    field.wait_for(state='detached')
    p.locator('.ws-note').first.click()
    dialog=p.locator('.nk-discussion')
    def act(label):
        dialog.get_by_role('button',name=label,exact=True).first.click()
    dialog.locator('textarea').fill('Keep me')
    act('Reply')
    act('Edit')
    p.locator('.nk-comment-edit textarea').fill('Updated')
    p.locator('.nk-comment-edit button').click()
    dialog.get_by_text('Updated',exact=True).wait_for()
    act('All comments')
    dialog.locator('select').last.select_option('done')
    assert not dialog.get_by_text('Ada · Updated').count()
    dialog.locator('select').last.select_option('open')
    dialog.get_by_text('Ada · Updated').click()
    act('Delete')
    p.locator('dialog[open].nk-confirm .btn--danger').click()
    dialog.get_by_text('Keep me',exact=True).wait_for()
    act('Close')
    p.evaluate("dispatchEvent(new Event('nkdb:flush'))")
    rows=p.evaluate("WS.get('er').model.annotations")
    assert rows[0]['fieldId']=='two' and rows[1]['parentId']==rows[0]['id'],rows
    p.evaluate("WS.set('commentIdentity','someone-else')")
    p.reload()
    p.locator('.ws-note').first.click()
    assert dialog.get_by_role('button',name='Edit',exact=True).count()==0
    assert dialog.get_by_role('button',name='Delete',exact=True).count()==0
    b.close()
    print('PASS nested issue, field comment, filter, edit, reply, deletion and owner controls')
