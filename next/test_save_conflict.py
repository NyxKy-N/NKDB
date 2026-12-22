"""Exercise the actual save button and the 412 path with an isolated DAV fixture."""
import os
from playwright.sync_api import sync_playwright

base = os.environ.get("TEST_URL","http://localhost:4174/")
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    for mode in ("manual","smart"):
        p=browser.new_page(service_workers='block',reduced_motion="reduce")
        p.add_init_script("localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('nkdb:welcome:4','seen')")
        p.set_default_timeout(10000)
        errors=[]
        p.on("pageerror",lambda e: errors.append(str(e)))
        calls=[]
        bodies=[]
        def fixture(route):
            req=route.request
            head={"access-control-allow-origin":base.rstrip('/'),"access-control-allow-headers":"authorization,depth,content-type,if-match,if-none-match",
                "access-control-allow-methods":"PROPFIND, PUT, GET","access-control-expose-headers":"ETag"}
            if req.method=='OPTIONS':
                return route.fulfill(status=204,headers=head)
            if req.method=='PROPFIND':
                return route.fulfill(status=207,headers=head,body='<multistatus xmlns="DAV:"><response><href>/files/class.nkdb</href><getetag>"1"</getetag></response></multistatus>')
            if req.url.endswith('.nkversion'):
                return route.fulfill(status=404 if req.method=='GET' else 201,headers=head)
            if req.method=='PUT':
                tag=req.headers.get("if-match")
                calls.append(tag)
                bodies.append(req.post_data_json)
                if tag=='"1"':
                    return route.fulfill(status=201,headers={**head,'ETag':'"2"'})
                if tag=='"3"':
                    return route.fulfill(status=200,headers={**head,'ETag':'"4"'})
                return route.fulfill(status=412,headers=head)
            remote={**bodies[0],"data":{**bodies[0]['data'],"report":{"text":"remote"}}}
            route.fulfill(status=200,headers={**head,'ETag':'"3"'},json=remote)
        p.route('https://dav.invalid/**',fixture)
        p.goto(base+'#/tools/projects')
        p.wait_for_selector('#nk-save')
        p.evaluate("""async()=>{WS.registry.change('local',{auto:false});WS.save('notes',{text:'initial'});await WS.saveLocal()}""")
        panel=p.locator('.nk-section').first
        panel.locator("summary").click()
        for i,v in enumerate(['QA','https://dav.invalid/files/','','fixture','fixture']):
            panel.locator("input").nth(i).fill(v)
        panel.locator('select:has(option[value=smart])').first.select_option(mode)
        panel.get_by_text("Connect and list",exact=True).click()
        panel.get_by_text("Link local project · class.nkdb",exact=True).click()
        confirm=p.locator('dialog.nk-confirm[open]')
        assert 'class.nkdb' in confirm.inner_text()
        assert not calls
        confirm.locator('button[value=ok]').click()
        p.wait_for_function("document.querySelector('[data-sync-state]').textContent.includes('Synced')")
        assert p.get_by_role('button',name="Save and upload",exact=True).count()==1
        p.evaluate("WS.save('notes',{text:'changed'})")
        p.locator('#nk-save').click()
        if mode=='manual':
            p.wait_for_function("document.querySelector('[data-sync-state]').textContent.includes('Cloud conflict')")
            assert calls==['"1"','"2"'],calls
            assert p.evaluate("!WS.get('report')")
        else:
            p.wait_for_function("WS.get('report')?.text==='remote' && document.querySelector('[data-sync-state]').textContent.includes('Synced')")
            assert calls==['"1"','"2"','"3"'],calls
            assert bodies[-1]['data']['report']['text']=='remote'
        assert p.evaluate("WS.get('notes').text==='changed' && !WS.hasUnsaved()")
        assert bodies[-1]['data']['notes']['text']=='changed'
        assert not errors,errors
        print(mode,"PASS - HTTP 412, local save and ETag guards")
        p.close()
    browser.close()
