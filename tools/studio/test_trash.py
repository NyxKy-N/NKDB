import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome')
    p=b.new_page(service_workers='block')
    p.set_default_timeout(6000)
    p.on('dialog',lambda d:d.accept())
    p.goto(os.environ['TEST_URL']+'#/tools/projects')
    p.wait_for_selector('#sort')
    pid=p.evaluate("WS.create('Trash demo',{format:'deepDB/2',data:{notes:{text:'preserved'}}},null)")
    p.reload()
    p.wait_for_selector('#sort')
    def trash():
        p.locator('[data-do="trash:'+pid+'"]').evaluate('e=>e.click()')
        p.wait_for_function('id=>WS.list().find(x=>x.id===id).deleted',arg=pid)
        p.select_option('#sort','trash')
    trash()
    assert not p.locator('[data-do^="purge:"]').count()
    p.locator('[data-do="trash:'+pid+'"]').click()
    assert p.evaluate('async id=>(await WS.readProject(id)).data.notes.text',pid)=='preserved'
    trash()
    p.evaluate('id=>WS.meta({deletedAt:Date.now()-31*86400000},id)',pid)
    p.select_option('#sort','trash')
    p.locator('[data-do^="purge:"]').click()
    p.wait_for_function('id=>!WS.list().some(x=>x.id===id)',arg=pid)
    assert p.evaluate('async id=>!(await WS.readProject(id)).data.notes',pid)
    print('PASS 30-day protection, restore and permanent deletion')
    b.close()
