"""Use a fresh profile and synthetic tables to exercise both constraints entry points."""
import os
from playwright.sync_api import expect, sync_playwright

base = os.getenv('TEST_URL', 'http://localhost:4174/')
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    p = browser.new_page(service_workers='block', reduced_motion='reduce', viewport={'width': 1440, 'height': 900})
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('designerdb:v1:lang','en')""")
    p.goto(base+'#/tools/er')
    p.wait_for_selector('#erCanvas')
    p.evaluate("""()=>{
        DDB.setSqlUnlocked(true)
        DDB.draft.save('translater',{model:null,tables:[
            {name:'SOURCE',id:'s',attrs:['A','B','C'].map(name=>({name,id:name,pk:false,fk:false}))},
            {name:'TARGET',id:'t',attrs:['X','Y'].map(name=>({name,id:name,pk:true,fk:false}))}
        ]})
    }""")
    p.goto(base+'#/tools/translater')
    dialog = p.locator('dialog.tr-constraints-dialog[open]')
    for column_view in (False, True):
        if column_view:
            p.locator('.tr-view-toggle').click()
        p.locator('[data-tr-constraints=s]').click()
        expect(dialog).to_have_count(1)
        chips = dialog.locator('.tr-con-chip-name')
        expect(chips).to_have_count(0)
        dialog.get_by_role('button', name='Add index').click()
        dialog.locator('select[aria-label="Add column to index"]').select_option('B')
        expect(chips).to_have_text(['A', 'B'])
        dialog.locator('button[aria-label="Move down"]').first.click()
        expect(chips).to_have_text(['B', 'A'])
        pill = dialog.locator('.tr-con-pill', has_text='C')
        pill.click()
        expect(pill).to_have_attribute('aria-pressed', 'true')
        dialog.locator('.tr-con-tab').nth(3).click()
        dialog.get_by_role('button', name='Add Foreign Key').click()
        pairs = dialog.locator('.tr-con-fk-pair')
        expect(pairs).to_have_count(2)
        dialog.get_by_role('button', name='Add column pair').click()
        expect(pairs).to_have_count(3)
        pairs.last.locator('button[aria-label="Remove pair"]').click()
        expect(pairs).to_have_count(2)
        pairs.first.locator('button[aria-label="Move down"]').click()
        expect(pairs.first.locator('select[aria-label="Source column"]')).to_have_value('B')
        pairs.first.locator('button[aria-label="Move down"]').click()
        dialog.get_by_role('button', name='Apply' if column_view else 'Cancel', exact=True).click()
        expect(dialog).to_have_count(0)
    p.wait_for_function("""()=>{
        const table=DDB.draft.load('translater').tables[0]
        return table._indexes?.[0]?.columns.join(',')==='B,A'
            && table._indexes[0].include.join(',')==='C'
            && table.foreignKeys?.[0]?.columnIds.join(',')==='A,B'
            && table.foreignKeys[0].refColumnIds.join(',')==='X,Y'
    }""")
    assert not errors, errors
    print('translatER constraints passed in both views')
    browser.close()
