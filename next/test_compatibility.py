"""Exercise deep field focus and non-destructive preflight through the production UI."""
import json
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 1600, 'height': 950}, service_workers='block')
    page.set_default_timeout(9000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','en')")
    page.goto(os.environ['TEST_URL'] + '#/about')
    page.wait_for_selector('.release-list summary')
    page.evaluate("""() => {
      const attributes=[{id:'a',name:'A',composite:true,children:[
        {id:'b',name:'B',composite:true,children:[{id:'c',name:'C'},{id:'d',name:'C'}]}]}]
      if (!WS.save('er',{model:{name:'Nested',entities:[
        {id:'x',name:'X',x:400,y:260,attributes,fks:[]}],relationships:[],isas:[]},
        view:{x:50,y:50,s:0.35}}))throw Error('seed')
      location.hash='#/tools/er'
    }""")
    page.wait_for_selector('#erTabs')
    if os.environ.get('NKDB_TEST_EDITION') == 'exam':
        # No model coaching in Exam. Structural checks on archive import still apply.
        assert not page.locator('#erTabs [data-tab=checks]').count()
    else:
        page.locator('#erTabs [data-tab=checks]').click()
        page.locator('#erTabChecks .cgo[data-attr-id=d]').click()
        page.wait_for_function("""()=>{
          const leaf=document.querySelector('#erAttrNodes [data-attr-id=d]').getBoundingClientRect()
          const box=document.querySelector('#erCanvas').getBoundingClientRect()
          return Math.abs(leaf.x+leaf.width/2-box.x-box.width/2)<20 &&
            Math.abs(leaf.y+leaf.height/2-box.y-box.height/2)<20
        }""")
    page.evaluate("location.hash='#/tools/projects'")
    page.locator('.ws-cards .ws-fold summary').first.click()
    page.locator('[data-do^="diagnose:"]').first.click()
    report = page.locator('.nk-compatibility')
    assert '4 fields' in report.inner_text(), report.inner_text()
    page.keyboard.press('Escape')
    report.wait_for(state='detached')
    before = page.evaluate('WS.get("er").model')
    archive = page.evaluate('WS.pack()')
    archive['data']['er']['model']['entities'].append({'id':'x', 'name':'Duplicate'})
    archive['name']='<b>Legacy</b>'
    with page.expect_file_chooser() as picker:
        page.locator('[data-do=import]').first.click()
    picker.value.set_files({'name':'test.deepdb','mimeType':'application/json','buffer':json.dumps(archive).encode()})
    assert 'Duplicate identifier' in report.inner_text()
    assert report.locator('b').count() == 0
    page.keyboard.press('Escape')
    report.wait_for(state='detached')
    assert page.locator('.ws-cards article').count()==1
    assert page.evaluate('WS.get("er").model')==before
    assert not errors,errors
    browser.close()
    print('PASS nested issue focus, compatibility scan and safe cancellation')
