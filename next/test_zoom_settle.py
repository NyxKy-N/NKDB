"""Large zoom keeps Canvas readable and reconciles native controls after settling."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    page=browser.new_page(service_workers='block', viewport={'width':1500,'height':920})
    page.set_default_timeout(12000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(os.environ['TEST_URL']+'#/about')
    page.wait_for_selector('.release-list summary')
    page.evaluate("""()=>{
      const entities=Array.from({length:1100},(_,i)=>({id:'e'+i,name:'Node'+i,
        x:420*(i%15),y:300*Math.floor(i/15),attributes:[{id:'a'+i,name:'Field'}],fks:[]}))
      const relationships=entities.slice(1).map((e,i)=>({
        id:'r'+i,name:'Link'+i,x:entities[i].x+192,y:entities[i].y+75,attributes:[],
        participants:[entities[i],e].map((n,j)=>({id:'p'+i+'_'+j,entityId:n.id,min:0,max:'N',role:''}))
      }))
      if(!WS.save('er',{model:{name:'Zoom',entities,relationships,isas:[]},view:{x:50,y:50,s:.35}}))throw Error('draft')
      location.hash='#/tools/er'
    }""")
    page.wait_for_selector('#erEdges[data-raster]',state='attached')
    page.wait_for_selector('#erNodes [data-raster]',state='attached')
    page.evaluate("""()=>{
      window.zoomTest=value=>{
        const select=document.querySelector('#erZoom select')
        select.value=value
        select.dispatchEvent(new Event('change'))
        return document.querySelector('#erCanvas').hasAttribute('data-zooming')
      }
    }""")
    assert page.evaluate("zoomTest(50)")
    assert page.evaluate("""()=>['erAttrNodes','erOverlay'].every(id=>{
      const style=getComputedStyle(document.getElementById(id))
      return style.display!=='none' && style.contentVisibility==='hidden'
    })""")
    assert page.evaluate("""async()=>{
      await new Promise(resolve=>requestAnimationFrame(resolve))
      const sheet=document.querySelector('.nk-node-sheet')
      return !sheet.hidden && sheet.getContext('2d').getImageData(0,0,sheet.width,sheet.height).data.some(x=>x)
    }""")
    page.wait_for_selector('#erCanvas:not([data-zooming]) #erOverlay .er-card')
    assert page.evaluate("""()=>['erAttrNodes','erOverlay'].every(id=>{
      const style=getComputedStyle(document.getElementById(id))
      return style.contentVisibility!=='hidden' && style.clipPath==='none'
    })""")
    # Confirm that zooming out draws nodes while the overview suppresses
    # subpixel captions, and that text is fully restored once the view rests.
    page.evaluate("""()=>{
      const prototype=CanvasRenderingContext2D.prototype
      const original=prototype.fillText
      const canvas=document.querySelector('#erCanvas')
      window.zoomText={node:0,small:0,settled:0}
      prototype.fillText=function(text,...args){
        if(canvas.hasAttribute('data-zooming')){
          if(/^Node/.test(text))zoomText.node++
          if(text==='Field')zoomText.small++
        }else if(text==='Field')zoomText.settled++
        return original.call(this,text,...args)
      }
      window.stopTextProbe=()=>prototype.fillText=original
      if(!zoomTest(35))throw Error('Missing zoom session')
    }""")
    page.wait_for_function('zoomText.settled>0')
    counts=page.evaluate("()=>{stopTextProbe();return zoomText}")
    assert counts['node'] and not counts['small'],counts
    assert page.evaluate("""()=>{
      if(!zoomTest(75))return false
      const canvas=document.querySelector('#erCanvas')
      canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'Shift',bubbles:true}))
      return !canvas.hasAttribute('data-zooming')
    }""")
    assert page.evaluate("""async()=>{
      if(!zoomTest(50))return false
      const canvas=document.querySelector('#erCanvas')
      const node=canvas.querySelector('[data-node=e0]')
      const rect=node.getBoundingClientRect()
      const fire=(type,x)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:100,
        clientX:rect.x+rect.width/2+x,clientY:rect.y+rect.height/2,button:0,buttons:1}))
      fire('pointerdown',0)
      fire('pointermove',36)
      await new Promise(resolve=>setTimeout(resolve,1030))
      const retained=canvas.hasAttribute('data-zooming')
      fire('pointercancel',36)
      return retained && !canvas.hasAttribute('data-zooming')
    }""")
    page.evaluate("nkMotion.configure({mode:'full',speed:1,disabled:[]})")
    assert not page.evaluate("zoomTest(75)")
    assert not errors,errors
    browser.close()
    print('PASS zoom Canvas, native controls, keyboard reconciliation and full mode')
