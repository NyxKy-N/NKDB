"""Optional ADB fixture for test-flow.py. Requires a dedicated debuggable Companion."""
import os
import json
from pathlib import Path
import re
import subprocess
import time
import urllib.parse
import urllib.request
from collections import Counter

origin='https://nkdb-fixture.invalid'
package='app.nkdb.companion.fixture'

def adb(*args):
    return subprocess.check_output(['adb',*args],text=True).strip()

class Android:
    def __init__(self,local):
        self.local=local
        self.port=None
        self.http=None
        self.stages=Counter()
        self.fail_poll=False
        self.relay=None
        if os.getenv('NKDB_TEST_RELAY')=='1':
            settings=os.getenv('NKDB_FIXTURE_TURN_FILE')
            if not settings or not re.fullmatch(r'emulator-\d+',os.getenv('ANDROID_SERIAL','')):
                raise RuntimeError('Local relay control requires companion_emulator.py')
            self.relay=json.loads(Path(settings).read_text(encoding='ascii'))

    def ice(self,phone):
        if not self.relay:return None
        config=self.relay['webview' if phone else 'browser']
        port,credential=config['port'],config['credential']
        if type(port) is not int or not 1<=port<=65535 or not re.fullmatch(r'[0-9a-f]{48}',credential):
            raise RuntimeError('Invalid local relay control')
        # 10.0.2.2 is the AVD guest alias of the development host loopback.
        host='10.0.2.2' if phone else '127.0.0.1'
        return {'urls':'turn:'+host+':'+str(port)+'?transport=tcp','username':'fixture','credential':credential}

    def route(self,p,phone=False):
        # Count only known control verbs from the synthetic channel's prefix.
        # Never retain identities, addresses, payloads, descriptions or codes.
        observe=r"""(relay => {
            if(!['https://companion.nkdb.invalid','http://localhost:4174'].includes(location.origin))return
            if(window!==top || window.__fixtureStats || !window.RTCPeerConnection)return
            const counts=window.__fixtureStats=Object.create(null)
            const mark=key=>{counts[key]=(counts[key]||0)+1}
            const attached=new WeakSet()
            function watch(channel){
                if(attached.has(channel))return
                attached.add(channel)
                mark('channel-'+channel.readyState)
                function count(direction,data){
                    if(typeof data!=='string')return
                    const kind=/^[+!]\{"type":"(offer|ancestor|need|block|ack|skip)"/.exec(data.slice(0,24))
                    if(kind)mark(direction+'-'+kind[1])
                }
                channel.addEventListener('message',e=>count('in',e.data))
                const send=channel.send
                channel.send=function(data){
                    const result=send.call(this,data)
                    count('out',data)
                    return result
                }
                for(const name of ['open','close','error','message'])
                    channel.addEventListener(name,()=>mark('event-'+name))
            }
            const original=RTCPeerConnection
            window.RTCPeerConnection=class extends original{
                constructor(...args){
                    if(relay)super({...args[0],iceTransportPolicy:'relay',iceServers:[relay]})
                    else super(...args)
                    mark('peer')
                    this.addEventListener('connectionstatechange',()=>mark('peer-'+this.connectionState))
                    this.addEventListener('connectionstatechange',async()=>{
                        if(this.connectionState!=='connected')return
                        try{
                            const stats=await this.getStats()
                            stats.forEach(pair=>{
                                if(pair.type!=='candidate-pair'||!pair.nominated||pair.state!=='succeeded')return
                                const local=stats.get(pair.localCandidateId)?.candidateType
                                const remote=stats.get(pair.remoteCandidateId)?.candidateType
                                if(local==='relay')mark('local-relay')
                                mark(local==='relay'&&remote==='relay'?'both-relay':local==='relay'||remote==='relay'?'one-relay':'direct')
                            })
                        }catch{mark('stats-unavailable')}
                    })
                    this.addEventListener('iceconnectionstatechange',()=>mark('ice-'+this.iceConnectionState))
                    this.addEventListener('icegatheringstatechange',()=>mark('gather-'+this.iceGatheringState))
                    this.addEventListener('signalingstatechange',()=>mark('signal-'+this.signalingState))
                    this.addEventListener('icecandidateerror',()=>mark('candidate-error'))
                    this.addEventListener('datachannel',e=>watch(e.channel))
                }
                createDataChannel(...args){
                    const channel=super.createDataChannel(...args)
                    watch(channel)
                    return channel
                }
            }
        })("""+json.dumps(self.ice(phone))+")"
        p.add_init_script(observe)
        p.evaluate(observe)
        def proxy(route):
            request=route.request
            headers={'Origin':'https://companion.nkdb.invalid' if phone else 'http://localhost:4174','Content-Type':'application/json'}
            # The fixture proxy carries synthetic JSON only. A WebView CDP
            # connection cannot read the browser's cookie store.
            http=self.http if phone else p.request
            side='webview' if phone else 'browser'
            # Only aggregate protocol stages and candidate kinds. The signed
            # request, endpoint, identities and raw SDP never leave the fixture.
            if request.method=='OPTIONS':
                route.fulfill(status=204,headers={'Access-Control-Allow-Origin':headers['Origin'],
                    'Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'POST'})
                return
            if request.method!='POST':
                route.abort()
                return
            body=(request.post_data_json or {}).get('body',{})
            op=body.get('op')
            if op=='poll':
                self.stages[side+('.active' if body.get('active') else '.observer')]+=1
                if phone and self.fail_poll and body.get('active'):
                    self.fail_poll=False
                    self.stages['webview.injected-503']+=1
                    route.fulfill(status=503,content_type='application/json',body='{}',
                        headers={'Access-Control-Allow-Origin':headers['Origin'],'Cache-Control':'no-store'})
                    return
            if op=='signal':
                self.stages[side+('.offer' if body.get('type')=='offer' else '.answer')]+=1
                kinds=set(re.findall(r'\btyp (host|srflx|prflx|relay)\b',body.get('sdp','')))
                if re.search(r'\.local\s+\d+\s+typ host\b',body.get('sdp','')):
                    self.stages[side+'.mdns']+=1
                for kind in kinds or {'no-candidates'}:
                    self.stages[side+'.'+kind]+=1
            response=http.post(self.local+'/device',data=request.post_data,headers=headers)
            if not response.ok:self.stages[side+'.http-'+str(response.status)]+=1
            elif op=='poll':
                data=response.json()
                self.stages[side+'.signals']+=len(data.get('signals',[]))
                self.stages[side+'.trusted']=sum(d.get('status')=='trusted' for d in data.get('devices',[]))
            route.fulfill(response=response)
        p.route(origin+'/device',proxy)

    def reconnect(self,p):
        # A local, one-request failure. All successful polls and every
        # signaling message still come from the normal isolated service.
        assert p.evaluate("window.nkBackground===true")
        adb('shell','input','keyevent','KEYCODE_HOME')
        try:
            p.wait_for_function('document.hidden',polling=200)
            self.fail_poll=True
            deadline=time.monotonic()+75
            saw_interruption=False
            while time.monotonic()<deadline:
                trusted=p.evaluate('window.nkBackground===true')
                if not self.fail_poll and not trusted:
                    saw_interruption=True
                    assert 'isForeground=true' in adb('shell','dumpsys','activity','services',package)
                elif saw_interruption and trusted:
                    assert 'isForeground=true' in adb('shell','dumpsys','activity','services',package)
                    assert self.stages['webview.injected-503']==1
                    print('PASS background service through single 503 and reauthorization',flush=True)
                    return
                p.wait_for_timeout(300)
            raise AssertionError(('Companion background recovery deadline',saw_interruption,dict(self.stages)))
        finally:
            self.fail_poll=False
            adb('shell','am','start','-W','-n',package+'/app.nkdb.companion.MainActivity')

    def sample(self,*pages):
        return [page.evaluate("""async()=>{
          const stats={...window.__fixtureStats,visible:!document.hidden,online:navigator.onLine,
            webRTC:!!window.RTCPeerConnection,locks:!!navigator.locks,
            codecs:!!(window.CompressionStream&&window.DecompressionStream)}
          const dbName=(await indexedDB.databases()).find(d=>d.name.startsWith('nkdb-device-1:https://nkdb-fixture.invalid:'))?.name
          if(!dbName)return stats
          const read=req=>new Promise((resolve,reject)=>{
            req.onsuccess=()=>resolve(req.result)
            req.onerror=()=>reject(req.error)
          })
          const db=await read(indexedDB.open(dbName))
          try{
            const records=db.transaction('records').objectStore('records')
            const count=prefix=>read(records.count(IDBKeyRange.bound(prefix,prefix+'\\uffff')))
            const [prefs,blocks,versions,receipts]=await Promise.all([
              read(records.get('prefs')),count('b:'),count('r:'),count('ack:')])
            Object.assign(stats,{storedBlocks:blocks,versions,receipts,enabled:!!prefs?.enabled,
              accept:!!prefs?.accept,background:!!prefs?.background})
          }finally{db.close()}
          return stats
        }""") for page in pages]

    def close(self):
        if self.port:
            if hasattr(self,'page') and not self.page.is_closed():
                self.page.unroute_all(behavior='wait')
            adb('forward','--remove','tcp:'+self.port)
            self.port=None
        if self.http:
            self.http.dispose()
            self.http=None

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
        if restart:
            # Confirm the real approval and durable session before terminating
            # the fixture. The observer poll leaves signaling messages intact.
            approved = self.page.evaluate("""async origin=>{
              if(localStorage.getItem('nkdb:account-origin:1')!==origin)return false
              const {accountClient}=await import('./account.js')
              const client=await accountClient(origin)
              try{
                if(!client.session)return false
                const result=await client.api('poll',{observer:true,active:false})
                return result.devices.some(d=>d.id===client.who.id&&d.status==='trusted')
              }finally{client.db.close()}
            }""",origin)
            assert approved, 'Fixture session or approval missing before restart'
            print('PASS persisted session and observed approval before restart',flush=True)
        self.close()
        if restart:
            # Never dispatch a global key on a physical device. Only the
            # disposable emulator needs the extra background transition.
            if os.environ.get('ANDROID_SERIAL','').startswith('emulator-'):
                adb('shell','input','keyevent','KEYCODE_HOME')
                time.sleep(2)
            adb('shell','am','force-stop',package)
            for _ in range(3):
                adb('shell','am','start','-W','-n',package+'/app.nkdb.companion.MainActivity')
                time.sleep(1)
                if subprocess.run(['adb','shell','pidof',package],capture_output=True).returncode==0:break
        pid=adb('shell','pidof',package)
        if restart:
            assert pid and pid!=self.pid,'Companion process did not restart'
            print('PASS Companion new process',flush=True)
        self.pid=pid
        self.port=adb('forward','tcp:0','localabstract:webview_devtools_remote_'+pid)
        # A WebView owns its only context and cannot accept Chromium's
        # default Browser.setDownloadBehavior or context-management commands.
        b=pw.chromium.connect_over_cdp('http://127.0.0.1:'+self.port,no_defaults=True)
        p=b.contexts[0].pages[0]
        self.page=p
        assert p.url.startswith('https://companion.nkdb.invalid/companion.html')
        assert p.evaluate("localStorage.getItem('nkdb:account-origin:1')") in (None,origin)
        self.http=pw.request.new_context()
        self.route(p,True)
        p.set_default_timeout(22000)
        if restart:
            p.evaluate("location.hash='#/devices'")
            def restored():
                # Booleans only. Never return storage keys, tokens, profile
                # fields, database contents, package IDs or device IDs.
                return p.evaluate("""async origin=>{
                    const names=(await indexedDB.databases()).map(row=>row.name)
                    return {origin:localStorage.getItem('nkdb:account-origin:1')===origin,
                      loginDb:names.includes('nkdb-device-1:login:'+origin),
                      dataDb:names.some(n=>n?.startsWith('nkdb-device-1:'+origin+':')),
                      devices:location.hash==='#/devices',visible:!document.hidden,
                      login:!!document.querySelector('.nk-providers'),
                      alert:!!document.querySelector('[role=alert]'),
                      status:!!document.querySelector('[role=status]')}
                }""",origin)
            print('WebView startup',restored(),flush=True)
            try:
                p.wait_for_selector('[role=status]:visible')
            except Exception:
                print('WebView status unavailable',restored(),flush=True)
                raise
            p.locator('header + [role=alert]').wait_for(state='attached')
            p.get_by_role('button',name=re.compile(r'^(Refresh|Aggiorna|刷新)$')).evaluate('b=>b.click()')
            p.wait_for_selector('details',state='attached')
            assert 'isForeground=true' in adb('shell','dumpsys','activity','services',package)
        return p

    def login(self,p):
        auth=p.evaluate("""async origin=>{
            const {accountClient,selectService}=await import('./account.js')
            const {store}=await import('./vault.js')
            await (await store('login:'+origin)).del('session')
            await selectService(origin)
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
