"""Language handoff in the hosted homepage and the real project menu."""
from playwright.sync_api import sync_playwright
import os
url=os.environ.get('TEST_URL','http://localhost:4174/')
with sync_playwright() as pw:
 for kind in ['chromium','webkit','firefox']:
  b=getattr(pw,kind).launch(**({'channel':'chrome'} if kind=='chromium' else {}))
  p=b.new_page(viewport=dict(width=1440,height=900),service_workers='block')
  p.set_default_timeout(7000)
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','en');localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
    const native=Element.prototype.animate
    window.moves=[]
    Element.prototype.animate=function(k,o){if(o?.id?.startsWith('nk-locale'))moves.push(o.id);return native.call(this,k,o)}
  """)
  p.goto(url+'#/tools/projects')
  p.locator('.nk-project-menu summary').click()
  p.locator('.nk-project-langs [lang=zh]').click()
  settled="!document.getAnimations().some(a=>a.id.startsWith('nk-locale'))"
  p.wait_for_function("document.documentElement.lang==='zh-CN' && "+settled)
  print(kind,'projects',p.evaluate('[...new Set(moves)]'),errors,flush=True)
  assert p.evaluate("moves.includes('nk-locale-out')&&moves.includes('nk-locale-in')&&moves.includes('nk-locale-box')")
  p.evaluate("""()=>{for(const lang of ['it','zh','en'])document.querySelector('.nk-project-langs [lang='+lang+']').click()}""")
  p.wait_for_function("document.documentElement.lang==='en' && "+settled)
  p.locator('#query').fill('zz-filter')
  p.emulate_media(reduced_motion='reduce')
  p.evaluate("moves.length=0;document.querySelector('.nk-project-langs [lang=it]').click()")
  assert p.evaluate("!moves.length&&document.documentElement.lang==='it'")
  assert p.locator('#query').input_value()=='zz-filter'
  p.emulate_media(reduced_motion='no-preference')
  p.goto(url)
  f=p.frame_locator('#nk-landing')
  f.locator('#intro.active').wait_for()
  sel=f.locator('select.nk-language')
  sel.evaluate("s=>{s.selectedIndex=1;s.dispatchEvent(new Event('change',{bubbles:true}))}")
  frame=p.locator('#nk-landing').element_handle().content_frame()
  frame.wait_for_function("document.documentElement.lang==='zh' && "+settled)
  print(kind,'home',frame.evaluate('[...new Set(moves)]'),errors,flush=True)
  assert frame.evaluate("moves.includes('nk-locale-out')&&moves.includes('nk-locale-in')")
  assert not errors,errors
  b.close()
