"""Isolated browser regression for branch and migration review."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
base=os.environ['TEST_URL']
out=Path(os.environ.get("QUALITY","test-results/reliability"))
out.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome')
 p=b.new_page(viewport=dict(width=1440,height=900),service_workers="block",reduced_motion="reduce")
 p.set_default_timeout(10000)
 errors=[]
 workers=[]
 p.on('pageerror',lambda e: errors.append(str(e)))
 p.on('worker',lambda w:workers.append(w.url.split('/')[-1]))
 p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','en')")
 p.goto(base+'#/tools/projects')
 p.wait_for_selector('#sort')
 p.evaluate("""async()=>{
   for (const unique of [false,true]){
    WS.save('notes',{text:unique?'parent':'base'})
    WS.save('translater',{dialect:'SQLite',tables:[{id:'a',name:'a',attrs:[{id:'x',name:'x',_type:'INT',_uniq:unique}]}]})
    await WS.snapshot(unique?'v2':'v1')
    if(!unique){
     const rows=await WS.file(WS.id+'/history')
     delete rows[0].revisionId
     await WS.file(WS.id+'/history',rows)
    }
   }
 }""")
 box=p.locator('.ws-active details.ws-versions').first
 box.locator('summary').first.click()
 box.locator('[data-version-pair] summary').click()
 box.locator('[data-version-pair] button').last.click()
 assert 'INSERT OR ROLLBACK' in p.locator('dialog[open] pre').inner_text()
 p.keyboard.press('Escape')
 p.locator('dialog[open]').wait_for(state='detached')
 def name(s):
  p.locator('dialog[open] input').first.fill(s)
  p.keyboard.press('Enter')
 box.locator('[data-do^="branchFrom:"]').last.click()
 name('child')
 p.wait_for_function('WS.list().some(p=>p.branch)')
 p.evaluate("""async()=>{
   const child=WS.list().find(p=>p.branch)
   const row=(await WS.file(WS.id+'/history')).find(r=>r.pinned)
   for(const action of [()=>WS.cleanLocal(WS.id,[row]),()=>WS.pinHistory(WS.id,[{...row,pinned:false}])]){
    let blocked=false
    try{await action()}catch(e){blocked=true}
    if(!blocked)throw Error('base lost')
   }
   const key=Object.keys(localStorage).find(k=>k.endsWith(':'+child.id)&&JSON.parse(localStorage[k])?.kind==='notes')
   if(!key)throw Error('missing notes')
   const tableKey=Object.keys(localStorage).find(k=>k.endsWith(':'+child.id)&&JSON.parse(localStorage[k])?.kind==='translater')
   const record=JSON.parse(localStorage[tableKey])
   record.data.tables[0].attrs=[]
   localStorage[tableKey]=JSON.stringify(record)
   localStorage[key]=JSON.stringify({kind:'notes',data:{text:'branch'},savedAt:Date.now()})
 }""")
 p.reload()
 for confirm in [False,True]:
  btn=p.locator('[data-do^="branchMerge:"]').first
  btn.locator('xpath=ancestor::details[1]/summary').click()
  btn.click()
  dialog=p.locator('dialog.nk-branch-review[open]')
  dialog.wait_for()
  apply=dialog.locator('button[value=merge]')
  assert apply.is_disabled()
  assert dialog.locator('select').count()==2
  for choice in dialog.locator('select').all():
   choice.select_option('right',force=True)
  dialog.screenshot(path=out/'branch.png')
  if not confirm:
   p.keyboard.press('Escape')
   dialog.wait_for(state='detached')
   assert p.evaluate('WS.list().length')==2
   p.reload()
  else:
   apply.click()
   name('merged')
 p.wait_for_function('WS.list().length===3')
 assert p.evaluate("""async()=>Promise.all([WS.id,...['child','merged'].map(n=>WS.list().find(p=>p.name===n).id)].map(async id=>(await WS.readProject(id,false)).data.notes.text))""")==['parent','branch','branch']
 assert p.evaluate("""async()=>(await WS.readProject(WS.list().find(p=>p.name==='merged').id,false)).data.translater.tables[0].attrs""")==[]
 assert not errors,errors
 print('migration, branch protection, cancel, merge into copy passed')
 b.close()
