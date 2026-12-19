"""Local history cleanup is scoped, transactional and protects recovery points."""
from playwright.sync_api import sync_playwright
import os

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    p = browser.new_page(service_workers='block')
    p.set_default_timeout(12000)
    p.on('dialog',lambda d:d.accept())
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.goto(os.environ['TEST_URL']+'#/tools/projects')
    p.wait_for_selector('.ws-active')
    p.evaluate('''async()=>{
        WS.save('notes',{text:'keep'});
        await WS.snapshot('manual');
        const manual=(await WS.pack()).history[0];
        await WS.file(WS.id+'/history',[
            {...manual,manual:false,label:'Auto'},
            {...manual,manual:false,recovery:true,label:'rollback'},manual
        ]);
    }''')
    box=p.locator('.ws-active .ws-versions')
    box.locator(':scope > summary').click()
    p.get_by_text('Clear local autosaves',exact=True).click()
    p.wait_for_function('WS.pack().then(p=>p.history.length===2)')
    assert p.evaluate("WS.pack().then(p=>p.history.map(v=>v.label))")==['rollback','manual']
    p.wait_for_selector('.ws-active .ws-versions:not([open])',state='attached')
    box.locator(':scope > summary').click()
    p.get_by_text('Delete locally',exact=True).last.click()
    p.wait_for_function('WS.pack().then(p=>p.history.length===1)')
    assert p.evaluate("WS.pack().then(p=>p.history[0].recovery && p.data.notes.text==='keep')")
    p.evaluate('''async()=>{
        const h=await WS.file(WS.id+'/history');
        h[0].at=Date.now()-120000;
        await WS.file(WS.id+'/history',h);
    }''')
    p.reload()
    p.wait_for_selector('.ws-active')
    p.evaluate("WS.snapshot()")
    assert p.evaluate("WS.pack().then(p=>p.history.length)") == 1
    assert not errors,errors
    print('PASS local bulk and single cleanup preserve recovery point and live project')
    browser.close()
