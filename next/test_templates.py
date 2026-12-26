"""Project template library creates isolated models and reopens custom copies."""
import json,os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome')
    p=b.new_page(service_workers='block',viewport={'width':1400,'height':920})
    p.set_default_timeout(12000)
    p.add_init_script("window.showSaveFilePicker=undefined;localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','en')")
    p.goto(os.environ['TEST_URL']+'#/tools/projects')
    launch=p.locator('[data-do=templates]')
    launch.click()
    box=p.locator('.nk-templates')
    box.wait_for()
    assert box.locator('details').count()==12
    box.locator('input[type=search]').fill('Library')
    box.locator('summary').click()
    box.locator('[data-template=star]').click()
    with p.expect_download() as downloaded:
        box.locator('[data-template=export]').click()
    original=json.loads(downloaded.value.path().read_text())
    box.locator('[data-template=create]').click()
    prompt=p.locator('dialog[open]:not(.nk-templates) form')
    prompt.locator('input').fill('Example')
    prompt.locator('button[value=ok]').click()
    p.wait_for_selector('#erCanvas')
    p.wait_for_function("WS.get('er')?.model?.entities.length===3")
    model=p.evaluate("WS.get('er').model")
    ids={n['id'] for n in model['entities']}
    assert not ids.intersection(n['id'] for n in original['data']['er']['model']['entities'])
    assert len(model['relationships'])==2 and all(q['entityId'] in ids for rel in model['relationships'] for q in rel['participants'])
    p.evaluate("location.hash='#/tools/projects'")
    p.wait_for_selector("#sort")
    launch.click()
    box.wait_for()
    # Leaving the editor materializes defaults for optional diagram fields.
    normalized = p.evaluate("WS.get('er').model")
    assert {n['id'] for n in normalized['entities']} == ids
    box.locator('[data-template=save]').click()
    prompt.locator('input').fill('Example')
    prompt.locator('button[value=ok]').click()
    box.locator('summary').filter(has_text='Example').first.wait_for()
    p.reload()
    launch.click()
    box.locator('input[type=search]').fill('Example')
    box.locator('summary').first.click()
    box.locator('[data-template=remove]').first.click()
    p.locator('dialog[open]:not(.nk-templates) button[value=ok]').click()
    box.locator('summary').first.wait_for(state='detached')
    with p.expect_file_chooser() as picker:
        box.locator('[data-template=import]').click()
    picker.value.set_files(downloaded.value.path())
    prompt.locator('input').fill('Example')
    prompt.locator('button[value=ok]').click()
    box.locator('summary').first.wait_for()
    p.reload()
    launch.click()
    box.locator('input[type=checkbox]:not(fieldset input)').check()
    box.locator('summary').filter(has_text='Library').wait_for()
    assert box.locator('summary').count() == 1
    box.locator('input[type=checkbox]:not(fieldset input)').uncheck()
    box.locator('input[type=search]').fill('Example')
    box.locator('summary').first.click()
    assert box.locator('.ws-preview span').all_text_contents() == [
        e['name'] for e in original['data']['er']['model']['entities']
    ]
    assert p.evaluate("WS.get('er').model") == normalized
    b.close()
    print('PASS 12 templates, fresh IDs and references, local library, export and import')
