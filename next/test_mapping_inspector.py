"""A saved provenance link may be edited without renaming either side."""
import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome')
    p=b.new_page(viewport=dict(width=1440,height=900),reduced_motion='reduce',service_workers='block')
    p.set_default_timeout(9000)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','en')")
    p.goto(os.environ['TEST_URL']+'#/about')
    p.wait_for_function("location.hash==='#/changelog' && typeof window.WS?.save==='function'")
    p.evaluate("""()=>{
      const entities=['Customer','Unrelated'].map((name,i)=>({name,id:'e'+i,type:'entity',x:i*40,y:120,attributes:[{id:'a'+i,name:'Code',type:'INT'}],fks:[]}))
      if(!WS.save('er',{model:{name:'Check',entities,relationships:[],isas:[],locked:[],version:1}}))throw Error('er')
      if(!WS.save('translater',{tables:[{id:'t',name:'Client',attrs:[{id:'c',name:'Code',pk:true,_type:'INT'}]}]}))throw Error('tables')
      location.hash='#/tools/projects'
    }""")
    def manage(key):
        menu=p.locator('.ws-active .nk-manage').first
        if not menu.evaluate('e=>e.open'):
            menu.locator('summary').first.click()
        menu.locator('[data-do^="'+key+':"]').first.click()
    manage('inspectDesign')
    panel=p.locator('.nk-design-inspector')
    panel.locator('input').fill('Overlap')
    assert panel.locator('article').count()==1
    panel.get_by_text('Ignore this run',exact=True).click()
    assert not panel.locator('article').count()
    panel.get_by_text('Ignored · 1',exact=True).click()
    panel.get_by_text('Restore',exact=True).click()
    p.keyboard.press('Escape')
    panel.wait_for(state='detached')
    def pair():
        manage('dictionary')
        p.get_by_text('Model links',exact=True).click()
        box=p.locator('[data-mappings]')
        box.get_by_role('button',name='Customer',exact=True).click()
        box.get_by_role('button',name='Client',exact=True).click()
        return box
    box=pair()
    box.get_by_text('Add mapping',exact=True).click()
    box.wait_for(state='detached')
    p.reload()
    p.locator('#query').wait_for()
    table=p.evaluate("WS.get('translater').tables[0]")
    assert table['sources']==[dict(tool='er',id='e0',name='Customer')] and table['name']=='Client',table
    box=pair()
    box.get_by_text('Remove mapping',exact=True).wait_for()
    box.get_by_text('designER → translatER',exact=True).click()
    assert p.locator('dialog[open] input[type=checkbox]:checked').count()==2
    assert p.locator('dialog[open] input:not([type=checkbox])').input_value()=='Customer'
    p.keyboard.press('Escape')
    box.wait_for(state='detached')
    assert p.evaluate("WS.get('translater').tables[0]")==table
    box=pair()
    box.get_by_text('translatER → designER',exact=True).click()
    p.locator('dialog[open]').get_by_text('Apply',exact=True).click()
    p.wait_for_function("WS.get('er').model.entities[0].name==='Client'")
    assert p.evaluate("WS.get('er').model.entities[1].name")== 'Unrelated'
    manage('dictionary')
    p.get_by_text('Model links',exact=True).click()
    box=p.locator('[data-mappings]')
    for side in box.locator('section').all()[:2]:
        side.get_by_role('button',name='Client',exact=True).click()
    box.get_by_text('Remove mapping',exact=True).click()
    box.wait_for(state='detached')
    assert not p.evaluate("WS.get('translater').tables[0].sources")
    assert not errors,errors
    print('PASS spacing, ignore and restore, mapping add, reload, cancel, remove')
    b.close()
