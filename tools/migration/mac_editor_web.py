"""Exercise four editors in a fresh Playwright context, using only UI actions to edit and save."""
from argparse import ArgumentParser
from pathlib import Path
import os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

TOOLS = {
    'er': '[data-act=add-entity]',
    'noer': '[data-act=add-col]',
    'translater': '[data-tr=add-table]',
    'ra': '[data-kind=relation]',
}
NAMES = {'er':'Airport','noer':'Passenger','translater':'Booking','ra':'Departure'}
READ = """tool => {
    const d = WS.get(tool)
    if (!d) return null
    if (tool === 'translater') return d.tables.at(-1)
    if (tool === 'er') return d.model.entities.at(-1)
    if (tool === 'noer') {
        // noER materialises an optional blank reference when importing a copy.
        const row = structuredClone(d.model.collections.at(-1))
        if (row) for (const field of row.fields) field.ref ??= ''
        return row
    }
    return d.model.root
}"""


def visit(page, base, tool):
    page.goto(base+'#/tools/'+tool)
    page.locator(TOOLS.get(tool,'#sort')).first.wait_for()
    page.wait_for_function('!window.nkMotion?.count()')


def change(page, tool, create, *, generation=None, offset=72, before_save=None):
    selector='#noerNodes [data-head]' if tool=='noer' else f'#{tool}Nodes [data-node]'
    if create:
        page.locator(TOOLS[tool]).first.click()
    target = NAMES[tool] + (generation or ('Original' if create else 'Revised'))
    if tool == 'translater':
        field = page.locator('input[data-table-name]').last
        field.fill(target)
        field.press('Enter')
        if create:
            attr = page.locator('input[data-attr-input]').last
            attr.fill('ticket')
            attr.press('Enter')
        # The table-view switch did not ship in 4.0.x.
        if not page.evaluate("DEEPDB_VERSION.startsWith('4.0.')"):
            page.locator('.tr-view-toggle').click()
            page.get_by_text('ticket',exact=True).first.wait_for()
            page.locator('.tr-view-toggle').click()
    else:
        if not create:
            node = page.locator(selector).first
            node.click()
        field = page.locator(f'#{tool}TabInsp input[data-bind]:not([type=checkbox])').first
        field.fill(target)
        field.press('Tab')
    page.wait_for_function(f'([tool,name])=>({READ})(tool)?.name?.toLowerCase()===name',
                           arg=[tool,target.lower()])
    if tool != 'translater':
        node = page.locator(selector).first
        node.wait_for()
        model_before = page.evaluate(READ,tool)
        before = node.bounding_box()
        x = before['x'] + before['width']/2
        y = before['y'] + min(16,before['height']/2)
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x+offset,y+offset/2,steps=12)
        page.mouse.up()
        page.wait_for_function('([sel,x])=>Math.abs(document.querySelector(sel).getBoundingClientRect().x-x)>20',
                               arg=[selector,before['x']])
        page.wait_for_function(f'''([tool,before])=>{{
            const row=({READ})(tool)
            return ['x','y','ox','oy','bx','by'].some(k=>row[k]!==before[k])
        }}''',arg=[tool,model_before])
    if before_save:
        before_save()
    if page.evaluate('!!WS.hasUnsaved'):
        page.wait_for_function('WS.hasUnsaved()')
        page.locator('#nk-save').click()
        page.wait_for_function('!WS.hasUnsaved() && !WS.writeFailed')
    else:
        # 4.0 writes drafts immediately, with an explicit shortcut for checkpoints.
        previous = page.evaluate('async()=> (await WS.pack()).history[0]?.at||0')
        page.keyboard.press('ControlOrMeta+s')
        page.wait_for_function('async at=> (await WS.pack()).history[0]?.at>at',arg=previous)
    saved = page.evaluate(READ,tool)
    assert saved['name'].lower()==target.lower(), saved
    if tool=='translater':
        assert [a['name'] for a in saved['attrs']]==['ticket'],saved
    page.reload()
    page.locator(TOOLS[tool]).first.wait_for()
    assert page.evaluate(READ,tool)==saved,(saved,page.evaluate(READ,tool))
    print('PASS edit, save and reopen',tool,target,flush=True)
    return saved


def check(page, base):
    visit(page,base,'projects')
    original = page.evaluate('WS.id')
    initial = {}
    revised = {}
    for state, create in [(initial,True),(revised,False)]:
        for tool in TOOLS:
            print('Editing',tool,create,flush=True)
            visit(page,base,tool)
            state[tool] = change(page,tool,create)
    visit(page,base,'projects')
    index = page.evaluate("""async first => (await WS.pack()).history.findIndex(({obj:{data}})=>
        data.er?.model.entities.at(-1).name===first.er.name &&
        data.noer?.model.collections.at(-1).name===first.noer.name &&
        data.translater?.tables.at(-1).name===first.translater.name &&
        data.ra?.model.root.name===first.ra.name)""",initial)
    assert index>=0,index
    saved_history = page.evaluate('async()=> (await WS.pack()).history')
    saved_live = page.evaluate('async()=> (await WS.readProject(WS.id)).data')
    box=page.locator('.ws-active details.ws-versions').first
    box.locator('summary').first.click()
    box.locator(f'[data-do^="versionCopy:{index}:"]').click()
    name=page.locator('dialog[open] input').first
    name.fill('Recovered original')
    name.press('Enter')
    page.wait_for_function('WS.list().length===2')
    page.reload()
    page.locator('#sort').wait_for()
    assert page.evaluate('WS.id')==original
    copy=page.evaluate("WS.list().find(p=>p.name==='Recovered original').id")
    assert page.evaluate('async()=> (await WS.readProject(WS.id)).data')==saved_live
    assert page.evaluate('async()=> (await WS.pack()).history')==saved_history
    recovered = page.evaluate('async id=> (await WS.readProject(id)).data',copy)
    for tool in TOOLS:
        assert recovered[tool]==saved_history[index]['obj']['data'][tool],(tool,recovered[tool],saved_history[index]['obj']['data'][tool])
    print('PASS restored all four documents, intact original data and history',flush=True)
    for project,expected in [(copy,initial),(original,revised)]:
        assert project
        for tool in TOOLS:
            visit(page,base+'?project='+project,tool)
            assert page.evaluate('WS.id')==project
            assert page.evaluate(READ,tool)==expected[tool],(tool,expected[tool],page.evaluate(READ,tool))
            print('PASS reopen',tool,expected[tool]['name'],flush=True)


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--base', default=os.getenv('TEST_URL','http://localhost:4174/'))
    parser.add_argument('--engine',choices=['webkit','chromium'],default='webkit')
    parser.add_argument('--evidence',type=Path)
    args = parser.parse_args()
    base = args.base.rstrip('/')+'/'
    assert __debug__ and urlparse(base).hostname in ('localhost','127.0.0.1')
    with sync_playwright() as pw:
        browser = pw.webkit.launch() if args.engine=='webkit' else pw.chromium.launch(channel='chrome')
        page = browser.new_page(viewport={'width':1600,'height':1000},service_workers='block',locale='en-US')
        page.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen');
          localStorage.setItem('nkdb:workspace-tour:1','done');
          localStorage.setItem('designerdb:v1:lang','en');""")
        page.set_default_timeout(12000)
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        try:
            print('Browser',args.engine,browser.version,flush=True)
            check(page,base)
            assert not errors,errors
        except Exception:
            print(page.url,errors,flush=True)
            if args.evidence:
                args.evidence.mkdir(exist_ok=True,parents=True)
                page.screenshot(path=args.evidence/'failure.png')
            raise
        finally:
            browser.close()


if __name__=='__main__':
    main()
