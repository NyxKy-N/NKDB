"""One idle warmup after rapid typing. A route change or save cancels it."""
import os
from playwright.sync_api import sync_playwright
base=os.getenv('TEST_URL','http://localhost:4174/')
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome')
 for action in ['idle','navigate','save','off']:
  p=b.new_page(viewport=dict(width=1440,height=900),service_workers='block')
  p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')
    localStorage.setItem('nkdb.motion.v1','{"mode":"full","saveEffect":"aurora"}')
    Object.defineProperty(navigator,'hardwareConcurrency',{value:8})
    window.warmCount=0
    new MutationObserver(list=>{
      for(const row of list)for(const e of row.addedNodes)if(e.matches?.('.nk-wave-warm'))warmCount++
    }).observe(document,{childList:true,subtree:true})
  """)
  p.goto(base+'#/tools/projects')
  p.locator('#nk-save').wait_for()
  p.locator('#query').focus()
  p.keyboard.type('design')
  assert p.evaluate("warmCount===0&&typeof window[Symbol.for('nkdb.aurora.prepare')]==='function'"),action
  if action=='idle':
   p.wait_for_function("window[Symbol.for('nkdb.aurora.prepare')]===true",timeout=6000)
   assert p.evaluate('warmCount===1')
   p.keyboard.press('Control+s')
   p.locator('.nk-save-aurora').wait_for()
   assert p.locator('.nk-save-aurora').evaluate("e=>!e.style.willChange")
   p.wait_for_function("!document.querySelector('.nk-save-aurora')")
  else:
   if action=='navigate':
    p.goto(base+'#/login')
    p.locator('.nk-providers').wait_for()
   if action=='save':
    p.keyboard.press('Control+s')
    p.locator('.nk-save-aurora').wait_for()
    cold=p.locator('.nk-save-aurora').element_handle()
    assert cold.evaluate("e=>e.style.willChange==='filter'&&getComputedStyle(e).filter==='none'")
    p.evaluate("window.dispatchEvent(new Event('blur'))")
    assert cold.evaluate("e=>!e.isConnected&&!e.style.willChange&&e.width===0&&e.height===0")
    cold.dispose()
   if action=='off':p.evaluate("nkMotion.configure({...nkMotion.read(),mode:'off'})")
   # Observe past the cancelled retry and project quiet windows.
   p.wait_for_timeout(1450)
   assert p.evaluate('warmCount===0'),action
  assert p.locator('.nk-wave-warm,.nk-wave-lens,.nk-save-aurora,#nk-wave-filter').count()==0
  print('PASS rapid input',action,flush=True)
  p.close()
 # Hold a foreground transition through a genuine idle slot. GPU work
 # must wait even if the driver would otherwise compile off-thread.
 p=b.new_page(viewport=dict(width=1440,height=900),service_workers='block')
 p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
    localStorage.setItem('nkdb:workspace-tour:1','done')
    localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
    Object.defineProperty(navigator,'hardwareConcurrency',{value:8})
    // Observe the actual foreground check. An idle budget between 4 and
    // 5 ms already starts preparation, then waits for animation.finished.
    const animations=document.getAnimations.bind(document)
    const idle=requestIdleCallback
    window.requestIdleCallback=(cb,o)=>idle(deadline=>{
      if(o?.timeout!==320)return cb(deadline)
      if(!window.foreground)window.foreground=document.documentElement.animate([{opacity:1},{opacity:.999}],30000)
      document.getAnimations=(...args)=>{
        const list=animations(...args)
        if(list.includes(foreground)&&foreground.playState==='running')window.checked=true
        return list
      }
      try{cb(deadline)}finally{delete document.getAnimations}
    },o)
 """)
 p.goto(base+'#/tools/er')
 p.locator('#erCanvas').wait_for()
 p.wait_for_function('window.checked',timeout=6000)
 assert p.evaluate("!window[Symbol.for('nkdb.aurora.gpu')]&&!document.querySelector('.nk-wave-warm')")
 p.evaluate("foreground.finish()")
 p.wait_for_function("window[Symbol.for('nkdb.aurora.prepare')]===true",timeout=6000)
 print('PASS wait for foreground before GPU warmup',flush=True)
 p.close()
 # With default preferences an editor visit alone needs no GPU lease.
 p=b.new_page(viewport=dict(width=1440,height=900),service_workers='block')
 p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
    localStorage.setItem('nkdb:workspace-tour:1','done')
    Object.defineProperty(navigator,'hardwareConcurrency',{value:8})
    Object.defineProperty(navigator,'deviceMemory',{value:8})
    window.preflight=[]
    const post=Worker.prototype.postMessage
    Worker.prototype.postMessage=function(data,...args){
      if(data?.primeContext||data?.config?.halfArc)preflight.push([this,data])
      return post.call(this,data,...args)
    }
 """)
 p.goto(base+'#/tools/er')
 p.locator('#nk-save').wait_for()
 p.wait_for_function('()=>!nkMotion.count()')
 assert p.evaluate("""()=>nkMotion.read().mode==='auto'&&
    !window[Symbol.for('nkdb.aurora.prepare')]&&!window[Symbol.for('nkdb.aurora.gpu')]""")
 if p.evaluate("document.documentElement.dataset.nkMotion==='full'&&!document.documentElement.hasAttribute('data-nk-economy')"):
    assert p.evaluate('''()=>preflight.length===1&&preflight[0][1].primeContext===true&&
      Object.keys(preflight[0][1]).length===1&&!document.querySelector('.nk-save-aurora')''')
    p.keyboard.press('Control+s')
    p.locator('canvas.nk-save-aurora').wait_for(state='attached')
    p.wait_for_function("!document.querySelector('.nk-save-aurora')")
    assert p.evaluate('''()=>preflight.length>=2&&preflight.every(([worker])=>worker===preflight[0][0])
      &&preflight[1][1].config.width>=innerWidth&&!window[Symbol.for('nkdb.aurora.script')]''')
 print('PASS automatic entry prepares programs only and reuses the worker on save',flush=True)
 p.close()

 # A cold project-list entrance can trigger the automatic pressure guard.
 # It must not disable the first classic save in a different, small scene.
 p=b.new_page(viewport=dict(width=1440,height=900),service_workers='block')
 p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
    localStorage.setItem('nkdb:workspace-tour:1','done')
    Object.defineProperty(navigator,'hardwareConcurrency',{value:8})
    Object.defineProperty(navigator,'deviceMemory',{value:8})
 """)
 p.goto(base+'#/tools/projects')
 p.locator('#sort').wait_for()
 p.wait_for_function('()=>!nkMotion.count()')
 assert p.evaluate("""()=>{nkMotion.slow();return document.documentElement.dataset.nkMotion==='balanced'}""")
 p.locator('.ws-shell aside a[href="#/tools/er"]').first.click()
 p.locator('#erCanvas').wait_for()
 p.wait_for_function('()=>!nkMotion.count()')
 assert p.evaluate("nkMotion.read().mode==='auto'&&nkMotion.enabled('decoration')")
 p.keyboard.press('Control+s')
 p.locator('canvas.nk-save-aurora').wait_for(state='attached')
 p.wait_for_function("!document.querySelector('.nk-save-aurora,.nk-wave-sample,.nk-wave-lens')")
 assert p.evaluate("""()=>{nkMotion.scene(2500);nkMotion.prepare('er')
   return !nkMotion.enabled('decoration')&&document.documentElement.dataset.nkMotion==='reduced'}""")
 print('PASS small editor restores classic save after project pressure, large scenes stay protected',flush=True)
 b.close()
