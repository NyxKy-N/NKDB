"""Two touch pointers take over a drag and zoom without rebuilding edge geometry."""
import os
from playwright.sync_api import sync_playwright
from edge_probe import observe_edges

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    p=browser.new_page(viewport={'width':1500,'height':920},has_touch=True,service_workers='block',reduced_motion='reduce')
    p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
    p.set_default_timeout(10000)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    observe_edges(p)
    p.goto(os.environ['TEST_URL']+'#/about')
    p.wait_for_selector('.release-list summary')
    p.evaluate("""()=>{
      const entities=Array.from({length:200},(_,i)=>({id:'e'+i,name:'Node'+i,
        x:350*(i%14),y:300*Math.floor(i/14),attributes:[{id:'a'+i,name:'One'}],fks:[]}))
      if(!WS.save('er',{model:{name:'Pinch',entities,relationships:[],isas:[]},view:{x:120,y:100,s:.75}}))throw Error('draft')
      location.hash='#/tools/er'
    }""")
    p.wait_for_function('edgeFrame.lines.length===1000')
    p.evaluate("""async()=>{
      const canvas=document.querySelector('#erCanvas'),world=document.querySelector('#erWorld')
      const first=document.querySelector('#erNodes [data-node=e0]')
      const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      const zoom=()=>new DOMMatrixReadOnly(world.style.transform).a
      const origin=first.style.transform,start=zoom(),lines=edgeFrame.lines
      const {x,y,width,height}=first.getBoundingClientRect()
      const fire=(target,type,id,dx)=>target.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,
        pointerType:'touch',pointerId:id,clientX:x+width/2+dx,clientY:y+height/2,button:0}))
      fire(first,'pointerdown',31,0)
      fire(canvas,'pointerdown',32,120)
      fire(canvas,'pointermove',32,180)
      await frame()
      if(Math.abs(zoom()-start*1.5)>.01)throw Error('pinch scale '+zoom())
      fire(canvas,'pointerup',32,180)
      fire(first,'pointermove',31,50)
      fire(first,'pointerup',31,50)
      await frame()
      if(first.style.transform!==origin)throw Error('pinch moved a node')
      if(lines!==edgeFrame.lines)throw Error('pinch rebuilt geometry')
      if(document.querySelector('#erNodes .selected'))throw Error('pinch selected a node')
    }""")
    assert not errors,errors
    browser.close()
    print('PASS pinch over entity, camera-only update, no selection or model drag')
