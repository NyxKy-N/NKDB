import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    page=browser.new_page(service_workers='block')
    page.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
    page.set_default_timeout(7000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(os.environ['TEST_URL']+'#/tools/projects')
    page.wait_for_selector('#sort')
    page.evaluate("""async()=>{
      const save=(x,y)=>WS.save('er',{model:{name:'Example',entities:[{id:'one',name:'A/B',x,y,attributes:[{id:'code',type:'INT',name:'id'}]}],relationships:[],isas:[]}})
      save(10,20)
      await WS.snapshot('review')
      save(50,90)
    }""")
    box=page.locator('.ws-active details.ws-versions').first
    box.locator('summary').first.click()
    box.locator('[data-do^="diff:"]').first.click()
    box.locator('[data-change=edit]').filter(has_text='/x').first.locator('[data-restore-value]').click()
    page.locator('dialog.nk-confirm button[value=ok]').click()
    page.wait_for_function('()=>WS.get("er").model.entities[0].x===10',timeout=4000)
    assert page.evaluate('WS.get("er").model.entities[0].y')==90
    page.locator('.ws-cards .nk-manage > summary').first.click()
    page.locator('[data-do^="dictionary:"]').first.click()
    sheet=page.locator('dialog[open]').last
    sheet.get_by_text('Domain',exact=True).click()
    sheet.locator('label').filter(has_text='Name').first.locator('input').fill('Identifier')
    sheet.locator('input[type=checkbox]').first.check()
    sheet.get_by_text('Preview',exact=True).click()
    sheet.get_by_text('Apply',exact=True).click()
    page.wait_for_function("()=>WS.get('er').model.domains?.length===1",timeout=5000)
    model=page.evaluate("WS.get('er').model")
    assert model['entities'][0]['attributes'][0]['domainId']==model['domains'][0]['id']
    assert not errors,errors
    print('PASS selective restore by stable ID, untouched sibling, domain binding')
    browser.close()
