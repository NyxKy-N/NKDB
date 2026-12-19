"""Exercise the migrated handlers via real editor events and downloaded bytes."""
import json
import os
import xml.etree.ElementTree as ET
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 1600, 'height': 960}, service_workers='block')
    page.set_default_timeout(10000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script('window.showSaveFilePicker=undefined')
    page.goto(os.environ['TEST_URL'] + '#/about')
    page.wait_for_selector('.info-page')
    page.evaluate("""()=>{
      const entities=[[300,60],[50,360],[560,360],[480,140]].map(([x,y],i)=>({
        id:'n'+i,name:'Test & '+i,x,y,attributes:[],fks:[]}))
      const isas=[{id:'i',parentId:'n0',childIds:['n1','n2','n3'],name:'ISA',totality:'t',exclusivity:'e'}]
      WS.save('er',{model:{name:'Check',entities,relationships:[],isas},view:{x:10,y:15,s:1}})
      location.hash='#/tools/er'
    }""")
    page.wait_for_selector('#erEdges[data-raster]', state='attached')
    page.wait_for_selector('#erNodes [data-raster]', state='attached')
    assert page.locator('#erEdges [data-isa]').count() >= 5
    assert page.evaluate("""()=>{
      const canvas=document.querySelector('#erCanvas')
      const tri=document.querySelector('polygon.e-isa-tri').getBoundingClientRect()
      const fire=(type,x,y)=>canvas.dispatchEvent(new PointerEvent(type,{bubbles:true,
        pointerId:41,clientX:x,clientY:y,button:0}))
      fire('click',tri.x+tri.width/2,tri.y+tri.height/2)
      return !!document.querySelector('#erEdgeMenu:not([hidden]) [data-act=set-isa]')
    }""")
    page.locator('#erEdgeMenu [data-v="p,o"]').click()
    page.wait_for_function("document.querySelector('.isa-label').textContent==='(p,o)'")
    page.wait_for_selector('#erNodes [data-node=n0][data-raster]',state='attached')
    page.evaluate("""()=>{
      const canvas=document.querySelector('#erCanvas')
      const r=document.querySelector('#erNodes [data-node=n0]').getBoundingClientRect()
      for(const type of ['pointerdown','pointerup'])canvas.dispatchEvent(new PointerEvent(type,
        {bubbles:true,pointerId:22,clientX:r.x+r.width/2,clientY:r.y+r.height/2,button:0}))
    }""")
    page.wait_for_selector('#erMenu [data-act=menu-rename]')
    page.locator('#erMenu [data-act=menu-rename]').click()
    page.wait_for_selector('#erNodes [contenteditable=true]')
    page.keyboard.insert_text('Child')
    page.keyboard.press('Enter')

    def download(selector):
        with page.expect_download() as waiting:
            page.locator(selector).first.evaluate('b=>b.click()')
        return waiting.value.path().read_bytes()

    model = json.loads(download('[data-act=export-json]'))
    assert model['entities'][0]['name'] == 'Child'
    assert model['isas'][0]['totality'] == 'p'
    svg = ET.fromstring(download('[data-act=export-svg]'))
    assert any(n.attrib.get('class') == 'e-isa-tri' for n in svg.iter())
    assert 'Test & 1' in ''.join(svg.itertext())
    assert download('[data-act=export-png]').startswith(bytes.fromhex('89504e470d0a1a0a'))
    for tool,act,key in [('noer','add-col','collections'),('ra','add-op','root')]:
        page.goto(os.environ['TEST_URL']+'#/tools/'+tool)
        page.wait_for_selector('body[data-route='+tool+'] .view-tool')
        page.locator('[data-act='+act+']' if tool=='noer' else '[data-kind=relation]').first.click()
        assert json.loads(download('[data-act=export-json]'))[key]
    assert not errors, errors
    print('PASS Canvas-only pointer targets, ISA menu, edited names and five exports')
    browser.close()
