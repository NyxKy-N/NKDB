"""Real Chrome lifecycle events in a temporary profile, with an isolated poll fixture."""
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import json,os,subprocess,tempfile,time,urllib.request
from pathlib import Path
from threading import Thread
from websockets.sync.client import connect

src=Path(__file__).resolve().parents[1]/'next/device-sync'
chrome=os.getenv('CHROMIUM_PATH') or os.environ['ProgramFiles']+'/Google/Chrome/Application/chrome.exe'
setup="""(async()=>{
      const {engine}=await import('./engine.js')
      const {identity,store}=await import('./vault.js')
      const who=await identity(await store('resume'))
      const session={account:crypto.randomUUID(),ticket:'fixture'}
      window.transitions=[]
      window.polls=[]
      for(const type of ['freeze','resume'])document.addEventListener(type,()=>transitions.push(type))
      for(const type of ['offline','online'])window.addEventListener(type,()=>transitions.push(type))
      const api=async(op,options)=>{
        polls.push(options.active)
        return {bound:[],signals:[],now:Date.now(),devices:[{...who,status:'trusted'}]}
      }
      window.run=await engine({session,who,endpoint:'fixture',current:async()=>session,api},()=>{})
      await run.configure({enabled:true,background:true})
      await run.tick()
    })()"""

def check(ws,site):
    def call(method,**params):
        ws.send(json.dumps(dict(id=1,method=method,params=params)))
        while True:
            msg=json.loads(ws.recv(timeout=8))
            if 'id' in msg:
                assert 'error' not in msg,msg
                return msg['result']

    def evaluate(expression):
        response=call('Runtime.evaluate',expression=expression,awaitPromise=True,returnByValue=True)
        assert 'exceptionDetails' not in response,response
        return response['result'].get('value')

    def wait_for(expression):
        deadline=time.monotonic()+5
        while not evaluate(expression):
            assert time.monotonic()<deadline,expression
            time.sleep(.1)

    call('Page.navigate',url=site)
    wait_for("location.href==="+json.dumps(site)+"&&document.readyState==='complete'")
    evaluate(setup)
    assert evaluate('run.active&&polls.at(-1)')
    call('Network.enable')
    for offline in [True,False]:
        call('Network.emulateNetworkConditions',offline=offline,latency=0,downloadThroughput=-1,uploadThroughput=-1)
        wait_for('!run.active && polls.at(-1)===false' if offline else 'run.active && polls.at(-1)===true')
    n=evaluate('polls.length')
    call('Page.setWebLifecycleState',state='frozen')
    call('Page.setWebLifecycleState',state='active')
    wait_for(f'polls.length>{n} && polls.at(-1)===true')
    assert evaluate('transitions')==['offline','online','freeze','resume']
    evaluate('run.stop()')
    assert not evaluate('run.active')
    print('PASS Chrome offline, reconnect, freeze, resume, stop',evaluate('polls'))

# A direct CDP connection avoids automation focus emulation suppressing freeze.
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile, ThreadingHTTPServer(
        ('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(src))) as server:
    Thread(target=server.serve_forever,daemon=True).start()
    browser=subprocess.Popen([chrome,'--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,
                              '--no-first-run','about:blank'],stderr=subprocess.DEVNULL)
    try:
        info=Path(profile)/'DevToolsActivePort'
        for _ in range(100):
            if info.exists():break
            time.sleep(.1)
        port=info.read_text().splitlines()[0]
        with urllib.request.urlopen('http://127.0.0.1:'+port+'/json/list') as response:
            url=next(tab['webSocketDebuggerUrl'] for tab in json.load(response) if tab['type']=='page')
        with connect(url) as ws:
            try:check(ws,'http://127.0.0.1:'+str(server.server_port)+'/')
            finally:ws.send(json.dumps(dict(id=2,method='Browser.close')))
    finally:
        server.shutdown()
        try:browser.wait(timeout=4)
        except subprocess.TimeoutExpired:browser.terminate()
