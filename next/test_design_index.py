"""Production browser regression for nested fields, source IDs and scoped renames."""
from playwright.sync_api import sync_playwright
import os
from pathlib import Path

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width':1440,'height':900},service_workers='block')
    page.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
    page.set_default_timeout(6000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(os.environ['TEST_URL']+'#/tools/er')
    page.wait_for_selector('#erCanvas')
    page.evaluate('location.hash="#/about"')
    page.wait_for_selector('.release-page h1')
    assert page.url.endswith('#/changelog')
    page.evaluate("""()=>{
      let i=0
      const uid=()=>String(++i)
      const model={entities:[{id:'e',name:'A',attributes:[{id:'a',name:'Code',type:'INT',extra:'ok'}]}],relationships:[],isas:[],extra:{v:1}}
      const normalized=nkModels.er(model,uid)
      if(!normalized.extra||normalized.entities[0].attributes[0].extra!=='ok')throw Error('extensions')
      const no=nkModels.noer({collections:[{id:'doc',fields:[{type:'object',children:[{type:'object',children:[{type:'ref',ref:'x'}]}]}]},{id:'x',fields:[]}]},()=>({}),uid)
      const child=no.collections[0].fields[0].children[0].children[0]
      if(!child.id)throw Error('nested ID')
      nkFields.removeCollection(no,'x')
      if(child.ref||no.collections[0].fields[0].children[0].children[0]!==child)throw Error('removed reference field')
      WS.save('er',{model})
      WS.save('translater',{tables:[{id:'ta',name:'A',attrs:[{id:'fa',name:'Code',pk:true,sources:[{tool:'er',id:'a',name:'Code'}]}]},
        {id:'tb',name:'B',attrs:[{id:'fb',name:'Code',fk:true,_fk:{tableId:'ta',columnId:'fa',table:'A',column:'Code'}},{id:'desc',name:'Title'}]}]})
      location.hash='#/tools/projects'
    }""")
    page.locator('.ws-cards .nk-manage > summary').first.click()
    page.locator('[data-do^="dictionary:"]').first.click()
    sheet=page.locator('dialog[open]').last
    sheet.get_by_text('Rename',exact=True).first.click()
    sheet.locator('input[type=checkbox]').last.check()
    sheet.locator('input:not([type=checkbox])').fill('Number')
    folder=Path(__file__).resolve().parents[1]/'test-results/design'
    folder.mkdir(exist_ok=True,parents=True)
    page.screenshot(path=str(folder/'rename.png'))
    sheet.get_by_text('Apply',exact=True).click()
    page.wait_for_function("()=>WS.get('er').model.entities[0].attributes[0].name==='Number'",timeout=5000)
    tables=page.evaluate("WS.get('translater').tables")
    assert tables[0]['attrs'][0]['name']=='Number'
    assert tables[1]['attrs'][0]['name']=='Code'
    assert tables[1]['attrs'][0]['_fk']['column']=='Number'
    page.evaluate("location.hash='#/tools/translater'")
    toggle=page.get_by_role('button',name='Table view',exact=True)
    toggle.click()
    assert page.locator('.nk-columns tbody tr').count()==3
    assert 'A.Number' in page.locator('.nk-columns').last.inner_text()
    page.screenshot(path=str(folder/'table.png'))
    page.locator('.nk-columns [data-chip=fb]').click()
    page.locator('[data-chip-act=bind-fk]').click()
    assert page.locator('dialog[open] [name=column]').input_value()=='fa'
    page.screenshot(path=str(folder/'fk.png'))
    page.keyboard.press('Escape')
    page.locator('dialog[open]').wait_for(state='detached')
    page.locator('.nk-columns [data-chip=fb]').click()
    page.locator('[data-chip-act=dependencies]').click()
    page.locator('dialog[open] textarea').fill('Code → Title')
    page.get_by_role('button',name='Analyze',exact=True).click()
    page.wait_for_function('''()=>document.querySelector('dialog[open] [role=status]')?.innerText.includes('Candidate keys')''')
    page.keyboard.press('Escape')
    page.locator('dialog[open]').wait_for(state='detached')
    toggle.click()
    assert page.locator('[data-chip=fb]').count()==1
    assert not errors,errors
    browser.close()
    print('PASS source-linked rename, preserved unrelated field and nested reference')
