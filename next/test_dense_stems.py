"""Exercise worker-only stems, vector export, selection and live worker loss."""
import os
from edge_probe import check_local_then_lose_context
import xml.etree.ElementTree as ET
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block", viewport={"width": 1500,"height":920})
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.add_init_script("""window.showSaveFilePicker=undefined;window.jobs=[];
      window.Worker=class extends Worker{
        constructor(...args){super(...args);jobs.push(this)}
      }""")
    page.goto(os.environ["TEST_URL"] + "#/about")
    page.wait_for_selector(".release-page")
    page.evaluate("""() => {
      const entities=Array.from({length:450},(_,i)=>({
        id:'e'+i,name:'E'+i,x:420*(i%15),y:300*Math.floor(i/15),
        attributes:Array.from({length:5},(_,j)=>({id:'a'+i+'_'+j,name:'field'+j})),fks:[]
      }))
      if(!WS.save('er',{model:{name:'Dense',entities,relationships:[],isas:[]},view:{x:120,y:100,s:.65}}))throw Error('save')
      location.hash='#/tools/er'
    }""")
    page.wait_for_selector('#erEdges[data-raster]', state='attached',timeout=60000)
    assert page.locator('#erEdges line.attr').count() <= 2
    with page.expect_download() as waiting:
        page.locator('[data-act=export-svg]').first.evaluate('b=>b.click()')
    svg = ET.fromstring(waiting.value.path().read_bytes())
    assert len([line for line in svg.iter() if 'attr' in line.get('class','').split() and line.tag.endswith('line')]) == 2250
    page.evaluate("""() => {
      for(const job of jobs)if(job.onerror)job.onerror(new ErrorEvent('error'))
    }""")
    check_local_then_lose_context(page)
    page.wait_for_function("document.querySelectorAll('#erEdges line.attr').length===2250")
    assert page.locator('#erEdges[data-raster]').count()==0
    assert page.locator('#erNodes [data-node]').count()==450
    assert not errors,errors
    browser.close()
    print("PASS 2250 stems, full export and runtime worker failure recovery")
