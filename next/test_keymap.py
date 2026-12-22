"""Editor shortcuts are scoped, validated, portable and inactive while typing."""
import json, os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    b=pw.chromium.launch(channel="chrome")
    page=b.new_page(service_workers='block')
    page.set_default_timeout(9000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(os.environ['TEST_URL']+'#/tools/settings')
    page.wait_for_selector('.nk-keymap',state='attached')
    page.evaluate("document.querySelector('.nk-keymap').closest('details').open=true")
    box=page.locator('.nk-keymap')
    search=box.locator('input[type=search]')
    search.fill('designer')
    entity=box.locator('[data-shortcut="er:add-entity"]')
    entity.fill('g')
    rel=box.locator('[data-shortcut="er:add-rel"]')
    rel.fill('g')
    assert rel.input_value()==''
    search.fill('noer')
    box.locator('[data-shortcut="noer:add-col"]').fill('g')
    with page.expect_download() as download:
        box.locator('button').nth(1).click()
    exported=json.loads(download.value.path().read_text())
    assert exported['bindings']=={'er:add-entity':'g','noer:add-col':'g'},exported
    box.locator('button').nth(2).click()
    confirm=page.locator('dialog.nk-confirm')
    confirm.wait_for()
    assert page.evaluate('WS.json("shortcuts",{})')==exported['bindings']
    confirm.locator('[value=ok]').click()
    confirm.wait_for(state='detached')
    assert page.evaluate('WS.json("shortcuts",{})')=={}
    file=box.locator('input[type=file]')
    def upload(config):
        file.set_input_files(dict(name='keys.json',mimeType='application/json',buffer=json.dumps(config).encode()))
    upload(dict(format=exported['format'],bindings={'er:unknown':'j'}))
    page.wait_for_function("document.querySelector('.nk-keymap input[type=file]').files.length===0")
    assert page.evaluate('WS.json("shortcuts",{})')=={}
    upload(exported)
    page.wait_for_function('WS.json("shortcuts",{})["er:add-entity"]==="g"')
    page.keyboard.press('Escape')
    page.wait_for_selector('#modalHost .modal-backdrop',state='detached')
    page.goto(os.environ['TEST_URL']+'#/tools/er')
    page.wait_for_selector('#erCanvas')
    page.keyboard.press('Control+Alt+g')
    page.wait_for_selector('#erNodes [data-node]')
    page.wait_for_timeout(125)
    page.locator('#erTabInsp input[type=text]').first.focus()
    page.keyboard.press('Control+Alt+g')
    assert page.locator('#erNodes [data-node]').count()==1
    page.goto(os.environ['TEST_URL']+'#/tools/noer')
    page.wait_for_selector('#noerCanvas')
    page.keyboard.press('Meta+Alt+g')
    page.wait_for_function("document.querySelector('#noerCanvas [data-node],#noerCanvas [data-col]')")
    assert not errors,errors
    b.close()
    print('PASS keymap search, conflict, reset, invalid import, roundtrip, ER and noER')
