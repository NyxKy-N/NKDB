"""Run against the 4.0 preview, with a fresh Chromium profile."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(12000)
    page.goto(os.environ["TEST_URL"] + "#/about")
    page.wait_for_selector(".info-page")
    page.evaluate("""() => {
      const entities=Array.from({length:180},(_,i)=>({
        id:'e'+i,name:'E'+i,x:420*(i%15),y:300*Math.floor(i/15),
        attributes:Array.from({length:5},(_,j)=>({id:'a'+i+'_'+j,name:'field'+j})),fks:[]
      }));
      WS.save('er',{model:{name:'Large',entities,relationships:[],isas:[]},view:{x:50,y:50,s:.35}});
      location.hash='#/tools/er'
    }""")
    page.wait_for_function("document.querySelectorAll('line.e-line.attr').length===900")
    page.locator('#erZoom select').select_option('75')
    page.wait_for_function("document.querySelector('#erZoom select').value==='75'")
    page.evaluate("window.beforeLines=[...document.querySelectorAll('line.e-line.attr')]")
    page.locator('[data-act="add-entity"]').first.click()
    assert page.evaluate("beforeLines.every(el=>el.isConnected)")
    assert page.locator('#erNodes [data-node]').count()==181
    assert not errors, errors
    print('PASS 180 entities, 900 retained attribute lines, Vue zoom and insertion')
    browser.close()
