"""Run real release shells on one isolated origin. Build them with build_legacy.py first."""
import argparse
import base64
import json
import sqlite3
import traceback
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

from playwright.sync_api import sync_playwright
from build_legacy import ROOT, BASE, TAGS


class Files(SimpleHTTPRequestHandler):
    def __init__(self, request, address, server):
        super().__init__(request, address, server, directory=str(server.release))

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, *args):
        pass


def database():
    db = sqlite3.connect(':memory:')
    try:
        db.execute('CREATE TABLE fixture(id INTEGER PRIMARY KEY, label TEXT)')
        db.execute("INSERT INTO fixture VALUES (7, 'È · 数据')")
        db.commit()
        return base64.b64encode(db.serialize()).decode('ascii')
    finally:
        db.close()


SEED = """async database=>{
    const entities=['Parent','Name','名称'].map((name,i)=>({
        id:'n'+i,name,x:i*320+100,y:100+200*(i!==0),fks:[],attributes:[
            {id:'a'+i,name:'Numero',key:true,type:'int',nocard:true},
            {id:'com'+i,name:'Address',composite:true,children:[
                {id:'sub'+i,name:'路',min:0,max:1,type:'VARCHAR(100)'}]}
        ]}))
    const model={name:'È · 数据',entities,relationships:[{id:'r',name:'Link',x:200,y:540,
        attributes:[{id:'date',name:'MembershipDate',type:'DATE'}],
        participants:[1,2].map(i=>({id:'p'+i,entityId:'n'+i,role:'',min:i-1,max:'N'}))}],
        isas:[{id:'i',parentId:'n0',childIds:['n1','n2'],totality:'t',exclusivity:'e'}]}
    const slots={
        er:{model},notes:{text:'initial'},
        translater:{dialect:'SQLite',tables:[{name:'T',id:'t',_columnOrder:true,attrs:[
            {id:'a',name:'a',pk:true,_type:'INT',_pkOrder:1},{id:'b',name:'b',pk:true,_type:'INT',_pkOrder:0}]}]},
        noer:{model:{name:'Documents',collections:[{id:'m',name:'Orders',x:100,y:120,
            fields:[{id:'u',name:'id'}]}],links:[]}},
        ra:{model:{name:'Query',root:{kind:'relation',id:'leaf',name:'Orders',cols:'id,region'}}}}
    for(const [k,v] of Object.entries(slots))if(!WS.save(k,v))throw Error('save '+k)
    await WS.file(WS.id+'/db', Uint8Array.from(atob(database),c=>c.charCodeAt(0)))
    await WS.snapshot('Legacy 1')
    WS.save('notes',{text:'revision 2'})
    await WS.snapshot('Legacy 2')
    const original=await WS.pack()
    const other=await WS.create('Inactive',original,false)
    return {original,other,id:WS.id}
}"""


def compare(want, got, label, name=True):
    for field in ('format', 'database', 'data', 'history') + (('name',) if name else ()):
        if want[field] != got[field]:
            if field == 'data':
                fields = [k for k in set(want[field]) | set(got[field]) if want[field].get(k) != got[field].get(k)]
                raise AssertionError((label, field, fields))
            raise AssertionError((label, field, len(want[field]), len(got[field])))


def check(browser, server, tag, dist):
    old = BASE / tag / 'next/dist'
    if not (old / 'index.html').exists() or not (BASE / tag / 'commit.txt').exists():
        raise ValueError(f'Run build_legacy.py first for {tag}')
    url = f'http://127.0.0.1:{server.server_port}/#/tools/'
    errors = []
    with browser.new_context(service_workers='block', reduced_motion='reduce') as context:
        context.on('page', lambda p: p.on('pageerror', lambda e: errors.append(str(e))))
        context.add_init_script("""if(window === top && location.protocol === 'http:'){
            localStorage.setItem('nkdb:welcome:4','seen')
            localStorage.setItem('nkdb:workspace-tour:1','done')
        }""")

        def open_release(directory):
            server.release = directory
            p = context.new_page()
            p.set_default_timeout(18000)
            p.goto(url+'projects')
            p.locator('#sort').wait_for()
            p.evaluate('window.nkReady')
            version = p.evaluate('window.DEEPDB_VERSION')
            assert version == tag[1:] if directory == old else version.startswith('5.'), version
            print(tag, version, p.evaluate("""fetch('assets/js/version.js').then(r=>r.text()).then(s=>s.split('NKDB_BUILD=')[1]||'legacy')""").strip(), flush=True)
            return p

        p = open_release(old)
        blob = database()
        seed = p.evaluate(SEED, blob)
        current = seed['original']
        assert len(current['history']) == 2 and current['database'] == blob
        assert set(current['data']) >= {'er','ra','noer','translater','notes'}
        inactive = p.evaluate('id=>WS.readProject(id)', seed['other'])
        compare(current, inactive, 'legacy import', name=False)
        p.close()
        for step, directory in enumerate([dist, old, dist]):
            p = open_release(directory)
            assert p.evaluate('WS.id') == seed['id']
            compare(current, p.evaluate('WS.pack()'), 'same origin reopen')
            compare(inactive, p.evaluate('id=>WS.readProject(id)', seed['other']), 'inactive')
            copied = p.evaluate("""async payload=>{
                const pid=await WS.create('Imported copy',payload,false)
                return WS.readProject(pid)
            }""", json.loads(json.dumps(current)))
            compare(current, copied, 'file data', name=False)
            if step == 2:
                break
            p.goto(url+'er')
            p.locator('#erCanvas').wait_for()
            p.locator('[data-act=add-entity]').first.click()
            p.wait_for_function('(n)=>WS.get("er").model.entities.length===n', arg=4+step)
            p.keyboard.press('Escape')
            if directory == old and tag in TAGS[:2]:
                # The older ER shortcut opens the named model dialog. Use the
                # actual project checkpoint primitive on those two releases.
                assert p.evaluate("WS.manualSave('Rollback edit')")
            else:
                p.keyboard.press('Control+s')
            # A polling callback that returns an IDB Promise can finish early
            # on older shells. Inspect the same committed snapshot we return.
            edited = p.evaluate("""async n=>{
                const start=performance.now()
                for (;;) {
                    const saved=await WS.pack()
                    if(!WS.hasUnsaved?.()&&saved.history.length>n)return saved
                    if(performance.now()-start>15000)throw Error('Missing checkpoint after edit')
                    await new Promise(resolve=>requestAnimationFrame(resolve))
                }
            }""", len(current['history']))
            assert len(edited['history']) > len(current['history'])
            assert len(edited['history'][0]['obj']['data']['er']['model']['entities']) == 4 + step
            assert edited['database'] == blob
            assert all(row in edited['history'] for row in current['history'])
            for slot in ('notes','noer','translater','ra'):
                assert current['data'][slot] == edited['data'][slot], slot
            model = edited['data']['er']['model']
            assert len(model['entities']) == 4 + step
            for i, entity in enumerate(current['data']['er']['model']['entities']):
                assert model['entities'][i]['name'] == entity['name']
                assert model['entities'][i]['id'] == entity['id']
            assert model['entities'][0]['attributes'][1]['children'][0]['type']=='VARCHAR(100)'
            assert model['relationships'][0]['attributes'][0]['name']=='MembershipDate'
            assert [v['entityId'] for v in model['relationships'][0]['participants']] == ['n1','n2']
            assert model['isas'][0]['childIds'] == ['n1','n2']
            current = edited
            p.close()
        # A renderer closed before a checkpoint leaves a recovery journal.
        # Read both generations with the destination's actual Restore as copy UI.
        for generation, destination in enumerate([old, dist]):
            text = 'unsaved-' + str(generation)
            assert p.evaluate("text=>WS.save('notes',{text})", text)
            p.wait_for_function("n=>document.querySelector('[data-recover-drafts]')?.textContent.endsWith('('+n+')')", arg=generation+1)
            p.close(run_before_unload=False)
            p = open_release(destination)
            known = p.evaluate('WS.list().map(x=>x.id)')
            p.locator('[data-recover-drafts]').click()
            dialog = p.locator('dialog.ws-dialog[open]')
            dialog.evaluate('d=>Promise.allSettled(d.getAnimations().map(a=>a.finished))')
            # The list may be ordered by a random window identifier.
            for index in range(generation+1):
                if index:
                    p.locator('[data-recover-drafts]').click()
                    dialog.evaluate('d=>Promise.allSettled(d.getAnimations().map(a=>a.finished))')
                selector = 'p > button:first-of-type' if destination==old and tag in TAGS[:2] else '.nk-confirm'
                dialog.locator(selector).nth(index).click()
                p.wait_for_function('n=>WS.list().length===n', arg=len(known)+1)
                restored = p.evaluate("""ids=>WS.readProject(WS.list().find(x=>!ids.includes(x.id)).id)""", known)
                assert restored['database'] == blob
                known = p.evaluate('WS.list().map(x=>x.id)')
                if restored['data']['notes']['text'] == text:
                    break
            else:
                raise AssertionError('missing recovered note '+text)
            assert p.evaluate('WS.id') == seed['id']
        assert not errors, errors
        print('PASS', tag, '4→5→4→5', len(current['history']), 'history entries', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tags', nargs='+', choices=TAGS, default=TAGS)
    parser.add_argument('--browser', choices=['chrome','firefox','webkit'], default='chrome')
    args = parser.parse_args()
    failed = []
    with ThreadingHTTPServer(('127.0.0.1', 0), Files) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with (pw.chromium.launch(channel='chrome') if args.browser=='chrome' else getattr(pw,args.browser).launch()) as browser:
                print(args.browser, browser.version, flush=True)
                for tag in args.tags:
                    try:
                        check(browser, server, tag, ROOT/'next/dist')
                    except Exception:
                        traceback.print_exc()
                        failed.append(tag)
        finally:
            server.shutdown()
    if failed:
        raise SystemExit('FAIL ' + ', '.join(failed))
