"""Verify the current document independently of timeline[0] across a real downgrade.

Run tools/migration/build_legacy.py first. Only the two builds are read from
disk. Chrome gets a disposable origin and synthetic SQLite attachments.
"""
import argparse
import sys
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import quote

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools' / 'migration'))
from test_legacy_roundtrip import BASE, Files, ROOT, TAGS, compare
from test_repeated_rollback import attachment


SEED = """async ([past, now, changed])=>{
  const project=(text,database)=>({format:'deepDB/2',name:text,database,
    data:{notes:{text},lintConfig:{namingStyle:'snake_case',minCommentCoverage:52}}})
  const older=project('Older version',past)
  const history=[{at:123,label:'Previous',obj:older}]
  const ids={}
  ids.empty=await NKStorage.migrate({...project('Empty timeline',now),history:[]},0)
  ids.omitted=await NKStorage.migrate(project('No timeline',now),0)
  ids.databaseOnly=await NKStorage.migrate({format:'deepDB/2',name:'Database only',data:{},database:now},0)
  ids.imported=await NKStorage.migrate({...project('Imported',now),history},0)
  ids.restored=await NKStorage.migrate({...project('Before restore',past),history},0)
  await WS.replaceVersion(ids.restored,project('Restored',now))
  ids.database=await NKStorage.migrate({...project('Attachment',past),history},0)
  await WS.file(ids.database+'/db',Uint8Array.from(atob(changed),c=>c.charCodeAt(0)))
  ids.manual=WS.id
  await WS.file(WS.id+'/db',Uint8Array.from(atob(now),c=>c.charCodeAt(0)))
  if(!WS.save('notes',{text:'Manual'})||!await WS.manualSave('Manual'))
    throw Error('Manual save failed')
  const results={}
  for(const [name,id] of Object.entries(ids))results[name]={id,project:await WS.readProject(id)}
  return results
}"""

EDIT = """async ([name,db])=>{
  await WS.file(WS.id+'/db',Uint8Array.from(atob(db),c=>c.charCodeAt(0)))
  if(!WS.save('notes',{text:'Legacy '+name})||!await WS.manualSave('Legacy '+name))
    throw Error('Legacy save failed')
  return WS.pack()
}"""


def check(browser, server, tag, dist):
    old = BASE / tag / 'next/dist'
    if not (old / 'index.html').exists() or not (BASE / tag / 'commit.txt').exists():
        raise ValueError(f'Run tools/migration/build_legacy.py first for {tag}')
    errors = []
    with browser.new_context(service_workers='block', reduced_motion='reduce') as context:
        context.on('page', lambda p: p.on('pageerror', lambda e: errors.append(str(e))))
        context.add_init_script("""if(window===top&&location.protocol==='http:'){
            localStorage.setItem('nkdb:welcome:4','seen')
            localStorage.setItem('nkdb:workspace-tour:1','done')
        }""")

        def launch(directory, pid='local'):
            server.release = directory
            page = context.new_page()
            page.set_default_timeout(30000)
            page.goto(f'http://127.0.0.1:{server.server_port}/?project={quote(pid)}#/tools/projects')
            page.locator('#sort').wait_for()
            page.wait_for_function('!!window.WS?.readProject && !!window.NKStorage?.migrate')
            version = page.evaluate('DEEPDB_VERSION')
            assert (version == tag[1:] if directory == old else version.startswith('5.')), version
            assert page.evaluate('WS.id') == pid
            return page

        p = launch(dist)
        now, changed = attachment(2), attachment(3)
        original = p.evaluate(SEED, [attachment(1), now, changed])
        assert not original['empty']['project']['history'] and not original['omitted']['project']['history']
        assert original['databaseOnly']['project']['data'] == {}
        assert original['databaseOnly']['project']['database'] == now
        for case in ('imported', 'restored', 'database'):
            project = original[case]['project']
            head = project['history'][0]['obj']
            assert project['data'] != head['data'] and project['database'] != head['database'], case
        assert original['restored']['project']['data']['notes']['text'] == 'Restored'
        assert original['database']['project']['database'] == changed
        assert original['manual']['project']['database'] == now
        p.close()

        edited = {}
        for i, (case, item) in enumerate(original.items()):
            pid = item['id']
            p = launch(old, pid)
            blob = attachment(-i-1)
            result = p.evaluate(EDIT, [case, blob])
            assert result['database'] == blob and result['data']['notes']['text'] == 'Legacy '+case
            if 'lintConfig' in item['project']['data']:
                result['data']['lintConfig'] = item['project']['data']['lintConfig']
            edited[pid] = result
            p.close()

        p = launch(dist)
        entries = p.evaluate('WS.rollbackHistory.list()')
        assert p.evaluate('WS.rollbackHistory.list()') == entries, 'Listing duplicated a snapshot'
        failures, recovered = [], {}
        for case, item in original.items():
            pid = item['id']
            compare(edited[pid], p.evaluate('id=>WS.readProject(id)', pid), 'legacy '+case)
            ids = [row['id'] for row in entries if row['projectId'] == pid]
            if not ids:
                failures.append((case, 'missing protection'))
                continue
            archive = p.evaluate('id=>WS.rollbackHistory.archive(id)', ids[0])
            mismatch = [key for key in ('format','data','database','history') if archive[key] != item['project'][key]]
            if mismatch:
                failures.append((case, mismatch))
                continue
            copy = p.evaluate('id=>WS.rollbackHistory.restore(id)', ids[0])
            assert copy not in edited and copy not in recovered
            recovered[copy] = item['project']
        p.close()
        p = launch(dist)
        for pid, want in edited.items():
            compare(want, p.evaluate('id=>WS.readProject(id)', pid), 'legacy edits after recovery')
        for pid, want in recovered.items():
            compare(want, p.evaluate('id=>WS.readProject(id)', pid), 'copy after restart', name=False)
        assert not errors, errors
        assert not failures, failures
        print('PASS', tag, 'recovered and reopened', len(recovered), 'independent projects', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tag', choices=TAGS, default='v4.0.0')
    parser.add_argument('--dist', type=Path, default=ROOT/'next/dist')
    args = parser.parse_args()
    if not __debug__:
        raise SystemExit('Run with assertions enabled')
    with ThreadingHTTPServer(('127.0.0.1', 0), Files) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with pw.chromium.launch(channel='chrome') as browser:
                check(browser, server, args.tag, args.dist)
        finally:
            server.shutdown()
