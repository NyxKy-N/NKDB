"""Run identical editor workflows in isolated Chrome contexts against git v3.0.9 and next/dist."""
import io
import json
import mimetypes
import subprocess
import zipfile
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = 'http://localhost:41310/'
SEED = """() => {
  const er={name:'AB', entities:[{id:'one',type:'entity',name:'Legacy',x:200,y:300,
    attributes:[{id:'a',name:'id',key:true}],fks:[]}],relationships:[],isas:[]}
  WS.save('er',{model:er})
  WS.save('noer',{model:{name:'AB',collections:[{id:'one',name:'Legacy',fields:[],x:80,y:90}],links:[]}})
  WS.save('translater',{model:er,tables:[{id:'one',name:'LEGACY',attrs:[{id:'field',name:'id',pk:true}]}]})
  WS.save('ra',{model:{name:'AB',root:{id:'select',kind:'select',pred:'age > 20',
    children:[{id:'blank',kind:'slot',children:[]}]}}})
}"""
TOOLS = {
    'er': ('[data-act=add-entity]', 'entities'),
    'noer': ('[data-act=add-col]', 'collections'),
    'ra': ('[data-kind=relation]', None),
    'translater': ('[data-tr=add-table]', None),
}


def serve(route, archive):
    url = urlparse(route.request.url)
    name = url.path.lstrip('/') or 'index.html'
    if url.netloc != 'localhost:41310' or '..' in name or '\\' in name or ':' in name:
        return route.abort()
    try:
        data = archive.read(name) if archive else (ROOT / 'next' / 'dist' / name).read_bytes()
    except (KeyError, FileNotFoundError):
        return route.fulfill(status=404, body='')
    mime = 'text/javascript' if name.endswith('.js') else mimetypes.guess_type(name)[0]
    route.fulfill(body=data, content_type=mime or 'application/octet-stream')


def download(page, selector):
    with page.expect_download() as save:
        # Some builds put the existing export command inside a collapsed File menu.
        page.locator(selector).first.evaluate('button => button.click()')
    return save.value.path().read_text(encoding='utf-8-sig')


def projection(tool, model):
    """Ignore generated IDs, layout coordinates and transient viewport metadata."""
    if tool == 'ra':
        root = model['root']
        child, = root['children']
        result = [root['kind'], root['pred'], child['kind'], child['name'].lower()]
        assert result == ['select', 'age > 20', 'relation', 'student'], result
        return result
    group = TOOLS[tool][1]
    field = 'attributes' if tool == 'er' else 'fields'
    rows = sorted((node['name'].lower(), [(f['name'], bool(f.get('key')))
                                            for f in node[field]]) for node in model[group])
    assert [r[0] for r in rows] == ['legacy', 'student'], rows
    if tool == 'er':
        assert rows[0][1] == [('id', True)], rows
    else:
        assert ('_id', True) in rows[1][1], rows
    return rows


def exercise(page, tool, current):
    add, group = TOOLS[tool]
    page.goto(URL + '#/tools/' + tool)
    page.locator(add).first.click()
    if tool == 'translater':
        name = page.locator('input[data-table-name]').last
        name.fill('STUDENT')
        name.press('Enter')
        column = page.locator('input[data-attr-input]').last
        column.fill('sid')
        column.press('Enter')
        page.evaluate('document.activeElement.blur()')
        check = """WS.get('translater')?.tables?.some(t=>
            t.name==='STUDENT' && t.attrs.some(a=>a.name==='sid'))"""
    else:
        name = page.locator(f'#{tool}TabInsp input[data-bind]:not([type=checkbox])').first
        name.fill('Student')
        name.blur()
        path = f"{group}?.find(n=>n.name?.toLowerCase()==='student')" if group else 'root?.children?.[0]'
        check = f"WS.get('{tool}')?.model?.{path}?.name?.toLowerCase()==='student'"
    # Wait for the normal autosave pipeline, without forcing a flush or snapshot.
    page.wait_for_function(check)
    if tool != 'translater' or current:
        # translatER v3.0.9 has no table-level undo stack.
        if tool == 'translater':
            page.keyboard.press('Control+z')
            page.wait_for_function("WS.get('translater').tables.some(t=>t.name==='STUDENT' && !t.attrs.length)")
            page.keyboard.press('Control+y')
        else:
            page.locator('[data-act=undo]').first.click()
            page.wait_for_function(f'!({check})')
            page.locator('[data-act=redo]').first.click()
        page.wait_for_function(check)
    page.reload()
    page.locator(add).first.wait_for()
    page.wait_for_function(check)
    assert not page.evaluate('WS.writeFailed')
    saved = page.evaluate('(tool)=>WS.get(tool)', tool)
    if tool == 'translater':
        result = [(t['name'], [a['name'] for a in t['attrs']]) for t in saved['tables']]
        assert result == [('LEGACY', ['id']), ('STUDENT', ['sid'])], result
        for action in ('download', 'download-md'):
            text = download(page, f'[data-tr={action}]').lower()
            assert 'legacy' in text and 'student' in text and 'sid' in text, text
        return result
    exported = json.loads(download(page, '[data-act=export-json]'))
    result = projection(tool, exported)
    assert result == projection(tool, saved['model']), (result, saved)
    return result


def compare(browser, archive):
    page = browser.new_page(viewport={'width': 1600, 'height': 960}, service_workers='block',
                            reduced_motion='reduce', accept_downloads=True)
    page.set_default_timeout(10000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route('**/*', lambda route: serve(route, archive))
    page.add_init_script("window.showSaveFilePicker=undefined;localStorage.setItem('designerdb:v1:lang','en')")
    page.goto(URL + '#/about')
    page.wait_for_function("window.WS && window.DEEPDB_VERSION==='3.0.9'" if archive
                           else "window.WS && window.NKDB_NEXT")
    page.evaluate(SEED)
    result = {}
    for tool in TOOLS:
        print('v3.0.9' if archive else 'next/dist', tool, flush=True)
        result[tool] = exercise(page, tool, archive is None)
        assert not errors, errors
    page.context.close()
    return result


if __name__ == '__main__':
    source = subprocess.check_output(['git', 'archive', '--format=zip', 'v3.0.9',
                                      'assets', 'index.html', 'webmanifest.json'], cwd=ROOT)
    with zipfile.ZipFile(io.BytesIO(source)) as archive, sync_playwright() as pw:
        with pw.chromium.launch(channel='chrome') as browser:
            baseline = compare(browser, archive)
            current = compare(browser, None)
    assert baseline == current, (baseline, current)
    print('PASS editor add, rename, undo/redo where available, autosave, reload and exports', current)
