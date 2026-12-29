"""Both ways of editing a relationship's cardinality must keep its key valid."""
import os
from playwright.sync_api import sync_playwright, expect


def settled(page):
    page.wait_for_function("""()=>!document.querySelector('[data-shared-view]') &&
        !window.nkMotion?.count() && document.getAnimations().every(a =>
          a.playState!=='running'||!isFinite(a.effect.getComputedTiming().endTime))""")


with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    for custom in (True, False):
        page = browser.new_page(service_workers='block', viewport={'width': 1440, 'height': 900})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_default_timeout(10000)
        page.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
            localStorage.setItem('nkdb:workspace-tour:1','done')
            localStorage.setItem('designerdb:v1:lang','zh')""")
        page.goto(os.environ['TEST_URL'] + '#/about')
        page.locator('.release-page').wait_for()
        page.evaluate("""async()=>{
          const entities=[[300,60],[50,360],[560,360]].map(([x,y],i)=>({
            id:'e'+i,name:'Item'+i,x,y,fks:[],attributes:[{id:'a'+i,name:'Code'+i,
              type:['INT','int','VARCHAR(100)'][i],key:true,nocard:true}]
          }))
          const relationships=[{id:'r',name:'JoinRow',x:300,y:525,
            attributes:[{id:'relkey',name:'RelCode',type:'int',nocard:true,min:1,key:false}],
            participants:[1,2].map(i=>({id:'p'+i,entityId:'e'+i,role:'',min:1,max:'N'}))}]
          if(!WS.save('er',{model:{name:'Check',entities,relationships,isas:[]},
            view:{x:50,y:45,s:.78}}))throw Error('seed')
          await WS.saveLocal()
          location.hash='#/tools/er'
        }""")
        panel = page.locator('#erTabInsp')
        key = panel.get_by_role('checkbox', name='加入关系主键 (PK)')
        attr = page.locator('#erAttrNodes [data-attr-id=relkey]').first
        attr.click()
        key.check()
        settled(page)
        if custom:
            panel.locator('[data-bounds] summary').click()
            panel.locator('[data-low]').fill('0')
            panel.locator('[data-high]').fill('1')
            panel.locator('[data-act=set-bounds]').click()
        else:
            panel.locator('[data-act=attr-card]').select_option('opt')
        expect(key).not_to_be_checked()
        expect(key).to_be_disabled()
        settled(page)
        page.locator('[data-act=undo]').first.click()
        expect(key).to_be_checked()
        settled(page)
        page.locator('[data-act=redo]').first.click()
        expect(key).not_to_be_checked()
        settled(page)
        page.keyboard.press('Control+s')
        page.wait_for_function("""async()=> {
            const m=(await WS.pack()).data.er.model, a=m.relationships[0].attributes[0]
            return !a.key && !a.multi && !a.nocard && a.min===0
        }""")
        page.evaluate('WS.saveLocal()')
        page.reload()
        attr.click()
        expect(key).not_to_be_checked()
        expect(key).to_be_disabled()
        expect(panel.locator('select[data-bind]')).to_have_value('int')
        assert page.evaluate("""custom=>{
            const m=WS.get('er').model, a=m.relationships[0].attributes[0]
            return a.max===(custom?'1':undefined) && !a.key && a.type==='int'
              && m.entities.every(e=>e.attributes[0].key)
              && !ERSCHEMA.checks(m).some(c=>c.target?.attrId==='relkey')
        }""", custom)
        for i, value in enumerate(('INT', 'int', 'VARCHAR(100)')):
            page.locator(f'#erAttrNodes [data-attr-id=a{i}]').first.click()
            choice = panel.locator('select[data-bind]')
            expect(choice).to_have_value(value)
            assert choice.evaluate('e=>[...e.options].filter(o=>o.value===e.value).length') == 1
        assert not errors, errors
        page.close()
        print('PASS', 'custom' if custom else 'preset', 'key, undo, redo, reload and original types')
