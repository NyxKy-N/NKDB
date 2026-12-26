"""Restore a deleted field and coordinates together, keeping other edits."""
from playwright.sync_api import sync_playwright
import os

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    p=browser.new_page(viewport=dict(width=1440,height=900),service_workers='block',reduced_motion='reduce')
    p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
    p.set_default_timeout(10000)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.goto(os.environ['TEST_URL']+'#/tools/projects')
    p.locator('#sort').wait_for()
    p.evaluate("""async()=>{
      function save(x,y,ids){
        const attributes=ids.map(id=>({id,name:id,type:'INT'}))
        if(!WS.save('er',{model:{name:'Check',entities:[{id:'one',name:'Box',x,y,attributes,fks:[]}],relationships:[],isas:[]}}))throw Error('save')
      }
      save(10,20,['first','second','third'])
      await WS.snapshot('Saved order')
      save(50,90,['first','third'])
    }""")
    box=p.locator('.ws-active details.ws-versions').first
    box.locator('summary').first.click()
    box.locator('[data-do^="diff:"]').first.click()
    for kind,text in [('edit','/x'),('remove','second')]:
        box.locator('[data-change='+kind+']').filter(has_text=text).first.locator('[data-pick-change]').check()
    batch=box.locator('[data-restore-selection]').first
    batch.click()
    p.locator('dialog.nk-confirm button[value=cancel]').click()
    read='WS.get("er").model.entities[0]'
    assert p.evaluate(read+'.x')==50 and len(p.evaluate(read+'.attributes'))==2
    batch.click()
    p.locator('dialog.nk-confirm button[value=ok]').click()
    p.wait_for_function(read+'.x===10')
    p.reload()
    p.locator('#sort').wait_for()
    e=p.evaluate(read)
    assert e['y']==90 and [a['id'] for a in e['attributes']]==['first','second','third'],e
    assert not errors,errors
    print('PASS selected restore, cancel, sibling order, untouched coordinate and reload')
    browser.close()
