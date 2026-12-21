"""Two isolated profiles, two in-memory conditional WebDAV servers, no real accounts."""
import os
from base64 import b64encode
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

BASE = os.environ.get('TEST_URL', 'http://localhost:4174/').rstrip('/') + '/'


class Cloud:
    def __init__(self, host, temporary=True):
        self.temporary = temporary
        self.url = f'https://{host}.invalid/files/'
        self.token = 'fixture-' + host
        self.files = {}
        self.reject_manifest = self.corrupt_read = False
        self.errors = []

    def config(self):
        return dict(provider='dav', url=self.url, user='qa', password=self.token,
                    name='school', history='all', policy='manual', temporary=self.temporary)

    def serve(self, route):
        req = route.request
        headers = {
            'access-control-allow-origin': req.headers.get('origin', BASE.rstrip('/')),
            'access-control-allow-methods': 'GET, PUT',
            'access-control-allow-headers': 'authorization, content-type, if-match, if-none-match, cache-control, pragma',
            'access-control-expose-headers': 'ETag',
        }

        def send(status, value=None, tag=None):
            if tag:
                headers['ETag'] = tag
            route.fulfill(status=status, headers=headers, json=value)

        def unexpected(msg):
            self.errors.append(msg)
            send(400)

        if req.method == 'OPTIONS':
            return send(204)
        expected = 'Basic ' + b64encode(('qa:' + self.token).encode()).decode()
        if req.all_headers().get('authorization') != expected:
            return unexpected('Wrong credential for destination')
        filename = urlsplit(req.url).path.rsplit('/', 1)[-1]
        manifest = filename == 'nkdbw_school.nkspace'
        if not (manifest or filename.endswith('.nkpart')):
            return unexpected('Unexpected file type')
        tag, body = self.files.get(filename, (None, None))
        if req.method == 'GET':
            if tag is None:
                return send(404)
            if req.headers.get('if-match', tag) != tag:
                return send(412)
            if self.corrupt_read and not manifest:
                # A server acknowledged PUT, but returns different bytes under the same ETag.
                project = dict(body['data']['project'], name='damaged')
                body = dict(body, data=dict(body['data'], project=project))
            return send(200, body, tag)
        if req.method != 'PUT' or (tag and not manifest):
            return unexpected('Attempted to overwrite an immutable part')
        if tag is None and req.headers.get('if-none-match') != '*':
            return unexpected('Unconditional create')
        if tag and 'if-match' not in req.headers:
            return unexpected('Unconditional update')
        if tag and (req.headers['if-match'] != tag or self.reject_manifest):
            return send(412)
        if self.token in req.post_data or expected in req.post_data:
            return unexpected('Secret in project data')
        new_tag = f'"{int(tag[1:-1])+1 if tag else 1}"'
        self.files[filename] = (new_tag, req.post_data_json)
        return send(201, tag=new_tag)

    def contents(self, deleted=False):
        result = {}
        for item in self.files['nkdbw_school.nkspace'][1]['data']['items']:
            tag, part = self.files['nkdbp_' + item['rev'] + '.nkpart']
            assert item['tag'] == tag and part['data']['id'] == item['id']
            if bool(item.get('deleted')) == deleted:
                project = part['data']['project']
                assert project['name'] not in result, 'Duplicate after retry'
                result[project['name']] = project
        return result


def start(page, project='local'):
    page.goto(BASE + '?project=' + project + '#/tools/projects')
    page.wait_for_selector('#nk-save')
    page.wait_for_function('!!window.nkSpaces && !!window.NKStorage')


def profile(browser, clouds, errors):
    ctx = browser.new_context(service_workers='block', reduced_motion='reduce')
    ctx.add_init_script("""localStorage.setItem('nkdb:workspace-tour:1','done');
        localStorage.setItem('nkdb:welcome:4','seen')""")
    for cloud in clouds:
        ctx.route(cloud.url + '**', cloud.serve)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(10000)
    start(page)
    return page


def connect(page, cloud, sid='local', create=True):
    return page.evaluate('([sid,cfg,create])=>nkSpaces.connect(sid,cfg,create)',
                         [sid, cloud.config(), create])


def sync(page):
    page.evaluate("()=>nkSpaces.sync(WS.workspaceId,'sync')")


def edit(page, text):
    page.evaluate("async text=>{WS.save('notes',{text});await WS.saveLocal()}", text)


def snapshot(page):
    return page.evaluate("""async()=>Object.fromEntries(await Promise.all(
        WS.registry.projects().filter(p=>!p.deleted).map(async p=>[p.name,await WS.readProject(p.id)])))""")


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    source, target = Cloud('school'), Cloud('backup', temporary=False)
    errors = []
    first, other = (profile(browser, (source, target), errors) for _ in range(2))
    moved = first.evaluate("""async()=>{
        WS.registry.change('local',{auto:false})
        WS.meta({name:'Alpha',updated:Date.now()})
        return await WS.create('Beta',{data:{notes:{text:'beta'}},database:'AQID',
            history:[{at:123456,manual:true,label:'before',author:'qa',
                obj:{format:'deepDB/2',name:'Beta',database:'',data:{notes:{text:'old'}}}}]},false)
    }""")
    edit(first, 'alpha')
    assert connect(first, source) == 'local'
    assert set(source.contents()) == {'Alpha', 'Beta'}
    edit(other, 'personal')
    assert other.evaluate("""cfg=>nkSpaces.connect('local',cfg,true).then(()=>0,e=>e.status)""",source.config())==412
    isolated = connect(other, source, create=False)
    assert isolated != 'local'
    assert other.evaluate("WS.get('notes').text") == 'personal'
    alpha = other.evaluate("sid=>WS.registry.projects(sid).find(p=>p.name==='Alpha').id", isolated)
    start(other, alpha)
    assert other.evaluate("WS.workspaceId") == isolated
    data = snapshot(other)
    assert set(data) == {'Alpha', 'Beta'}
    assert data['Beta']['database'] == 'AQID'
    assert data['Beta']['history'][0]['obj']['data']['notes']['text'] == 'old'
    # Reject foreign catalogue fields. Do not apply a valid sibling first.
    edit(first, 'incoming')
    first.evaluate('''async()=>{const p=WS.registry.projects().find(x=>x.name==='Beta')
        WS.meta({name:'Edited',updated:Date.now()},p.id)}''')
    sync(first)
    bad = source.contents()['Edited']['meta']
    bad['workspaceId'] = 'local'
    assert other.evaluate("""nkSpaces.sync(WS.workspaceId,'sync').then(()=>0,e=>e.status)""") == 422
    assert snapshot(other)['Alpha']['data']['notes']['text']=='alpha'
    del bad['workspaceId']
    first.evaluate('''async()=>{const p=WS.registry.projects().find(x=>x.name==='Edited')
        WS.meta({name:'Beta',updated:Date.now()},p.id)}''')
    sync(first)
    sync(other)
    assert snapshot(other)['Alpha']['data']['notes']['text']=='incoming'
    parts = len(source.files)
    edit(other, 'from second profile')
    sync(other)
    assert len(source.files) == parts + 1, 'Rewrote unchanged project'
    sync(first)
    assert snapshot(first)['Alpha']['data']['notes']['text'] == 'from second profile'
    edit(first, 'retry me')
    source.reject_manifest = True
    assert first.evaluate("""async()=>{
        try{await nkSpaces.sync('local','sync')}catch(e){return e.status}
    }""") == 412
    assert snapshot(first)['Alpha']['data']['notes']['text'] == 'retry me'
    assert source.contents()['Alpha']['data']['notes']['text'] == 'from second profile'
    source.reject_manifest = False
    sync(first)
    sync(other)
    assert snapshot(other)['Alpha']['data']['notes']['text'] == 'retry me'

    destination = first.evaluate("WS.registry.add('Backup')")
    assert connect(first, target, destination) == destination
    first.evaluate('([pid,to])=>WS.registry.plan([pid],to)', [moved, destination])
    target.corrupt_read = True
    assert first.evaluate("""async()=>{
        try{await WS.registry.commitMoves();return false}
        catch{return WS.registry.plans().length===1}
    }""")
    assert set(snapshot(first)) == {'Alpha', 'Beta'}
    assert set(source.contents()) == {'Alpha', 'Beta'}
    assert target.contents() == {}
    target.corrupt_read = False
    assert 'fixture-backup' not in first.evaluate('JSON.stringify(sessionStorage)')
    first.evaluate('sessionStorage.clear()')
    start(first)
    assert first.evaluate("WS.registry.commitMoves().then(()=>0,e=>e.status)")==401
    assert connect(first,source,create=False)=='local'
    first.evaluate('WS.registry.commitMoves()')
    assert first.evaluate("WS.registry.plans().length") == 0
    assert first.evaluate("sid=>WS.registry.projects(sid).map(p=>p.id)", destination) == [moved]
    assert set(source.contents()) == {'Alpha'}
    assert source.contents(deleted=True)['Beta']['database'] == 'AQID'
    assert set(target.contents()) == {'Beta'}
    assert target.contents()['Beta']['history'][0]['obj']['data']['notes']['text'] == 'old'
    assert target.contents()['Beta']['database'] == 'AQID'
    for page in [first, other]:
        assert 'fixture-' not in page.evaluate("JSON.stringify(localStorage)")
    assert not (errors or source.errors or target.errors), (errors, source.errors, target.errors)
    browser.close()
    print('PASS two profiles, isolated pull, delta sync, stale manifest, corrupted move, retry after reload and preserved history')
