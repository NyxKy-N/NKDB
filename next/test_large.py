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
    page.wait_for_selector('#erEdges[data-raster]', state='attached')
    assert page.evaluate("""() => {
      const c=document.querySelector('#erCanvas > canvas')
      return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(x=>x)
    }""")
    page.locator('#erZoom select').select_option('75')
    page.wait_for_function("document.querySelector('#erZoom select').value==='75'")
    page.evaluate("window.beforeLines=[...document.querySelectorAll('line.e-line.attr')]")
    page.locator('[data-act="add-entity"]').first.click()
    assert page.evaluate("beforeLines.every(el=>el.isConnected)")
    assert page.locator('#erNodes [data-node]').count()==181
    page.wait_for_selector('#erEdges[data-raster]', state='attached')
    assert page.locator('#erOutline .outline-item').count()==181
    page.locator('[data-tab="checks"]').click()
    page.wait_for_selector('#erTabChecks .insp')
    page.evaluate("document.documentElement.dataset.theme='dark'")
    page.set_viewport_size({'width':990,'height':680})
    page.wait_for_function("""()=>{
      const c=document.querySelector('#erCanvas > canvas')
      return c && !c.hidden && c.width===Math.ceil(c.parentElement.clientWidth*devicePixelRatio)
    }""")
    page.evaluate("location.hash='#/tools/projects'")
    page.wait_for_selector('.ws-tabs')
    assert not page.locator('#erCanvas > canvas').count()
    page.add_init_script("Object.defineProperty(window,'OffscreenCanvas',{value:undefined})")
    page.reload()
    page.wait_for_selector('.ws-tabs')
    page.evaluate("location.hash='#/tools/er'")
    page.wait_for_selector('line.e-line.attr',state='attached')
    assert page.locator('line.e-line.attr').count()==900
    assert page.evaluate("getComputedStyle(document.querySelector('line.e-line.attr')).visibility==='visible'")
    assert not errors, errors
    print('PASS 180 entities, 900 retained attribute lines, Vue zoom and insertion')
    browser.close()
