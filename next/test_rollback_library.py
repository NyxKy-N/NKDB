"""Exercise named models and project renames against real 4.x writers."""
from test_rollback_current import BASE, Files, ROOT, TAGS, Path, Thread, ThreadingHTTPServer, argparse, sync_playwright


def exercise(browser, server, tag, dist):
    old = BASE / tag / 'next/dist'
    assert (old / 'index.html').exists(), 'Run tools/migration/build_legacy.py first'
    errors = []
    with browser.new_context(service_workers='block', reduced_motion='reduce') as context:
        context.on('page', lambda page: page.on('pageerror', lambda e: errors.append(str(e))))
        context.add_init_script("""if(window===top&&location.protocol==='http:'){localStorage.setItem('nkdb:welcome:4','seen')
          localStorage.setItem('nkdb:workspace-tour:1','done')}""")

        def launch(folder):
            server.release = folder
            page = context.new_page()
            page.goto(f'http://127.0.0.1:{server.server_port}/#/tools/projects')
            page.locator('#sort').wait_for()
            version = page.evaluate('DEEPDB_VERSION')
            assert (version == tag[1:] if folder == old else version.startswith('5.')), version
            return page

        def write(p, revision):
            for kind in ('er', 'noer', 'ra', 'translater'):
                assert p.evaluate("""([kind,revision])=>{
                  const name='Shop/里:1'
                  const model={name,entities:[],relationships:[],isas:[],collections:[],links:[],
                    root:{kind:'slot',id:'s',children:[]},revision}
                  return DDB.store.save(kind,name,model)
                }""", [kind, revision])
                p.wait_for_function('!WS.hasUnsaved?.()')
            return p.evaluate("""Object.fromEntries(Object.keys(localStorage).filter(key=>
              key.startsWith('designerdb:v1:index:')||key.endsWith(':Shop/里:1')).map(k=>[k,localStorage.getItem(k)]))""")

        for cycle in (1, 2):
            new = launch(dist)
            keep = write(new, 'new'+str(cycle))
            assert len(keep) == 8
            title = 'Renamed '+str(cycle)
            new.evaluate("""title=>WS.renameProject(WS.id,title)""", title)
            new.wait_for_function("title=>WS.list().find(p=>p.id===WS.id).name===title", arg=title)
            new.evaluate('WS.rollbackHistory.list()')
            new.close()
            legacy = launch(old)
            changed = write(legacy, 'old'+str(cycle))
            assert len(changed) == 8 and keep != changed
            legacy.close()

            current = launch(dist)
            rows = current.evaluate('WS.rollbackHistory.list()')
            assert rows == current.evaluate('WS.rollbackHistory.list()')
            for kind in ('er','noer','ra','translater'):
                saved = [item for item in rows if item['projectId']=='designerdb:v1:'+kind+':Shop/里:1']
                assert len(saved)==cycle, (kind, saved, rows)
                pid = current.evaluate('id=>WS.rollbackHistory.restore(id)', saved[0]['id'])
                data = current.evaluate('pid=>WS.readProject(pid)', pid)
                assert data['data'][kind]['model']['revision']=='new'+str(cycle), data
            local = next(item for item in rows if item['projectId']=='local')
            assert current.evaluate('id=>WS.rollbackHistory.archive(id)',local['id'])['name']==title
            assert current.evaluate('changed=>Object.entries(changed).every(([k,v])=>localStorage.getItem(k)===v)', changed)
            current.close()
            print('PASS', tag, 'cycle', cycle, 'four separate model recoveries, rename and unchanged legacy library',flush=True)
        assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tag', choices=TAGS)
    parser.add_argument('--dist', type=Path, default=ROOT/'next/dist')
    args = parser.parse_args()
    if not __debug__:
        raise SystemExit('Run with assertions enabled')
    with ThreadingHTTPServer(('127.0.0.1',0),Files) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with pw.chromium.launch(channel='chrome') as browser:
                for tag in ([args.tag] if args.tag else TAGS):
                    exercise(browser,server,tag,args.dist.resolve())
        finally:
            server.shutdown()
