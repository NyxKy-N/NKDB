"""A three-level legacy attribute must survive editing, undo and reopening."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    p = browser.new_page(service_workers='block', viewport={'width': 1600, 'height': 900})
    p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
    p.set_default_timeout(6000)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(os.environ['TEST_URL'] + '#/about')
    p.wait_for_selector('.release-list summary')
    p.evaluate("""()=>{
      const attributes=[{id:'a',name:'A',composite:true,children:[
        {id:'b',name:'B',composite:true,children:[{id:'c',name:'C'}]}]}]
      if(!WS.save('er',{model:{name:'Nested',entities:[
        {id:'x',name:'X',x:400,y:260,attributes,fks:[]}],relationships:[],isas:[]},
        view:{x:50,y:50,s:1}}))throw Error('seed')
      location.hash='#/tools/er'
    }""")
    leaf = p.locator('#erAttrNodes [data-attr-id=c]')
    leaf.wait_for()
    leaf.dblclick()
    p.keyboard.press('Control+a')
    p.keyboard.type('Street')
    p.keyboard.press('Enter')
    leaf.click()
    p.locator('[data-act=attr-card][data-attr-id=c]').select_option('multi1')
    p.locator('[data-act=del-child][data-child-id=c]').click()
    p.locator('dialog.nk-removal .btn--danger').click()
    leaf.wait_for(state='detached')
    p.locator('[data-act=undo]').first.click()
    leaf.wait_for()
    for reopen in (False, True):
        if reopen:
            p.reload()
            leaf.wait_for()
        p.wait_for_function("""async ()=>{
          const model=(await WS.pack()).data.er.model
          const c=model.entities[0].attributes[0].children[0].children?.[0]
          return c?.id==='c' && c.name==='Street' && c.multi && c.min===1
        }""")
    assert not errors, errors
    browser.close()
    print('PASS nested import, edit, cardinality, delete, undo, pack and reload')
