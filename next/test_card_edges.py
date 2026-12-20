"""Direct noER and designQT paths with equivalent runtime fallback."""
import os
from edge_probe import check_local_then_lose_context
from playwright.sync_api import sync_playwright
from edge_probe import observe_edges

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    page=browser.new_page(service_workers='block',viewport={"width":1450,"height":920})
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    observe_edges(page)
    page.set_default_timeout(12000)
    page.goto(os.environ["TEST_URL"]+'#/about')
    page.wait_for_selector('.info-page')
    page.evaluate("""()=>{
      const collections=['A','B'].map((name,i)=>({name,id:name,x:i*450,y:140,fields:[]}))
      collections[0].fields=collections.map(c=>({name:'to'+c.id,id:'f'+c.id,type:'ref',ref:c.id}))
      if(!WS.save('noer',{model:{name:'Check',collections},view:{x:50,y:45,s:.8}}))throw Error('save')
      location.hash='#/tools/noer'
    }""")
    page.wait_for_selector('#noerEdges[data-raster]',state='attached')
    assert not page.locator('#noerEdges path').count()
    assert page.evaluate("""()=>edgeFrame.vectors.length===2&&edgeFrame.vectors.every(v=>v.arrow?.length===3)
      &&edgeFrame.vectors.some(v=>v.path.includes(' C'))""")
    page.evaluate("edgeFrame.worker.onerror(new ErrorEvent('error'))")
    check_local_then_lose_context(page,'#noerEdges')
    assert page.locator('#noerEdges path[marker-end]').count()==2
    assert page.locator('#noerEdges marker').count()==1
    page.evaluate("location.hash='#/tools/ra'")
    page.locator('[data-kind=join]').first.click()
    page.wait_for_selector('#raEdges[data-raster]',state='attached')
    assert not page.locator('#raEdges path').count()
    assert page.evaluate("""()=>edgeFrame.vectors.length===2&&edgeFrame.vectors.every(v=>v.path.includes(' C')&&v.dash.join(',')==='5,4')""")
    page.evaluate("edgeFrame.worker.onerror(new ErrorEvent('error'))")
    check_local_then_lose_context(page,'#raEdges')
    assert page.locator('#raEdges path.slot').count()==2
    assert not errors,errors
    browser.close()
    print('PASS typed noER arrow, self-reference and designQT slot curves with worker loss')
