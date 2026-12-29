"""Exercise the migrated handlers via real editor events and downloaded bytes."""
import json
import os
from edge_probe import observe_edges
import xml.etree.ElementTree as ET
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 1600, 'height': 960}, service_workers='block')
    page.set_default_timeout(10000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script('window.showSaveFilePicker=undefined')
    observe_edges(page)
    page.goto(os.environ['TEST_URL'] + '#/about')
    page.wait_for_selector('.release-page')
    page.evaluate("""()=>{
      const entities=[[300,60],[50,360],[560,360],[480,140]].map(([x,y],i)=>({
        id:'n'+i,name:'Test & '+i,x,y,attributes:[],fks:[]}))
      const isas=[{id:'i',parentId:'n0',childIds:['n1','n2','n3'],name:'ISA',totality:'t',exclusivity:'e'}]
      WS.save('er',{model:{name:'Check',entities,relationships:[],isas},view:{x:10,y:15,s:1}})
      location.hash='#/tools/er'
    }""")
    page.wait_for_selector('#erEdges[data-raster]', state='attached')
    page.wait_for_selector('#erNodes [data-raster]', state='attached')
    assert page.evaluate('edgeFrame.vectors.length') >= 5
    assert not page.locator('#erEdges [data-isa]').count()
    assert page.evaluate("""()=>{
      const canvas=document.querySelector('#erCanvas')
      const [x,y]=edgeFrame.position('triangle')
      const fire=(type,x,y)=>canvas.dispatchEvent(new PointerEvent(type,{bubbles:true,
        pointerId:41,clientX:x,clientY:y,button:0}))
      fire('click',x,y)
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
    # Export must not consume modified screen markup or measure live node boxes.
    page.evaluate("""()=>{
      const svg=document.querySelector('#erEdges')
      Object.defineProperty(svg,'innerHTML',{configurable:true,get(){throw Error('screen SVG read')}})
      for(const node of document.querySelectorAll('#erNodes [data-node]'))
        for(const key of ['offsetWidth','offsetHeight'])
          Object.defineProperty(node,key,{configurable:true,get(){throw Error('live node read')}})
    }""")
    svg = ET.fromstring(download('[data-act=export-svg]'))
    assert any(n.attrib.get('class') == 'e-isa-tri' for n in svg.iter())
    assert 'Test & 1' in ''.join(svg.itertext())
    assert download('[data-act=export-png]').startswith(bytes.fromhex('89504e470d0a1a0a'))
    # Export an independent fixture with an escaped role and a displaced child.
    page.evaluate("""()=>{
      const entities=[{id:'owner',name:'Company',x:10,y:15,attributes:[{id:'addr',name:'Address',
        composite:true,children:[{id:'city',name:'City & district',labelX:800,min:1,multi:true,nocard:false}]}]}]
      const relationships=[{id:'r',name:'Employs',x:450,y:140,participants:[
        {id:'p',entityId:'owner',min:1,max:'N',role:'A & B',bendX:1600,labelX:-1600}],attributes:[]}]
      WS.save('er',{model:{name:'Check',entities,relationships,isas:[]},view:{x:0,y:0,s:1}})
    }""")
    page.reload()
    page.wait_for_selector('#erNodes [data-node=owner]')
    vector = ET.fromstring(download('[data-act=export-svg]'))
    text = ''.join(vector.itertext())
    assert all(value in text for value in ('A & B','City & district','(1,N)','Employs'))
    x, y, w, h = map(float,vector.attrib['viewBox'].split())
    import re
    curves=[n.attrib['d'] for n in vector.iter() if n.tag.endswith('path') and ' L' in n.attrib.get('d','')]
    assert len(curves)>=2 and x+w>1600
    for curve in curves:
        coords=list(map(float,re.findall(r'-?[0-9]+(?:[.][0-9]+)?',curve)))
        assert all(x<=cx<=x+w for cx in coords[::2])
        assert all(y<=cy<=y+h for cy in coords[1::2])
    label=next(n for n in vector.iter() if (n.text or '').startswith('City & district'))
    assert x < float(label.attrib['x']) < x+w
    for tool,act,key in [('noer','add-col','collections'),('ra','add-op','root')]:
        page.goto(os.environ['TEST_URL']+'#/tools/'+tool)
        page.wait_for_selector('body[data-route='+tool+'] .view-tool')
        page.locator('[data-act='+act+']' if tool=='noer' else '[data-kind=relation]').first.click()
        assert json.loads(download('[data-act=export-json]'))[key]
    assert not errors, errors
    print('PASS Canvas-only pointer targets, ISA menu, edited names and five exports')
    browser.close()
