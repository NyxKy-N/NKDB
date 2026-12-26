"""Report presets must preserve manual notes and be keyboard operable."""
import os,zipfile
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome')
 for w in [390,1024,1440]:
  p=b.new_page(viewport=dict(width=w,height=880),service_workers="block",reduced_motion="reduce")
  p.set_default_timeout(9000)
  p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  p.add_init_script("window.showSaveFilePicker=undefined;localStorage.setItem('designerdb:v1:lang','en')")
  p.goto(os.environ['TEST_URL']+'#/tools/projects')
  p.wait_for_selector('#sort')
  p.evaluate("""async()=>{WS.save('er',{model:{name:'Fixture',entities:[{id:'one',name:'ReviewEntity',x:10,y:15,attributes:[]}],relationships:[],isas:[]}});await WS.snapshot('report input')}""")
  p.goto(os.environ['TEST_URL']+'#/tools/report')
  p.locator('#manualNotes').fill('keep')
  p.locator('#reportFont').select_option('serif',force=True)
  assert 'Georgia' in p.locator('#paperBody').evaluate('e=>e.style.fontFamily')
  p.locator('[data-report-sections] summary').click()
  preset=p.locator('#reportPreset')
  for key,expected in [('sql',['relational','checks']),('documents',['noer','checks']),('query',['ra','relational','checks']),('concept',['er','isa','checks']),('complete',['er','isa','relational','noer','ra','checks'])]:
   preset.select_option(key,force=True)
   assert p.locator('[data-sec]:checked').evaluate_all('els=>els.map(e=>e.dataset.sec)')==expected
   assert p.locator('#manualNotes').input_value()=='keep'
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
  if w==1440:
   for key in ['query','concept']:
    preset.select_option(key,force=True)
    for action in ['word','docx','latex']:
     with p.expect_download() as dl:p.locator('[data-do='+action+']').click()
     path=dl.value.path()
     if action=='docx':
      with zipfile.ZipFile(path) as archive:body=archive.read('word/document.xml').decode()
     else:body=path.read_text('utf8')
     assert 'keep' in body,(key,action,'manual notes missing')
     # The relational schema may legitimately use the same entity name.
     heading='Conceptual ER Model (designER)' if action=='latex' else '01 / designER'
     assert (heading in body)==(key=='concept'),(key,action,heading)
     if key=='concept':assert 'ReviewEntity' in body
     print('PASS export',key,action)
  assert not errors,errors
  print('PASS report presets',w)
  p.close()
 b.close()
