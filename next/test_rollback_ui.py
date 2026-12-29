"""Rollback protection via Settings, with a failed transaction in a disposable profile."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright

base = os.environ.get('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
seed = """async()=>{
  const text='完整版本'
  WS.save('notes',{text})
  await WS.file('local/db',new Uint8Array([0,5,255]))
  await WS.manualSave('before')
  const src=await WS.pack()
  const db=await new Promise((ok,no)=>{
    const req=indexedDB.open('deepDB-studio')
    req.onsuccess=()=>ok(req.result)
    req.onerror=()=>no(req.error)
  })
  const tx=db.transaction('files','readwrite')
  tx.objectStore('files').put([], 'local/history')
  tx.objectStore('files').put(new Uint8Array([3]), 'local/db')
  await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=()=>no(tx.error)})
  db.close()
  localStorage.setItem('designerdb:v1:draft:notes',JSON.stringify({kind:'notes',data:{text:'旧版编辑'}}))
  return src
}"""
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=not os.environ.get('NKDB_VISIBLE_TEST'))
    p=browser.new_page(service_workers='block',viewport=dict(width=1440,height=900))
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.on('console',lambda m: errors.append(m.text) if m.type=='error' else None)
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('designerdb:v1:lang','zh')""")
    p.goto(base+'#/tools/projects')
    p.wait_for_selector('#sort')
    original=p.evaluate(seed)
    assert original['history'] and original['database']=='AAX/'
    assert p.evaluate("""async()=>{
      const add=IDBObjectStore.prototype.add
      let failed=false
      IDBObjectStore.prototype.add=function(value,key){
        if(String(key).startsWith('local/rollback5/saved/'))
          throw new DOMException('Full','QuotaExceededError')
        return add.call(this,value,key)
      }
      try{await WS.rollbackHistory.list()}catch{failed=true}
      finally{IDBObjectStore.prototype.add=add}
      return failed
    }""")
    p.reload()
    p.wait_for_selector('#sort')
    p.goto(base+'#/tools/settings')
    box=p.locator('[data-upgrade-backup]')
    box.locator('summary').click()
    panel=box.locator('[data-rollback-history]')
    panel.locator('select').wait_for()
    assert panel.locator('option').count()==1
    for width in [390,1024,1440,2560]:
        p.set_viewport_size(dict(width=width,height=890))
        p.wait_for_function('!window.nkMotion?.count()')
        panel.scroll_into_view_if_needed()
        assert box.evaluate('el=>el.scrollWidth<=el.clientWidth+1'),width
        if os.environ.get('NKDB_EVIDENCE'):
            box.screenshot(path=Path(os.environ['NKDB_EVIDENCE'])/f'rollback-{width}.png')
    if os.environ.get('NKDB_VISIBLE_TEST'):
        p.bring_to_front()
        print(p.url,errors,p.evaluate("fetch('/assets/js/version.js',{cache:'no-store'}).then(r=>r.text())"),flush=True)
        p.wait_for_event('close',timeout=0)
        raise SystemExit
    panel.get_by_role('button',name='将历史恢复到独立项目').click()
    box.get_by_text('已在项目中心创建副本。',exact=True).wait_for()
    p.reload()
    p.wait_for_function('!!window.WS?.rollbackHistory')
    projects=p.evaluate('Promise.all(WS.list().map(row=>WS.readProject(row.id)))')
    assert len(projects)==2
    active,copy=projects
    assert active['data']['notes']['text']=='旧版编辑' and active['history']==[] and active['database']=='Aw=='
    for k in ('history','database','data'):
        assert copy[k]==original[k],k
    assert len(p.evaluate('WS.rollbackHistory.list()'))==1
    # A corrupt head in a different project cannot hide a valid frozen copy.
    p.evaluate("""async()=>{
      const pid=WS.list().find(row=>row.id!=='local').id
      const db=await new Promise((ok,no)=>{
        const request=indexedDB.open('deepDB-studio')
        request.onsuccess=()=>ok(request.result)
        request.onerror=()=>no(request.error)
      })
      const tx=db.transaction('files','readwrite')
      tx.objectStore('files').put({projectId:pid,rows:null},pid+'/rollback5/head')
      await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=()=>no(tx.error)})
      db.close()
    }""")
    p.goto(base+'#/tools/settings')
    box.locator('summary').wait_for()
    if not box.evaluate("e=>e.open"):
        box.locator('summary').click()
    panel.get_by_role('alert').wait_for()
    assert panel.locator('option').count()==1
    print('PASS damaged secondary project does not hide valid backups')
    assert not errors,errors
    print('PASS storage failure, retry, four widths, independent copy and original after restart')
    browser.close()
