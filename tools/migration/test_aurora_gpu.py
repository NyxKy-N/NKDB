"""Exercise the shipped worker, including a real context loss. Only synthetic workspaces."""
from playwright.sync_api import sync_playwright
import os

base=os.getenv('TEST_URL','http://127.0.0.1:4518/').rstrip('/')
prefs="""localStorage.setItem('nkdb:welcome:4','seen')
localStorage.setItem('nkdb:workspace-tour:1','done')
localStorage.setItem('nkdb.motion.v1','{"mode":"full","saveEffect":"aurora"}')
window.stats=()=>window.nkMotion?.diagnostics()?.gpu
"""
with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as b:
    p=b.new_page(viewport=dict(width=1440,height=900),device_scale_factor=2,service_workers='block')
    p.add_init_script(prefs)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('console',lambda msg:errors.append(msg.text[:120]) if msg.type=='error' else None)
    def expose(route):
        # Expose only the GL context to the test harness inside this worker.
        src=route.fetch().text()
        route.fulfill(content_type='application/javascript',body="""
          const get=OffscreenCanvas.prototype.getContext
          OffscreenCanvas.prototype.getContext=function(type,opts){
            const result=get.call(this,type,opts)
            if(type==='webgl2')self.glTest=result
            return result
          };"""+src)
    p.route('**/aurora-gpu.js',expose)
    p.goto(base+'/#/tools/projects')
    p.locator('#nk-save').wait_for()
    p.wait_for_function("stats()?.state==='READY'",polling=100,timeout=14000)
    button=p.locator('button[data-slot=button][data-do^="open:"]').first
    button.hover()
    p.mouse.down()
    assert p.evaluate("nkMotion.diagnostics().owners.includes('animate-ui')")
    p.mouse.move(1,1)
    p.mouse.up()
    p.locator('[data-project-preview]').first.hover()
    p.wait_for_function("nkMotion.diagnostics().owners.includes('react-bits') && Number(getComputedStyle(document.querySelector('.nk-preview-light')).opacity)>0")
    p.mouse.move(1,1)
    p.wait_for_function("!nkMotion.diagnostics().owners.length")
    print("PASS press, release, preview light and cleanup")
    p.evaluate("""()=>{window.owned=[];new MutationObserver(()=>{
      if(document.querySelector('.nk-save-aurora'))owned.push(...nkMotion.diagnostics().owners)
    }).observe(document.body,{childList:true})}""")
    p.keyboard.press('Control+s')
    p.wait_for_function("owned.includes('animejs')")
    p.wait_for_function("stats()?.frames>1")
    worker=next(w for w in p.workers if w.url.endswith('aurora-gpu.js'))
    worker.evaluate("self.loss=glTest.getExtension('WEBGL_lose_context');loss.loseContext()")
    p.wait_for_function("stats().state==='CONTEXT_LOST'")
    p.wait_for_function("document.querySelector('.nk-save-aurora')?.dataset.backend==='canvas'")
    worker.evaluate("loss.restoreContext()")
    p.wait_for_function("stats().epoch>1")
    p.locator('.nk-save-aurora').wait_for(state='detached')
    before=p.evaluate("stats()")
    print("restored",before)
    for i in range(3):
        p.keyboard.press('Control+s')
        p.wait_for_function("document.querySelector('.nk-save-aurora')?.dataset.backend==='three'")
        p.locator('.nk-save-aurora').wait_for(state='detached')
        after=p.evaluate('stats()')
        assert after['frames']>before['frames'] and after['epoch']==before['epoch']
        assert after['textures']==2 and after['geometries']==1 and after['programs']==2
        assert p.evaluate("!document.querySelector('.nk-save-aurora,.nk-wave-lens,.nk-wave-surface')")
        before=after
    print("PASS resource reuse",after)
    p.keyboard.press("Control+s")
    p.wait_for_function("stats().state==='PLAYING'")
    p.evaluate("document.documentElement.dataset.roomStatic='1';dispatchEvent(new Event('nk:room-motion'))")
    p.wait_for_function("!document.getAnimations().length&&!nkMotion.count()&&stats().state==='DISPOSED'&&!document.querySelector('.nk-save-aurora')")
    assert not errors,errors
    print("PASS room cleanup",p.evaluate('nkMotion.diagnostics()'))
    p.close()
    # Hold the driver initialisation until the CPU worker has actually
    # presented a frame. Only this test response is instrumented.
    p=b.new_page(viewport=dict(width=1440,height=900),device_scale_factor=2,service_workers='block')
    p.add_init_script(prefs+"window[Symbol.for('nkdb.aurora.prepare')]=()=>{}")
    def gate(route):
        src=route.fetch().text()
        route.fulfill(content_type='application/javascript',body=src+'''
          const init=self.onmessage
          self.onmessage=e=>{self.resumeInit=()=>{self.onmessage=init;init(e)}}
        ''')
    p.route('**/aurora-gpu.js',gate)
    p.goto(base+'/#/tools/er')
    p.locator('#erCanvas').wait_for()
    p.keyboard.press('Control+s')
    p.wait_for_function("document.querySelector('.nk-save-aurora')?.dataset.backend==='canvas-worker'")
    gl=next(w for w in p.workers if w.url.endswith('aurora-gpu.js'))
    gl.evaluate("resumeInit()")
    p.wait_for_function("document.querySelector('.nk-save-aurora')?.dataset.backend==='three'")
    handoff=p.evaluate("""()=>{
        const {cpuStarted,cpuReady,firstFieldBackend,firstFieldPresenter,firstFieldSubmit,firstGpuSubmit}
          =window[Symbol.for('nkdb.aurora.timing')]
        return {cpuStarted,cpuReady,firstFieldBackend,firstFieldPresenter,firstFieldSubmit,firstGpuSubmit,
                gpuPresenter:stats().presenter}
    }""")
    assert handoff['firstFieldBackend']=='canvas-worker',handoff
    assert handoff['firstFieldPresenter']==handoff['gpuPresenter']=='bitmaprenderer',handoff
    assert handoff['cpuStarted']<=handoff['cpuReady']<=handoff['firstFieldSubmit']<handoff['firstGpuSubmit'],handoff
    print('PASS CPU and GL share the direct bitmap presenter',handoff)
    p.locator('.nk-save-aurora').wait_for(state='detached')
    assert not p.evaluate("document.querySelector('.nk-wave-lens,.nk-save-aurora')")
    print('PASS CPU worker takeover then live WebGL in one sweep')
    p.close()
    for failure in ('load','unsupported'):
        p=b.new_page(service_workers='block')
        p.add_init_script(prefs)
        if failure=='load':p.route('**/aurora-gpu.js',lambda r:r.abort())
        else:p.add_init_script("window.WebGL2RenderingContext=undefined")
        p.goto(base+'/#/tools/er')
        p.locator('#erCanvas').wait_for()
        p.keyboard.press('Control+s')
        p.wait_for_function("""()=>{const c=document.querySelector('.nk-save-aurora')
         return c&&c.getAnimations()[0].currentTime>930&&c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data[3]>0}""")
        p.locator('.nk-save-aurora').wait_for(state='detached')
        print("PASS full canvas fallback",failure)
        p.close()
