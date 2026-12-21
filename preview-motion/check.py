from playwright.sync_api import sync_playwright
import tempfile
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome')
 for w,h in [(1400,860),(390,844),(844,390),(320,568)]:
  p=b.new_page(viewport=dict(width=w,height=h),device_scale_factor=.4)
  p.set_default_timeout(3000)
  errors=[]
  p.on('pageerror',lambda e: errors.append(str(e)))
  p.goto('http://localhost:4188/')
  p.wait_for_timeout(450)
  print(w,p.title(),errors,flush=True)
  p.screenshot(path=tempfile.gettempdir()+'/nk'+str(w)+'.jpg')
  assert p.evaluate('shots.every(e=>e.naturalWidth>0)')
  if w<=760:p.click('#burger')
  p.click('nav a[href="#tools"]')
  p.wait_for_selector('#tools.active')
  p.wait_for_timeout(1550)
  assert p.locator('#tools.active').count()
  for i in [1,2,0]:
   p.select_option('select',index=i)
   for section in ['lib','tools','bridge','flow','edit','team','device','export']:
    p.evaluate("id=>go('#'+id,true)",section)
    p.wait_for_selector('#'+section+'.active')
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    if i:continue
    if section=='tools':
     p.locator('.tool').last.click()
     assert p.locator('#launch').inner_text().startswith('designQT')
    if section=='flow':
     p.locator('#steps button').nth(1).click()
     assert p.locator('#screen .on').get_attribute('alt')=='translatER'
    if section=='edit':
     el=p.locator('#diagram button').first
     x=el.bounding_box()['x']
     el.drag_to(p.locator('#diagram'),target_position=dict(x=45,y=80))
     assert el.bounding_box()['x']!=x
     p.click('#reset')
    if section=='team':p.click('#team button')
  assert not errors,errors
  p.close()
 p=b.new_page(viewport=dict(width=1280,height=960),device_scale_factor=.2)
 p.goto('http://localhost:4188/')
 for i,t in enumerate([0,5,6.6,9,12,15,17,19,21,23,25,27,30,36,39,41,44,49.8,51,54]):
  p.evaluate("t=>lenis.scrollTo(($('main').offsetHeight-H)*scrollAt(t)/lengthInCues,{immediate:true})",t)
  p.wait_for_timeout(240)
  p.screenshot(path=tempfile.gettempdir()+'/nkref/frame%02d.jpg'%i)
 p.close()
 b.close()
