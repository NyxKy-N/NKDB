"""Verify one visible confirmation after redemption with a local OAuth fixture."""
import os, socket, subprocess
from zipfile import ZipFile
from android_fixture import Android,origin as fixture
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse
from urllib.request import urlopen
from playwright.sync_api import sync_playwright

with socket.socket() as sock:
    sock.bind(('127.0.0.1',0))
    port=sock.getsockname()[1]
local=f'http://127.0.0.1:{port}'
apk=os.getenv('NKDB_TEST_APK')
origin=fixture if apk else local
server=subprocess.Popen(['node',str(Path(__file__).with_name('test-only.mjs')),str(port),'android' if apk else 'web'],stdout=subprocess.PIPE)
try:
    assert server.stdout.readline().strip()==b'READY'
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome')
        cases=[('apk','Google',False)] if apk else [('', 'Google',False),('companion/','GitHub',False),('','GitHub',True)]
        for path,provider,reduced in cases:
            p=browser.new_page(locale='en-US',service_workers='block',reduced_motion='reduce' if reduced else 'no-preference')
            p.set_default_timeout(7000)
            errors=[]
            p.on('pageerror',lambda e: errors.append(str(e)))
            p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
                localStorage.setItem('nkdb.motion.v1',JSON.stringify({mode:'full'}))
                window.open=u=>window.authorization=u
                window.sweeps=0
                new MutationObserver(records=>{
                  for(const r of records)for(const n of r.addedNodes)
                    if(n.matches?.('.nk-save-aurora'))window.sweeps++
                }).observe(document,{childList:true,subtree:true})""")
            if apk:
                def asset(route):
                    name=urlparse(route.request.url).path.split('/')[-1]
                    mime={'html':'text/html','css':'text/css','js':'application/javascript'}
                    with ZipFile(apk) as assets:
                        route.fulfill(body=assets.read('assets/'+name),content_type=mime[name.split('.')[-1]])
                p.route('https://companion.nkdb.invalid/**',asset)
                Android(local).route(p,True)
                # Exercise packaged modules with browser keys. Android Keystore requires a real device.
                p.goto('https://companion.nkdb.invalid/companion.html#/login')
            else:
                p.goto('http://localhost:4174/'+path+'#/login')
            p.locator('.nk-providers').wait_for()
            if not p.locator('.nk-advanced').evaluate('e=>e.open'):
                assert not p.locator('.nk-account input[type=url]').is_visible()
                p.locator('.nk-advanced summary').click()
            p.locator('.nk-advanced input[type=checkbox]').check()
            p.locator('.nk-account input[type=url]').fill(origin)
            p.get_by_role('button',name='Continue with '+provider).click()
            field=p.locator('.nk-account input[type=password]')
            field.fill('invalid')
            submit=p.get_by_role('button',name='Continue',exact=True)
            submit.click()
            p.locator('.nk-account [role=alert]').wait_for()
            assert p.evaluate('sweeps')==0
            params=parse_qs(urlparse(p.evaluate('window.authorization')).query)
            callback=params['redirect_uri'][0]+'?'+urlencode({'state':params['state'][0],'code':params['code_challenge'][0]})
            assert callback.startswith(origin+'/callback/')
            with urlopen(callback.replace(origin,local,1)) as reply:
                field.fill(reply.read().decode().strip().splitlines()[-1])
            submit.click()
            p.locator('.nk-account:is([data-page=account],[data-page=devices])').wait_for()
            rim=p.locator('.nk-save-aurora')
            if not reduced:
                rim.wait_for()
                assert rim.evaluate("""async el=>{
                  while(el.isConnected){
                    if(parseFloat(getComputedStyle(el).opacity)>.4)return true
                    await new Promise(requestAnimationFrame)
                  }
                  return false
                }""")
                rim.wait_for(state='detached')
            assert p.evaluate('sweeps')==int(not reduced)
            if not path and not reduced:
                # Link a second identity without leaving /account or replaying login.
                p.get_by_role('button',name='Link GitHub',exact=True).click()
                field.wait_for()
                params=parse_qs(urlparse(p.evaluate('window.authorization')).query)
                callback=params['redirect_uri'][0]+'?'+urlencode({'state':params['state'][0],'code':params['code_challenge'][0]})
                assert callback.startswith(origin+'/callback/github?')
                with urlopen(callback) as reply:
                    field.fill(reply.read().decode().strip().splitlines()[-1])
                submit.click()
                p.get_by_role('button',name='Unlink GitHub',exact=True).wait_for()
                assert p.url.endswith('#/account') and not field.count() and p.evaluate('sweeps')==1
                print('PASS same-route link',flush=True)
            p.reload()
            p.locator('.nk-account:is([data-page=account],[data-page=devices])').wait_for()
            assert p.evaluate('sweeps')==0 and not errors,errors
            print('PASS login rim',provider,path or 'workspace','reduced',reduced,flush=True)
            p.close()
        browser.close()
finally:
    server.terminate()
    server.wait()
