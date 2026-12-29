"""Local OAuth stub + real separate Chrome profiles, WebRTC and IndexedDB."""
import os, tempfile, subprocess, socket, time, urllib.parse as url, urllib.request, json
import base64, sqlite3
from pathlib import Path
from playwright.sync_api import sync_playwright
base='http://localhost:4174/'
with socket.socket() as sock:
    sock.bind(('127.0.0.1',0))
    port=sock.getsockname()[1]
local=origin='http://127.0.0.1:'+str(port)
phone=None
if os.environ.get('NKDB_TEST_ANDROID')=='1':
    from android_fixture import Android,origin
    phone=Android(local)
server=subprocess.Popen(['node',str(Path(__file__).with_name('test-only.mjs')),str(port),'android' if phone else 'web'],stdout=subprocess.PIPE)
assert server.stdout.readline().strip()==b'READY'
contexts={}
avd_host=bool(phone and not phone.relay and os.getenv('NKDB_TEST_AVD_HOST')=='1'
              and os.getenv('ANDROID_SERIAL','').startswith('emulator-'))
if avd_host:print('AVD control: direct with desktop host candidates, fake media only',flush=True)
def start(device):
    firefox=device=='B' and os.environ.get('FIREFOX')
    factory=pw.firefox if firefox else pw.chromium
    # AVD user-mode networking can drop desktop mDNS discovery. This opt-in
    # control lets Chrome advertise host candidates for the local fixture
    # origin only. Never request media or expose a real microphone.
    ctx=factory.launch_persistent_context(str(Path(tmp)/device),channel=None if firefox else 'chrome',locale='en-US',service_workers='block',reduced_motion='reduce',
        args=['--use-fake-device-for-media-stream'] if avd_host else [])
    contexts[device]=ctx
    if avd_host:ctx.grant_permissions(['microphone'],origin=base)
    ctx.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','en');window.open=u=>{window.authorization=u}""")
    p=ctx.pages[0]
    if phone:phone.route(p)
    p.set_default_timeout(9000)
    p.on('pageerror',lambda e:print('PAGE ERROR',type(e).__name__))
    p.on('dialog',lambda d:d.accept())
    if device=='B' and os.environ.get('MOBILE'):
        p.set_viewport_size(dict(width=390,height=844))
        p.goto(base+'companion/#/devices')
    else:
        p.goto(base+'#/tools/projects')
        p.locator('.nk-project-menu summary').click()
        p.locator('.nk-project-menu [data-device-account]').click()
        p.locator('.nk-account[data-page]').wait_for()
        if p.url.endswith('#/account'):p.locator('.nk-account nav a[href="#/devices"]').click()
    return p
def stop(device):
    if phone:contexts[device].pages[0].unroute_all(behavior='wait')
    contexts.pop(device).close()
def button(p,text):
    b=p.locator('.nk-account').get_by_role('button',name=text,exact=True).first.element_handle()
    if text=='Sync now':
        b.evaluate('''b=>{window.hit=[]; for(const key of ['pointerdown','pointerup','click'])document.addEventListener(key,e=>hit.push([key,e.target.tagName,e.target.className,e.clientY,b.getBoundingClientRect().y]),{once:true,capture:true})}''')
    b.click()
    if text=='Sync now' and b.evaluate('b=>b.isConnected&&!b.disabled'):
        print('miss',p.evaluate('hit'),flush=True)
    if text=='Open as new copy':
        p.wait_for_selector('#erCanvas')
        return
    if text=='Approve':p.locator('dialog.nk-confirm [value=ok]').click()
    p.wait_for_function('b=>!b.isConnected',arg=b)
def login(p,provider='Google',handset=False):
    p.locator('.nk-providers').wait_for()
    if not p.locator('.nk-advanced').evaluate('e=>e.open'):
        assert not p.locator('.nk-account input[type=url]').is_visible()
        p.locator('.nk-advanced summary').click()
    p.locator('.nk-advanced input[type=checkbox]').check()
    p.locator('.nk-account input[type=url]').fill(origin)
    button(p,'Continue with '+provider)
    p.wait_for_function('!!window.authorization')
    params=url.parse_qs(url.urlparse(p.evaluate('window.authorization')).query)
    callback=params['redirect_uri'][0]+'?'+url.urlencode({'state':params['state'][0],'code':params['code_challenge'][0]})
    with urllib.request.urlopen(callback.replace(origin,local,1)) as reply:code=reply.read().decode().strip().splitlines()[-1]
    p.locator('.nk-account input[type=password]').fill(code)
    gpu=os.getenv('NKDB_GPU_LOGIN') and contexts['A'].pages[0]==p
    if gpu:
        p.emulate_media(reduced_motion="no-preference")
        p.evaluate("""()=>{
          nkMotion.configure({mode:'full',speed:1,disabled:[]})
          window.effects=[]
          new MutationObserver(list=>{
            for(const row of list)for(const e of row.addedNodes)
              if(e.matches?.('.nk-save-aurora'))effects.push(!!document.querySelector('.nk-account-body'))
          }).observe(document.body,{childList:true})
        }""")
    button(p,'Continue')
    if handset:
        p.get_by_role('heading',name='Signed in',exact=True).wait_for()
        assert p.url.endswith('#/login') and not p.evaluate('!!window.WS')
        return
    p.wait_for_url(lambda u:u.endswith(('#/account','#/devices')))
    if gpu:
        p.wait_for_function("document.querySelector('.nk-save-aurora')?.dataset.backend==='three'")
        p.locator('.nk-save-aurora').wait_for(state='detached')
        assert p.evaluate("effects")==[True]
        print('PASS login GPU, mounted once',p.evaluate('nkMotion.diagnostics()'),flush=True)
    if p.url.endswith('#/account'):p.locator('.nk-account nav a[href="#/devices"]').click()
    p.locator('.nk-account h3').first.wait_for()
    assert p.evaluate("()=>document.documentElement.scrollWidth<=innerWidth+1")
def toggle(p,name):
    target=p.locator('.nk-account').get_by_text(name,exact=True).first.locator('input')
    old=target.element_handle()
    old.click()
    p.wait_for_function('old=>!old.isConnected',arg=old)
    assert target.is_checked()
    p.wait_for_function("document.querySelector('.nk-account [role=alert]').textContent===''")
def poll(p):
    # Approval can arrive during actionability checks. Let the locator reacquire
    # the current button, then wait for the render caused by the actual click.
    target=p.locator('.nk-account').get_by_role('button',name='Refresh',exact=True)
    p.evaluate('''() => {
      window.polled=null
      document.addEventListener('click',e=>window.polled=e.target.closest('button'),{once:true,capture:true})
    }''')
    target.click()
    p.wait_for_function('window.polled && !window.polled.isConnected')

def approve(p,new):
    poll(p)
    if os.environ.get('PAIR'):
        button(new,'Show pairing QR')
        qr=new.locator('.nk-pair canvas').evaluate("c=>c.toDataURL().split(',')[1]")
        p.locator('.nk-scan input').set_input_files(dict(name='qr.png',mimeType='image/png',buffer=base64.b64decode(qr)))
        if '/companion/' not in p.url:p.locator('dialog.nk-confirm [value=ok]').click()
        p.locator('.nk-account').get_by_text('Approve',exact=True).wait_for(state='detached')
        print('PASS QR approval',flush=True)
    else:button(p,'Approve')
    poll(new)
    new.locator('.nk-account').get_by_text('Automatic sync',exact=True).wait_for()
def enable(p,history=False):
    if history:
        p.locator('.nk-account summary').filter(has_text='Transfer settings').click()
        toggle(p,'Include saved history')
    toggle(p,'Receive and relay')
    assert p.get_by_role('checkbox', name='Receive and relay').is_checked()
    toggle(p,'Automatic sync')
    p.wait_for_function("document.querySelector('.nk-account [role=status]:not([hidden])').textContent.includes('Auto')")
def conflict_case(p):
    script=Path(__file__).resolve().parents[1]/'next/device-sync/vault.js'
    p.route('**/__module/vault.js',lambda route:route.fulfill(path=script,content_type='application/javascript'))
    p.evaluate("""async origin=>{
        const {store,vault,identity}=await import('/__module/vault.js')
        const who=await identity(await store('login:'+origin))
        const name=(await indexedDB.databases()).find(d=>d.name.startsWith('nkdb-device-1:'+origin+':')).name
        const archive=await vault(name.slice(-36),who,origin)
        const sample=value=>({format:'deepDB/2',name:'dispute',database:'',data:{notes:{text:value}}})
        const project=crypto.randomUUID()
        const base=await archive.publish(sample('original'),project,[])
        window.testBranch=value=>archive.publish(sample(value),project,[base.id])
        await testBranch('north')
        await testBranch('south')
    }""",origin)
    poll(p)
    p.get_by_text('Merge changes',exact=True).click()
    p.locator('.nk-choice label').filter(has_text='north').click()
    p.evaluate("testBranch('west').then(()=>true)")
    p.get_by_role('button',name='Save merged version').click()
    p.locator('dialog.nk-confirm [value=ok]').click()
    p.locator('[role=alert]').filter(has_text='stale').wait_for()
    poll(p)
    assert p.get_by_text('Conflict · all branches retained',exact=True).count()==3
    panel=p.locator('details').filter(has_text='Merge changes')
    if not panel.evaluate('d=>d.open'):panel.locator('summary').click()
    panel.locator('select').first.select_option(index=1)
    panel.get_by_role('button',name='Save merged version').click()
    p.locator('dialog.nk-confirm [value=ok]').click()
    p.get_by_text('Conflict · all branches retained',exact=True).first.wait_for(state='detached')
    assert len(records(p)[0])==5
    print('PASS conflict UI, unseen tip refused, three-way choice, all five revisions retained')

def device_id(p):
    # Read only the fixture's public device id. Never log the id or session.
    if phone and p.url.startswith('https://companion.nkdb.invalid/'):
        return p.evaluate("""async origin=>{
            const {store,identity}=await import('./vault.js')
            const db=await store('login:'+origin)
            try{return (await identity(db)).id}finally{db.close()}
        }""",origin)
    return p.evaluate("""async origin=>{
        const get=r=>new Promise((yes,no)=>{r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error)})
        const db=await get(indexedDB.open('nkdb-device-1:login:'+origin))
        try{return (await get(db.transaction('records').objectStore('records').get('key'))).id}
        finally{db.close()}
    }""",origin)
def records(p,peer=None):
    if phone and p.url.startswith('https://companion.nkdb.invalid/'):
        return p.evaluate("""async ([key,peer])=>{
            const {store}=await import('./vault.js')
            const db=await store(key)
            try{
              const [versions,receipts]=await Promise.all([db.list('r:'),db.list('ack:')])
              return [versions.map(r=>r.id).sort(),receipts.filter(r=>!peer||r.peer===peer).map(r=>r.id)]
            }finally{db.close()}
        }""",[origin+':'+phone.account,peer])
    return p.evaluate("""async peer=>{const req=(r)=>new Promise((yes,no)=>{r.onsuccess=()=>yes(r.result);r.onerror=no})
    const names=(await indexedDB.databases()).map(x=>x.name).filter(n=>n.startsWith('nkdb-device-1:')&&!n.includes('login:'))
    if(names.length!==1)throw Error('Expected one fixture vault')
    const db=await req(indexedDB.open(names[0]))
    try{
      const store=db.transaction('records').objectStore('records')
      const get=prefix=>req(store.getAll(IDBKeyRange.bound(prefix,prefix+'\\uffff')))
      const [versions,receipts]=await Promise.all([get('r:'),get('ack:')])
      return [versions.map(r=>r.id).sort(),receipts.filter(r=>!peer||r.peer===peer).map(r=>r.id)]
    }finally{db.close()}}""",peer)
def verify_payloads(page, ids):
    """Re-open durable records independently of the receiving UI or transport."""
    name='nkdb-device-1:'+origin+':'+phone.account if phone and page.url.startswith('https://companion.nkdb.invalid/') else None
    valid=page.evaluate("""async ([name,ids,sqlite])=>{
      const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
      if(!name){
        const names=(await indexedDB.databases()).map(x=>x.name).filter(n=>n.startsWith('nkdb-device-1:')&&!n.includes('login:'))
        if(names.length!==1)return false
        name=names[0]
      }
      const db=await req(indexedDB.open(name))
      const get=key=>req(db.transaction('records').objectStore('records').get(key))
      const digest=async raw=>btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',raw))))
        .replaceAll('+','-').replaceAll('/','_').replaceAll('=','')
      try{
        const notes=[]
        for(const id of ids){
          const rev=await get('r:'+id)
          if(!rev||rev.compact||rev.id!==id||await digest(new TextEncoder().encode(JSON.stringify(rev.meta)))!==id)return false
          const blocks=[]
          for(const key of rev.meta.blocks){
            const block=await get('b:'+key)
            if(!block||await digest(block)!==key)return false
            blocks.push(block)
          }
          const raw=await new Response(new Blob(blocks).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
          if(raw.byteLength!==rev.meta.size||await digest(raw)!==rev.meta.content)return false
          const obj=JSON.parse(new TextDecoder().decode(raw)),data=obj.data
          if(obj.database!==sqlite||!obj.history.some(h=>h.pinned&&h.label==='origin'))return false
          if(data.er.model.entities[0].name!=='Order'||data.translater.tables[0].sources[0].id!==data.er.model.entities[0].id||
             !data.noer.model.collections[0].fields[0].itemNullable||data.ra.model.root.name!=='Order')return false
          notes.push(data.notes.text)
        }
        return notes.sort().join(',')===(ids.length===1?'initial':'initial,return')
      }finally{db.close()}
    }""",[name,ids,database])
    assert valid,'Stored revision content, editor data, SQLite or pinned history mismatch'

def sync(a,b,n,stage='sync'):
    start_time=time.monotonic()
    deadline=start_time+78
    left=right=([],[])
    receiver=device_id(b)
    assert receiver and receiver!=device_id(a)
    for attempt in range(120):
        if time.monotonic()>=deadline:break
        if not phone and not os.environ.get('SILENT'):
            for p in (a,b):button(p,'Sync now')
        left,right=records(a,receiver),records(b)
        if len(left[0])==n and left[0]==right[0] and set(left[0])<=set(left[1]):
            assert len(set(left[0]))==n
            verify_payloads(a,left[0])
            verify_payloads(b,right[0])
            if phone:
                counters=phone.sample(a,b)
                print(stage,'confirmed',dict(phone.stages),counters,flush=True)
                if phone.relay:
                    assert all(c.get('local-relay') and not c.get('direct') for c in counters), 'Unconfirmed relay route'
            print('ACK',n,round(time.monotonic()-start_time,2),flush=True)
            return left[0]
        if phone and attempt in (0,15,45,90):
            print(stage,'sample',attempt,len(left[0]),len(right[0]),len(left[1]),dict(phone.stages),phone.sample(a,b),flush=True)
        a.wait_for_timeout(max(0,min(650,(deadline-time.monotonic())*1000)))
    print(stage,'deadline',round(time.monotonic()-start_time,2),dict(phone.stages) if phone else {},
        phone.sample(a,b) if phone else [],flush=True)
    raise AssertionError((len(left[0]),len(right[0]),len(left[1])))
try:
 with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
  try:
    if os.getenv('NKDB_PHONE_LOGIN'):
        assert not phone and not os.getenv('NKDB_GPU_LOGIN')
        ctx=pw.chromium.launch_persistent_context(str(Path(tmp)/'handset'),channel='chrome',
            user_agent='Mozilla/5.0 (Linux; Android 14; K) Chrome/131 Mobile Safari/537.36',
            viewport={'width':390,'height':844},has_touch=True,is_mobile=True,locale='en-US',
            service_workers='block',reduced_motion='reduce')
        contexts['handset']=ctx
        ctx.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
            localStorage.setItem('designerdb:v1:lang','en')
            window.open=u=>{window.authorization=u}""")
        allowed={url.urlsplit(u).netloc for u in (base,origin)}
        ctx.route('**/*',lambda r:r.continue_() if url.urlsplit(r.request.url).netloc in allowed else r.abort())
        p=ctx.pages[0]
        p.set_default_timeout(12000)
        p.goto(base+'#/tools/ra')
        login(p,handset=True)
        p.reload()
        p.get_by_role('heading',name='Signed in',exact=True).wait_for()
        for path in ['tools/er','tools/noer','tools/ra','tools/translater','devices','account']:
            p.evaluate("path=>location.hash='#/'+path",path)
            p.wait_for_function("location.hash==='#/login'")
            assert not p.locator('.view-tool,.nk-device-card,.ws-shell').count()
        assert p.evaluate("""async origin=>!window.WS && !(await indexedDB.databases()).some(
            d=>d.name.startsWith('nkdb-device-1:'+origin+':'))""",origin)
        button(p,'Sign out')
        p.reload()
        p.locator('.nk-providers').wait_for()
        print('PASS handset isolated local sign-in, reload, four editor denials, sign-out')
        stop('handset')
        raise SystemExit(0)
    a=start('A')
    with sqlite3.connect(':memory:') as con:
        con.execute('CREATE TABLE fixture(id INTEGER PRIMARY KEY)')
        con.execute('INSERT INTO fixture VALUES (7)')
        database=base64.b64encode(con.serialize()).decode()
    pid=a.evaluate("""database=>WS.create('fixture',{database,history:[{at:1700000000000,label:'origin',manual:true,pinned:true,obj:{format:'deepDB/2',name:'old',data:{notes:{text:'start'}}}}],data:{
      er:{model:{name:'Example',entities:[{id:'e',name:'Order',x:10,y:15,attributes:[{id:'key',name:'id',key:true}]}],relationships:[],isas:[]}},
      translater:{tables:[{id:'t',name:'Order',attrs:[{id:'c',name:'id',pk:true}],sources:[{tool:'er',id:'e'}]}]},
      noer:{model:{collections:[{id:'docs',name:'Orders',fields:[{id:'fld',type:'array',itemType:'integer',itemNullable:true,name:'scores'}]}]}},
      ra:{model:{root:{id:'r',kind:'relation',name:'Order',cols:'id',children:[]}}},
      notes:{text:'initial'}}},false)""",database)
    login(a)
    if os.getenv('NKDB_GPU_LOGIN'):
        poll(a)
        assert a.evaluate("effects")==[True]
        print("PASS Devices refresh without duplicate feedback")
        stop('A')
        raise SystemExit(0)
    if os.environ.get('CONFLICT'):
        conflict_case(a)
        stop('A')
        raise SystemExit(0)
    a.locator('.nk-account summary').filter(has_text='Local projects').click()
    a.locator('.nk-account span').filter(has_text='fixture').locator('..').get_by_role('button').click()
    enable(a,True)
    if phone:
        b=phone.attach(pw)
        phone.login(b)
        poll(a)
        button(a,'Approve')
        b=phone.attach(pw,True)
    else:
        b=start('B');login(b)
        approve(a,b);enable(b)
    if phone:
        initial_phone=device_id(b)
        settings=phone.sample(b)[0]
        assert all(settings.get(k) for k in ('webRTC','locks','codecs','enabled','accept','background')),settings
    ids=sync(a,b,1,'A-B')
    stop('A')
    if phone:b=phone.attach(pw,True)
    else:
        stop('B')
        b=start('B')
        b.locator('.nk-account').get_by_text('fixture',exact=False).first.wait_for()
    assert records(b)[0]==ids
    verify_payloads(b,ids)
    print('PASS B persistent payloads after reopen',flush=True)
    if phone:
        assert device_id(b)==initial_phone, 'Companion identity changed on restart'
        restored=phone.sample(b)[0]
        assert restored['versions']==1 and restored['storedBlocks']>0,restored
        assert all(restored[k] for k in ('enabled','accept','background')),restored
        print('PASS restored identity, preferences, blocks and version',restored,flush=True)
        if os.getenv('NKDB_TEST_RECONNECT')=='1':
            phone.reconnect(b)
            assert records(b)[0]==ids
            verify_payloads(b,ids)
    dwell=int(os.getenv('NKDB_BACKGROUND_SECONDS','0')) if phone else 0
    if dwell:
        from android_fixture import adb,package
        adb('shell','input','keyevent','KEYCODE_HOME')
        print('Android background start',dwell,flush=True)
        b.wait_for_timeout(dwell*1000)
        assert any('visible=false' in line and package in line for line in adb('shell','dumpsys','activity','activities').splitlines())
        assert 'isForeground=true' in adb('shell','dumpsys','activity','services',package)
        print('PASS background service',dwell,flush=True)
    c=start('C');login(c)
    if phone:
        phone.approve(b)
        poll(c)
    else:approve(b,c)
    enable(c,True)
    assert sync(b,c,1,'B-C')==ids
    poll(c)
    button(c,'Open as new copy')
    c.wait_for_selector('#erCanvas')
    pack=c.evaluate('WS.pack()')
    assert pack['database']==database and any(row.get('label')=='origin' and row.get('pinned') for row in pack['history'])
    data=pack['data']
    assert data['translater']['tables'][0]['sources'][0]['id']==data['er']['model']['entities'][0]['id']
    assert data['noer']['model']['collections'][0]['fields'][0]['itemNullable'] and data['ra']['model']['root']['name']=='Order'
    c.evaluate("""async()=>{WS.save('notes',{text:'return'});await WS.saveLocal();location.hash='#/tools/projects'}""")
    c.locator('.nk-project-menu summary').click()
    c.locator('.nk-project-menu [data-device-account]').click()
    c.locator('.nk-account nav a[href="#/devices"]').click()
    initial=ids
    ids=sync(c,b,2,'C-B')
    assert set(initial)<set(ids)
    stop('C')
    a=start('A')
    assert sync(b,a,2,'B-A')==ids
    poll(a)
    button(a,'Open as new copy')
    a.wait_for_selector('#erCanvas')
    assert a.evaluate("WS.get('notes').text")=='return'
    pack=a.evaluate('WS.pack()')
    assert pack['database']==database and any(row.get('label')=='origin' and row.get('pinned') for row in pack['history'])
    returned=pack['data']
    assert returned['translater']['tables'][0]['sources'][0]['id']==returned['er']['model']['entities'][0]['id']
    assert returned['noer']['model']['collections'][0]['fields'][0]['itemNullable'] and returned['ra']['model']['root']['name']=='Order'
    assert records(a)[0]==ids
    if phone:
        if dwell:adb('shell','am','start','-W','-n',package+'/app.nkdb.companion.MainActivity')
        phone.logout(b)
    a.goto(base+'#/account')
    button(a,'Sign out / switch')
    a.wait_for_url(base+'#/login')
    a.goto(base+'#/devices')
    a.wait_for_url(base+'#/login')
    assert not a.locator('.nk-device-card').count()
    print('PASS logout and protected routes')
    cycle='reload' if phone and os.getenv('NKDB_TEST_RELOAD')=='1' else 'restart'
    group='webview-loopback-TURN' if phone and phone.relay else 'webview-direct-host-control' if avd_host else 'webview-direct' if phone else 'browser'
    print(f'PASS A-B-{cycle}-C-B-A, four editors, SQLite, pinned history, receipts and no duplicate revisions ({group})')
  except Exception:
    for label,context in contexts.items():
        page=context.pages[0]
        if page.is_closed():continue
        print(label,'visible alerts',page.locator('.nk-account [role=alert]:visible').count(),
            'sync disabled',page.get_by_role('button',name='Sync now',exact=True).evaluate_all('bs=>bs.map(b=>b.disabled)'))
    raise
  finally:
    if phone:phone.close()
    for context in contexts.values():context.close()
finally:
 if phone:phone.close()
 server.terminate()
 server.wait()
