"""Connected drag preview must agree with the committed straight edge and label."""
import os
from edge_probe import observe_edges
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    page=browser.new_page(service_workers='block')
    page.set_default_timeout(12000)
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    observe_edges(page)
    page.goto(os.environ["TEST_URL"]+'#/about')
    page.wait_for_selector('.release-page')
    page.evaluate("""()=>{
      const entities=[0,1].map(i=>({id:'e'+i,name:'Node'+i,x:500*i,y:50,
        attributes:[{id:'a'+i,name:'field'}],fks:[]}))
      const relationships=[{id:'r',name:'Link',x:230,y:200,attributes:[],
        participants:entities.map((e,i)=>({entityId:e.id,id:'p'+i,role:'role',min:0,max:'N',labelX:15,labelY:5}))}]
      WS.save('er',{model:{name:'Link',entities,relationships,isas:[]},view:{x:120,y:100,s:.75}})
      location.hash='#/tools/er'
    }""")
    page.wait_for_selector('#erEdges[data-raster]',state='attached')
    assert page.evaluate("""async()=>{
      const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      const node=document.querySelector('[data-node=e0]')
      const rect=node.getBoundingClientRect()
      const fire=(type,x)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:100,
        clientX:rect.x+rect.width/2+x,clientY:rect.y+rect.height/2,button:0}))
      const path=()=>edgeFrame.lines
      if(path().length!==20||path()[14]!==2)throw Error('missing direct lines')
      const original=path()
      const read=()=>{
        const label=document.querySelector('#erOverlay [data-pid=p0]')
        return [...path().slice(10,14),
          parseFloat(label.style.left),parseFloat(label.style.top)]
      }
      const before=read()
      fire('pointerdown',0)
      fire('pointermove',36);await frame()
      await edgeFrame.until(()=>read()[0]!==before[0])
      const interim=read()[0]
      fire('pointermove',60);await frame()
      await edgeFrame.until(()=>read()[0]!==interim)
      const next=read()
      if(path()!==original||next[0]===before[0])throw Error('preview was rebuilt or stale')
      fire('pointerup',60);await frame()
      const final=read()
      if(!next.every((v,i)=>Math.abs(v-final[i])<.01))throw Error(JSON.stringify({next,final}))
      return true
    }""")
    page.evaluate("""async()=>{
      const rel=document.querySelector('#erNodes [data-node=r]')
      const rect=rel.getBoundingClientRect()
      const fire=(type,dx)=>rel.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:101,
        clientX:rect.x+rect.width/2+dx,clientY:rect.y+rect.height/2,button:0,buttons:1}))
      const original=edgeFrame.lines
      const read=()=>[...edgeFrame.lines.slice(10),...['p0','p1'].flatMap(id=>{
        const label=document.querySelector('#erOverlay [data-pid='+id+']')
        return [parseFloat(label.style.left),parseFloat(label.style.top)]
      })]
      const before=read()
      fire('pointerdown',0)
      fire('pointermove',42)
      await edgeFrame.until(()=>read()[0]!==before[0]&&read()[5]!==before[5])
      const preview=read()
      if(original!==edgeFrame.lines)throw Error('relation rebuilt all lines')
      fire('pointerup',42)
      await edgeFrame.until(()=>edgeFrame.lines!==original)
      const final=read()
      if(!preview.every((x,i)=>Math.abs(x-final[i])<.01))throw Error(JSON.stringify({preview,final}))
    }""")
    assert not errors,errors
    browser.close()
    print("PASS incident line identity, preview endpoint and role label position")
