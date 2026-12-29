"""Replay the same immutable models in an isolated standard or Exam browser."""
import gzip
import hashlib
import json
from pathlib import Path
import sys
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


ROOT=Path(__file__).with_name('route-c-inputs')
SELECTOR={'er':'#erCanvas','ra':'#raCanvas','noer':'#noerCanvas','translater':'#trTables'}


def replay(browser,base,case):
    payload=gzip.decompress((ROOT/case['file']).read_bytes())
    assert len(payload)==case['bytes'] and hashlib.sha256(payload).hexdigest()==case['sha256']
    content=json.loads(payload)
    key=case['tool']
    context=browser.new_context(viewport={'width':1440,'height':900},
        device_scale_factor=2,service_workers='block',locale='en-US')
    try:
        page=context.new_page()
        errors=[]
        page.on('pageerror',lambda e:errors.append(type(e).__name__))
        context.route('**/*',lambda route:route.continue_() if
            urlsplit(route.request.url).netloc==urlsplit(base).netloc else route.abort())
        page.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
            localStorage.setItem('nkdb:workspace-tour:1','done')
            localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')""")
        page.goto(base+'#/tools/projects')
        page.locator('#sort').wait_for()
        assert page.evaluate('([tool,data])=>WS.save(tool,data)',[key,content])
        page.evaluate("tool=>location.hash='#/tools/'+tool",key)
        page.locator(SELECTOR[key]).wait_for(state='attached',timeout=60000)
        for action in ['open','return']:
            if action=='return':
                page.goto(base+'#/tools/projects')
                page.locator('#sort').wait_for()
                page.go_back()
                page.locator(SELECTOR[key]).wait_for(state='attached',timeout=60000)
            data=page.evaluate("tool=>DDB.draft.load(tool)",key)
            if key=='er':
                model=data['model']
                assert len(model['entities'])+len(model['relationships'])==case['objects']
                assert sum(len(r['participants']) for r in model['relationships'])==case['edgesOrRefs']
                assert [f['name'] for f in model['entities'][0]['attributes'] if f.get('key')]==case['keys']
            elif key=='ra':
                todo=[data['model']['root']]
                ids=set()
                while todo:
                    node=todo.pop()
                    assert node['id'] not in ids
                    ids.add(node['id'])
                    todo.extend(node['children'])
                assert len(ids)==case['objects']
            elif key=='noer':
                rows=data['model']['collections']
                assert len(rows)==case['objects']
                valid={row['id'] for row in rows}
                refs=[f['ref'] for row in rows for f in row['fields'] if f['type']=='ref']
                assert len(refs)==case['edgesOrRefs'] and set(refs)<=valid
            else:
                tables=data['tables']
                assert len(tables)==case['objects']
                assert sum(len(t['foreignKeys']) for t in tables)==case['edgesOrRefs']
                for t in tables:
                    pk=sorted((f for f in t['attrs'] if f['pk']),key=lambda f:f['_pkOrder'])
                    assert [f['name'] for f in pk]==case['keys']
                    assert all(fk['refColumns']==case['keys'] for fk in t['foreignKeys'])
            assert not errors,errors
            print(case['file'],action,'PASS',flush=True)
    finally:
        context.close()


if __name__=='__main__':
    base=sys.argv[1].rstrip('/')+'/'
    if urlsplit(base).hostname not in {'localhost','127.0.0.1'}:
        raise ValueError('Local fixture server required')
    failures=[]
    with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as browser:
        for case in json.loads((ROOT/'manifest.json').read_text(encoding='utf-8'))['cases']:
            try:
                replay(browser,base,case)
            except Exception as exc:
                failures.append((case['file'],type(exc).__name__))
                print('FAIL',failures[-1],flush=True)
    if failures:
        raise SystemExit(1)
