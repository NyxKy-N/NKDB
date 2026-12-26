"""Dense links share worker coordinates with the minimap and preserve SVG export."""
import os
from edge_probe import check_local_then_lose_context
import xml.etree.ElementTree as ET
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block", viewport={"width": 1500,"height":920})
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.add_init_script("""window.showSaveFilePicker=undefined;
      window.Worker=class extends Worker{
        postMessage(data,...args){
          if(data.lines&&data.ink){
            window.drawingWorker=this
            window.lines=data.lines.slice()
            window.inks=data.ink
          }
          if(data.patch&&data.ink){
            const a=data.patch
            for(let i=0;i<a.length;i+=6)lines.set(a.slice(i+1,i+6),a[i])
          }
          super.postMessage(data,...args)
        }
      }""")
    page.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
    page.goto(os.environ["TEST_URL"] + "#/tools/projects")
    page.wait_for_selector("#nk-save")
    page.evaluate("""() => {
      const entities=Array.from({length:101},(_,i)=>({
        id:'e'+i,name:'E'+i,x:420*(i%15),y:300*Math.floor(i/15),
        attributes:[{id:'a'+i,name:'field'}],fks:[]
      }))
      const relationships=entities.slice(1).map((e,i)=>({
        id:'r'+i,name:'R'+i,x:entities[i].x+192,y:entities[i].y+90,attributes:[],
        participants:[entities[i],e].map((n,j)=>({entityId:n.id,id:'p'+i+'_'+j,min:j,max:'N',role:''}))
      }))
      if(!WS.save('er',{model:{name:'Routes',entities,relationships,isas:[]},view:{x:120,y:100,s:.75}}))throw Error('save')
      location.hash='#/tools/er'
    }""")
    page.wait_for_selector('#erEdges[data-raster]', state='attached',timeout=60000)
    assert page.locator('#erEdges path[data-from]').count() == 0
    assert page.evaluate("""()=>{
      window.slot=101*5
      return inks.length===6&&inks[5].stroke===inks[4].stroke&&inks[5].width===1.85&&lines.length===301*5&&lines[slot+4]===2&&lines[slot+9]===3
    }""")
    node = page.locator('#erNodes [data-node=e0]')
    node.dispatch_event("pointerover")
    page.wait_for_function("lines[slot+4]===4")
    page.evaluate("""()=>{
      const node=document.querySelector('#erNodes [data-node=e0]')
      const rect=node.getBoundingClientRect()
      window.before=lines[slot]
      window.move=(type,x)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:100,
        clientX:rect.x+rect.width/2+x,clientY:rect.y+rect.height/2,button:0,buttons:type==='pointerup'?0:1}))
      move('pointerdown',0)
      move('pointermove',36)
    }""")
    page.wait_for_function('lines[slot]!==before')
    page.evaluate("window.dragged=lines[slot];move('pointerup',36)")
    page.wait_for_selector('#erEdges[data-raster]', state='attached')
    with page.expect_download() as waiting:
        page.locator('[data-act=export-svg]').first.evaluate('b=>b.click()')
    svg = ET.fromstring(waiting.value.path().read_bytes())
    # Each relationship has one optional route and a pair of strokes
    # for the mandatory participant. SVG and fallback must match.
    paths = [p for p in svg.iter() if p.tag.endswith('path') and 'e-line' in p.get('class','').split()]
    assert len(paths) == 300
    assert sum('total' in p.get('class').split() for p in paths) == 200
    assert len(set(p.get('d') for p in paths)) == 300
    page.evaluate("drawingWorker.onerror(new ErrorEvent('error'))")
    check_local_then_lose_context(page)
    page.wait_for_selector('#erEdges path[data-from]', state='attached')
    assert page.locator('#erEdges path[data-from]').count() == 300
    assert page.locator('#erEdges path.total[data-from]').count() == 200
    assert page.evaluate("""()=>{
      const d=document.querySelector('#erEdges path[data-to=e0]').getAttribute('d')
      return Math.abs(parseFloat(d.slice(1))-dragged)<.01
    }""")
    assert not errors,errors
    browser.close()
    print("PASS 200 dense links, hover, drag, export and worker loss")
