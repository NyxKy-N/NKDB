"""Verify first-upgrade recovery through Settings in an isolated browser profile."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

base = os.environ.get('TEST_URL', 'http://localhost:4174/').rstrip('/') + '/'
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    p = browser.new_page(service_workers='block', viewport=dict(width=1440, height=900))
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    p.set_default_timeout(12000)
    p.goto(base+'assets/js/version.js')
    p.evaluate("""async()=>{
      const s=localStorage
      s.setItem('nkdb:welcome:4','seen')
      s.setItem('nkdb:workspace-tour:1','done')
      s.setItem('designerdb:v1:lang','zh')
      s.setItem('deepdb:2:projects',JSON.stringify([{id:'local',name:'Old 用例',updated:1}]))
      s.setItem('designerdb:v1:draft:notes',JSON.stringify({kind:'notes',data:{text:'original'},savedAt:1}))
      const db=await new Promise((ok,no)=>{
        const r=indexedDB.open('deepDB-studio',1)
        r.onupgradeneeded=()=>r.result.createObjectStore('files')
        r.onsuccess=()=>ok(r.result)
        r.onerror=()=>no(r.error)
      })
      await new Promise((ok,no)=>{
        const tx=db.transaction('files','readwrite')
        const store=tx.objectStore('files')
        store.put(new Uint8Array([1,2,3]),'local/db')
        store.put(Array.from({length:80},(_,i)=>({at:100-i,pinned:i<50,label:'v'+i,
          obj:{data:{notes:{text:'item'+i}},database:{value:'AQID'}}})),'local/history')
        tx.oncomplete=ok
        tx.onabort=()=>no(tx.error)
      })
      db.close()
    }""")
    p.goto(base+'#/tools/settings')
    box = p.locator('[data-upgrade-backup]')
    box.locator('summary').click()
    box.locator('select').wait_for()
    assert box.locator('select').input_value() == 'local'
    p.evaluate("""()=>{window.showSaveFilePicker=async()=>{throw new DOMException('cancel','AbortError')}}""")
    download = box.get_by_role('button', name='下载原始备份')
    download.click()
    box.get_by_text('备份未保存。', exact=True).wait_for()
    p.evaluate("window.showSaveFilePicker=undefined")
    with p.expect_download() as job:
        download.click()
    archive = json.loads(job.value.path().read_text(encoding='utf8'))['data']
    assert archive['database']=='AQID' and len(archive['history'])==80
    assert archive['data']['notes']['text']=='original'
    assert archive['history'][-1]['obj']['database']=='AQID'
    assert '4.0.x' in box.locator('[role=status]').inner_text()
    for width in [390,1024,1440]:
        p.set_viewport_size(dict(width=width,height=850))
        p.wait_for_function("()=>!window.nkMotion?.count()")
        box.locator('summary').scroll_into_view_if_needed()
        assert box.evaluate("e=>e.scrollWidth<=e.clientWidth+1"),width
        if os.environ.get('NKDB_EVIDENCE'):
            box.screenshot(path=Path(os.environ['NKDB_EVIDENCE'])/f'upgrade-{width}.png')
    p.evaluate("""()=>localStorage.setItem('designerdb:v1:draft:notes',
        JSON.stringify({kind:'notes',data:{text:'edited'},savedAt:2}))""")
    p.reload()
    p.goto(base+'#/tools/settings')
    box.locator('summary').wait_for()
    if not box.evaluate("e=>e.open"):
        box.locator('summary').click()
    box.get_by_role('button', name='恢复为新项目').click()
    box.get_by_text('已在项目中心创建副本。',exact=True).wait_for()
    p.reload()
    p.wait_for_function("()=>!!window.WS && !!window.WS.upgradeBackup")
    snapshots = p.evaluate("""async()=>Promise.all(WS.list().map(row=>WS.readProject(row.id)))""")
    assert sorted(s['data']['notes']['text'] for s in snapshots)==['edited','original']
    for s in snapshots:
        assert s['database']=='AQID' and s['history']==archive['history']
    assert not errors,errors
    print('PASS 390/1024/1440, cancelled download, 80 versions, database, immutable original, independent copy')
    browser.close()
