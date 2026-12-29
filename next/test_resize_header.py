"""Chrome regressions for continuous ER panel resizing and the landing navigation."""
from playwright.sync_api import sync_playwright
import os
base=os.environ.get('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome')
 p=b.new_page(viewport=dict(width=1500,height=930),service_workers="block")
 p.set_default_timeout(15000)
 p.add_init_script("localStorage.setItem('designerdb:v1:lang','zh')")
 p.goto(base+'#/about')
 p.wait_for_selector('.release-page')
 p.evaluate("""()=>{const entities=[0,1].map(i=>({id:'e'+i,name:'Node'+i,x:500*i,y:50,attributes:[{id:'a'+i,name:'field'}],fks:[]}))
 const relationships=[{id:'r',name:'Link',x:230,y:200,attributes:[],participants:entities.map((e,i)=>({entityId:e.id,id:'p'+i,role:'role',min:0,max:'N'}))}]
 WS.save('er',{model:{name:'Link',entities,relationships,isas:[]},view:{x:120,y:100,s:.75}})
 location.hash='#/tools/er'}""")
 p.wait_for_selector('#erEdges[data-raster]',state='attached')
 p.wait_for_timeout(450)
 p.evaluate("""()=>{
 let counts=window.sample={frames:0,blank:0,sizes:new Set(),hides:0}
 const layer=document.querySelector('#erCanvas canvas[data-edge-renderer]')
 new MutationObserver(list=>counts.hides+=list.filter(r=>r.attributeName=='hidden'&&r.oldValue==null).length).observe(layer,{attributes:true,attributeOldValue:true})
 function step(){
 if(document.querySelector('.lb-resizing')){
 counts.frames++;counts.sizes.add(layer.parentNode.clientWidth)
 if(layer.hidden||!document.querySelector('#erEdges[data-raster]'))counts.blank++
 }
 requestAnimationFrame(step)
 }
 step()
 }""")
 for side,direction in [('left',1),('right',-1)]:
  g=p.locator('.divider-'+side).first.bounding_box()
  x,y=g['x']+g['width']/2,g['y']+100
  p.mouse.move(x,y);p.mouse.down()
  for a in [100,-45,10]:p.mouse.move(x+a*direction,y,steps=15)
  p.mouse.up()
 p.wait_for_timeout(300)
 stats=p.evaluate("()=>({...sample,sizes:sample.sizes.size})")
 assert stats['sizes']>10 and stats['blank']==stats['hides']==0,stats
 print('ER resize',stats)
 for side in ('left','right'):
  button=p.locator('.st-'+side).first
  for expanded in ('false','true'):
   button.click()
   p.wait_for_timeout(480)
   assert button.get_attribute('aria-expanded')==expanded
   assert p.locator('#erEdges[data-raster]').count()
 assert p.evaluate("sample.hides")==0
 p.goto(base)
 p.locator('#nk-welcome footer button:last-child').click()
 f=p.locator('#nk-landing').element_handle().content_frame()
 nav=f.locator('header').first
 f.wait_for_selector('#intro.active')
 f.evaluate("""() => {
   addEventListener('scroll',()=>window.lastScroll=performance.now())
   window.seek=t=>lenis.scrollTo((trackHeight-H)*scrollAt(t)/lengthInCues,{immediate:true})
   seek(3.9)
 }""")
 p.wait_for_timeout(400)
 assert not f.locator('header.hide').count()
 f.evaluate('seek(5.3)')
 f.wait_for_selector('header.hide',state='attached')
 p.wait_for_timeout(500)
 assert nav.bounding_box()['y']+nav.bounding_box()['height']<0
 f.evaluate('seek(5.15)')
 f.wait_for_function("!document.querySelector('header.hide')",timeout=600)
 f.evaluate('seek(6.1)')
 f.wait_for_selector('header.hide',state='attached')
 p.wait_for_timeout(500)
 f.evaluate('seek(6.6)')
 f.wait_for_function("!document.querySelector('header.hide')")
 delay=f.evaluate('performance.now()-window.lastScroll')
 assert 1450<=delay<=1900,delay
 print('Header returned after',round(delay),'ms')
 menu=f.locator('header select')
 for w,lang in [(1440,0),(768,2),(390,1),(320,2)]:
  p.set_viewport_size(dict(width=w,height=810))
  menu.select_option(index=lang)
  p.wait_for_timeout(250)
  assert nav.evaluate('e=>e.scrollWidth<=e.clientWidth+1'),w
  assert p.evaluate("DDB_I18N.lang")==['en','zh','it'][lang]
 b.close()
