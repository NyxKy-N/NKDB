"""Exercise the native-resolution cold path and SVG fallback with isolated data."""
import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    for dpr,disabled,width,resume in [(1,False,1440,False),(1.25,False,1440,False),
                                      (2,False,1440,False),(2,False,1152,False),
                                      (2,True,1152,False),(1,False,1440,True),
                                      (1,False,1440,"late-paint")]:
        p=browser.new_page(viewport=dict(width=width,height=900),device_scale_factor=dpr,service_workers='block')
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.set_default_timeout(10000)
        p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
          localStorage.setItem('nkdb:workspace-tour:1','done')
          localStorage.setItem('nkdb.motion.v1','{"mode":"full","saveEffect":"aurora"}')
          Object.defineProperty(navigator,'hardwareConcurrency',{value:8})
          const idle=requestIdleCallback
          window.requestIdleCallback=(cb,o)=>o?.timeout===320?0:idle(cb,o)
          const draw=CanvasRenderingContext2D.prototype.drawElementImage
          if(draw)CanvasRenderingContext2D.prototype.drawElementImage=function(...args){
            if(this.canvas.matches('.nk-wave-surface') && window.firstAlpha===undefined){
              window.firstAlpha=this.getImageData(0,0,1,1).data[3]
            }
            return draw.apply(this,args)
          }
        """)
        if disabled:p.add_init_script("CanvasRenderingContext2D.prototype.drawElementImage=undefined")
        if resume=="late-paint":
            p.add_init_script("""{
              const move=HTMLCanvasElement.prototype.moveBefore
              if(move)HTMLCanvasElement.prototype.moveBefore=function(...args){
                if(this.matches('.nk-wave-surface')){
                  window.latePaint=this.onpaint
                  this.onpaint=null
                }
                return move.apply(this,args)
              }
            }""")
        p.goto(os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')+'/#/tools/projects')
        q=p.locator('#query')
        p.locator('#nk-save').wait_for()
        q.fill('My')
        p.locator('[data-card]').first.wait_for()
        p.wait_for_function("document.fonts.status==='loaded' && !document.querySelector('#view').getAnimations().some(a=>a.playState==='running')")
        p.evaluate("""()=>{window.original=view;window.field=document.querySelector('#query')
          field.setSelectionRange(0,1)
          window.pos=()=>[field.offsetLeft,field.offsetTop,field.offsetWidth]
          window.oldPosition=pos()
          new MutationObserver((rows,obs)=>{
            const rim=document.querySelector('.nk-save-aurora')
            if(!rim)return
            obs.disconnect()
            const wave=rim.getAnimations()[0]
            wave.pause()
            wave.currentTime=1150
          }).observe(document.body,{childList:true})
        }""")
        p.keyboard.press('Control+s')
        p.locator('.nk-save-aurora').wait_for()
        p.evaluate('async()=>{for(let i=0;i<5;i++)await new Promise(requestAnimationFrame)}')
        state=p.evaluate("""()=>{const r=field.getBoundingClientRect()
          return [document.activeElement===field,field.selectionStart,field.selectionEnd,
            field===document.elementFromPoint(r.x+10,r.y+10),JSON.stringify(pos())===JSON.stringify(oldPosition),
            !!document.querySelector('.nk-wave-surface'),getComputedStyle(document.querySelector('.nk-wave-lens')).backdropFilter]}""")
        print(dpr,state,errors,flush=True)
        assert state[:5]==[True,0,1,True,True]
        native=width*900*dpr*dpr<=4200000 and p.evaluate("!!CanvasRenderingContext2D.prototype.drawElementImage && !!Element.prototype.moveBefore")
        if resume=="late-paint" and native:
            assert p.evaluate("""()=>{
              latePaint()
              return original===view && view.parentNode===document.body && !view.hasAttribute('drawable')
                && !document.querySelector('.nk-wave-surface') && document.activeElement===field
                && field.selectionStart===0 && field.selectionEnd===1 && window.firstAlpha===undefined
                && getComputedStyle(document.querySelector('.nk-wave-lens')).backdropFilter.includes('nk-wave-filter')
            }""")
            print('PASS missed paint deadline and ignored late callback')
            native=False
        assert state[5]==native and (state[6]=='none')==state[5]
        if native:
            assert p.evaluate("window.firstAlpha") == 0, "Black backing before the first workspace paint"
            assert p.evaluate("""()=>{const c=document.querySelector('.nk-wave-surface')
              const lens=document.querySelector('.nk-wave-lens'),band=lens.querySelector('canvas')
              return c.width===innerWidth*devicePixelRatio && c.height===900*devicePixelRatio &&
                band.width===c.width && band.height===300*devicePixelRatio &&
                band.getBoundingClientRect().top===lens.getBoundingClientRect().top}""")
        if resume:
            p.evaluate("""()=>document.querySelector('.nk-save-aurora').getAnimations()[0].play()""")
            p.wait_for_function("""()=>original===view && view.parentNode===document.body &&
              !view.hasAttribute('drawable') && !document.querySelector('.nk-wave-surface') &&
              document.activeElement===field && field.selectionStart===0 && field.selectionEnd===1 &&
              document.querySelector('.nk-save-aurora')?.getAnimations()[0]?.playState==='running' &&
              getComputedStyle(document.querySelector('.nk-wave-lens')).backdropFilter.includes('nk-wave-filter')""")
            print('PASS resumed live SVG, original input and selection')
        elif native:
            assert p.evaluate("""()=>{
              document.querySelector('.nk-wave-surface').dispatchEvent(new Event('contextlost'))
              return original===view && view.parentNode===document.body && !view.hasAttribute('drawable')
                && !document.querySelector('.nk-wave-surface') && document.activeElement===field
                && getComputedStyle(document.querySelector('.nk-wave-lens')).backdropFilter.includes('nk-wave-filter')
            }""")
        p.evaluate("window.dispatchEvent(new Event('blur'))")
        assert p.evaluate("""()=>original===view && view.parentNode===document.body && !view.hasAttribute('drawable')
          && !document.querySelector('.nk-wave-surface,.nk-wave-lens,.nk-save-aurora,#nk-wave-filter')
          && document.activeElement===field && field.selectionStart===0 && field.selectionEnd===1""")
        assert not errors,errors
        p.close()
    # Exercise SVG on the actual high-DPI editor, including a reverse seek
    # and a second confirmed save before idle preparation can run.
    p=browser.new_page(viewport=dict(width=1440,height=900),device_scale_factor=2,service_workers='block')
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('nkdb.motion.v1','{"mode":"full","saveEffect":"aurora"}')
      Object.defineProperty(navigator,'hardwareConcurrency',{value:8})
      const idle=requestIdleCallback
      window.requestIdleCallback=(cb,o)=>o?.timeout===320?0:idle(cb,o)
    """)
    p.goto(os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')+'/#/tools/ra')
    p.locator('#nk-save').wait_for()
    for replay in [False,True]:
        p.evaluate("""()=>{window.wave=null
          new MutationObserver((rows,obs)=>{
            const rim=document.querySelector('.nk-save-aurora')
            if(!rim)return
            obs.disconnect()
            window.wave=rim.getAnimations()[0]
            wave.pause()
            wave.currentTime=165
            window.lens=document.querySelector('.nk-wave-lens')
            window.primed=false
            const observer=new MutationObserver(()=>{
              if(lens.style.backdropFilter)window.primed=true
            })
            observer.observe(lens,{attributes:true,attributeFilter:['style']})
            window.stopWatch=()=>observer.disconnect()
          }).observe(document.body,{childList:true})
        }""")
        p.keyboard.press('Control+s')
        p.wait_for_function('!!window.wave')
        def seek(ms):
            return p.evaluate("""async ms=>{wave.currentTime=ms
              for(let i=0;i<6;i++)await new Promise(requestAnimationFrame)
              return getComputedStyle(lens).backdropFilter}""",ms)
        assert seek(165)=='none'
        assert p.evaluate('stopWatch();primed')== (not replay)
        for ms in [1150,1550,1150]:
            assert ('nk-wave-filter' in seek(ms))==(ms==1150)
        p.evaluate('wave.finish()')
        p.locator('.nk-save-aurora').wait_for(state='detached')
        assert not p.locator('.nk-wave-lens,.nk-wave-surface,#nk-wave-filter').count()
        assert not errors,errors
        print('PASS designQT DPR 2, replay',replay)
    browser.close()
