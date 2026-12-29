"""Large ER keeps viewport-only labels while preserving every saved participant."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    page=browser.new_page(service_workers='block',viewport={"width":1500,"height":920})
    page.set_default_timeout(10000)
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.goto(os.environ["TEST_URL"]+'#/about')
    page.wait_for_selector('.release-page')
    page.evaluate("""()=>{
      const entities=Array.from({length:600},(_,i)=>({id:'e'+i,name:'Node'+i,
        x:500*(i%2),y:Math.floor(i/2)*350,attributes:[],fks:[]}))
      const relationships=Array.from({length:300},(_,i)=>({id:'r'+i,name:'Link'+i,
        x:240,y:350*i+100,attributes:[],participants:[0,1].map(j=>({
          entityId:'e'+(2*i+j),id:'p'+(2*i+j),role:'Role'+(2*i+j),min:j,max:'N'
        }))}))
      if(!WS.save('er',{model:{name:'Large',entities,relationships,isas:[]},view:{x:120,y:100,s:.75}}))throw Error('draft')
      location.hash='#/tools/er'
    }""")
    first=page.locator('#erOverlay [data-pid=p0]')
    last=page.locator('#erOverlay [data-pid=p599]')
    first.wait_for()
    assert not last.count()
    assert 0<page.locator('#erOverlay [data-pid]').count()<50
    assert page.evaluate("""async()=>{
      const rel=document.querySelector('#erNodes [data-node=r0]')
      const label=document.querySelector('#erOverlay [data-pid=p0]')
      const before=label.style.left
      const rect=rel.getBoundingClientRect()
      const fire=(type,dx)=>rel.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:100,
          clientX:rect.x+rect.width/2+dx,clientY:rect.y+rect.height/2,button:0,buttons:1}))
      fire('pointerdown',0)
      fire('pointermove',36)
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      fire('pointerup',36)
      await new Promise(resolve=>requestAnimationFrame(resolve))
      return label.isConnected&&label===document.querySelector('#erOverlay [data-pid=p0]')&&
        label.style.left!==before
    }""")
    for i,shown,hidden in ((299,last,first),(0,first,last)):
        page.locator('#erOutline [data-id=r'+str(i)+']').evaluate("e=>e.click()")
        shown.wait_for()
        assert 'Role' in shown.inner_text()
        assert shown.is_enabled()
        hidden.wait_for(state='detached')
    first.click()
    menu=page.locator('#erEdgeMenu')
    menu.wait_for()
    option=menu.locator('[data-act=set-min]:not(.on)')
    chosen=int(option.get_attribute('data-v'))
    option.click()
    page.wait_for_timeout(300)
    assert menu.is_visible()
    for field,value in [('max','1'),('min','0'),('min',str(chosen)),('max','N'),('max','1')]:
        target=menu.locator(f'[data-act=set-{field}][data-v="{value}"]')
        target.click()
        assert target.get_attribute('aria-pressed')=='true' and menu.is_visible()
        assert menu.locator('.edge-menu-opt.on').count()==2
    assert menu.locator('.edge-menu-head b').text_content()==f'({chosen},1)'
    page.keyboard.press('Escape')
    menu.wait_for(state='hidden',timeout=2000)
    first.click()
    menu.wait_for()
    assert menu.locator('.edge-menu-head b').text_content()==f'({chosen},1)'
    page.locator('#erCanvas').click(position={'x':90,'y':70})
    menu.wait_for(state='hidden',timeout=2000)
    assert page.evaluate("async()=>(await WS.pack()).data.er.model.relationships[0].participants[0].max")=='1'
    assert page.evaluate("async()=>Number((await WS.pack()).data.er.model.relationships[0].participants[0].min)")==chosen
    assert page.evaluate("""async()=>{
      const links=(await WS.pack()).data.er.model.relationships
      return links.length===300&&links.every((r,i)=>r.participants.length===2&&r.participants[1].role==='Role'+(2*i+1))
    }""")
    assert not errors,errors
    browser.close()
    print('PASS 600 cardinalities, viewport switch, menu and saved roles')
