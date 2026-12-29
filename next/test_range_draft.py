"""Cardinality disclosure, draft isolation and explicit commit in an isolated ER."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

with sync_playwright() as pw:
    with pw.chromium.launch(channel="chrome") as browser:
        for width in (1440,390):
            page=browser.new_page(viewport=dict(width=width,height=890),locale='zh-CN',service_workers='block')
            page.set_default_timeout(5500)
            errors=[]
            page.on('pageerror',lambda e: errors.append(str(e)))
            page.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
                localStorage.setItem('nkdb:workspace-tour:1','done')
                localStorage.setItem('designerdb:v1:lang','zh')""")
            page.goto(os.environ['TEST_URL']+'#/about')
            page.locator('.release-page').wait_for()
            page.evaluate("""()=>{
                DDB_BOOT.theme({auto:false,dark:true,contrast:false})
                const entities=[0,1].map(i=>({id:'e'+i,name:'Node'+i,x:500*i,y:60,attributes:[],fks:[]}))
                const relationships=[{id:'r',name:'Link',x:240,y:160,attributes:[],participants:[0,1].map(j=>({
                  entityId:'e'+j,id:'p'+j,role:'Role'+j,min:j,max:'N'
                }))}]
                if(!WS.save('er',{model:{name:'Check',entities,relationships,isas:[]},
                  view:{x:40,y:100,s:innerWidth<600?.48:.82}}))throw Error('draft')
                location.hash='#/tools/er'
            }""")
            first=page.locator('#erOverlay [data-pid=p0]')
            menu=page.locator('#erEdgeMenu')
            low,high=[menu.locator('[data-'+key+']') for key in ('low','high')]
            def outside():
                page.locator('#erCanvas').click(position={'x':80,'y':66})
                menu.wait_for(state='hidden')
            def current():
                return page.evaluate("async()=>{const {min,max}=(await WS.pack()).data.er.model.relationships[0].participants[0];return [+min,max]}")
            first.click()
            menu.locator('[data-bounds]>summary').click()
            low.fill('2')
            high.fill('5')
            def evidence(stage):
                page.wait_for_function("()=>!document.querySelector('#erEdgeMenu').getAnimations({subtree:true}).some(a=>a.playState==='running'&&isFinite(a.effect.getComputedTiming().endTime))")
                if os.getenv('NKDB_EVIDENCE'):
                    page.screenshot(path=Path(os.environ['NKDB_EVIDENCE'])/f'er-{width}-{stage}.png')
                    menu.screenshot(path=Path(os.environ['NKDB_EVIDENCE'])/f'menu-{width}-{stage}.png')
            evidence('edit')
            assert menu.evaluate("""e=>e.scrollWidth<=e.clientWidth+1&&
              [...e.querySelectorAll('input')].every(i=>i.getBoundingClientRect().right<=e.getBoundingClientRect().right)
              && e.getBoundingClientRect().bottom<=innerHeight""")
            outside()
            assert current()==[0,'N'],current()
            page.locator('#erOverlay [data-pid=p1]').click()
            expect(menu.locator('.edge-menu-head b')).to_have_text('(1,N)')
            if not low.is_visible():menu.locator('summary').click()
            assert [low.input_value(),high.input_value()]==['1','N']
            outside()
            first.click()
            expect(low).to_be_visible()
            assert [low.input_value(),high.input_value()]==['2','5']
            high.fill('1')
            high.press('Enter')
            assert current()==[0,'N']
            high.fill('5')
            high.press('Enter')
            expect(menu.locator('.edge-menu-head b')).to_have_text('(2,5)')
            page.evaluate("window.dispatchEvent(new Event('nkdb:flush'))")
            for _ in range(180):
                if current()==[2,'5']:break
                page.evaluate("new Promise(requestAnimationFrame)")
            assert current()==[2,'5'],current()
            if menu.is_visible(): outside()
            first.click()
            if not low.is_visible():menu.locator('summary').click()
            low.fill('4')
            menu.locator('[data-reset-range]').click()
            assert low.input_value()=='2' and current()==[2,'5']
            if width==1440:
                outside()
                page.locator('#erNodes [data-node=e0]').click()
                popup=page.locator('#erMenu')
                popup.wait_for()
                focused=popup.locator('button:focus')
                assert focused.evaluate("e=>getComputedStyle(e).outlineStyle==='none'")
                page.keyboard.press('ArrowDown')
                assert focused.evaluate("e=>getComputedStyle(e).outlineStyle==='solid'")
                page.keyboard.press('Escape')
                popup.wait_for(state='hidden')
                page.locator('.tool-right .nk-grab').click()
                page.wait_for_function('()=>!nkMotion.count()')
                assert page.evaluate('''()=>{
                    const panel=document.querySelector('.tool-right.nk-floating')
                    const m=document.querySelector('.nk-map').getBoundingClientRect()
                    const b=panel.getBoundingClientRect()
                    const x=(Math.max(b.left,m.left)+Math.min(b.right,m.right))/2
                    const y=(Math.max(b.top,m.top)+Math.min(b.bottom,m.bottom))/2
                    return panel.contains(document.elementFromPoint(x,y))
                }''')
            assert not errors,errors
            print('PASS range',width)
            page.close()
