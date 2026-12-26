"""Drag an ISA parent and verify the actual vectors and nested stems before committing."""
import os
from edge_probe import observe_edges
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    p = browser.new_page(service_workers='block',viewport={'width':1600,'height':920})
    observe_edges(p)
    p.goto(os.environ['TEST_URL']+'#/about')
    p.wait_for_selector('.release-list summary')
    p.evaluate("""()=>{
      const entities=[[350,100],[120,500],[650,500]].map(([x,y],i)=>({
        id:'n'+i,name:'Node '+i,x,y,attributes:[],fks:[]}))
      entities[0].attributes.push({id:'a',name:'A',children:[{id:'b',name:'B',children:[{id:'c',name:'C'}]}]})
      const isas=[{id:'isa',parentId:'n0',childIds:['n1','n2']}]
      if(!WS.save('er',{model:{name:'Check',entities,relationships:[],isas},view:{x:50,y:70,s:1}}))throw Error('save')
      location.hash='#/tools/er'
    }""")
    p.wait_for_function("edgeFrame.vectors.length>=4 && edgeFrame.lines.length===15")
    p.evaluate("""async()=>{
      // A repeated paint preserves the accessible label, while rebuilding paths.
      const label=document.querySelector('.isa-label')
      window.dispatchEvent(new Event('ddb:lang'))
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      const at=label.style.left
      const el=document.querySelector('#erNodes [data-node=n0]')
      const rect=el.getBoundingClientRect()
      const fire=(type,dx)=>el.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:102,
        clientX:rect.x+rect.width/2+dx,clientY:rect.y+rect.height/2,button:0}))
      const triangle=()=>edgeFrame.vectors.find(v=>v.path.endsWith('Z')).path
      const old=triangle(),lines=edgeFrame.lines.slice()
      fire('pointerdown',0)
      fire('pointermove',44)
      await edgeFrame.until(()=>edgeFrame.vectorUpdates && triangle()!==old)
      if(!label.isConnected||label.style.left===at)throw Error('ISA label stuck')
      const dx=edgeFrame.lines[0]-lines[0]
      if(!dx)throw Error('parent stem did not move')
      for(let i=0;i<lines.length;i+=5)for(const j of [i,i+2])
        if(Math.abs(edgeFrame.lines[j]-lines[j]-dx)>.01)throw Error('detached child')
      fire('pointercancel',44)
      await edgeFrame.until(()=>triangle()===old&&lines.every((x,i)=>edgeFrame.lines[i]===x))
      if(label.style.left!==at)throw Error('ISA label position not restored')
    }""")
    browser.close()
    print('PASS incremental ISA vectors and nested field anchors, pointer cancellation')
