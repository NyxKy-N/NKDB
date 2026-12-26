"""Optional ADB fixture for test-flow.py. Requires a dedicated debuggable Companion."""
import os
import subprocess
import time
import urllib.parse
import urllib.request

origin='https://nkdb-fixture.invalid'
package='app.nkdb.companion.fixture'

def adb(*args):
    return subprocess.check_output(['adb',*args],text=True).strip()

class Android:
    def __init__(self,local):
        self.local=local
        self.port=None

    def route(self,p,phone=False):
        def proxy(route):
            request=route.request
            headers={'Origin':'https://companion.nkdb.invalid' if phone else 'http://localhost:4174','Content-Type':'application/json'}
            response=p.request.post(self.local+'/device',data=request.post_data,headers=headers)
            route.fulfill(response=response)
        p.route(origin+'/device',proxy)

    def close(self):
        if self.port:
            if hasattr(self,'page') and not self.page.is_closed():
                self.page.unroute_all(behavior='wait')
            adb('forward','--remove','tcp:'+self.port)
            self.port=None

    def attach(self,pw,restart=False):
        if restart and os.environ.get('NKDB_TEST_RELOAD')=='1':
            # Exercise persisted state in a new WebView document without controlling the phone's process.
            p=self.page
            p.evaluate("history.replaceState(null,'',location.pathname)")
            p.reload(wait_until='domcontentloaded')
            p.evaluate("location.hash='#/devices'")
            p.wait_for_selector('[role=status]:visible')
            p.wait_for_selector('details',state='attached')
            assert 'isForeground=true' in adb('shell','dumpsys','activity','services',package)
            return p
        self.close()
        if restart:
            adb('shell','input','keyevent','KEYCODE_HOME')
            time.sleep(2)
            adb('shell','am','force-stop',package)
            for _ in range(3):
                adb('shell','am','start','-W','-n',package+'/app.nkdb.companion.MainActivity')
                time.sleep(1)
                if subprocess.run(['adb','shell','pidof',package],capture_output=True).returncode==0:break
        pid=adb('shell','pidof',package)
        self.port=adb('forward','tcp:0','localabstract:webview_devtools_remote_'+pid)
        b=pw.chromium.connect_over_cdp('http://127.0.0.1:'+self.port)
        p=b.contexts[0].pages[0]
        self.page=p
        assert p.url.startswith('https://companion.nkdb.invalid/companion.html')
        assert p.evaluate("localStorage.getItem('nkdb:account-origin:1')") in (None,origin)
        self.route(p,True)
        p.set_default_timeout(22000)
        if restart:
            p.evaluate("location.hash='#/devices'")
            p.wait_for_selector('[role=status]:visible')
            p.locator('header + [role=alert]').wait_for(state='attached')
            p.get_by_role('button',name='刷新',exact=True).evaluate('b=>b.click()')
            p.wait_for_selector('details',state='attached')
            assert 'isForeground=true' in adb('shell','dumpsys','activity','services',package)
        return p

    def login(self,p):
        auth=p.evaluate("""async origin=>{
            const {accountClient}=await import('./account.js')
            const {store}=await import('./vault.js')
            await (await store('login:'+origin)).del('session')
            localStorage.setItem('nkdb:account-origin:1',origin)
            window.fixtureClient=await accountClient(origin)
            return fixtureClient.begin('google')
        }""",origin)
        params=urllib.parse.parse_qs(urllib.parse.urlparse(auth).query)
        callback=self.local+'/callback/google?'+urllib.parse.urlencode({'state':params['state'][0],'code':params['code_challenge'][0]})
        with urllib.request.urlopen(callback) as reply:code=reply.read().decode().strip().splitlines()[-1]
        self.account=p.evaluate("""async code=>{
            await fixtureClient.redeem(code,'Android')
            const {engine}=await import('./engine.js')
            const run=await engine(fixtureClient,()=>{})
            await run.configure({enabled:true,accept:true,background:true})
            run.stop()
            localStorage.setItem('nkdb:account-origin:1',fixtureClient.endpoint)
            return fixtureClient.session.account
        }""",code)

    def approve(self,p):
        p.evaluate("""async origin=>{
            const {accountClient}=await import('./account.js')
            const client=await accountClient(origin)
            const pending=(await client.api('poll',{observer:true})).devices.filter(d=>d.status==='pending')
            if(pending.length!==1)throw Error('Expected one fixture peer')
            await client.api('approve',{target:pending[0].id})
        }""",origin)

    def logout(self,p):
        p.evaluate("""async origin=>{
            const {accountClient}=await import('./account.js')
            const client=await accountClient(origin)
            await client.logout()
            localStorage.removeItem('nkdb:account-origin:1')
            document.dispatchEvent(new Event('resume'))
        }""",origin)
        p.locator('.nk-providers').wait_for()
        if not p.locator('.nk-advanced').evaluate('e=>e.open'):
            assert not p.locator('.nk-account input[type=url]').is_visible()
            p.locator('.nk-advanced summary').click()
        p.locator('.nk-advanced input[type=checkbox]').check()
        p.wait_for_selector('input[type=url]')
