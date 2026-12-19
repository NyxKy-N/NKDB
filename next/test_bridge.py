"""Exercise the browser side of the native adapter with an in-memory IPC stub."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block")
    page.set_default_timeout(12000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script("""()=>{
      window.isTauri=true
      window.__TAURI_INTERNALS__={invoke:async(command,args)=>{
        if(command==='store_project'){
          sessionStorage.setItem('test:'+args.id,args.payload)
        }else if(command==='list_projects'){
          const row=JSON.parse(sessionStorage.getItem('test:local'))
          return [['local',row.name,row.created]]
        }else if(command==='read_project'){
          return sessionStorage.getItem('test:'+args.id)
        }else throw new Error(command)
      }}
    }""".replace('()=>{','{'))
    page.goto(os.environ['TEST_URL']+'#/tools/er')
    page.locator('[data-act=add-entity]').first.click()
    page.evaluate("WS.snapshot('Test')")
    assert page.evaluate("JSON.parse(sessionStorage.getItem('test:local')).data.er.model.entities.length") == 1
    page.evaluate("location.hash='#/tools/projects'")
    page.locator('[data-native] button').click()
    page.locator('dialog[open] p button').first.click()
    page.wait_for_url('**/?project=*#/tools/er')
    page.wait_for_selector('#erNodes [data-node]')
    assert page.evaluate("WS.id!=='local' && WS.list().length===2")
    assert not errors, errors
    print("PASS mock IPC snapshot and restore to a separate project")
    browser.close()
