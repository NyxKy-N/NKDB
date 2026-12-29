"""Run only with two isolated loopback builds. This profile never signs in."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image,ImageChops
from io import BytesIO
import json,sys,os
out=Path(os.environ.get('NKDB_SCREEN_DIR','test-results/refactor5'))
out.mkdir(exist_ok=True,parents=True)
routes={'projects':'#sort','er':'#erCanvas','translater':'#trSrc','noer':'#noerCanvas','ra':'#raCanvas','report':'#cover'}
with sync_playwright() as pw:
 for edition,port in [('before',int(os.getenv('BASE_PORT','4517'))),('after',4518)]:
  if edition not in sys.argv:continue
  browser=pw.chromium.launch(channel='chrome')
  for width in [320,390,1024,1440,1920]:
   for route,selector in routes.items():
    page=browser.new_page(viewport={'width':width,'height':900},locale='en',color_scheme='dark',reduced_motion='reduce',service_workers='block')
    page.set_default_timeout(8500)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)[:160]))
    page.on('console',lambda msg:errors.append(msg.text[:160]) if msg.type=='error' else None)
    page.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('nkdb.motion.v1','{"mode":"off"}')
      localStorage.setItem('designerdb:v1:lang','en')""")
    name=f'{route}-{width}.png'
    try:
     page.goto(f'http://127.0.0.1:{port}/#/tools/'+route)
     page.locator(selector).first.wait_for(state='attached')
     page.evaluate('document.fonts.ready')
     page.evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))')
     b=page.screenshot(path=out/(edition+'-'+name))
     if edition=='after':
      diff=ImageChops.difference(Image.open(out/('before-'+name)).convert('RGB'),Image.open(BytesIO(b)).convert('RGB'))
      diff.save(out/('diff-'+name))
      print(name,'changed',sum(1 for x in (diff.get_flattened_data() if hasattr(diff,'get_flattened_data') else diff.getdata()) if x!=(0,0,0)),flush=True)
    except Exception as e:errors.append(str(e)[:140])
    print(edition,name,json.dumps(errors),flush=True)
    page.close()
  browser.close()
