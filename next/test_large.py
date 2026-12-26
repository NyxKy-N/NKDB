"""Run against the 4.0 preview, with a fresh Chromium profile."""
import os
from edge_probe import check_local_then_lose_context, observe_edges
from playwright.sync_api import sync_playwright

size=int(os.getenv("NKDB_LARGE_ENTITIES","180"))
assert size>=180
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(12000)
    observe_edges(page)
    page.goto(os.environ["TEST_URL"] + "#/about")
    page.wait_for_selector(".release-list summary")
    page.evaluate("""size => {
      const entities=Array.from({length:size},(_,i)=>({
        id:'e'+i,name:'E'+i,x:420*(i%15),y:300*Math.floor(i/15),
        attributes:Array.from({length:5},(_,j)=>({id:'a'+i+'_'+j,name:'field'+j})),fks:[]
      }));
      WS.save('er',{model:{name:'Large',entities,relationships:[],isas:[]},view:{x:50,y:50,s:.35}});
      location.hash='#/tools/er'
    }""",size)
    page.wait_for_function("n=>edgeFrame.lines.length===n*5&&!document.querySelector('#erEdges line.attr')",arg=size*5)
    page.wait_for_selector('#erEdges[data-raster]', state='attached')
    assert page.evaluate("""() => {
      const c=document.querySelector('#erCanvas > canvas')
      // Sample actual output regardless of 2D or ImageBitmap presentation.
      const copy=document.createElement('canvas')
      copy.width=c.width;copy.height=c.height
      const ctx=copy.getContext('2d')
      ctx.drawImage(c,0,0)
      return ctx.getImageData(0,0,c.width,c.height).data.some(x=>x)
    }""")
    # Zoom schedules a draft. Holding a drag past the save timer and
    # cancelling it must never leave the transient pose in the draft.
    page.evaluate("""() => {
      const node=document.querySelector('#erNodes [data-node=e0]')
      const r=node.getBoundingClientRect()
      const fire=(type,x)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:100,
        clientX:r.x+r.width/2+x,clientY:r.y+r.height/2,button:0,buttons:1}))
      const save=DDB.draft.save
      const poses=[]
      DDB.draft.save=function(k,d){
        if(k==='er')poses.push(d.model.entities[0].x)
        return save.apply(this,arguments)
      }
      window.dragProbe={fire,poses,node,initial:node.style.transform}
      const z=document.querySelector('#erZoom select')
      z.value='50';z.dispatchEvent(new Event('change'))
      fire('pointerdown',0)
      fire('pointermove',44)
    }""")
    page.wait_for_function('dragProbe.node.style.transform!==dragProbe.initial')
    page.wait_for_timeout(360)
    assert page.evaluate('dragProbe.poses')==[]
    page.evaluate("dragProbe.fire('pointercancel',44)")
    page.wait_for_function('dragProbe.poses.length>0')
    assert set(page.evaluate('dragProbe.poses'))=={0}
    page.locator('#erZoom select').select_option('75')
    page.wait_for_function("document.querySelector('#erZoom select').value==='75'")
    page.evaluate("window.beforeLines=edgeFrame.lines.slice()")
    page.locator('[data-act="add-entity"]').first.click()
    page.wait_for_function("beforeLines.length===edgeFrame.lines.length&&beforeLines.every((v,i)=>v===edgeFrame.lines[i])")
    assert page.locator('#erNodes [data-node]').count()==size+1
    page.wait_for_selector('#erEdges[data-raster]', state='attached')
    assert page.locator('#erOutline .outline-item').count()==size+1
    if os.environ.get('NKDB_TEST_EDITION') == 'exam':
        assert not page.locator('[data-tab="checks"]').count()
    else:
        page.locator('[data-tab="checks"]').click()
        page.wait_for_selector('#erTabChecks .insp')
    page.evaluate("document.documentElement.dataset.theme='dark'")
    page.set_viewport_size({'width':990,'height':680})
    page.wait_for_function("""()=>{
      const c=document.querySelector('#erCanvas > canvas')
      return c && !c.hidden && c.width===Math.ceil(c.parentElement.clientWidth*devicePixelRatio)
    }""")
    page.evaluate("location.hash='#/tools/projects'")
    page.wait_for_selector('.ws-tabs')
    assert not page.locator('#erCanvas > canvas').count()
    page.add_init_script("Object.defineProperty(window,'OffscreenCanvas',{value:undefined})")
    page.reload()
    page.wait_for_selector('.ws-tabs')
    page.evaluate("location.hash='#/tools/er'")
    check_local_then_lose_context(page)
    page.wait_for_selector('line.e-line.attr',state='attached')
    assert page.locator('line.e-line.attr').count()==size*5
    assert page.evaluate("getComputedStyle(document.querySelector('line.e-line.attr')).visibility==='visible'")
    # More distinct names than the old global cache could retain.
    assert page.evaluate("""()=>{
      const ctx=CanvasRenderingContext2D.prototype, measure=ctx.measureText
      let calls=0
      ctx.measureText=function(t){calls++;return measure.call(this,t)}
      try{
        const pass=()=>Array.from({length:5000},(_,i)=>nkSize.size('entity','Warm'+i).w)
        const widths=pass()
        calls=0
        if(!pass().every((w,i)=>w===widths[i])||calls!==0)return false
        document.fonts.dispatchEvent(new Event('loadingdone'))
        calls=0
        return pass().every((w,i)=>w===widths[i])&&calls===5000
      }finally{ctx.measureText=measure}
    }""")
    assert not errors, errors
    print(f'PASS {size} entities, {size*5} retained attribute lines, Vue zoom and insertion')
    browser.close()
