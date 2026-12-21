from playwright.sync_api import sync_playwright
from pathlib import Path
import os,json
base=os.environ.get('TEST_URL','http://localhost:4174/')
import tempfile
out=Path(os.environ.get("NKDB_EVIDENCE",tempfile.mkdtemp()))
with sync_playwright() as pw:
 for name in ['chrome','firefox','webkit']:
    b=pw.chromium.launch(channel='chrome') if name=='chrome' else getattr(pw,name).launch()
    result=[]
    p=b.new_page(service_workers='block',reduced_motion='reduce')
    p.set_default_timeout(7000)
    p.add_init_script("localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('nkdb:welcome:4','seen')")
    p.goto(base)
    f=p.frame_locator('#nk-landing')
    f.locator('#intro.active').wait_for()
    for w in [375,768,1024,1366,1440,1920,2560,3840]:
      p.set_viewport_size(dict(width=w,height=880))
      for lang in ['EN','IT','ZH']:
        f.locator('header select').select_option(index=['EN','ZH','IT'].index(lang))
        p.wait_for_timeout(85)
        dim=f.locator('header').evaluate("""h=>{const b=h.getBoundingClientRect()
          const boxes=Array.from(h.children,e=>e.getBoundingClientRect()).filter(r=>r.width>0)
          const right=Math.max(...boxes.map(r=>r.right))
          return [Math.round(b.width),Math.round(b.x),h.scrollWidth-h.clientWidth,Math.round(right-b.right)]}""")
        result.append((w,lang,dim))
        assert max(dim[2:])<=2 and abs(2*dim[1]+dim[0]-w)<=2,(name,w,lang,dim)
        if name=='chrome' and (w,lang) in [(375,'ZH'),(1440,'IT')]:p.screenshot(path=str(out/f'bar-{w}.png'),clip=dict(x=0,y=0,width=w,height=130))
    print(name,len(result),result[3],result[-1],flush=True)
    (out/f'header-{name}.json').write_text(json.dumps(result))
    p.goto(base+'#/tools/projects')
    p.wait_for_selector('#nk-save')
    for w in [375,768,1024,1366,1440,1920,2560,3840]:
      p.set_viewport_size(dict(width=w,height=900))
      p.wait_for_timeout(130)
      if name=='chrome' and w in [375,1366]:p.screenshot(path=str(out/f'projects-{w}.png'))
      assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),(name,w)
    b.close()