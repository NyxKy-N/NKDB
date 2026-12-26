"""Loopback-only temporary TURN, separate browser contexts and real NKDB peers."""
import secrets, subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright

def docker(*args):
    return subprocess.check_output(['docker',*args],text=True).strip()

secret=secrets.token_hex(18)
relays=[]
try:
    for _ in range(2):
        relays.append(docker('run','-d','--pull=never','-p','127.0.0.1::3478/tcp','coturn/coturn:alpine',
               '--no-tls','--no-multicast-peers','--no-udp','--realm=nkdb.invalid',
               '--lt-cred-mech','--user=fixture:'+secret,'--log-file=stdout'))
    src=Path(__file__).resolve().parents[1]/'next/device-sync'
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome')
        pages=[browser.new_page(service_workers='block') for _ in range(2)]
        for p,cid in zip(pages,relays):
            port=docker('port',cid,'3478/tcp').split(':')[-1]
            p.route('**/turn-test/**',lambda r:r.fulfill(path=src/r.request.url.split('/')[-1]) if r.request.url.endswith('.js') else r.fulfill(body='<body>Test</body>',content_type='text/html'))
            p.goto('http://localhost:4174/turn-test/')
            p.evaluate("""async config=>{
              const Native=RTCPeerConnection
              window.RTCPeerConnection=class extends Native {constructor(c){super({...c,iceTransportPolicy:'relay'})}}
              const {identity,store,vault}=await import('./vault.js')
              const {transport}=await import('./link.js')
              window.who=await identity(await store('fixture'))
              window.repo=await vault('test',who,'local')
              window.signals=[]
              window.users=[]
              window.peer=transport({who,account:'test',vault:repo,devices:()=>users,
                api:async(_,s)=>signals.push({...s,from:who.id}),change:()=>{},error:e=>{window.failure=e.message},
                scope:()=>true,accept:()=>true,allowed:id=>id!==who.id,paused:()=>false,trusted:()=>true,
                limit:32000000,rate:0,ice:()=>[config]})
            }""",dict(urls='turn:127.0.0.1:'+port+'?transport=tcp',username='fixture',credential=secret))
        users=[p.evaluate("({id:who.id,pub:who.pub,online:true,status:'trusted'})") for p in pages]
        for p in pages:p.evaluate('u=>window.users=u',users)
        pages[0].evaluate("""async()=>{await repo.publish({format:'deepDB/2',name:'test',database:'',data:{notes:{text:'relay'}}},crypto.randomUUID(),[])}""")
        for i in range(50):
            for a,b in (pages,pages[::-1]):
                a.evaluate('s=>peer.update(s)',b.evaluate('signals.splice(0)'))
            if pages[0].evaluate("async()=> (await repo.db.list('ack:')).length===1"):break
            pages[0].wait_for_timeout(300)
        for p in pages:
            state=p.evaluate("()=>[...peer.links.values()].map(l=>[l.path,l.pc.connectionState,window.failure])")
            print(state)
            assert state==[['TURN','connected',None]]
        assert pages[0].evaluate("async()=> (await repo.db.list('ack:')).length===1")
        assert pages[1].evaluate("async()=> (await repo.read((await repo.all())[0])).data.notes.text")== 'relay'
        print('PASS two separate TURN relays, snapshot and receipt')
        browser.close()
finally:
    if relays:docker('rm','-fv',*relays)
