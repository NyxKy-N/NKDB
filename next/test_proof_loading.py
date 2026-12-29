"""Exercise the initial shell, physical sheets, status dialog and history traversal."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect


base = os.environ.get('TEST_URL', 'http://localhost:4174/').rstrip('/') + '/#/'
out = Path('test-results/refactor5/proof')
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    for width in (1440, 390):
        page = browser.new_page(locale='zh-CN', service_workers='block', viewport=dict(width=width, height=900))
        page.set_default_timeout(12000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
            localStorage.setItem('nkdb:workspace-tour:1','done')
            localStorage.setItem('designerdb:v1:lang','zh')
            localStorage.setItem('nkdb.motion.v1', JSON.stringify({mode:'off'}))""")
        paused = []
        page.route('**/assets/js/shell.js*', lambda route: paused.append(route))
        page.goto(base+'tools/report', wait_until='commit')
        skeleton = page.locator('.router-loading[data-layout=report][aria-busy=true]')
        skeleton.wait_for()
        assert skeleton.locator('i').count() >= 12
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        page.screenshot(path=out/f'loading-{width}.png')
        assert paused
        if width==1440:
            paused.pop().abort()
            page.locator('#view [role=alert]').wait_for()
            page.unroute('**/assets/js/shell.js*')
            page.locator('#view button').click()
        else:
            paused[0].continue_()
        page.locator('#manualNotes').fill(('An example paragraph. '*14+'\n')*56)
        expect(skeleton).to_have_count(0)
        page.evaluate("""()=>{window.reportBefore=document.querySelector('#paperBody').innerHTML
          window.writes=0
          const save=WS.save
          WS.save=function(name,...args){if(name==='report')writes++;return save.call(this,name,...args)}
        }""")
        page.locator('[data-do=proof]').click()
        stage = page.locator('#paperBody.nk-proof')
        stage.wait_for()
        page.locator('#proofNav button[aria-current]').wait_for()
        page.locator('#proofNav').evaluate("e=>e.scrollIntoView({block:'center'})")
        page.screenshot(path=out/f'proof-{width}.png')
        def check_sheet(w,h):
            page.wait_for_function("""([w,h])=>{
                const e=document.querySelector('#paperBody'),b=e.getBoundingClientRect()
                return Math.abs(b.width/b.height-w/h)<.006&&b.right<=innerWidth+1&&b.left>=-1&&
                  document.querySelectorAll('#proofNav button').length===+document.querySelector('#sheetPicker').max
            }""",arg=[w,h])
            print(width, w,h,stage.evaluate('e=>[e.clientWidth,e.clientHeight,e.scrollWidth,e.scrollHeight,e.getBoundingClientRect().width]'),flush=True)
        check_sheet(210,297)
        assert page.locator('#proofNav button').count()>=3
        page.locator('#proofNav button').last.click()
        page.wait_for_function("""()=>{const e=document.querySelector('#paperBody')
          return Math.abs(e.scrollLeft+e.clientWidth-e.scrollWidth)<2&&document.querySelector('#proofNav button:last-child[aria-current]')}""")
        page.locator('#proofNav select').select_option(index=0)
        page.wait_for_function("document.querySelector('#paperBody').scrollLeft===0")
        assert page.evaluate("!writes&&reportBefore===document.querySelector('#paperBody').innerHTML")
        page.locator('#paper').evaluate("e=>{e.value='A3';e.dispatchEvent(new Event('change',{bubbles:true}))}")
        check_sheet(297,420)
        page.locator('#orientation').evaluate("e=>{e.value='landscape';e.dispatchEvent(new Event('change',{bubbles:true}))}")
        check_sheet(420,297)
        page.locator('#paper').evaluate("e=>{e.value='A4';e.dispatchEvent(new Event('change',{bubbles:true}))}")
        check_sheet(297,210)
        page.locator('[data-do=proof]').click()
        page.locator('#nk-save-state').click()
        page.locator('dialog.nk-save-details').wait_for()
        page.screenshot(path=out/f'status-{width}.png')
        page.keyboard.press('Escape')
        page.locator('dialog.nk-save-details').wait_for(state='detached')
        page.locator('#nk-save').click()
        page.wait_for_function("()=>document.querySelector('#nk-save-state').dataset.dirty==='false'")
        page.goto(base+'changelog')
        page.locator('.release-shortcuts [data-filter=ui]').click()
        assert int(page.locator('[data-filter=ui] small').inner_text()) > 1
        cards=page.locator('details[data-version]')
        card=cards.nth(3)
        card.locator('summary').click()
        link=card.locator('footer a').first
        link.evaluate("e=>e.scrollIntoView({block:'center'})")
        target=link.get_attribute('href')
        top=page.evaluate('scrollY')
        link.click()
        expect(cards).to_have_count(1)
        page.go_back()
        page.wait_for_function("()=>document.querySelector('.release-shortcuts [data-filter=ui][aria-pressed=true]')")
        expect(page.locator('details[open] footer a:focus')).to_have_attribute('href',target)
        assert abs(page.evaluate('scrollY')-top)<4
        assert not errors,errors
        print('PASS',width,'skeleton, proof, status, release history',flush=True)
        page.close()
