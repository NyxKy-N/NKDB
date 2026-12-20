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
      // Screen commands no longer come from reading the fallback SVG.
      holder.style.cssText+=';--edge:blue;--accent:red;--panel:red;--ink:green;--edge-strong:red'
      raster.update({},[],[
        {role:'active',d:'M10 20 L110 20'},
        {role:'algebra',d:'M10 100 C10 120 110 120 110 100'},
        {role:'triangle',d:'M180 10 L200 50 L160 50 Z'},
        {role:'dot',d:'M242 50 A8 8 0 1 0 258 50 A8 8 0 1 0 242 50'}
      ])
      const copy=document.createElement('canvas'),ctx=copy.getContext('2d')
      const original=svg.innerHTML
      window.testCanvas={svg,holder,view,raster,original,pixel(x,y){
        const c=holder.querySelector('canvas')
        copy.width=c.width;copy.height=c.height
        ctx.drawImage(c,0,0)
        return [...ctx.getImageData(2*x,2*y,1,1).data]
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
    # In a browser without Worker, patch a single stem over another stroke.
    # Cleared pixels and the unmodified crossing must match a fresh redraw.
    page.evaluate("""()=>{
      const {holder,svg}=testCanvas
      const worker=window.Worker
      window.Worker=undefined
      const layer=nkEdges(holder,svg,()=>({x:0,y:0,s:1}))
      const stem=(x,y,a,b)=>({p1:{x,y},p2:{x:a,y:b},cls:'attr'})
      const crossing=stem(60,0,60,160)
      holder.style.setProperty('--edge-soft','green')
      testCanvas.paint=y=>layer.update({crossing,moving:stem(10,y,110,y)})
      testCanvas.paint(20)
      testCanvas.finish=()=>{layer.destroy();window.Worker=worker}
    }""")
    page.wait_for_selector('canvas[data-edge-renderer=local]')
    page.wait_for_function("testCanvas.pixel(40,20)[1]>0")
    page.evaluate("testCanvas.paint(45)")
    page.wait_for_function("testCanvas.pixel(40,45)[1]>0")
    assert page.evaluate("""()=>{
      const {pixel}=testCanvas
      return pixel(40,20)[3]===0 && pixel(60,20)[1]>0 && pixel(60,140)[1]>0
    }""")
    page.evaluate("testCanvas.finish()")
    assert not errors,errors
    print('PASS 2x Canvas curves, arrows, ISA triangles, dots, latest view, original vectors')
    browser.close()
