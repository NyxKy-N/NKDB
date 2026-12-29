"""Count actual presentations during continuous motion, before pointerup."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    page=browser.new_page(service_workers='block')
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script("""window.framesShown=0;
      for(const [proto,key] of [[ImageBitmapRenderingContext.prototype,'transferFromImageBitmap'],[CanvasRenderingContext2D.prototype,'drawImage']]){
        const fn=proto[key]
        proto[key]=function(...args){
          const result=fn.apply(this,args)
          queueMicrotask(()=>{if(this.canvas.dataset?.edgeRenderer==='worker')framesShown++})
          return result
        }
      }
      window.Worker=class extends Worker{
        postMessage(msg,...args){
          if(msg?.ink&&msg?.view&&msg.seq!==undefined){
            const copy=structuredClone(msg)
            setTimeout(()=>super.postMessage(copy),35)
          }else super.postMessage(msg,...args)
        }
      }""")
    page.goto(os.environ['TEST_URL']+'#/about')
    page.wait_for_selector('.release-list summary')
    page.evaluate("""()=>{
      const entities=[0,1,2].map(i=>({id:'e'+i,name:'E'+i,x:300*i,y:i===1?290:0,attributes:[],fks:[]}))
      const relationships=[{id:'r',name:'R',x:300,y:120,attributes:[],
        participants:entities.map((e,i)=>({id:'p'+i,entityId:e.id,min:0,max:'N',role:'side'+i}))}]
      if(!WS.save('er',{model:{name:'Stream',entities,relationships,isas:[]},view:{x:120,y:100,s:1}}))throw Error('save')
      location.hash='#/tools/er'
    }""")
    page.wait_for_selector('canvas[data-edge-renderer=worker]',state='attached',timeout=8000)
    # A worker canvas is attached before the incoming editor is visible.
    page.wait_for_selector('#erNodes [data-node=e0]',state='visible',timeout=8000)
    page.wait_for_function('framesShown>0',timeout=8000)
    page.wait_for_selector('[data-shared-view]',state='detached')
    count=page.evaluate("""async()=>{
      const node=document.querySelector('#erNodes [data-node=e0]')
      const rect=node.getBoundingClientRect()
      const fire=(type,x)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:100,
        clientX:rect.x+rect.width/2+x,clientY:rect.y+rect.height/2,button:0,buttons:type==='pointerup'?0:1}))
      fire('pointerdown',0)
      const before=framesShown,start=performance.now()
      let x=0
      while(performance.now()-start<850){
        x+=3;fire('pointermove',x)
        await new Promise(requestAnimationFrame)
      }
      const result=framesShown-before
      fire('pointerup',x)
      if(node.getBoundingClientRect().x===rect.x)throw Error('drag not applied')
      return result
    }""")
    assert count>=3,count
    assert not errors,errors
    print('PASS worker presentations during drag',count)
    browser.close()
