"""Rename a referenced table in each view, then reopen its synthetic draft."""
import os
from playwright.sync_api import sync_playwright

base = os.environ.get('TEST_URL', 'http://localhost:4174/')
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(service_workers='block', reduced_motion='reduce')
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('designerdb:v1:lang','en')""")
    page.goto(base+'#/tools/er')
    page.wait_for_selector('#erCanvas')
    page.evaluate("""()=>{
        DDB.draft.save('translater',{model:null,tables:[
            {name:'SOURCE',id:'s',attrs:['A','B','C'].map((name,i)=>({name,id:name,pk:false,fk:true,
              _fk:{table:'TARGET',column:'X',...([{}, {tableId:'t'}, {tableId:'gone',columnId:'X'}][i])}})),
              foreignKeys:[{id:'key',columns:['A','B'],refTable:'TARGET',refColumns:['X','Y']}]},
            {name:'TARGET',id:'t',attrs:['X','Y'].map(name=>({name,id:name,pk:true,fk:false}))}
        ]})
    }""")
    page.goto(base+'#/tools/translater')
    field = page.locator('[data-table-name=t]')
    for name in ('renamed','final'):
        if name == 'final':
            page.locator('.tr-view-toggle').click()
        field.fill('')
        field.press_sequentially(name)
        field.press('Enter')
        page.wait_for_function("n=>DDB.draft.load('translater').tables[1].name===n", arg=name.upper())
        page.reload()
        field.wait_for()
        state = page.evaluate("""()=>{
            const s=DDB.draft.load('translater').tables[0]
            return [...s.attrs.map(a=>a._fk.table),s.foreignKeys[0].refTable]
        }""")
        print(name, state, flush=True)
        assert state == [name.upper(),name.upper(),'TARGET',name.upper()], state
    assert not errors, errors
    browser.close()
