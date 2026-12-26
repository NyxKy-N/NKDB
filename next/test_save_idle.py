"""One idle warmup after rapid typing. A route change or save cancels it."""
import os
from playwright.sync_api import sync_playwright
base=os.getenv('TEST_URL','http://localhost:4174/')
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome')
 for action in ['idle','navigate','save','off']:
  p=b.new_page(viewport=dict(width=1440,height=900),service_workers='block')
  p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')
    localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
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
 b.close()
