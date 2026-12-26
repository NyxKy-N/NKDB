import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    p=browser.new_page(service_workers='block',viewport={'width':1440,'height':900})
    p.set_default_timeout(6000)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','en')")
    url=os.environ['TEST_URL']
    p.goto(url+'#/tools/translater')
    p.wait_for_function('()=>!!window.DDB?.setSqlUnlocked')
    p.evaluate('DDB.setSqlUnlocked(true)')
    def click(text):
        p.get_by_text(text,exact=True).first.click()
    p.locator('.dd-file-sum').first.click()
    click('Import DDL')
    sql="-- keep\nCREATE TABLE t(id INTEGER PRIMARY KEY, label VARCHAR(20) DEFAULT 'abc');\nCREATE VIEW v AS SELECT label FROM t;"
    p.locator('dialog textarea').fill(sql)
    click('Preview')
    click('Add tables')
    p.locator('dialog textarea').wait_for(state='hidden')
    p.locator('.dd-file-sum').first.click()
    click('SQLite · 4NF')
    with p.expect_download() as event:
        click('Export preserving SQL')
    assert event.value.path().read_bytes()==sql.encode()
    print('PASS original DDL bytes')
    p.keyboard.press('Escape')
    p.goto(url+'#/tools/ra')
    p.locator('[data-tab=expr]').click()
    click('Edit expression')
    field=p.locator('[data-ra-input]')
    field.fill('SELECT id FROM R WHERE id=1')
    click('SQL → RA')
    assert 'π' in field.input_value()
    click('RA → SQL')
    assert 'SELECT id FROM R' in p.locator('[data-ra-preview]').inner_text()
    click('Estimated rows and indexes')
    p.get_by_label('Estimated rows and indexes',exact=True).fill('{"R":{"rows":5000,"indexes":["id"]}}')
    click('Optimize preview')
    assert 'INDEX SEEK' in p.locator('[data-ra-preview]').inner_text()
    field.fill('WITH RECURSIVE x(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM x WHERE n<4) SELECT n FROM x ORDER BY n')
    for _ in range(3):
        click('SQL → RA')
        assert 'μ[' in field.input_value()
        assert 'Set columns manually' not in p.locator('[data-ra-preview]').inner_text()
        click('RA → SQL')
        sql=p.locator('[data-ra-preview]').inner_text()
        assert sql.count('WITH RECURSIVE')==1
        field.fill(sql)
    assert not errors,errors
    browser.close()
    print('PASS RA and index plan')
