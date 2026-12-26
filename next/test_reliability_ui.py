"""Isolated browser regression for durable revision identity, filters and worker cancellation."""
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
   const data={er:{model:{entities:[{id:'a',name:'Source',attributes:[]}],relationships:[],isas:[]}},
     translater:{tables:[{id:'t',name:'Target',attrs:[],sources:[{tool:'er',id:'a',name:'Source'}]}]}}
   for(const [k,v] of Object.entries(data))WS.save(k,v)
   await WS.snapshot('initial')
   const key=WS.id+'/history'
   const rows=['a','b','c'].map((revisionId,i)=>({at:123456789,revisionId,manual:false,label:'Auto',author:'Owner '+i,pinned:i===0,obj:{format:'deepDB/2',name:'Sample',data}}))
   await WS.file(key,rows)
   await WS.pinHistory(WS.id,[{...rows[1],pinned:true}])
   const pinned=await WS.file(key)
   if(pinned.map(x=>!!x.pinned).join()!=='true,true,false')throw Error('wrong pin')
   if(await WS.cleanLocal(WS.id,[rows[1]])!==0)throw Error('stale cleanup')
 }""")
 box=p.locator('.ws-active details.ws-versions').first
 box.locator('summary').first.click()
 box.locator('[data-history-kind]').select_option('pin')
 box.locator('[data-history-search]').fill('Owner 1')
 assert box.locator('[data-history-row]:visible').count()==1
 box.locator('[data-history-search]').fill('')
 assert box.locator('[data-history-row]:visible').count()==2
 p.screenshot(path=out/'pins.png')
 box.locator('[data-do^="trimVersions:"]').first.click()
 dlg=p.locator('dialog[open]').last
 dlg.wait_for()
 assert 'Protected 2' in dlg.inner_text(),dlg.inner_text()
 dlg.locator('button').last.click()
 p.wait_for_function("async()=> (await WS.file(WS.id+'/history')).length===2")
 assert p.evaluate("async()=> (await WS.file(WS.id+'/history')).every(v=>v.pinned)")
 print('PASS identical titles/timestamps, revision-specific pin, stale deletion, protected trim, search')
 p.locator('.ws-cards .ws-fold summary').first.click()
 p.locator('[data-do^="diagnose:"]').first.click()
 diag=p.locator('.nk-compatibility')
 diag.locator('details summary').click()
 deps=diag.locator('.nk-dependency-list')
 deps.get_by_text('designER · Source',exact=True).click()
 assert 'translatER · Target' in deps.inner_text()
 deps.get_by_text('translatER · Target',exact=True).click()
 assert 'designER · Source' in deps.inner_text()
 for width in [1440,390]:
  p.set_viewport_size(dict(width=width,height=900))
  assert p.evaluate('document.documentElement.scrollWidth===innerWidth')
  p.screenshot(path=out/f'diagnostics-{width}.png')
 p.keyboard.press('Escape')
 print('PASS bidirectional dependency navigation by ID')
 p.set_viewport_size(dict(width=1440,height=900))
 p.evaluate("""async()=>{
   const model={entities:Array.from({length:750},(_,i)=>({id:'i'+i,name:'Node'+i,attributes:[]})),relationships:[],isas:[]}
   WS.save('er',{model});await WS.snapshot('large')
   model.entities[0].name='Changed'
   WS.save('er',{model});await WS.snapshot('change')
 }""")
 p.reload()
 box.locator('summary').first.click()
 pair=box.locator('[data-version-pair]')
 pair.locator('summary').click()
 pair.locator('button').first.click()
 pair.locator('[data-change]').first.wait_for()
 assert 'compute-worker.js' in workers,workers
 print('PASS large history comparison in worker')
 p.goto(base+'#/tools/translater')
 p.wait_for_selector('#trSrc')
 p.evaluate('DDB.setSqlUnlocked(true)')
 p.locator('.dd-file-sum').first.click()
 p.get_by_text('Import DDL',exact=True).first.click()
 area=p.locator('dialog textarea')
 area.fill('/*'+'x'*70000+'*/ CREATE TABLE samples(id INT PRIMARY KEY);')
 p.get_by_text('Preview',exact=True).first.click()
 p.get_by_text('Add tables',exact=True).first.wait_for()
 assert workers.count('compute-worker.js')>=2,workers
 assert not errors,errors
 print('PASS static DDL preview in worker')
 b.close()
