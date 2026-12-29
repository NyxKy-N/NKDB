"""Verify ER report semantics with and without a live editor snapshot."""
import os
import urllib.parse
import xml.etree.ElementTree as ET
import zipfile

from playwright.sync_api import sync_playwright


def check_figure(page, route):
    stage = page.locator('#paperBody')
    image = stage.locator('img[alt=designER]')
    image.wait_for()
    image.evaluate('img=>img.decode()')
    svg = ET.fromstring(urllib.parse.unquote(image.get_attribute('src').split(',', 1)[1]))
    labels = [node.text for node in svg.findall('.//{*}text')]
    for label in ('NodeCode0', 'MembershipDate', 'LeafCode', '(2,5)', '(t,e)'):
        assert label in labels, (route, label, labels)
    assert stage.locator('tr').filter(has_text='MembershipDate').evaluate(
        'tr=>Array.from(tr.cells,c=>c.textContent)') == ['MembershipDate', 'DATE', 'PK', '(1,1)']
    assert stage.locator('tr').filter(has_text='LeafCode').count() == 1
    print('PASS', route)


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    p = browser.new_page(service_workers='block', viewport={'width': 1440, 'height': 900})
    p.set_default_timeout(12000)
    p.add_init_script("""window.showSaveFilePicker=undefined;
      localStorage.setItem('nkdb:welcome:4','seen');
      localStorage.setItem('nkdb:workspace-tour:1','done');
      localStorage.setItem('designerdb:v1:lang','en')""")
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    base = os.environ['TEST_URL'] + '#/tools/'
    p.goto(base + 'projects')
    p.locator('#sort').wait_for()
    p.evaluate("""async()=>{
      const entities=[[300,60],[50,360],[560,360]].map(([x,y],i)=>({
        id:'n'+i,name:'Node '+i,x,y,fks:[],attributes:[
          {id:'a'+i,name:'NodeCode'+i,key:true,type:'INT',nocard:true}]}))
      const rel={id:'r',name:'Link',x:300,y:525,attributes:[
        {id:'r1',name:'MembershipDate',type:'DATE',key:true,nocard:true,min:1},
        {id:'r2',name:'Meta',composite:true,children:[
          {id:'r3',name:'Branch',composite:true,children:[
            {id:'r4',name:'LeafCode',type:'INT',nocard:false,min:0,max:'5',multi:true}]}]}],
        participants:[1,2].map(i=>({id:'p'+i,entityId:'n'+i,role:'',
          min:i===1?2:0,max:i===1?'5':'N'}))}
      const isas=[{id:'i',parentId:'n0',childIds:['n1','n2'],totality:'t',exclusivity:'e'}]
      WS.save('er',{model:{name:'Check',entities,relationships:[rel],isas},view:{x:50,y:45,s:.78}})
      await WS.saveLocal()
    }""")
    p.goto(base + 'er')
    p.locator('.isa-label').first.wait_for()
    p.goto(base + 'report')
    check_figure(p, 'editor')
    p.reload()
    check_figure(p, 'reload')
    assert not p.evaluate('!!WS.reportSvg')
    p.goto(base + 'projects')
    p.locator('#sort').wait_for()
    p.goto(base + 'report')
    check_figure(p, 'project center')
    for action in ('word', 'docx', 'latex'):
        with p.expect_download() as download:
            p.locator('[data-do='+action+']').click()
        path = download.value.path()
        if action == 'docx':
            with zipfile.ZipFile(path) as archive:
                body = ''.join(ET.fromstring(archive.read('word/document.xml')).itertext())
                assert any(name.startswith('word/media/') and name.endswith('.png') for name in archive.namelist())
        else:
            body = path.read_text('utf8')
            if action == 'word':
                assert 'data:image/svg+xml' in body
                body = body.split('</style>', 1)[-1]
                body = p.evaluate("s=>new DOMParser().parseFromString(s,'text/html').body.textContent", body)
        assert all(text in body for text in ['MembershipDate', 'LeafCode', 'DATE', '(0,5)']), action
        print('PASS', action)
    assert not errors, errors
    browser.close()
