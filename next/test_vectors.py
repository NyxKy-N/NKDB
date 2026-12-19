"""Exercise the actual Canvas worker, including vector shapes and invalidation."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(service_workers='block',device_scale_factor=2)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(os.environ['TEST_URL']+'#/tools/er')
    page.wait_for_selector('#erZoom select')
    page.set_default_timeout(10000)
    page.evaluate("""()=>{
      const holder=document.createElement('div')
      holder.style.cssText='position:relative;width:400px;height:200px'
      holder.innerHTML='<svg id="testVectors" width="400" height="200"></svg>'
      document.body.append(holder)
      const svg=holder.firstChild
      const view={x:0,y:0,s:1}
      const raster=nkEdges(holder,svg,()=>view)
      svg.innerHTML='<path d="M10 20 L110 20" fill="none" stroke="red" stroke-width="2" marker-end="url(#noerArrow)"/>'+
        '<path d="M10 100 C10 120 110 120 110 100" fill="none" stroke="blue" stroke-width="2"/>'+
        '<polygon points="180,10 200,50 160,50" fill="red"/>'+
        '<circle cx="250" cy="50" r="8" fill="green"/>'
      // Rendering must work without synchronous SVG layout or path queries.
      for(const node of svg.children)for(const method of ['getBBox','getTotalLength','getPointAtLength']){
        node[method]=()=>{throw Error('Unexpected shape measurement: '+method)}
      }
      const original=svg.innerHTML
      window.testCanvas={svg,holder,view,raster,original,pixel(x,y){
        return [...holder.querySelector('canvas').getContext('2d').getImageData(2*x,2*y,1,1).data]
      }}
    }""")
    page.wait_for_function("testCanvas.svg.hasAttribute('data-raster')")
    assert page.evaluate("""()=>{
      const {pixel}=testCanvas
      return pixel(40,20)[0]===255 && pixel(105,22)[0]>0 && pixel(60,115)[2]===255 &&
        pixel(180,30)[0]===255 && pixel(250,50)[1]>0 && pixel(300,100)[3]===0
    }""")
    page.evaluate("""()=>{
      for(let x=1;x<=35;x++){
        testCanvas.view.x=x
        testCanvas.raster.view()
      }
    }""")
    page.wait_for_function("testCanvas.svg.hasAttribute('data-raster') && testCanvas.pixel(285,50)[1]>0")
    assert page.evaluate("""()=>{
      const {svg,raster,holder,original}=testCanvas
      raster.destroy()
      return !holder.querySelector('canvas') && !svg.hasAttribute('data-raster') && svg.innerHTML===original
    }""")
    assert not errors,errors
    print('PASS 2x Canvas curves, arrows, ISA triangles, dots, latest view, original vectors')
    browser.close()
