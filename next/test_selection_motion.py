"""Regression: the first deselecting node must never recolor an unrelated node."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    page=browser.new_page(service_workers='block',viewport={'width':1600,'height':920})
    page.set_default_timeout(12000)
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.goto(os.environ['TEST_URL']+'#/tools/er')
    add=page.locator('[data-act=add-entity]').first
    add.click()
    add.click()
    page.mouse.move(2,2)
    page.wait_for_function("document.querySelectorAll('#erNodes [data-raster]').length===2")
    for mode in ('full','off'):
        page.evaluate("mode=>nkMotion.configure({mode,speed:1,disabled:[]})",mode)
        page.locator('#erNodes .er-node').first.click()
        page.mouse.move(2,2)
        page.wait_for_timeout(340)
        # Capture the actual raster stroke every frame. Checking only .selected
        # classes would miss the transitional paint copied from the first entity.
        page.evaluate("""()=>{
          const ctx=document.querySelector('.nk-node-sheet').getContext('2d')
          const nodes=[...document.querySelectorAll('#erNodes .er-node')]
          if(!nodes[0].matches('.selected')||nodes[1].matches('.selected')) throw Error('selection')
          const normal=getComputedStyle(nodes[1]).borderColor
          const c=document.createElement('canvas').getContext('2d')
          c.strokeStyle=normal
          window.normal=c.strokeStyle
          window.strokes=[]
          window.track=false
          const proto=CanvasRenderingContext2D.prototype
          ctx.roundRect=function(x,y,...args){
            const m=new DOMMatrixReadOnly(nodes[1].style.transform)
            track=Math.abs(m.e-x)<3&&Math.abs(m.f-y)<3
            return proto.roundRect.call(this,x,y,...args)
          }
          ctx.stroke=function(...args){
            if(track)strokes.push(this.strokeStyle)
            return proto.stroke.apply(this,args)
          }
        }""")
        page.locator('#erCanvas').click(position={'x':40,'y':60})
        page.wait_for_timeout(260)
        assert page.locator('#erNodes .selected,#erNodes .ws-selected').count()==0
        neutral,colors=page.evaluate('[normal,strokes]')
        assert colors and all(c==neutral for c in colors),(mode,neutral,colors)
    assert not errors,errors
    print('PASS actual Canvas strokes remain local during deselection')
    browser.close()
