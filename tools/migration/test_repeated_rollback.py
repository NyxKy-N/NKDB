"""Verify edited 4.x → 5.x → 4.x → 5.x cycles in a fresh profile for each release.

Run build_legacy.py and build the candidate before this test. With --offline
each new generation is installed online and opened with the network disabled.
"""
import argparse
import base64
import sqlite3
import traceback
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

from test_legacy_roundtrip import BASE, ROOT, SEED, TAGS, Files, compare, database


def attachment(generation):
    """Keep distinct valid SQLite bytes for every editor generation."""
    db = sqlite3.connect(':memory:')
    try:
        db.deserialize(base64.b64decode(database()))
        db.execute('INSERT INTO fixture VALUES (?, ?)', (generation + 100, '修改 · ' + str(generation)))
        db.commit()
        return base64.b64encode(db.serialize()).decode('ascii')
    finally:
        db.close()


MODERN_EDIT = """async ([cycle, db]) => {
    const er = WS.get('er')
    const parent = er.model.entities.find(e=>e.id==='n0')
    parent.candidateKeys = [{id:'alt',name:'Alternate '+cycle,members:['code','region']}]
    parent.attributes = parent.attributes.filter(a=>!['code','region','total'].includes(a.id))
    parent.attributes.push(
      {id:'code',name:'Code',type:'INT',min:1,max:1},
      {id:'region',name:'Region',type:'INT',min:1,max:1},
      {id:'total',name:'Total',type:'INT',derived:{
        sources:['code','region'],expression:'Code + Region + '+cycle,stored:false
      }})
    er.model.isas[0].strategy = 'single-table'
    if(!WS.save('er',er)||!WS.save('lintConfig',{namingStyle:'snake_case',minCommentCoverage:50+cycle}))
      throw Error('Could not write model and settings')
    await WS.file(WS.id+'/db', Uint8Array.from(atob(db),x=>x.charCodeAt(0)))
    // Pin the oldest new milestones so that a legacy 30-row limit evicts them.
    for(let i=0; i<(cycle===1?31:6); i++){
      const label='5.x '+cycle+'-'+i
      if(!WS.save('notes',{text:label})||!await WS.manualSave(label))throw Error('Missing checkpoint '+label)
      if(i<10){
        const head=(await WS.pack()).history[0]
        if(head.label!==label)throw Error('Incorrect checkpoint order')
        await WS.pinHistory(WS.id,[{...head,pinned:true,milestone:label}])
      }
    }
    return WS.pack()
}"""


def legacy_edit(page, url, cycle, before):
    page.goto(url + 'er')
    page.locator('#erCanvas').wait_for()
    page.locator('[data-act=add-entity]').first.click()
    page.wait_for_function('n=>WS.get("er").model.entities.length===n', arg=3+cycle)
    page.keyboard.press('Escape')
    blob = attachment(-cycle)
    edited = page.evaluate("""async ([cycle,db])=>{
        await WS.file(WS.id+'/db', Uint8Array.from(atob(db),x=>x.charCodeAt(0)))
        if(!WS.save('notes',{text:'4.x '+cycle})||!await WS.manualSave('Rollback '+cycle))
          throw Error('Could not commit rollback edit')
        return WS.pack()
    }""", [cycle, blob])
    assert edited['database'] == blob == edited['history'][0]['obj']['database']
    assert edited['data']['notes']['text'] == '4.x ' + str(cycle)
    assert edited['history'][0]['obj']['data']['er'] == edited['data']['er']
    previous = before['data']['er']['model']['entities']
    current = edited['data']['er']['model']['entities']
    assert [(e['id'], e['name']) for e in previous] == [(e['id'], e['name']) for e in current[:-1]]
    for kind in ('ra', 'translater', 'noer'):
        assert edited['data'][kind] == before['data'][kind], kind
    return edited


def check(browser, server, tag, dist, offline):
    old = BASE / tag / 'next' / 'dist'
    if not (old/'index.html').is_file() or not (BASE/tag/'commit.txt').is_file():
        raise ValueError(f'Run build_legacy.py first for {tag}')
    url = f'http://127.0.0.1:{server.server_port}/#/tools/'
    errors = []
    with browser.new_context(service_workers='allow' if offline else 'block', reduced_motion='reduce') as context:
        context.on('page', lambda p: p.on('pageerror', lambda e: errors.append(str(e))))
        context.add_init_script("""if(window===top&&location.protocol==='http:'){
            localStorage.setItem('nkdb:welcome:4','seen')
            localStorage.setItem('nkdb:workspace-tour:1','done')
        }""")

        def launch(directory, previous=None):
            server.release = directory
            if previous:
                if offline:
                    context.set_offline(False)
                    installed = set(context.service_workers)
                    previous.evaluate("""async()=>{
                        const reg=await navigator.serviceWorker.ready
                        window.previousWorker=navigator.serviceWorker.controller
                        await reg.update()
                        window.updated=reg
                    }""")
                    previous.wait_for_function('!!updated.waiting||navigator.serviceWorker.controller!==previousWorker')
                    worker, = [w for w in context.service_workers if w not in installed]
                previous.close(run_before_unload=False)
                if offline:
                    # ER creates additional worker clients. Closing its page
                    # does not synchronously retire those clients. Observe the
                    # new worker's activation without opening another tab
                    # under the previous worker, which would pin it again.
                    worker.evaluate("""()=>new Promise((resolve,reject)=>{
                        const sw=self.registration.waiting || self.registration.active
                        const timer=setTimeout(()=>reject(Error('Activation timed out: '+sw.state)),30000)
                        function check(){
                            if(sw.state==='activated'){clearTimeout(timer);resolve()}
                            if(sw.state==='redundant'){clearTimeout(timer);reject(Error('Discarded update'))}
                        }
                        sw.addEventListener('statechange',check)
                        check()
                    })""")
                context.set_offline(offline)
            page = context.new_page()
            page.set_default_timeout(30000)
            page.goto(url+'projects')
            page.locator('#sort').wait_for()
            page.evaluate('window.nkReady')
            if offline:
                page.wait_for_function('!!navigator.serviceWorker.controller')
            version = page.evaluate('DEEPDB_VERSION')
            assert (version == tag[1:] if directory == old else version.startswith('5.')), version
            return page

        p = launch(old)
        seed = p.evaluate(SEED, database())
        initial = seed['original']
        inactive = p.evaluate('id=>WS.readProject(id)', seed['other'])
        p = launch(dist, p)
        assert p.evaluate('!!WS.rollbackHistory'), 'Candidate lacks rollback history protection'
        compare(initial, p.evaluate('WS.pack()'), 'first migration')
        protected = []
        for cycle in (1, 2):
            blob = attachment(cycle)
            before = p.evaluate(MODERN_EDIT, [cycle, blob])
            assert before['database'] == blob == before['history'][0]['obj']['database']
            assert before['data'] == before['history'][0]['obj']['data']
            assert len(before['history']) > 30 and any(r.get('pinned') for r in before['history'])
            assert before['data']['lintConfig']['minCommentCoverage'] == 50+cycle
            protected.append(before)
            p = launch(old, p)
            assert p.evaluate('WS.id') == seed['id']
            edited = legacy_edit(p, url, cycle, before)
            p = launch(dist, p)
            active = p.evaluate('WS.pack()')
            # 4.0.x cannot see the lintConfig slot. Its edits still have to
            # survive in the active project, alongside the 5.x settings.
            compare({**edited, 'data': {**edited['data'], 'lintConfig': before['data']['lintConfig']}},
                    active, 'active rollback edits')
            compare(initial, p.evaluate('WS.upgradeBackup.exportProject(WS.id)'), 'first snapshot')
            compare(inactive, p.evaluate('id=>WS.readProject(id)', seed['other']), 'inactive project')
            if tag == 'v4.5.0':
                assert all(row in active['history'] for row in before['history'])
                parent = active['data']['er']['model']['entities'][0]
                assert parent['candidateKeys'] == before['data']['er']['model']['entities'][0]['candidateKeys']
                assert next(a for a in parent['attributes'] if a['id']=='total')['derived']['sources'] == ['code','region']
            else:
                assert len(edited['history']) == 30
                assert any(row.get('pinned') and row not in edited['history'] for row in before['history'])
            p.close()
            p = launch(dist)
            compare(active, p.evaluate('WS.pack()'), 'persisted rollback edits')
            assert not errors, errors
            print(tag, 'cycle', cycle, 'history', len(before['history']), '→', len(edited['history']), flush=True)

        # Deliberately do not open Settings between cycles. Starting to edit
        # again in 5.x must preserve the first pre-rollback snapshot too.
        records = p.evaluate('WS.rollbackHistory.list()')
        matches = [r for r in records if r['projectId'] == seed['id']]
        assert len(matches) == len(protected), ('Unexpected rollback snapshots', tag, len(matches))
        existing = set(p.evaluate('WS.list().map(project=>project.id)'))
        copies = {}
        for record, original in zip(sorted(matches, key=lambda row: row['at']), protected):
            compare(original, p.evaluate('id=>WS.rollbackHistory.archive(id)', record['id']), 'rollback archive')
            restored = p.evaluate('id=>WS.rollbackHistory.restore(id)', record['id'])
            assert restored and restored not in existing and restored not in copies
            copies[restored] = original
            assert p.evaluate('WS.id') == seed['id']
            compare(active, p.evaluate('WS.pack()'), 'restoring must not replace active edits')
        p.close()
        p = launch(dist)
        for pid, original in copies.items():
            compare(original, p.evaluate('id=>WS.readProject(id)', pid), 'reopened recovery copy', name=False)
        compare(active, p.evaluate('WS.pack()'), 'original remains active after recovery and restart')
        compare(inactive, p.evaluate('id=>WS.readProject(id)', seed['other']), 'inactive after recovery')
        assert not errors, errors
        print('PASS', tag, 'two edited cycles, two complete recovery copies', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tags', nargs='+', choices=TAGS, default=TAGS)
    parser.add_argument('--dist', type=Path, default=ROOT/'next/dist')
    parser.add_argument('--offline', action='store_true')
    args = parser.parse_args()
    if not __debug__:
        raise SystemExit('Run with assertions enabled')
    version = args.dist/'assets/js/version.js'
    build = version.read_text(encoding='utf-8')
    print(build.strip(), flush=True)
    failed = []
    with ThreadingHTTPServer(('127.0.0.1', 0), Files) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with pw.chromium.launch(channel='chrome') as browser:
                print('Chrome', browser.version, 'offline', args.offline, flush=True)
                for tag in args.tags:
                    try:
                        check(browser, server, tag, args.dist, args.offline)
                        assert version.read_text(encoding='utf-8') == build, 'Candidate changed during test'
                    except Exception:
                        traceback.print_exc()
                        failed.append(tag)
        finally:
            server.shutdown()
    if failed:
        raise SystemExit('FAIL ' + ', '.join(failed))
