"""Exercise the browser side of the native adapter with an in-memory IPC stub."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block")
    page.set_default_timeout(12000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script("""{
      window.isTauri=true
      window.__TAURI_INTERNALS__={invoke:async(command,args)=>{
        const disk=JSON.parse(sessionStorage.getItem('mock-disk')||'{}')
        if(command==='workspace_electron')return []
        if(command==='workspace_load')return Object.values(disk)
        if(command==='workspace_commit'){
          if(window.failSave)throw Error('Disk full')
          for(const row of args.changes){
            if((disk[row.key]?.revision||0)!==row.revision)throw Error('revision conflict')
            disk[row.key]={...row,revision:row.revision+1}
          }
          sessionStorage.setItem('mock-disk',JSON.stringify(disk))
          return
        }
        if(command==='store_project'){
          sessionStorage.setItem('test:'+args.id,args.payload)
        }else if(command==='list_projects'){
          const row=JSON.parse(sessionStorage.getItem('test:local'))
          return [['local',row.name,row.created]]
        }else if(command==='read_project'){
          return sessionStorage.getItem('test:'+args.id)
        }else throw new Error(command)
      }}
    }""")
    page.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','en')")
    page.goto(os.environ['TEST_URL']+'#/about')
    page.wait_for_function('!!window.WS')
    page.evaluate('''async()=>{
      localStorage.setItem("designerdb:v1:draft:notes",JSON.stringify({kind:"notes",data:{text:"旧项目"}}))
      const q=indexedDB.open('deepDB-studio',1)
      q.onupgradeneeded=()=>q.result.createObjectStore('files')
      await new Promise(resolve=>q.onsuccess=resolve)
      const tx=q.result.transaction('files','readwrite')
      tx.objectStore('files').put(new Uint8Array([0,127,255]),'local/db')
      tx.objectStore('files').put([{label:'Old',obj:{database:{value:'AH//',name:'Legacy DB'}}}],'local/history')
      await new Promise(resolve=>tx.oncomplete=resolve)
      q.result.close()
    }''')
    page.reload()
    page.wait_for_function('!!window.WS')
    assert page.evaluate("WS.get('notes').text")== '旧项目'
    assert page.evaluate("WS.file('local/db').then(x=>[...x])")==[0,127,255]
    assert page.evaluate("WS.file('local/history').then(x=>x[0].obj.database)")== 'AH//'
    page.evaluate("location.hash='#/tools/er'")
    page.locator('[data-act=add-entity]').first.click()
    page.evaluate("WS.snapshot('Test')")
    assert page.evaluate("""()=>{
      const disk=JSON.parse(sessionStorage.getItem('mock-disk'))
      const history=JSON.parse(disk['file:local/history'].value)
      const db=history.rows.find(row=>row.label==='Old').obj.database
      return db.name==='Legacy DB' && history.pool[db.pool]==='AH//'
    }""")
    assert page.evaluate("JSON.parse(sessionStorage.getItem('test:local')).data.er.model.entities.length") == 1
    page.reload()
    page.wait_for_selector('#erNodes [data-node]')
    assert page.evaluate("!localStorage.getItem('designerdb:v1:draft:er')")
    assert page.evaluate("WS.file('local/history').then(x=>x.some(r=>r.label==='Test'))")
    assert page.evaluate('''async()=>{
      window.failSave=true
      try{await WS.file('local/db',new Uint8Array([123]));return false}
      catch{
        if(!WS.writeFailed)return false
        try{await WS.syncSnapshot();return false}
        catch(e){if(!e.draftFailed)return false}
        window.failSave=false
        await WS.syncSnapshot()
        return !WS.writeFailed&&!nkDisk.needsFlush
      }
    }''')
    page.evaluate("location.hash='#/tools/projects'")
    page.locator('[data-native] button').click()
    page.locator('dialog[open] p button').first.click()
    page.wait_for_url('**/?project=*#/tools/er')
    page.wait_for_selector('#erNodes [data-node]')
    assert page.evaluate("WS.id!=='local' && WS.list().length===2")
    assert not errors, errors
    print("PASS mock IPC snapshot and restore to a separate project")
    browser.close()
