"""Simulate a quota failure during auto-checkpoint without using a real project."""
import os
from time import monotonic
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    page=browser.new_page(service_workers="block")
    page.set_default_timeout(12000)
    page.add_init_script("""{
      const interval=window.setInterval
      window.setInterval=(cb,ms,...a)=>interval(cb,ms===60000?1000:ms,...a)
    }""")
    page.goto(os.environ['TEST_URL']+'#/about')
    page.wait_for_selector('.release-page')
    page.evaluate("""() => {
      const put=IDBObjectStore.prototype.put,toast=DDB.ui.toast
      window.alerts=0
      DDB.ui.toast=(message,type)=>{if(type==='err')window.alerts++;return toast(message,type)}
      IDBObjectStore.prototype.put=function(value,key){
        if(key===WS.id+'/history'&&!window.allowWrites)throw new DOMException('quota','QuotaExceededError')
        return put.call(this,value,key)
      }
      if(!WS.save('notes',{text:'retry'}))throw Error('draft')
    }""")
    page.wait_for_function("alerts===1")
    page.wait_for_timeout(1450)
    assert page.evaluate("alerts===1 && WS.get('notes').text==='retry'")
    page.evaluate("window.allowWrites=true")
    # Resolve each IndexedDB request before testing its value. A pending
    # Promise is truthy in browser pollers that evaluate a predicate synchronously.
    until=monotonic()+12
    while not page.evaluate("async()=> (await WS.file(WS.id+'/history'))?.length===1"):
        assert monotonic()<until, "automatic retry did not persist a checkpoint"
        page.wait_for_timeout(100)
    assert page.evaluate("""async()=>{
      const [row]=await WS.file(WS.id+'/history')
      return !row.manual && row.obj.data.notes.text==='retry'
    }""")
    assert page.evaluate("""async()=>{
      if(!await WS.manualSave())return false
      const rows=await WS.file(WS.id+'/history')
      return rows.length===2 && rows[0].manual && rows[0].label!=='Auto'
    }""")
    browser.close()
    print("PASS quota warning, retained draft, automatic retry and explicit manual save")
