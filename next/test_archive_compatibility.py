"""Verify actual 4.0.x exports, optional historical readers and cancelled exports."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def new(browser, base):
    page = browser.new_page(viewport=dict(width=1440, height=900), service_workers='block')
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('designerdb:v1:lang','en')""")
    page.goto(base.rstrip('/')+'/#/tools/projects')
    page.wait_for_selector('#sort')
    page.wait_for_function('!!window.NKStorage?.migrate')
    return page


def export(page, action):
    page.locator('.nk-export > summary').click()
    page.locator('[data-do='+action+']').click()


def read(page, archive):
    return page.evaluate('''async archive=>{
      const id=await NKStorage.migrate(archive,0)
      return WS.readProject(id)
    }''', archive)


def check(archive, snapshot):
    for key in ('data', 'database', 'history'):
        assert snapshot[key] == archive[key], key


errors = []
with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    page = new(browser, os.getenv('TEST_URL', 'http://localhost:4174/'))
    page.evaluate("""async()=>{
      const er={model:{name:'Sample',entities:['z','a','b'].map((id,i)=>({
        id,name:id,x:i*220.123,y:80,attributes:[{id:'a'+i,name:'field',type:'VARCHAR(100)'}],fks:[]})),
        relationships:[{id:'r',name:'Link',x:110,y:310,attributes:[{id:'k',name:'number',type:'int'}],
          participants:['a','b'].map(id=>({id:'p'+id,entityId:id,min:1,max:'N'}))}],
        isas:[{id:'i',parentId:'z',childIds:['a','b'],totality:'t',exclusivity:'e'}]},
        view:{x:51.112,y:24.11,s:.335}}
      WS.save('er',er)
      WS.save('lintConfig',{rules:{sample:true}})
      await WS.saveLocal()
      await WS.file(WS.id+'/db',new Uint8Array([0,5,39,80,254]))
      const obj=await WS.pack({includeHistory:false})
      await WS.file(WS.id+'/history',Array.from({length:31},(_,i)=>({
        at:4000-i,label:'v'+i,pinned:i===30,obj})))
      window.files=[]
      window.showSaveFilePicker=async({suggestedName})=>{
        if(window.cancelFull)throw new DOMException('Cancel','AbortError')
        return {createWritable:async()=>({write:async blob=>files.push([suggestedName,JSON.parse(await blob.text())]),
          close:async()=>{},abort:async()=>{}})}
      }
    }""")
    original = page.evaluate('WS.pack()')
    assert len(original['history']) == 31 and 'lintConfig' in original['data']
    page.evaluate('window.cancelFull=true')
    export(page, 'export40')
    page.wait_for_function('!nkMotion.count()')
    assert not page.locator('.nk-confirm[open]').count() and not page.evaluate('files.length')
    page.evaluate('window.cancelFull=false')
    export(page, 'export40')
    confirm = page.locator('dialog.nk-confirm[open]')
    assert '30' in confirm.inner_text()
    page.keyboard.press('Escape')
    confirm.wait_for(state='detached')
    assert page.evaluate('files.length') == 1
    export(page, 'export40')
    confirm.locator('button[value=ok]').click()
    page.wait_for_function('files.length===3')
    (_, full), (name, legacy) = page.evaluate('files.slice(1)')
    assert name.endswith('-4.0.x.nkdb') and len(legacy['history']) == 30
    assert 'lintConfig' not in legacy['data']
    assert all('lintConfig' not in row['obj']['data'] for row in legacy['history'])
    assert legacy['data']['er'] == full['data']['er'] and legacy['database'] == full['database']
    check(original, full)
    check(original, page.evaluate('WS.pack()'))
    with page.expect_file_chooser() as picker:
        page.locator('[data-do=import]').first.click()
    picker.value.set_files(dict(name='full.nkdb', mimeType='application/json', buffer=json.dumps(full).encode()))
    assert '4.0.x' in page.locator('[data-archive-warning]').inner_text()
    page.keyboard.press('Escape')
    page.locator('[data-archive-warning]').wait_for(state='detached')
    check(original, page.evaluate('WS.pack()'))
    print('PASS 5.x archive UI, full backup, separate copy, import warning, cancel and original preservation')
    root = os.getenv('NKDB_ARCHIVE_READERS')
    if root:
        for tag in ('v4.0.0','v4.0.1','v4.0.2','v4.0.3','v4.5.0'):
            dist = Path(root) / tag / 'next' / 'dist'
            assert (dist / 'index.html').exists(), dist
            with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(dist))) as server:
                Thread(target=server.serve_forever, daemon=True).start()
                try:
                    old = new(browser, 'http://127.0.0.1:'+str(server.server_port))
                    assert old.evaluate('DEEPDB_VERSION') == tag[1:]
                    payload = full if tag == 'v4.5.0' else legacy
                    pid = old.evaluate('o=>NKStorage.migrate(o,0)', payload)
                    old.evaluate('([pid,tag])=>WS.meta({name:tag},pid)', [pid, tag])
                    old.reload()
                    old.wait_for_selector('#sort')
                    result = old.evaluate('id=>WS.readProject(id)', pid)
                    assert result['name'] == tag
                    check(payload, result)
                    restored = read(page, result)
                    check(payload, restored)
                    assert restored['name'] == tag
                    old.close()
                    print('PASS 5.x →', tag, '→ 5.x file round-trip')
                finally:
                    server.shutdown()
    assert not errors, errors
