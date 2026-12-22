"""Confirm once, check pointer dismissal, and ensure the previous route cannot commit."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

base=os.getenv("TEST_URL","http://localhost:4174/").rstrip('/')+'/'
out=Path(os.getenv("NKDB_EVIDENCE","test-results/commands"))
out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    p=browser.new_page(viewport=dict(width=1440,height=900),service_workers="block")
    p.set_default_timeout(6200)
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('designerdb:v1:lang','en')
      localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')""")
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.on('console',lambda e: errors.append(e.text) if e.type=='error' else None)
    dialog=p.locator('dialog.nk-removal')
    def pending(button):
        button.click()
        dialog.wait_for()
        assert dialog.count()==1
    def accept():
        dialog.locator('[value=ok]').click()
        dialog.wait_for(state='detached')
    try:
        p.goto(base+'#/tools/translater')
        p.locator('.tr-table-name').first.fill('Customer')
        entry=p.locator('.tr-attr-input').first
        entry.fill('id, name')
        entry.press('Enter')
        chips=p.locator('.tr-chip')
        p.wait_for_function("document.querySelectorAll('.tr-chip').length===2")
        chips.last.click()
        pending(p.locator('#trMenu [data-chip-act=del]'))
        assert chips.count()==2
        accept()
        assert chips.count()==1
        tables=p.locator('[data-del-table]')
        count=tables.count()
        pending(tables.first)
        p.mouse.click(10,10)
        dialog.wait_for(state='detached')
        assert tables.count()==count
        pending(tables.first)
        p.wait_for_timeout(340)
        p.screenshot(path=out/'table.png')
        accept()
        assert tables.count()==count-1
        print("PASS translatER attribute, cancel outside and delete table",flush=True)
        p.goto(base+'#/tools/noer')
        p.locator('[data-act=add-col]').first.click()
        fields=p.locator('[data-act=del-field]')
        p.locator('[data-act=add-field]').last.click()
        fields.last.wait_for()
        before=fields.count()
        assert before>=2
        pending(fields.last)
        assert fields.count()==before
        accept()
        assert fields.count()==before-1
        collections=p.locator('.noer-node')
        count=collections.count()
        pending(p.locator('[data-act=del-col]').last)
        p.wait_for_timeout(350)
        p.screenshot(path=out/'collection.png')
        accept()
        assert collections.count()==count-1
        print("PASS noER field, delete collection",flush=True)
        p.locator('[data-act=add-col]').first.click()
        count=collections.count()
        pending(p.locator('[data-act=del-col]').last)
        p.evaluate("location.hash='#/tools/projects'")
        p.wait_for_selector('#sort')
        assert p.locator('[data-nk-removing],dialog.nk-removal').count()==0
        p.goto(base+'#/tools/noer')
        collections.first.wait_for()
        assert collections.count()==count
        assert not errors,errors
        print("PASS route cancellation and saved collection",flush=True)
    except Exception:
        print(errors,flush=True)
        p.screenshot(path=out/'editor-failure.png')
        raise
    finally:
        browser.close()
