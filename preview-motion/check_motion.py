from playwright.sync_api import sync_playwright
from pathlib import Path
import tempfile
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome')
 p=b.new_page(viewport=dict(width=1108,height=1277),device_scale_factor=.28)
 p.set_default_timeout(6000)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.goto('http://localhost:4188/')
 for i,t in enumerate([27,31,36,39.4,45,51]):
  p.evaluate("t=>lenis.scrollTo(($('main').offsetHeight-H)*scrollAt(t)/lengthInCues,{immediate:true})",t)
  p.wait_for_timeout(650)
  if i==3:
   p.wait_for_selector('#effects button')
   print('GPU',p.evaluate('!!lens'),'Worker',p.evaluate('!!lens.worker'))
   for option in [0,2,3,1]:
    p.locator('#effects button').nth(option).click()
    assert p.evaluate('effect')==option
   p.locator('#effects input').press('ArrowRight')
   assert p.locator('#effects output').inner_text()=='101%'
  if i==4:
   p.wait_for_timeout(4200)
   cursor=p.locator('aside i').first
   x=cursor.bounding_box()
   p.wait_for_timeout(400)
   assert cursor.bounding_box()!=x
  p.screenshot(path=str(Path(tempfile.gettempdir())/'nkref'/f'new{i}.jpg'))
 p.evaluate('lenis.scrollTo(dock,{immediate:true})')
 frame=p.frame_locator('#viewport iframe')
 frame.locator('.ws-shell').wait_for()
 p.evaluate("window.originalFrame=workspace.contentWindow")
 widths=[]
 for progress in [0,.25,.5,.75,1]:
  p.evaluate("f=>lenis.scrollTo(dock.offsetTop+f*(dock.offsetHeight-innerHeight),{immediate:true})",progress)
  p.wait_for_timeout(120)
  print(progress,p.evaluate('[workspace.getBoundingClientRect().width,inside]'))
  widths.append(p.evaluate('workspace.getBoundingClientRect().width'))
  assert p.evaluate('originalFrame===workspace.contentWindow')
 assert widths==sorted(widths) and abs(widths[-1]-1108)<1
 assert p.evaluate('inside && !workspace.inert')
 frame.locator('.ws-shell button:visible').first.click(trial=True)
 p.click('.return')
 p.wait_for_timeout(1800)
 assert not p.evaluate('inside')
 p.click('#portal')
 p.wait_for_timeout(2450)
 assert p.evaluate('inside')
 assert ':4188' in p.url
 assert not errors,errors
 b.close()
