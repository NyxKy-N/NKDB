"""ISA triangle and branch remain selectable without mounted SVG or labels."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    for selector in ("polygon.e-isa-tri","line[data-isa]","path[data-isa]"):
        page=browser.new_page(viewport={"width":1600,"height":960},service_workers="block")
        page.set_default_timeout(12000)
        errors=[]
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.goto(os.environ["TEST_URL"]+"#/about")
        page.wait_for_selector(".info-page")
        page.evaluate("""()=>{
          const entities=[[300,60],[50,360],[560,360],[480,140]].map(([x,y],i)=>({
            id:'n'+i,name:'Node '+i,x,y,attributes:[],fks:[]}))
          const isas=[{id:'i',parentId:'n0',childIds:['n1','n2','n3'],totality:'t',exclusivity:'e'}]
          if(!WS.save('er',{model:{name:'Check',entities,relationships:[],isas},view:{x:10,y:15,s:.9}}))throw Error('save')
          location.hash='#/tools/er'
        }""")
        page.wait_for_selector('#erEdges[data-raster]',state='attached')
        page.wait_for_selector('#erNodes [data-raster]',state='attached')
        page.evaluate("""async selector=>{
          const el=document.querySelector('#erEdges '+selector)
          const b=el.getBoundingClientRect()
          const p=el.localName==='polygon'?{x:b.x+b.width/2,y:b.y+b.height/2}:
            el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM())
          document.querySelectorAll('#erEdges [data-isa],.isa-label').forEach(n=>n.remove())
          await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)))
          document.querySelector('#erCanvas').dispatchEvent(new MouseEvent('click',
              {bubbles:true,clientX:p.x,clientY:p.y}))
        }""",selector)
        page.wait_for_selector('#erEdgeMenu:not([hidden]) [data-act=set-isa]')
        assert not errors,errors
        print("PASS",selector,flush=True)
        page.close()
    browser.close()
    print("PASS model-driven ISA triangle, trunk and curve hit without SVG/labels")
