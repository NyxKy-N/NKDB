"""Exercise installed web builds with real UI edits in one isolated origin per version."""
import argparse
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

from mac_editor_web import TOOLS, READ, visit, change
from test_legacy_roundtrip import ROOT, BASE, TAGS, Files, compare


class Loopback(ThreadingHTTPServer):
    request_queue_size = 128


def exercise(context, server, tag, dist):
    legacy = BASE/tag/'next/dist'
    if not (legacy/'index.html').is_file() or not (BASE/tag/'commit.txt').is_file():
        raise FileNotFoundError(f'Run tools/migration/build_legacy.py before testing {tag}')
    url = f'http://127.0.0.1:{server.server_port}/'
    context.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('designerdb:v1:lang','en')""")
    errors = []
    context.on('page',lambda p:p.on('pageerror',lambda e: errors.append(str(e))))

    def launch(folder):
        for old in context.pages:
            old.close()
        server.release = folder
        page = context.new_page()
        page.set_default_timeout(18000)
        visit(page,url,'projects')
        version=page.evaluate('DEEPDB_VERSION')
        assert (version==tag[1:] if folder==legacy else version.startswith('5.')),version
        print('Opened',version,flush=True)
        return page

    def edit(page, generation, offset):
        result = {}
        for tool in TOOLS:
            print(tag,generation,tool,flush=True)
            visit(page,url,tool)
            result[tool]=change(page,tool,generation=='First',generation=generation,offset=offset)
        visit(page,url,'projects')
        # 4.5 can commit a late camera fit on editor teardown. Reopen the
        # old version before taking the pre-upgrade baseline so we compare
        # what actually persisted, including every field of the final view.
        if page.evaluate('DEEPDB_VERSION').startswith('4.'):
            page.reload()
            page.locator('#sort').wait_for()
            for tool in TOOLS:
                assert page.evaluate(READ,tool)==result[tool],tool
        return result

    page=launch(legacy)
    original=page.evaluate('WS.id')
    edit(page,'First',72)
    live=page.evaluate('WS.pack()')
    snapshots=[]
    for cycle in (1,2):
        page=launch(dist)
        compare(live,page.evaluate('WS.pack()'),'upgrade')
        before=edit(page,'New'+str(cycle),-72)
        frozen=page.evaluate('WS.pack()')
        # Reopening an editor can auto-fit its viewport. Compare the protected
        # document against the actual Save checkpoint, not a later camera fit.
        checkpoint=frozen['history'][0]['obj']
        for tool in TOOLS:
            assert checkpoint['data'][tool].get('model')==frozen['data'][tool].get('model'),tool
        frozen['data']=checkpoint['data']
        snapshots.append((frozen,before))
        page=launch(legacy)
        assert page.evaluate('WS.id')==original
        for tool in TOOLS:
            assert page.evaluate(READ,tool)==before[tool],tool
        latest=edit(page,'Old'+str(cycle),72)
        live=page.evaluate('WS.pack()')
        page=launch(dist)
        compare(live,page.evaluate('WS.pack()'),'rollback edits')
        assert page.evaluate('WS.id')==original
        assert not errors,errors
    records=page.evaluate('WS.rollbackHistory.list()')
    assert len(records)==len(snapshots),records
    copies=[]
    for record,(saved,expected) in zip(sorted(records,key=lambda r:r['at']),snapshots):
        archive=page.evaluate('id=>WS.rollbackHistory.archive(id)',record['id'])
        if saved['data']!=archive['data']:
            print('DIFF',[(t,saved['data'][t],archive['data'][t]) for t in TOOLS if saved['data'][t]!=archive['data'][t]])
        compare(saved,archive,'archive')
        ids=page.evaluate('WS.list().map(row=>row.id)')
        page.goto(url+'#/tools/settings')
        box=page.locator('[data-upgrade-backup]')
        box.locator('summary').wait_for()
        if not box.evaluate('el=>el.open'):
            box.locator('summary').click()
        panel=box.locator('[data-rollback-history]')
        panel.locator('select').select_option(value=record['id'])
        panel.get_by_role('button',name='Restore history to a separate project').click()
        page.wait_for_function('n=>WS.list().length===n',arg=len(ids)+1)
        page=launch(dist)
        copy,=set(page.evaluate('WS.list().map(row=>row.id)'))-set(ids)
        copies.append((copy,saved,expected))
        compare(live,page.evaluate('WS.pack()'),'active after restore')
    for copy,saved,expected in copies:
        compare(saved,page.evaluate('id=>WS.readProject(id)',copy),'restored',name=False)
    for project,expected in [(pid,exp) for pid,_,exp in copies]+[(original,latest)]:
        for tool in TOOLS:
            visit(page,url+'?project='+project,tool)
            assert page.evaluate('WS.id')==project
            assert page.evaluate(READ,tool)==expected[tool],tool
    assert not errors,errors
    print('PASS',tag,'20 UI edits and saves, two separate history recoveries, all 12 reopened editors',flush=True)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tags',nargs='+',choices=TAGS,default=['v4.0.0','v4.5.0'])
    parser.add_argument('--dist',type=Path,default=ROOT/'next/dist')
    parser.add_argument('--evidence',type=Path)
    args=parser.parse_args()
    if not __debug__:
        raise SystemExit('Run with assertions enabled')
    with sync_playwright() as pw,pw.webkit.launch() as browser:
        print('WebKit',browser.version,flush=True)
        for tag in args.tags:
            with Loopback(('127.0.0.1',0),Files) as server,browser.new_context(
                    service_workers='block',locale='en-US',viewport=dict(width=1600,height=1000)) as context:
                Thread(target=server.serve_forever,daemon=True).start()
                try:
                    exercise(context,server,tag,args.dist.resolve())
                except Exception:
                    if args.evidence and context.pages:
                        args.evidence.mkdir(exist_ok=True,parents=True)
                        context.pages[-1].screenshot(path=args.evidence/f'{tag}-failure.png')
                    raise
                finally:
                    server.shutdown()


if __name__=='__main__':
    main()
