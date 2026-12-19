"""Persist a test profile between two Chrome processes. No external service."""
import json,os,tempfile
from playwright.sync_api import sync_playwright
base=os.environ['TEST_URL']
remote={"format":"deepDB/2","name":"Server","data":{"notes":{"text":"remote"}}}
etag='"a"'
puts=[]
versions={}
version_reads=[]
def wait_for_storage(page, predicate):
    from time import monotonic
    deadline=monotonic()+30
    while not page.evaluate(predicate):
        assert monotonic()<deadline, "Cloud storage state did not converge"
        page.wait_for_timeout(100)

def server(route):
    global etag,remote
    req=route.request
    assert req.method=='OPTIONS' or req.headers.get('authorization','').startswith('Basic ')
    h={'Access-Control-Allow-Origin':base.rstrip('/'),'Access-Control-Allow-Headers':'authorization, depth, content-type, if-match, if-none-match','Access-Control-Allow-Methods':'PROPFIND, GET, PUT','Access-Control-Expose-Headers':'ETag','ETag':etag}
    if req.method=='OPTIONS': route.fulfill(status=204,headers=h)
    elif req.url.endswith('.nkversion'):
        if req.method=='GET':
            if '/nkdbv_' in req.url:version_reads.append(req.url)
            if req.url not in versions:route.fulfill(status=404,headers=h)
            else:route.fulfill(status=200,headers=h,body=versions[req.url])
        elif req.method=='PUT':
            if req.url in versions:
                assert '/nkdbi_' in req.url and req.headers.get('if-match')==etag
            else:
                assert req.headers.get('if-none-match')=='*'
            versions[req.url]=req.post_data
            route.fulfill(status=201,headers=h)
        else:raise AssertionError(req.method)
    elif req.method=='PROPFIND':
        route.fulfill(status=207,headers=h,body='<d:multistatus xmlns:d="DAV:"><d:response><d:href>/demo.nkdb</d:href><d:getetag>'+etag+'</d:getetag></d:response></d:multistatus>')
    elif req.method=='GET':
        if req.headers.get('if-none-match')==etag:route.fulfill(status=304,headers=h)
        else: route.fulfill(status=200,headers=h,json=remote)
    elif req.headers.get('if-match')!=etag:route.fulfill(status=412,headers=h)
    else:
        puts.append(req.headers.get('if-match'))
        remote=json.loads(req.post_data)
        h['ETag']=etag='"uploaded"'
        route.fulfill(status=204,headers=h)

with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile,sync_playwright() as pw:
    def launch():
        ctx=pw.chromium.launch_persistent_context(profile,channel='chrome',service_workers='block')
        p=ctx.pages[0]
        p.set_default_timeout(8000)
        p.route('https://dav.invalid/**',server)
        p.on('dialog',lambda d:d.accept())
        p.on('pageerror',lambda e: print(e))
        p.goto(base+'#/tools/projects')
        p.wait_for_selector('.nk-section')
        return ctx,p
    ctx,p=launch()
    panel=p.locator('.nk-section').first
    panel.locator('summary').click()
    for i,x in enumerate(['QA','https://dav.invalid/','','demo','SYNTHETIC_ONLY']):
        panel.locator('input').nth(i).fill(x)
    panel.get_by_text('Connect and list',exact=True).click()
    panel.get_by_text('Start from cloud · demo.nkdb',exact=True).click()
    p.wait_for_function("WS.get('notes')?.text==='remote'")
    wait_for_storage(p,"async () => await WS.file(WS.id+'/dav-v2').then(x=>x?.mode==='normal' && x.key.extractable===false && !x.auth)")
    def open_index():
        p.locator('.ws-active .ws-versions > summary').click()
        p.locator('.ws-remote-history > summary').click()
        return p.locator('.ws-remote-history')
    ctx.set_offline(True)
    p.evaluate("WS.snapshot('DAV shared')")
    assert not versions
    ctx.close()
    etag='"b"'
    remote['data']['notes']['text']='after restart'
    ctx,p=launch()
    p.wait_for_function("WS.get('notes')?.text==='after restart'")
    wait_for_storage(p,"async()=>!(await WS.nextVersion((await WS.file(WS.id+'/dav-v2')).uid))")
    host=open_index()
    host.get_by_text('1 / 100',exact=True).wait_for()
    assert not version_reads
    count=p.evaluate('WS.list().length')
    host.get_by_text('Restore as copy',exact=True).click()
    p.wait_for_function('n=>WS.list().length===n+1',arg=count)
    assert len(version_reads)==1
    print('PASS direct WebDAV history after restart')
    wait_for_storage(p,"async () => await WS.file(WS.id+'/dav-v2').then(x=>x?.tag===String.fromCharCode(34)+'b'+String.fromCharCode(34))")
    p.evaluate("WS.save('notes',{text:'from browser'})")
    p.wait_for_timeout(2200)
    assert puts==['"b"'] and remote['data']['notes']['text']=='from browser'
    p.reload()
    p.wait_for_selector('.nk-section')
    p.locator('.nk-section summary').first.click()
    p.wait_for_timeout(600)
    p.locator('#cloud-state').click()
    p.locator('dialog[open]').get_by_text('Close',exact=True).click()
    etag='"parallel"'
    remote['data']['notes']['author']='peer'
    p.evaluate("WS.save('notes',{text:'independent'})")
    p.wait_for_function("WS.get('notes')?.author==='peer'")
    wait_for_storage(p,"async () => await WS.file(WS.id+'/dav-v2').then(x=>x?.ancestor?.data?.notes?.text==='independent')")
    for _ in range(80):
        if puts[-1]=='"parallel"':break
        p.wait_for_timeout(100)
    assert puts[-1]=='"parallel"'
    assert remote['data']['notes']=={'text':'independent','author':'peer'}, remote['data']['notes']
    p.reload()
    p.wait_for_selector('.nk-section')
    p.locator('.nk-section summary').first.click()
    p.wait_for_timeout(600)
    etag='"other-device"'
    remote['data']['notes']['text']='simultaneous'
    p.evaluate("WS.save('notes',{text:'ours'})")
    p.get_by_text('Review cloud version',exact=True).click()
    p.locator('.ws-compare button').click()
    p.get_by_text('Replace local project',exact=True).click()
    p.wait_for_function("WS.get('notes')?.text==='simultaneous'")
    p.wait_for_function("WS.pack().then(f=>f.history.some(h=>h.recovery && h.obj.data.notes.text==='ours'))")
    panel=p.locator('.nk-section').first
    if not panel.evaluate("el=>el.open"):panel.locator('summary').click()
    p.get_by_text('Stop sync',exact=True).click()
    wait_for_storage(p,"async () => await WS.file(WS.id+'/dav-v2').then(x=>!x)")
    assert p.evaluate("!JSON.stringify(localStorage).includes('SYNTHETIC_ONLY')")
    ctx.close()
    print('PASS initial pull, Chrome process restart, encrypted binding, remote pull, upload and revocation')
