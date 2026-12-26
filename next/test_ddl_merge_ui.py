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
    sql="CREATE TABLE p(id INT PRIMARY KEY); CREATE TABLE c(label VARCHAR(20), pid INT REFERENCES p(id) ON DELETE RESTRICT);"
    p.locator('dialog textarea').fill(sql)
    click('Preview')
    click('Add tables')
    p.locator('dialog textarea').wait_for(state='hidden')
    for cancel in (True,False):
        p.locator('.dd-file-sum').first.click()
        click('Import DDL')
        p.locator('dialog input[value=merge]').check()
        p.locator('dialog textarea').fill(sql.replace('RESTRICT','CASCADE').replace('VARCHAR(20)','VARCHAR(45)'))
        click('Preview')
        status=p.locator('dialog [role=status]')
        assert 'RESTRICT' in status.inner_text() and 'CASCADE' in status.inner_text(),status.inner_text()
        submit=p.get_by_role('button',name='Merge tables')
        assert submit.is_disabled()
        p.locator('dialog input[name=ddl-policy]').last.check()
        assert submit.is_enabled()
        p.locator('.tr-merge-items summary').click()
        choices=p.locator('select[data-merge-choice]')
        choices.last.wait_for(state='attached')
        assert choices.count()==2
        choices.first.select_option('keep',force=True)
        assert choices.last.input_value()=='incoming'
        assert not p.locator('input[name=ddl-policy]:checked').count()
        p.locator('input[name=ddl-policy]').last.check()
        assert choices.first.input_value()=='incoming'
        choices.first.select_option('keep',force=True)
        p.locator('.tr-merge-items summary').click()
        dialog=p.locator('dialog[open]').last
        for width in (390,1440):
            p.set_viewport_size(dict(width=width,height=900))
            p.wait_for_function("document.querySelector('dialog[open]').getAnimations().every(a=>a.playState!=='running')")
            assert dialog.evaluate('e=>e.scrollWidth<=e.clientWidth'),width
            if os.getenv('QUALITY') and width==390:
                p.screenshot(path=os.path.join(os.environ['QUALITY'],'merge-mobile.png'))
        if os.getenv('QUALITY'):
            p.screenshot(path=os.path.join(os.environ['QUALITY'],'merge.png'))
        if cancel: click('Cancel')
        else: submit.click()
        p.locator('dialog textarea').wait_for(state='hidden')
    def wait_rule(action):
        p.wait_for_function("a=>DDB.draft.load('translater')?.tables.some(t=>t.name==='c'&&t.attrs.some(f=>f._fk?.onDelete===a))",arg=action)
    wait_rule('CASCADE')
    p.keyboard.press('Control+z')
    wait_rule('RESTRICT')
    p.keyboard.press('Control+y')
    wait_rule('CASCADE')
    p.keyboard.press('Control+s')
    p.wait_for_function("document.querySelector('#nk-save')?.dataset.savePhase==='saved'")
    p.reload()
    p.wait_for_selector('.tr-table-name')
    assert p.evaluate("async()=>JSON.stringify((await WS.pack()).data.translater).includes('CASCADE')")
    assert p.evaluate("async()=>JSON.stringify((await WS.pack()).data.translater.tables).includes('VARCHAR(20)')")
    assert not errors,errors
    browser.close()
    print('PASS preview, cancel, individual decisions, undo, redo, save and reopen')
