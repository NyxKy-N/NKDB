"""Settings must keep its contour when expanding from a menu and reversing."""
from playwright.sync_api import sync_playwright
import os
url=os.getenv('TEST_URL','http://localhost:4174/')
with sync_playwright() as pw:
 for name in ['chrome','firefox','webkit']:
  b=pw.chromium.launch(channel=name) if name=='chrome' else getattr(pw,name).launch()
  for w,h in [(1440,900),(390,844)]:
   p=b.new_page(viewport=dict(width=w,height=h),has_touch=w<500,service_workers='block')
   p.set_default_timeout(10000)
   errors=[]
   p.on('pageerror',lambda e:errors.append(str(e)))
   p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')
    localStorage.setItem('nkdb.motion.v1','{"mode":"full","speed":0.5}')
    const animate=Element.prototype.animate
    window.samples=[]
    Element.prototype.animate=function(frames,options){
     const a=animate.call(this,frames,options)
     if(this.matches('.modal')&&frames[0].clipPath){
       samples.push({clips:frames.filter(f=>f.clipPath).map(f=>f.clipPath),radius:getComputedStyle(this).borderTopLeftRadius})
       if(samples.length%2===1){a.pause();a.currentTime=options.duration*.31;window.opening=a}
     }
     return a
    }""")
   p.goto(url+'#/tools/projects')
   menu=p.locator('.nk-project-menu summary')
   for i in range(2):
    menu.click()
    p.locator('[data-project-settings]').click()
    p.locator('.workspace-prefs').wait_for()
    p.wait_for_function('n=>samples.length===n',arg=2*i+1)
    p.evaluate("""async settle=>{
      await new Promise(requestAnimationFrame)
      if(settle){opening.finish();await opening.finished}
      await new Promise(requestAnimationFrame)
    }""",bool(i))
    p.keyboard.press('Escape')
    p.locator('.workspace-prefs').wait_for(state='detached')
    p.wait_for_function('n=>samples.length===n',arg=2*i+2)
    assert menu.evaluate('el=>el===document.activeElement'),(name,w,'focus')
   data=p.evaluate('samples')
   for row in data:
    assert row['radius']=='36px',row
    masks=row['clips']
    assert len(masks)==2 and len(set(v.split(' round ')[-1] for v in masks))==1,row
   assert not errors,errors
   print('PASS',name,w,data[0],flush=True)
   p.close()
  b.close()
