"""Exercise the rigid drag path and cancellation in an isolated browser profile."""
import os
from edge_probe import observe_edges
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    observe_edges(page)
    page.goto(os.environ["TEST_URL"] + "#/about")
    page.wait_for_selector(".release-list summary")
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
      // Repeated raster frames must reuse the Vue editor reference.
      let scans=0
      const query=node.querySelector
      node.querySelector=function(selector){
        if(selector==='[data-edit-name]')scans++
        return query.call(this,selector)
      }
      const lines=edgeFrame.lines
      if(lines.length!==10)throw Error('missing stems')
      const attrs=[...document.querySelectorAll('#erAttrNodes [data-attr-node]')]
      const r=node.getBoundingClientRect()
      const fire=(type,x)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:100,
        clientX:r.x+r.width/2+x,clientY:r.y+r.height/2,button:0}))
      const snapshot=()=>attrs.map((a,i)=>[edgeFrame.lines[i*5],edgeFrame.lines[i*5+2],
        new DOMMatrixReadOnly(attrs[i].style.transform).e])
      const canvas=document.querySelector('#erCanvas')
      function verifyAttribute(){
        const attr=attrs[0],r=attr.getBoundingClientRect()
        let hit
        const check=e=>{hit=nkHits.resolve(canvas,e)}
        canvas.addEventListener('nkcheck',check,{once:true})
        canvas.dispatchEvent(new MouseEvent('nkcheck',{clientX:r.x+r.width/2,clientY:r.y+r.height/2}))
        if(hit?.el!==attr)throw Error('Stale canvas attribute position')
      }
      await frame()
      verifyAttribute()
      const before=snapshot()
      fire('pointerdown',0)
      fire('pointermove',45)
      await frame()
      await edgeFrame.until(()=>Math.abs(edgeFrame.lines[0]-before[0][0]-45)<.01)
      verifyAttribute()
      const during=snapshot()
      fire('pointercancel',45)
      await frame()
      await edgeFrame.until(()=>Math.abs(edgeFrame.lines[0]-before[0][0])<.01)
      verifyAttribute()
      const cancelled=snapshot()
      fire('pointerdown',0)
      for(const x of [25,40,60]){fire('pointermove',x);await frame()}
      await edgeFrame.until(()=>Math.abs(edgeFrame.lines[0]-before[0][0]-60)<.01)
      fire('pointerup',60)
      await frame()
      if(scans)throw Error("drag rescanned the node title "+scans+" times")
      return {before,during,cancelled,after:snapshot(),retained:edgeFrame.patches>=2&&attrs.every(a=>a.isConnected)}
    }""")
    assert result["retained"] and result["cancelled"]==result["before"], result
    for phase, dx in (("during",45),("after",60)):
        first, second = result[phase]
        assert second==result["before"][1], result
        assert all(abs(a-b-dx)<.01 for a,b in zip(first,result["before"][0])), result
    assert not errors,errors
    browser.close()
    print("PASS drag, untouched neighbour, cancellation and repeated motion")
