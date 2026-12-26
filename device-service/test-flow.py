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
def start(device):
    firefox=device=='B' and os.environ.get('FIREFOX')
    factory=pw.firefox if firefox else pw.chromium
    ctx=factory.launch_persistent_context(str(Path(tmp)/device),channel=None if firefox else 'chrome',locale='en-US',service_workers='block',reduced_motion='reduce')
    contexts[device]=ctx
    ctx.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','en');window.open=u=>{window.authorization=u}""")
    p=ctx.pages[0]
    if phone:phone.route(p)
    p.set_default_timeout(9000)
    p.on('pageerror',lambda e:print('PAGE ERROR',str(e)[:100]))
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
def login(p,provider='Google'):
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
    button(p,'Continue')
    p.wait_for_url(lambda u:u.endswith(('#/account','#/devices')))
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

def records(p):
    if phone and p.url.startswith('https://companion.nkdb.invalid/'):
        return p.evaluate("""async key=>{
            const {store}=await import('./vault.js')
            const db=await store(key)
            return [(await db.list('r:')).map(r=>r.id).sort(),(await db.list('ack:')).map(r=>r.id)]
        }""",origin+':'+phone.account)
    return p.evaluate("""async()=>{const req=(r)=>new Promise((yes,no)=>{r.onsuccess=()=>yes(r.result);r.onerror=no})
    const names=(await indexedDB.databases()).map(x=>x.name).filter(n=>n.startsWith('nkdb-device-1:')&&!n.includes('login:'))
    const db=await req(indexedDB.open(names[0]))
    const rows=await req(db.transaction('records').objectStore('records').getAll())
    db.close()
    return [rows.filter(x=>x.meta).map(x=>x.id).sort(),rows.filter(x=>x.peer).map(x=>x.id)]}""")
def sync(a,b,n):
    start_time=time.monotonic()
    for _ in range(120):
        if not phone and not os.environ.get('SILENT'):
            for p in (a,b):button(p,'Sync now')
        left,right=records(a),records(b)
        if len(left[0])==n and left[0]==right[0] and set(left[0])<=set(left[1]):
            print('ACK',n,round(time.monotonic()-start_time,2),flush=True)
            return left[0]
        a.wait_for_timeout(650)
    raise AssertionError((len(left[0]),len(right[0]),len(left[1])))
try:
 with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
  try:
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
    ids=sync(a,b,1)
    stop('A')
    if phone:b=phone.attach(pw,True)
    else:
        stop('B')
        b=start('B')
        b.locator('.nk-account').get_by_text('fixture',exact=False).first.wait_for()
    assert records(b)[0]==ids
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
    sync(b,c,1)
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
    ids=sync(c,b,2)
    stop('C')
    a=start('A')
    sync(b,a,2)
    poll(a)
    button(a,'Open as new copy')
    a.wait_for_selector('#erCanvas')
    assert a.evaluate("WS.get('notes').text")=='return'
    pack=a.evaluate('WS.pack()')
    assert pack['database']==database and any(row.get('label')=='origin' for row in pack['history'])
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
    print(f'PASS A-B-{cycle}-C-B-A, four editors, SQLite, pinned history, receipts and no duplicate revisions')
  except Exception:
    for label,context in contexts.items():
        page=context.pages[0]
        print(label,page.locator('.nk-account [role=alert]').all_inner_texts(),page.evaluate('window.hit'),page.get_by_role('button',name='Sync now',exact=True).evaluate_all('bs=>bs.map(b=>b.disabled)'))
    raise
  finally:
    if phone:phone.close()
    for context in contexts.values():context.close()
finally:
 if phone:phone.close()
 server.terminate()
 server.wait()
