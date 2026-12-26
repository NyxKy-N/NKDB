"""Snap projections, cancel, sibling distribution and transactional layout preview."""
import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    b=pw.chromium.launch(channel="chrome")
    p=b.new_page(service_workers='block',viewport={"width":1500,"height":920})
    p.set_default_timeout(10000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','en')")
    p.goto(os.environ['TEST_URL']+'#/tools/projects')
    p.wait_for_selector('#sort')
    p.evaluate("""()=>{
      const entities=[0,1,2].map(i=>({id:'e'+i,name:'E'+i,x:300*i,y:100*i,attributes:[],fks:[]}))
      entities[0].attributes=[{id:'a',name:'address',children:[
        {id:'street',name:'street',min:0},{id:'town',name:'town'},{id:'zip',name:'postal'}]},
        {id:'fixed',name:'keep',x:180,y:170,ox:78,oy:24}]
      WS.save('er',{model:{name:'Example',entities,relationships:[],isas:[],locked:[{id:'e2'}]},view:{x:120,y:140,s:1}})
      location.hash='#/tools/er'
    }""")
    p.wait_for_selector('#erEdges[data-raster]',state='attached')
    p.locator('#erZoom select').select_option('100')
    # Pointerdown interrupts the camera. The pixel-exact drag assertions need 1:1 scale.
    p.wait_for_function("new DOMMatrixReadOnly(getComputedStyle(document.querySelector('#erWorld')).transform).a === 1")
    p.evaluate("""()=>{
      const el=document.querySelector('#erNodes [data-node=e0]')
      const fire=(type,dx,dy,ctrlKey=false)=>el.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:77,button:0,clientX:dx+100,clientY:dy+110,ctrlKey}))
      fire('pointerdown',0,0)
      fire('pointermove',63,96)
      if(new DOMMatrixReadOnly(el.style.transform).f!==100||!document.querySelector('[data-snap-guide]'))throw Error('guide')
      fire('pointermove',63,96,true)
      if(new DOMMatrixReadOnly(el.style.transform).f!==96)throw Error('bypass')
      fire('pointercancel',63,96)
      if(new DOMMatrixReadOnly(el.style.transform).f!==0||document.querySelector('[data-snap-guide]'))throw Error('cancel')
    }""")
    p.locator('#erAttrNodes [data-attr-id=street]').first.evaluate("""el=>{
      const r=el.getBoundingClientRect()
      for(const type of ['pointerdown','pointerup'])el.dispatchEvent(new PointerEvent(type,{pointerId:56,bubbles:true,clientX:r.x+r.width/2,clientY:r.y+r.height/2,button:0}))
    }""")
    p.locator('#erAttrNodes [data-attr-id=street].selected').wait_for()
    p.locator('[data-board=tools]').click()
    p.locator('.ct-tabs button',has_text='Layout').click()
    p.locator('[data-snap]').select_option('10')
    p.get_by_role('button',name='Row',exact=True).click()
    def model():
        return p.evaluate("()=>{dispatchEvent(new Event('nkdb:flush'));return WS.get('er').model}")
    old=model()
    fields=old['entities'][0]['attributes']
    children=fields[0]['children']
    assert len({c['y'] for c in children})==1 and len({c['x'] for c in children})==3,fields
    assert fields[1]['x']==180 and fields[0]['x'] is None,fields
    layout=p.locator('[data-act=layout]').first
    dialog=p.locator('.nk-layout-preview')
    layout.click()
    dialog.get_by_role('button',name='Cancel').click()
    assert model()==old
    layout.click()
    dialog.locator('select').select_option('vertical')
    dialog.get_by_role('button',name='Apply').click()
    updated=model()
    assert updated['entities'][1]['x']==0 and updated['entities'][2]==old['entities'][2],updated
    assert updated['entities'][0]['attributes']==fields
    p.locator('[data-act=undo]').first.click()
    assert model()==old
    assert not errors,errors
    print('PASS smart guides, bypass, sibling spacing, preview, locks and undo')
    b.close()
