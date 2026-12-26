"""Two staged writers, no Web Locks and a stale localStorage mirror."""
import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 for engine in ('chrome','firefox','webkit'):
  b=pw.chromium.launch(channel='chrome') if engine=='chrome' else getattr(pw,engine).launch()
  ctx=b.new_context(service_workers='block',reduced_motion='reduce')
  ctx.add_init_script("""Object.defineProperty(navigator,'locks',{value:undefined})
  localStorage.setItem('nkdb:welcome:4','seen')
  localStorage.setItem('nkdb:workspace-tour:1','done')""")
  pages=[ctx.new_page(),ctx.new_page()]
  for p in pages:
   p.set_default_timeout(12000)
   p.goto(os.environ['TEST_URL']+'#/tools/projects')
   p.wait_for_selector('#sort')
  for i,p in enumerate(pages):
   p.evaluate("""i=>{
    const slot=DDB.draft.key('er')
    const get=Storage.prototype.getItem,base=localStorage.getItem(slot)
    if(i)Storage.prototype.getItem=function(k){return k===slot?base:get.call(this,k)}
    window.failure=false
    addEventListener('nkdb:idb-write-failed',()=>window.failure=true,{once:true})
    const desc=Object.getOwnPropertyDescriptor(IDBTransaction.prototype,'oncomplete')
    Object.defineProperty(IDBTransaction.prototype,'oncomplete',{...desc,set(fn){
     if(this.db.name!=='nkdb-drafts-v1'||this.mode!=='readwrite')return desc.set.call(this,fn)
     desc.set.call(this,event=>window.finish=()=>fn.call(this,event))
     Object.defineProperty(IDBTransaction.prototype,'oncomplete',desc)
    }})
    WS.save('er',{model:{name:i?'late':'first',entities:[],relationships:[],isas:[],description:'z'.repeat(400000)}})
   }""",i)
   p.wait_for_function('!!window.finish')
  pages[0].evaluate('finish()')
  pages[0].wait_for_function("JSON.parse(localStorage.getItem(DDB.draft.key('er')))?.immutable")
  pages[1].evaluate('finish()')
  pages[1].wait_for_function('window.failure')
  pages[0].reload()
  pages[0].wait_for_selector('#sort')
  assert pages[0].evaluate("DDB.draft.load('er').model.name")=='first'
  print(engine,'PASS stale mirror without Web Locks')
  b.close()
