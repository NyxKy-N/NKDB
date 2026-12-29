"""Test the actual production transfer, not the paused diagnostic 2D context."""
from playwright.sync_api import sync_playwright

with sync_playwright() as pw,pw.chromium.launch(channel="chrome") as b:
    p=b.new_page(viewport=dict(width=1440,height=900),device_scale_factor=2,service_workers="block")
    p.set_default_timeout(16000)
    errors=[]
    p.on("pageerror",lambda e: errors.append(str(e)))
    p.add_init_script("""
      localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
      const proto=ImageBitmapRenderingContext.prototype
      const transfer=proto.transferFromImageBitmap
      const read=source=>{
        const c=new OffscreenCanvas(source.width,source.height)
        const ctx=c.getContext("2d",{willReadFrequently:true})
        ctx.drawImage(source,0,0)
        return ctx.getImageData(0,0,c.width,c.height).data
      }
      window.delta=null
      proto.transferFromImageBitmap=function(bitmap){
        const c=this.canvas
        if(!bitmap||!c.matches?.(".nk-save-aurora")||window.delta!==null)
          return transfer.call(this,bitmap)
        const a=c.getAnimations()[0]
        if(a.currentTime<1020)return transfer.call(this,bitmap)
        const reference=read(bitmap)
        transfer.call(this,bitmap)
        const actual=read(c)
        let changed=0,painted=0
        for(let i=0;i<actual.length;i++){
          if(reference[i]!==actual[i])changed++
          if(i%4===3&&actual[i])painted++
        }
        window.delta={changed,painted,size:[c.width,c.height],consumed:bitmap.width===0}
        a.pause()
        a.currentTime=1170
        window.wave=a
        window.readAlpha=()=>read(c).some((v,i)=>i%4===3&&v)
      }
    """)
    p.goto("http://127.0.0.1:4518/#/tools/er")
    p.locator("#erCanvas").wait_for()
    p.wait_for_function("window.nkMotion?.diagnostics()?.gpu?.state==='READY'",polling=100)
    p.keyboard.press("Control+s")
    p.wait_for_function("window.delta!==null")
    result=p.evaluate("delta")
    print("live WebGL transfer",result,flush=True)
    assert result["consumed"] and result["changed"]==0 and result["painted"]>0
    assert result["size"]==[1833,1146]
    for ms,painted in [(700,False),(1180,True),(815,False),(1270,True)]:
        visible=p.evaluate("""async ms=>{
          wave.currentTime=ms
          for(let i=0;i<4;i++)await new Promise(requestAnimationFrame)
          return readAlpha()
        }""",ms)
        assert painted==visible,(ms,visible)
    p.evaluate("wave.play()")
    p.wait_for_function("nkMotion.diagnostics().gpu.state==='IDLE' && !document.querySelector('.nk-save-aurora')")
    assert not errors,errors
    print("PASS direct presentation, bidirectional seeks, resume and clean release")
