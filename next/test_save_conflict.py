"""Exercise the actual save button and the 412 path with an isolated DAV fixture."""
import os
from playwright.sync_api import sync_playwright

base = os.environ.get("TEST_URL","http://localhost:4174/")
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    for mode in ("stale","disconnect","manual","smart","restart","switch"):
        ctx=browser.new_context(service_workers='block',reduced_motion="reduce")
        p=ctx.new_page()
        p.add_init_script("localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('nkdb:welcome:4','seen')")
        p.set_default_timeout(10000)
        errors=[]
        p.on("pageerror",lambda e: errors.append(str(e)))
        calls=[]
        bodies=[]
        identities=[]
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
                identities.append(req.headers.get('authorization'))
                calls.append(tag)
                bodies.append(req.post_data_json)
                if tag=='"1"':
                    return route.fulfill(status=201,headers={**head,'ETag':'"2"'})
                if mode in ('restart','switch') and tag=='"2"':
                    if calls.count(tag)==1:
                        return route.fulfill(status=503,headers=head)
                    return route.fulfill(status=200,headers={**head,'ETag':'"3"'})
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
        panel.locator('select:has(option[value=smart])').first.select_option('smart' if mode=='smart' else 'manual')
        panel.get_by_text("Connect and list",exact=True).click()
        panel.get_by_text("Link local project · class.nkdb",exact=True).click()
        confirm=p.locator('dialog.nk-confirm[open]')
        assert 'class.nkdb' in confirm.inner_text()
        assert not calls
        confirm.locator('button[value=ok]').click()
        p.wait_for_function("document.querySelector('[data-sync-state]').textContent.includes('Synced')")
        assert p.get_by_role('button',name="Save and upload",exact=True).count()==1
        if mode in ('stale','disconnect'):
            panel.get_by_role('button',name='Stop sync',exact=True).click()
            confirm.wait_for()
            if mode=='stale':
                # Another window commits a new binding before its BroadcastChannel
                # notification reaches the window that is displaying the dialog.
                other=p.context.new_page()
                other.goto(base+'#/tools/projects')
                other.wait_for_selector('#nk-save')
                other.evaluate("""async()=>{const key=WS.id+'/dav-v2',row=await WS.file(key)
                  if(!row?.uid)throw Error('Missing fixture')
                  await WS.file(key,{...row,uid:'other-binding'})}""")
            confirm.locator('button[value=ok]').click()
            p.wait_for_function("document.querySelector('.nk-section > p[role=status]').textContent!=='…'")
            enabled=p.evaluate("WS.json('dav-active-'+WS.id,false)")
            preserved=p.evaluate("async()=> (await WS.file(WS.id+'/dav-v2'))?.uid==='other-binding'")
            assert enabled==preserved==(mode=='stale'),(enabled,preserved)
            if mode=='stale':
                other.close()
            else:
                assert p.evaluate("async()=> !(await WS.file(WS.id+'/dav-v2'))&&!NKStorage.isLinked()")
            assert not errors,errors
            print(mode,"PASS - binding identity at disconnect")
            ctx.close()
            continue
        p.evaluate("WS.save('notes',{text:'changed'})")
        p.locator('#nk-save').click()
        if mode=='manual':
            p.wait_for_function("document.querySelector('[data-sync-state]').textContent.includes('Cloud conflict')")
            assert calls==['"1"','"2"'],calls
            assert p.evaluate("!WS.get('report')")
            p.reload()
            p.wait_for_function("window.NKStorage?.uploadState?.()==='conflict'")
            p.locator('#nk-save[data-upload-pending]').wait_for()
            assert calls==['"1"','"2"'],calls
        elif mode in ('restart','switch'):
            p.locator('#nk-save[data-upload-pending]').wait_for()
            assert p.evaluate("NKStorage.uploadState()==='failed'")
            assert calls==['"1"','"2"'],calls
            history=p.evaluate("async()=> (await WS.pack()).history.length")
            owner=p.evaluate("NKStorage.uploadOwner()")
            p.goto(base+'#/tools/report')
            p.locator('body[data-route=report] #nk-save[data-upload-pending]').wait_for()
            p.goto(base+'#/tools/projects')
            p.locator('body[data-route=projects] #nk-save[data-upload-pending]').wait_for()
            p.reload()
            p.locator('#nk-save[data-upload-pending]').wait_for()
            assert p.evaluate("NKStorage.uploadState()==='failed'")
            assert p.evaluate("WS.get('notes').text==='changed' && !WS.hasUnsaved()")
            if mode=='switch':
                panel.locator("summary").click()
                for i,v in enumerate(['QA','https://dav.invalid/files/','','other','fixture']):
                    panel.locator("input").nth(i).fill(v)
                panel.locator('select:has(option[value=smart])').first.select_option('manual')
                panel.get_by_text("Connect and list",exact=True).click()
                panel.get_by_text("Link local project · class.nkdb",exact=True).click()
                assert calls==['"1"','"2"'],calls
                confirm.locator('button[value=ok]').click()
                p.wait_for_function("prior=>NKStorage.uploadOwner()!==prior&&NKStorage.isLinked()",arg=owner)
            else:
                p.locator('#nk-save').click()
            p.wait_for_function("window.NKStorage?.uploadState?.()==='synced'&&!document.querySelector('#nk-save[data-upload-pending]')")
            assert calls==['"1"','"2"','"1"' if mode=='switch' else '"2"'],calls
            assert identities[0] and identities[0]==identities[1] and identities[2]
            assert (identities[1]!=identities[2])==(mode=='switch')
            assert p.evaluate("async()=> (await WS.pack()).history.length")==history
            p.reload()
            p.wait_for_function("window.NKStorage?.uploadState?.()==='synced'")
            assert not p.locator('#nk-save[data-upload-pending]').count()
        else:
            p.wait_for_function("WS.get('report')?.text==='remote' && document.querySelector('[data-sync-state]').textContent.includes('Synced')")
            assert calls==['"1"','"2"','"3"'],calls
            assert bodies[-1]['data']['report']['text']=='remote'
        assert p.evaluate("WS.get('notes').text==='changed' && !WS.hasUnsaved()")
        assert bodies[-1]['data']['notes']['text']=='changed'
        assert not errors,errors
        print(mode,"PASS - local save, reload, retry and ETag guards" if mode!='smart' else "PASS - HTTP 412 smart merge")
        ctx.close()
    browser.close()
