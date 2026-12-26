"""Localized narrow controls, actual hit targets and rotation."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
base=os.environ.get('TEST_URL','http://localhost:4174/')
out=Path(os.getenv('NKDB_EVIDENCE','test-results/web-review'))
out.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw:
 for engine in os.getenv('NKDB_BROWSERS','chrome').split(','):
  b=pw.chromium.launch(channel='chrome') if engine=='chrome' else getattr(pw,engine).launch()
  for lang in ['zh','it','en']:
   p=b.new_page(viewport=dict(width=390,height=844),has_touch=True,reduced_motion='reduce',service_workers='block')
   errors=[]
   p.on('pageerror',lambda e:errors.append(str(e)))
   p.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
   p.set_default_timeout(12000)
   p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','"+lang+"')")
   def settle():
    p.evaluate("""async()=>{await document.fonts.ready;for(let i=0;i<3;i++)await new Promise(requestAnimationFrame)
     await Promise.allSettled(document.getAnimations().filter(a=>a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished))}""")
   def size(w,h=640):
    p.set_viewport_size(dict(width=w,height=h))
    settle()
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'),(engine,lang,w)
   def shot(route):
    p.screenshot(path=str(out/f'{engine}-{lang}-{p.viewport_size["width"]}-{route}.png'))
   def hits(sel):
    result=p.locator(sel).evaluate_all("""els=>els.flatMap(e=>{
     let {left:x,top:y,width:w,height:h}=e.getBoundingClientRect()
     if(!w||!h||e.disabled||y+h/2>=innerHeight)return []
     const hit=document.elementFromPoint(x+w/2,y+h/2)
     return !e.contains(hit)||e.scrollWidth>e.clientWidth+2?[e.outerHTML.slice(0,100)]:[]
    })""")
    assert not result,(engine,lang,p.viewport_size,result)
   p.goto(base+'#/tools/projects')
   p.locator('.ws-cards article').first.wait_for()
   for w in [390,320,375,600,844,1024,1440,390]:
    size(w,844 if w<800 else 900)
    shot('projects')
    y=p.locator('.ws-cards article').first.bounding_box()['y']
    print(engine,lang,w,'card',y,flush=True)
    if lang=='zh' and w==390:assert y<540
    assert p.locator('.nk-export-options [data-do=import]').count()==int(w<=600)
    hits('.nk-project-actions>button,.nk-export>summary,#query,#sort,#card-view,[data-do=showtrash]')
   p.locator('.nk-export>summary').click()
   p.locator('.nk-export-options [data-do=import]').wait_for()
   settle()
   shot('files')
   hits('.nk-export-options button')
   p.keyboard.press('Escape')
   p.locator('.nk-export-options').wait_for(state='hidden')
   p.locator('[data-do=showtrash]').click()
   p.locator('dialog.nk-removal .btn--primary').click()
   p.locator('[data-back=true]').wait_for()
   p.locator('[data-back=true]').click()
   p.locator('.ws-cards article').first.wait_for()
   for route,selector in [('report','#cover'),('translater','#trSrc')]:
    p.goto(base+'#/tools/'+route)
    p.locator(selector).first.wait_for()
    for w in [320,340,360,375,390,412,844]:
     size(w)
     if w in [320,360,390]:shot(route)
     if route=='report':
      assert p.locator('.ws-shell>section>header h1').evaluate('e=>e.offsetHeight<1.6*parseFloat(getComputedStyle(e).fontSize)'),(lang,w)
      hits('.nk-header-right summary,#nk-save')
     else:
      delta=p.evaluate("""()=>document.querySelector('.tr-src h2').getBoundingClientRect().top-document.querySelector('[data-tr=done]').getBoundingClientRect().bottom""")
      assert delta>=0,(lang,w,delta)
      hits('[data-tr=done],.tool-bar summary,.tr-head-actions>button')
   assert not errors,errors
   p.context.close()
   print('PASS',engine,lang)
  b.close()
