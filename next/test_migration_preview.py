from playwright.sync_api import sync_playwright
from pathlib import Path
import threading,http.server,functools
class Handler(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
with http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(Path(__file__).resolve().parent/'dist'))) as server, sync_playwright() as pw:
 threading.Thread(target=server.serve_forever,daemon=True).start()
 browser=pw.chromium.launch(channel='chrome')
 page=browser.new_page(service_workers='block',reduced_motion='reduce')
 errors=[]
 page.on('pageerror',lambda e: errors.append(str(e)))
 page.set_default_timeout(7000)
 page.add_init_script("window.showSaveFilePicker=undefined")
 page.add_init_script("localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('nkdb:welcome:4','seen')")
 page.goto('http://127.0.0.1:%s/#/tools/projects'%server.server_port)
 item=page.locator('[data-do="migrationSql"]')
 item.wait_for(state='attached')
 print(page.evaluate("""async()=>{
 for(const unique of [false,true]){
 WS.save('translater',{dialect:'SQLite',tables:[{id:'a',name:'a',attrs:[{id:'x',name:'x',_type:'INT',_uniq:unique}]}]})
 await WS.saveLocal()
 }
 return (await WS.pack()).history.length
 }"""))
 try:
  for w in [390,1024,1440,1920]:
   page.set_viewport_size(dict(width=w,height=850))
   page.locator('.nk-export summary').click()
   item.click()
   pre=page.locator('dialog[open] pre')
   pre.wait_for()
   assert 'INSERT OR ROLLBACK' in pre.inner_text()
   assert pre.evaluate('p=>p.closest("dialog").scrollWidth<=p.closest("dialog").clientWidth+1')
   if w==1920:
    with page.expect_download() as dl:page.locator('dialog[open] button[value=export]').click()
    assert 'UNIQUE' in dl.value.path().read_text(encoding='utf-8')
   elif w==1440:
    page.evaluate("""()=>{window.showSaveFilePicker=async()=>{window.cancelled=true;throw new DOMException('Cancel','AbortError')}}""")
    page.locator('dialog[open] button[value=export]').click()
    page.wait_for_function('window.cancelled===true')
    page.evaluate("window.showSaveFilePicker=undefined")
    assert 'Migration SQL exported' not in page.locator('body').inner_text()
   else:page.keyboard.press('Escape')
   pre.wait_for(state='detached')
   print('PASS',w)
  page.evaluate("""async()=>{
    WS.save('translater',{dialect:'PostgreSQL',tables:[{id:'a',name:'a',attrs:[{id:'x',name:'x',_type:'INT',_generated:{expr:'1+1',stored:true}}]}]})
    await WS.saveLocal()
  }""")
  page.locator('.nk-export summary').click()
  item.click()
  assert 'MANUAL REVIEW' in pre.inner_text()
  with page.expect_download() as dl:page.locator('dialog[open] button[value=export]').click()
  assert dl.value.suggested_filename.endswith('-review.txt')
  print('PASS manual review')
  assert not errors,errors
 except:
  print(errors,page.locator('body').inner_text()[-240:])
  raise
 finally:
  browser.close()
  server.shutdown()
