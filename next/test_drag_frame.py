"""Exercise the rigid drag path and cancellation in an isolated browser profile."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(os.environ["TEST_URL"] + "#/about")
    page.wait_for_selector(".info-page")
    page.evaluate("""() => {
      const entities=[0,1].map(i=>({id:'e'+i,name:'E'+i,x:400*i,y:0,
        attributes:[{id:'a'+i,name:'field'}],fks:[]}));
      if(!WS.save('er',{model:{name:'Drag',entities,relationships:[],isas:[]},view:{x:120,y:100,s:1}}))throw Error('save')
      location.hash='#/tools/er'
    }""")
    page.wait_for_selector("#erEdges[data-raster]", state="attached")
    page.locator('#erZoom select').select_option('100')
    page.wait_for_function("document.querySelector('#erZoom select').value==='100'")
    result=page.evaluate("""async () => {
      const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      const node=document.querySelector('#erNodes [data-node=e0]')
      const lines=[...document.querySelectorAll('#erEdges line.attr')]
      const attrs=[...document.querySelectorAll('#erAttrNodes [data-attr-node]')]
      const r=node.getBoundingClientRect()
      const fire=(type,x)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:100,
        clientX:r.x+r.width/2+x,clientY:r.y+r.height/2,button:0}))
      const snapshot=()=>lines.map((l,i)=>[+l.getAttribute('x1'),+l.getAttribute('x2'),
        new DOMMatrixReadOnly(attrs[i].style.transform).e])
      const before=snapshot()
      fire('pointerdown',0)
      fire('pointermove',45)
      await frame()
      const during=snapshot()
      fire('pointercancel',45)
      await frame()
      const cancelled=snapshot()
      fire('pointerdown',0)
      for(const x of [25,40,60]){fire('pointermove',x);await frame()}
      fire('pointerup',60)
      await frame()
      return {before,during,cancelled,after:snapshot(),retained:lines.every(l=>l.isConnected)}
    }""")
    assert result["retained"] and result["cancelled"]==result["before"], result
    for phase, dx in (("during",45),("after",60)):
        first, second = result[phase]
        assert second==result["before"][1], result
        assert all(abs(a-b-dx)<.01 for a,b in zip(first,result["before"][0])), result
    assert not errors,errors
    browser.close()
    print("PASS drag, untouched neighbour, cancellation and repeated motion")
