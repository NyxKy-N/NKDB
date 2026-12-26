"""Real editor import, encrypted loopback room, isolated browser profiles."""
import json
import os
import subprocess
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

base = os.environ.get('TEST_URL', 'http://localhost:4174/')
if urlparse(base).hostname not in ('127.0.0.1', 'localhost'):
    raise ValueError('Local TEST_URL required')

sample = {'name': 'Course work', 'entities': [
    {'id': 'student', 'name': 'Student', 'x': 220, 'y': 240, 'attributes': [
        {'id': 'name', 'name': 'Name', 'composite': True, 'children': [
            {'id': 'first', 'name': 'First', 'min': 1}]}]},
    {'id': 'course', 'name': 'Course', 'x': 620, 'y': 240, 'fks': [
        {'id': 'fk', 'refEntityId': 'student', 'refAttrId': 'first'}]}],
    'relationships': [{'id': 'takes', 'name': 'Takes', 'x': 420, 'y': 320, 'participants': [
        {'id': 'p1', 'entityId': 'student'}, {'id': 'p2', 'entityId': 'course'}]}]}
archive = {'format': 'deepDB/2', 'data': {'er': {'model': sample}, 'noer': {'model': {
    'name': 'NOT_SHARED', 'collections': []}}}}


def pick(page, model, name='test.er'):
    page.locator('.dd-file-menu summary').click()
    with page.expect_file_chooser() as picker:
        page.locator('button[data-act=import-json]').click()
    picker.value.set_files({'name': name, 'mimeType': 'application/json',
                            'buffer': json.dumps(model).encode()})
    page.locator('.modal-foot .btn--danger').wait_for()


def accept(page):
    page.locator('.modal-foot .btn--danger').click()


def view(page):
    return page.evaluate('DDB.room.currentER()')


def ready(page):
    page.wait_for_function("() => DDB.room.phase==='READY' && !room.viewsPending")


def exercise(browser, port):
    errors = []

    def tab(url):
        page = browser.new_page(viewport=dict(width=1366, height=920), service_workers='block')
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_default_timeout(12000)
        page.add_init_script("""window.RTCPeerConnection=undefined
          window.WebSocket=class extends WebSocket {
            constructor(url,...args){super('ws://127.0.0.1:PORT',...args)}}
          Object.defineProperty(window,'startCollab',{configurable:true,set(start){
            Object.defineProperty(window,'startCollab',{configurable:true,value:(...args)=>
              start(...args).then(session=>window.room=session)})
          }})
          localStorage.setItem('nkdb:welcome:4','seen')
          localStorage.setItem('nkdb:workspace-tour:1','done')
        """.replace('PORT', str(port)))
        page.goto(url)
        return page

    host = tab(base + '#/tools/er')
    host.locator('[data-act=add-entity]').first.click()
    host.locator('[data-act=live]').click()
    host.locator('.modal input').fill('Owner')
    host.locator('.modal .btn--primary').click()
    link = host.locator('.collab-panel input[readonly]').input_value()
    host.locator('.collab-panel button').last.click()
    guest = tab(link)
    guest.locator('.modal input').fill('Peer')
    guest.locator('.modal .btn--primary').click()
    guest.wait_for_selector('[data-edit-name]')
    for page in [host, guest]:
        ready(page)
    guest.evaluate("WS.save('er',{model:{name:'PRIVATE', entities:[],relationships:[],isas:[]}})")
    original = view(host)
    assert view(guest) == original
    epochs = [page.evaluate('DDB.room.diagnostics().epoch') for page in (host, guest)]

    pick(host, sample)
    host.locator('.modal-foot button').first.click()
    assert view(host) == original
    # Race: the remote insert lands while the host considers replacing the model.
    pick(host, sample)
    guest.locator('[data-act=add-entity]').first.click()
    host.wait_for_function('DDB.room.currentER().entities.length===2')
    accept(host)
    host.locator('.toast').filter(has_text='changed or is syncing').first.wait_for()
    before = view(host)
    assert len(before['entities']) == 2 and view(guest) == before

    # An unavailable recovery store must abort before the ER transaction.
    guest.evaluate("""window.openDB=IDBFactory.prototype.open;
      IDBFactory.prototype.open=function(name,...args){
        if(name==='deepdb-rooms-v6')throw Error('quota')
        return openDB.call(this,name,...args)
      };true""")
    pick(guest, sample)
    accept(guest)
    guest.locator('.toast').filter(has_text='recovery point').first.wait_for()
    assert view(guest) == before
    guest.evaluate('IDBFactory.prototype.open=window.openDB;true')
    guest.evaluate('DDB.room.checkpoint()')
    ready(guest)
    pick(guest, archive, 'course.nkdb')
    accept(guest)
    for page, epoch in zip([host, guest], epochs):
        page.wait_for_function("DDB.room.currentER().name==='Course work'")
        ready(page)
        assert page.evaluate("room.link") == link
        assert page.evaluate("DDB.room.diagnostics().epoch") == epoch
        assert page.evaluate("document.documentElement.dataset.roomStatic") == '1'
        assert page.evaluate("room.versionData(room.versions()[0].id).er") == before
        assert page.evaluate("room.versionData(room.versions()[0].id).noer.name") != 'NOT_SHARED'
        assert page.locator('.er-entity').count() == 2
    assert view(host) == view(guest)
    assert view(host)['entities'][1]['fks'][0]['refAttrId'] == 'first'
    assert host.evaluate("DDB.room.claimRegion('er','student',30000).ok")
    guest.wait_for_function("DDB.room.regionStatus('er','student')?.mine===false")
    assert not guest.evaluate("DDB.room.claimRegion('er','student',30000).ok")
    assert host.evaluate("DDB.room.regionStatus('er','student').mine")
    assert host.evaluate("DDB.room.releaseRegion('er','student')")
    guest.wait_for_function("!DDB.room.regionStatus('er','student')")
    print('PASS position reservation, competing claim and release',flush=True)
    assert guest.evaluate("WS.get('er').model.name") == 'PRIVATE'
    print('PASS cancellation, stale confirmation, disk failure, guest import, same link, snapshot and privacy', flush=True)

    guest.locator('[data-act=undo]').click()
    host.wait_for_function("DDB.room.currentER().name!=='Course work'")
    assert view(host) == before == view(guest)
    guest.locator('[data-act=redo]').click()
    host.wait_for_function("DDB.room.currentER().name==='Course work'")
    ready(host)
    # Subsequent host import reuses IDs and edits text, then another guest edit.
    pick(host, {**sample, 'name': 'Final ER'})
    accept(host)
    guest.wait_for_function("DDB.room.currentER().name==='Final ER'")
    ready(guest)
    guest.locator('[data-act=add-entity]').first.click()
    host.wait_for_function('DDB.room.currentER().entities.length===3')
    assert view(host) == view(guest)
    assert guest.evaluate('DDB.room.saveTogether()') == {'saved': 2, 'total': 2}
    assert guest.evaluate("WS.get('er').model.name") == 'PRIVATE'
    assert not errors, errors
    print('PASS import undo/redo, host import, live editing and shared save', flush=True)


broker = subprocess.Popen(['node', 'tools/collab/loopback.mjs'], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, text=True)
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        exercise(browser, int(broker.stdout.readline()))
        browser.close()
finally:
    broker.stdin.close()
    broker.wait(timeout=10)
