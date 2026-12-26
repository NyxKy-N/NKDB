"""Stable object identity, literal multiline values and full, paginated history."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    page=browser.new_page(service_workers='block')
    page.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
    page.set_default_timeout(12000)
    page.goto(os.environ['TEST_URL']+'#/tools/projects')
    page.wait_for_selector('#sort')
    page.evaluate("""async()=>{
      const store=(key,data)=>{if(!WS.save(key,data))throw Error(key)}
      const rows=Array.from({length:28},(_,i)=>({id:'e'+i,name:'Old '+i}))
      store('er',{model:{entities:rows}})
      store('translater',{tables:[{id:'t',name:'a'}]})
      store('ra',{model:{nodes:[{id:'a'},{id:'b'}]}})
      store('noer',{model:{collections:[{id:'c',optional:null}]}})
      await WS.snapshot('review')
      store('er',{model:{entities:[{id:'new',name:'inserted'},...rows.map(r=>({...r,name:'New '+r.id}))]}})
      store('translater',{tables:[{id:'t',name:'<b>literal</b>'}]})
      store('ra',{model:{nodes:[{id:'b'},{id:'a'}]}})
      store('noer',{model:{collections:[{id:'c',optional:'null'}]}})
    }""")
    box=page.locator('.ws-active details.ws-versions').first
    box.locator('summary').first.click()
    box.locator('[data-do^="diff:"]').first.click()
    diff=box.locator('[data-diff]').first
    field=diff.locator('input[type=search]')
    assert diff.locator('[aria-live]').inner_text()=='32 / 32'
    diff.locator('button').last.click()
    assert diff.locator('[data-change]').count()==12
    field.fill('New e27')
    assert diff.locator('[data-change]').count()==1
    assert 'Old 27' in diff.inner_text()
    field.fill('')
    tool=diff.locator('select').first
    tool.select_option('ra')
    assert diff.locator('[data-change=move]').count()==1
    tool.select_option('translater')
    assert '<b>literal</b>' in diff.inner_text() and not diff.locator('pre b').count()
    tool.select_option('noer')
    assert '"null"' in diff.inner_text()
    tool.select_option('er')
    diff.locator('select').last.select_option('add')
    assert diff.locator('[data-change]').count()==1
    print('PASS four-tool history, stable identity, reorder, filters, pagination, literals')
    browser.close()
