"""From repo root: python docker/test-browser.py (Playwright and Chrome)."""
import json
import re
import sys
import subprocess
from playwright.sync_api import sync_playwright

local="--local" in sys.argv
with subprocess.Popen(
    ["node", "docker/test-webdav.cjs", "--local-browser" if local else "--browser"],
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
) as server:
    try:
        config = json.loads(server.stdout.readline())
        url = config["base"].replace("127.0.0.1", "nkdb.test")
        def check_unlinked_secret(page):
            assert page.input_value('#token') == ''
            assert not page.evaluate('token => [localStorage, sessionStorage].some(s => JSON.stringify(s).includes(token))', config['token'])

        def stop_sync(page):
            page.wait_for_function("document.querySelector('#room').readOnly && document.querySelector('#token').value === ''")
            assert not page.evaluate('token=>JSON.stringify(localStorage).includes(token)',config['token'])
            page.get_by_role('button',name=re.compile('^(Stop sync|Ferma sincronizzazione)$')).click()
            page.locator('dialog.nk-confirm[open] button[value=ok]').click()
            page.wait_for_function("!document.querySelector('#room').readOnly")
            check_unlinked_secret(page)
            page.click('[data-do="unlink"]')
            assert page.input_value('#server')=='/api/projects/'
            assert not page.input_value('#room')
            check_unlinked_secret(page)

        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome", args=[
                "--host-resolver-rules=MAP nkdb.test 127.0.0.1", "--no-proxy-server",
            ])
            for action in ["push", "pull"]:
                page = browser.new_page(viewport={"width":390,"height":844})
                page.add_init_script("localStorage.setItem('designerdb:v1:lang','it');localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
                errors=[]
                page.on("pageerror",lambda e: errors.append(str(e)))
                page.set_default_timeout(10000)
                page.goto(url + "/#/tools/projects")
                assert not page.evaluate("isSecureContext")
                page.wait_for_selector("#token", state="attached")
                page.locator("#token").evaluate("e => e.closest('details').open = true")
                page.fill("#server", url + "/api/projects/")
                page.fill("#token", config["token"])
                if action == "push":
                    page.fill("#room", "office")
                    page.evaluate('''() => {
                      WS.save('er',{model:{entities:[],relationships:[],isa:[],name:'Office'}});
                      for(const k of ['translater','noer','ra'])WS.save(k,{marker:'remote-'+k});
                    }''')
                else:
                    if local:
                        page.fill('#room','office')
                    else:
                        page.click('[data-do="davList"]')
                        page.select_option("#davFiles", "office")
                    assert page.input_value("#room") == "office"
                    page.evaluate("WS.save('notes',{text:'keep local'})")
                    page.fill('#token','invalid')
                    with page.expect_response(url+'/api/projects/office') as rejected:
                        page.click('[data-do="pull"]')
                    assert not rejected.value.ok
                    assert page.evaluate('WS.list().length===1')
                    page.fill('#token',config['token'])
                page.evaluate("location.hash='#/tools/report'")
                page.wait_for_selector('body[data-route=report]')
                assert not page.evaluate('token=>JSON.stringify(sessionStorage).includes(token)',config['token'])
                page.evaluate("location.hash='#/tools/projects'")
                page.wait_for_selector('#room')
                check_unlinked_secret(page)
                page.fill('#token',config['token'])
                page.reload()
                page.wait_for_selector('#room')
                assert page.input_value('#room')=='office'
                assert page.input_value('#server')==url+'/api/projects/'
                check_unlinked_secret(page)
                page.fill('#token',config['token'])
                assert not page.evaluate('token=>JSON.stringify(localStorage).includes(token)',config['token'])
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                with page.expect_response(lambda r:r.url==url+'/api/projects/office' and r.request.method==('POST' if action=='push' else 'GET')) as response:
                    page.click('[data-do="' + action + '"]')
                assert response.value.ok, response.value.status
                if action == "pull":
                    page.wait_for_function("JSON.parse(localStorage.getItem('deepdb:2:projects') || '[]').length > 1")
                    page.wait_for_url('**/tools/er')
                    page.wait_for_function("window.WS && WS.id!=='local'")
                    assert page.evaluate("WS.current().name==='office' && WS.get('er').model.name==='Office'")
                    assert page.evaluate("['translater','noer','ra'].every(k=>WS.get(k).marker==='remote-'+k)")
                    assert page.evaluate("async()=> (await WS.readProject('local')).data.notes.text==='keep local'")
                    page.evaluate("location.hash='#/tools/projects'")
                    page.wait_for_selector('#token')
                stop_sync(page)
                page.reload()
                page.wait_for_selector('#token',state='attached')
                assert page.input_value('#token')==''
                if action=='pull':
                    assert page.evaluate("WS.list().length===2")
                page.locator("[data-hdr-settings]").evaluate("el=>el.click()")
                guide=page.locator('.workspace-prefs details').filter(has=page.locator('.ws-guide'))
                guide.locator('summary').click()
                assert guide.locator('.ws-guide li').count()==4
                assert page.locator('.workspace-prefs').evaluate("e=>e.scrollWidth<=e.clientWidth+1")
                assert not errors,errors
                page.close()
                print("PASS",action,"draft privacy, isolated transfer, save and disconnect, 390px settings")
            # Two independent sessions, without routing or a simulated browser network.
            def connect():
                tab=browser.new_page(service_workers='block')
                tab.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
                tab.set_default_timeout(14500)
                tab.on('pageerror',lambda e: errors.append(str(e)))
                tab.on('dialog',lambda dialog:dialog.accept())
                tab.goto(url+'/#/tools/projects')
                tab.locator('#token').evaluate("e => e.closest('details').open=true")
                tab.fill('#token',config['token'])
                tab.fill('#room','office')
                tab.locator('form.ws-private + div select:has(option[value=smart])').select_option('smart')
                tab.locator('form.ws-private + div select:has(option[value=all])').select_option('all')
                tab.click('[data-do=pull]')
                tab.wait_for_url('**/tools/er')
                tab.evaluate("location.hash='#/tools/projects'")
                tab.wait_for_selector('#server-status')
                tab.locator('.nk-space-trigger + label input[type=checkbox]').check()
                tab.wait_for_function('WS.autoSaveEnabled()')
                tab.wait_for_selector('#cloud-state[data-phase=synced]', state='attached')
                assert tab.input_value('#token') == ''
                return tab
            x,y=connect(),connect()
            # The index must not fetch snapshots until a restore is requested.
            with x.expect_response(lambda r:'/nkdbi_' in r.url and r.request.method=='POST' and r.ok):
                x.evaluate("WS.snapshot('Shared test')")
            requested=[]
            y.on('request',lambda req:requested.append(req.url) if '/nkdbv_' in req.url else None)
            for client in (x,y):
                client.locator('.ws-active .ws-versions > summary').click()
                client.locator('.ws-remote-history > summary').click()
                panel=client.locator('.ws-remote-history')
                panel.get_by_text('1 / 100',exact=True).wait_for()
            assert not requested
            count=y.evaluate('WS.list().length')
            panel.get_by_text('Restore as copy',exact=True).click()
            y.wait_for_function('count=>WS.list().length===count+1',arg=count)
            assert len(requested)==1
            assert y.evaluate('WS.list().some(p=>p.name.includes("Recovered")&&p.id!==WS.id)')
            x.locator('.ws-remote-history').get_by_text('Delete shared version',exact=True).click()
            x.locator('dialog.nk-removal[open] button[value=ok]').click()
            x.locator('.ws-remote-history').get_by_text('0 / 100',exact=True).wait_for()
            assert x.evaluate("WS.pack().then(p=>p.history.some(v=>v.label==='Shared test'))")
            assert y.evaluate('WS.list().length')==count+1
            print('PASS automatic history, index-only listing, isolated restore and cloud cleanup')
            x.evaluate("WS.save('notes',{text:'first',owner:'a'})")
            y.wait_for_function("WS.get('notes')?.text==='first'")
            y.reload()
            y.wait_for_selector('#server-status')
            y.context.set_offline(True)
            y.evaluate("WS.save('notes',{text:'first',owner:'b'})")
            with x.expect_response(lambda r:r.request.method=='POST' and r.ok):
                x.evaluate("WS.save('notes',{text:'second',owner:'a'})")
            y.context.set_offline(False)
            for tab in [y,x]:
                tab.wait_for_function("WS.get('notes')?.text==='second' && WS.get('notes')?.owner==='b'")
                assert tab.input_value('#token') == ''
                assert tab.evaluate("""async token => {
                    const saved = await WS.file(WS.id+'/private-base')
                    return !!saved && !JSON.stringify(saved).includes(token) && !JSON.stringify(localStorage).includes(token)
                }""", config['token'])
            y.context.set_offline(True)
            y.evaluate("WS.save('notes',{text:'mine',owner:'b'})")
            with x.expect_response(lambda r:r.request.method=='POST' and r.ok):
                x.evaluate("WS.save('notes',{text:'theirs',owner:'b'})")
            y.context.set_offline(False)
            y.wait_for_selector('[data-conflict]:not([hidden])')
            assert y.evaluate("WS.get('notes').text==='mine'")
            y.locator('[data-conflict] button').first.click()
            y.locator('.ws-compare button.nk-close').click()
            if local:
                y.get_by_text('Replace local project',exact=True).click()
                y.locator('dialog.nk-confirm[open] button[value=ok]').click()
            else:
                y.locator('.ws-conflicts select').select_option('r')
                y.locator('.ws-conflicts').get_by_text('Save merged version',exact=True).click()
            y.wait_for_function("WS.get('notes').text==='theirs'")
            stop_sync(y)
            y.evaluate("async()=>{WS.save('notes',{text:'detached'}); await WS.saveLocal()}")
            assert y.evaluate("WS.get('notes').text==='detached'")
            with x.expect_response(lambda r:r.url==url+'/api/projects/office' and r.request.method=='GET') as refresh:
                x.evaluate("window.dispatchEvent(new Event('focus'))")
            assert refresh.value.status in (200, 304)
            x.wait_for_selector('#cloud-state[data-phase=synced]', state='attached')
            assert x.evaluate("WS.get('notes').text==='theirs'")
            assert not errors,errors
            print('PASS two-way sync, restart, offline merge, conflict resolution and disconnect')
            browser.close()
            print("PASS authorized sync, invalid token, isolated transfer of four tools, disconnect and narrow desktop settings")
    finally:
        if server.poll() is None:
            server.stdin.write("done\n")
            server.stdin.close()
        assert server.wait(timeout=10) == 0
