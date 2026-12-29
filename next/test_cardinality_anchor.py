"""During a drag, cardinality controls retain focus and use the live model anchors."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(viewport={"width": 1600, "height": 900}, service_workers="block")
    page.set_default_timeout(12000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(os.environ["TEST_URL"] + "#/about")
    page.wait_for_selector(".release-page")
    page.evaluate("""() => {
      const entities=[0,1].map(i=>({id:'e'+i,name:'E'+i,x:610*i,y:150,
        attributes:[{id:'a'+i,name:'field'}],fks:[]}))
      const relationships=[{id:'r',name:'Link',x:310,y:270,attributes:[],
        participants:entities.map((e,i)=>({id:'p'+i,entityId:e.id,role:'role '+i,min:i,max:'N'}))}]
      if(!WS.save('er',{model:{name:'Live labels',entities,relationships,isas:[]},view:{x:50,y:60,s:.8}}))throw Error('save')
      location.hash='#/tools/er'
    }""")
    page.wait_for_selector("#erEdges[data-raster]", state="attached")
    page.wait_for_selector("#erOverlay [data-pid=p0]")
    page.evaluate("""async () => {
      const node=document.querySelector('#erNodes [data-node=e0]')
      const card=document.querySelector('#erOverlay [data-pid=p0]')
      const other=document.querySelector('#erOverlay [data-pid=p1]')
      const anchor=c=>[parseFloat(c.style.left),parseFloat(c.style.top)]
      const [x,y]=anchor(card), start=anchor(other)
      const r=node.getBoundingClientRect()
      const fire=(type,dx)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,pointerId:51,
        clientX:r.x+r.width/2+dx,clientY:r.y+r.height/2}))
      const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      for(const end of ['pointercancel','pointerup']){
        fire('pointerdown',0)
        card.focus()
        fire('pointermove',44)
        await frame()
        if(Math.hypot(anchor(card)[0]-x,anchor(card)[1]-y)<4)throw Error('anchor did not move')
        if(!other.isConnected||anchor(other).some((n,i)=>n!==start[i]))throw Error('neighbour moved')
        fire(end,44)
        await frame()
        if(card!==document.activeElement||!card.isConnected)throw Error('card replaced')
        const d=Math.hypot(anchor(card)[0]-x,anchor(card)[1]-y)
        if(end==='pointercancel'?d>.01:d<4)throw Error('anchor failed '+end)
      }
      if(document.querySelectorAll('#erOverlay [data-pid]').length!==2)throw Error('duplicate cards')
    }""")
    assert not errors, errors
    browser.close()
    print("PASS cardinality anchors retain focus, cancel and commit on a real link")
