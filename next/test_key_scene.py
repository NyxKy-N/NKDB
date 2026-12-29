"""Composite key menu uses scene geometry even with no key SVGs or node sheet."""
import os
from edge_probe import observe_edges
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    for fallback in (False,True):
        page=browser.new_page(viewport={"width":1600,"height":920},service_workers="block")
        page.set_default_timeout(10000)
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        if fallback:
            page.add_init_script("delete CanvasRenderingContext2D.prototype.roundRect")
        observe_edges(page)
        page.goto(os.environ["TEST_URL"]+"#/about")
        page.wait_for_selector(".release-page")
        page.evaluate("""()=>{
          const attributes=['A','B'].map((name,i)=>({id:'a'+i,name,key:true,type:'INTEGER'}))
          const entities=[{id:'e',name:'Keys',x:200,y:180,attributes,fks:[]}]
          if(!WS.save('er',{model:{name:'Check',entities,relationships:[],isas:[]},view:{x:120,y:100,s:.75}}))throw Error('save')
          location.hash='#/tools/er'
        }""")
        page.wait_for_selector('#erEdges[data-raster]',state='attached')
        assert not page.locator('#erEdges .e-keydot,#erEdges .e-keycross,#erEdges .keychain').count()
        assert not page.locator('.e-keyhit').count()
        page.wait_for_function("document.getAnimations().every(a=>a.playState!=='running'||a.effect.getTiming().iterations===Infinity)")
        point=page.evaluate("""async()=>{
          await edgeFrame.until(()=>document.querySelector('#erCanvas > canvas[data-edge-renderer]')?.clientWidth>0)
          const [x,y]=edgeFrame.position('dot')
          document.querySelectorAll('#erEdges .e-keydot,.er-cpk').forEach(el=>el.remove())
          await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)))
          return [x,y]
        }""")
        page.mouse.move(*point)
        page.mouse.click(*point)
        page.wait_for_selector('#cpkPop')
        assert sorted(page.locator('#cpkPop .cpk-pop-name').all_text_contents())==['A','B']
        page.mouse.click(*point)
        page.wait_for_selector('#cpkPop',state='detached')
        assert not errors,errors
        page.close()
    browser.close()
    print('PASS composite key geometry, labels and toggle without SVG, node canvas on/off')
