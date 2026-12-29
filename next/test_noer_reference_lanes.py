"""Verify actual labels for reciprocal and delimiter-bearing collection IDs."""
import os
from playwright.sync_api import expect, sync_playwright

base = os.getenv('TEST_URL', 'http://localhost:4174/')
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    p = browser.new_page(service_workers='block', reduced_motion='reduce', viewport={'width': 1440, 'height': 900})
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('designerdb:v1:lang','en')""")
    p.goto(base+'#/tools/er')
    p.wait_for_selector('#erCanvas')
    p.evaluate("""()=>{
        const row=(id,x,y,ref,name)=>({
          id,name:'Collection_'+name,x,y,
          fields:[{id:'id_'+name,name:'id',type:'string',required:true,key:true,unique:true},
            {id:'ref_'+name,name,type:ref?'ref':'string',ref}]
        })
        DDB.draft.save('noer',{model:{name:'Lanes',collections:[
            row('a',0,0,'b|c','forward'),row('b|c',520,0,'a','reverse'),
            row('a|b',0,260,'c','single'),row('c',520,260,null,'plain')
        ]},view:{x:50,y:50,s:1}})
    }""")
    p.goto(base+'#/tools/noer')
    labels = p.locator('#noerOverlay .er-edge-label')
    for width in (1440, 1024):
        p.set_viewport_size(dict(width=width, height=900))
        expect(labels).to_have_count(3)
        positions = labels.evaluate_all("""els=>Object.fromEntries(
          els.map(el=>[el.textContent,parseFloat(el.style.top)]))""")
        assert abs(positions['forward'] - positions['reverse']) == 26, positions
        assert positions['single'] == (positions['forward'] + positions['reverse']) / 2 + 260, positions
        print(width, positions)
    assert not errors, errors
    print('PASS noER reciprocal, single and delimiter-bearing reference lanes')
    browser.close()
