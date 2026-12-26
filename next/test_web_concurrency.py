"""Stale save, recycle, close and restore in a disposable two-tab workspace."""
from playwright.sync_api import sync_playwright
import os
base=os.getenv('TEST_URL','http://localhost:4174/')
with sync_playwright() as pw:
 for engine in os.getenv('NKDB_BROWSERS','chrome').split(','):
  b=pw.chromium.launch(channel='chrome') if engine=='chrome' else getattr(pw,engine).launch()
  c=b.new_context(service_workers='block',reduced_motion='reduce')
  c.add_init_script("localStorage.setItem('designerdb:v1:lang','en');localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
  def tab(pid=''):
   p=c.new_page()
   p.goto(base+('?project='+pid if pid else '')+'#/tools/projects')
   p.locator('#sort').wait_for()
   return p
  a=tab()
  pid=a.evaluate("async()=>{WS.registry.change('local',{auto:false});return WS.create('stress',{},false)}")
  old=tab(pid)
  live=tab(pid)
  assert old.evaluate("WS.id")==live.evaluate("WS.id")==pid
  assert old.evaluate("WS.save('notes',{text:'other window'})")
  assert live.evaluate("""async()=>{for(let n=0;n<40;n++){
   if(!WS.save('notes',{text:'saved '+n}))return false
   await Promise.all([WS.saveLocal(),WS.saveLocal()])
  }return true}""")
  guard="""async()=>{try{await WS.saveLocal();return false}catch(e){return e.message.startsWith('Changed in another window.')&&WS.hasUnsaved()}}"""
  assert old.evaluate(guard)
  assert old.evaluate("WS.get('notes').text")=='other window'
  live.evaluate("WS.save('notes',{text:'pending'})")
  a.evaluate("id=>WS.meta({deleted:true,deletedAt:Date.now()},id)",pid)
  assert live.evaluate(guard)
  assert old.evaluate(guard)
  old.close(run_before_unload=False)
  assert a.evaluate("id=>WS.list().some(p=>p.id===id&&p.deleted)",pid)
  live.close(run_before_unload=False)
  a.evaluate("id=>WS.meta({deleted:false,deletedAt:null},id)",pid)
  new=tab(pid)
  assert new.evaluate("WS.get('notes').text")=='saved 39'
  new.locator('[data-recover-drafts]').wait_for()
  print(engine,'PASS 40 paired saves, stale conflict, recycle, both exits, restore, pending drafts',flush=True)
  b.close()
