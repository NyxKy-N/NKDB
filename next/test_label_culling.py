"""Offscreen relationship controls must become interactive after fit."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    page=browser.new_page(service_workers='block')
    page.set_default_timeout(12000)
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(os.environ["TEST_URL"]+'#/about')
    page.wait_for_selector('.release-page')
    page.evaluate("""()=>{
      const entities=Array.from({length:100},(_,i)=>({id:'e'+i,name:'Node'+i,
        x:3500+(i%2)*500,y:Math.floor(i/2)*50,attributes:[],fks:[]}))
      const relationships=[{id:'r',name:'Link',x:3730,y:200,attributes:[],
        participants:entities.slice(0,2).map((e,i)=>({entityId:e.id,id:'p'+i,role:'role',min:0,max:'N'}))}]
      if(!WS.save('er',{model:{name:'Link',entities,relationships,isas:[]},view:{x:120,y:100,s:.75}}))throw Error('draft')
      location.hash='#/tools/er'
    }""")
    page.wait_for_selector('#erOverlay [data-pid=p0][data-er-culled]',state='attached')
    page.evaluate("document.querySelector('[data-act=zoom-fit]').click()")
    label=page.locator('#erOverlay [data-pid=p0]')
    label.wait_for(state='visible')
    assert not label.evaluate("e=>e.hasAttribute('data-er-culled')")
    assert label.is_enabled() and 'role' in label.inner_text()
    assert not errors,errors
    browser.close()
    print("PASS offscreen relationship label restored on fit")
