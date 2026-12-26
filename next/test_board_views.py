"""Personal views use world centers, leave the ER data unchanged and survive reload."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    p=browser.new_page(viewport={'width':1500,'height':920},service_workers='block',reduced_motion='reduce')
    p.set_default_timeout(6000)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.goto(os.environ['TEST_URL']+'#/about')
    p.wait_for_function("location.hash==='#/changelog' && typeof window.WS?.save==='function'")
    p.evaluate("""()=>{
      const entities=Array.from({length:3},(_,i)=>({id:'e'+i,type:'entity',weak:false,name:'Node'+i,
        x:350*i,y:160,attributes:[],fks:[]}))
      if(!WS.save('er',{model:{version:1,locked:[],annotations:[],name:'Views',entities,relationships:[],isas:[]},view:{x:120,y:100,s:.75}}))throw Error('draft')
      location.hash='#/tools/er'
    }""")
    p.wait_for_selector('#erNodes [data-node=e0]')
    def panel():
        p.locator('[data-board=tools]').first.click()
        p.locator('.board-toolbox .ct-tabs button').nth(2).click()
        p.locator('[data-board-views] summary').click()
    def action(name):return p.locator('[data-view-action='+name+']')
    def camera():return p.evaluate("""()=>{const {e,f,a}=new DOMMatrixReadOnly(document.querySelector('#erWorld').style.transform);return [e,f,a]}""")
    def project():return p.evaluate("async()=>(await WS.pack()).data.er.model")
    initial=camera()
    data=project()
    p.locator('#erNodes [data-node=e0]').click(modifiers=['Shift'])
    p.locator('#erNodes [data-node=e1]').click(modifiers=['Shift'])
    panel()
    text=p.locator('[data-board-views] input')
    text.fill("Top")
    action('save').click()
    text.fill("Focus")
    action('area').click()
    assert action('go').count()==2
    action('go').last.click()
    p.wait_for_selector('.board-toolbox',state='detached')
    assert camera()!=initial
    p.keyboard.press('Shift+V')
    assert camera()==initial,(camera(),initial)
    p.keyboard.press('Alt+Shift+2')
    assert camera()!=initial
    p.keyboard.press('Alt+Shift+1')
    assert camera()==initial
    p.locator('[data-board=tools]').first.click()
    p.locator('.board-toolbox .ct-tabs button').nth(2).click()
    p.get_by_text('Present',exact=True).click()
    p.locator('[data-end-presentation]').wait_for()
    p.keyboard.press('Alt+Shift+2')
    assert camera()!=initial
    p.locator('[data-end-presentation]').click()
    assert camera()==initial
    p.reload()
    p.wait_for_selector('#erNodes [data-node=e0]')
    panel()
    assert action('go').count()==2
    action('rename').first.click()
    text.fill('Top renamed')
    action('save').click()
    p.wait_for_function("document.querySelector('[data-view-action=go]').textContent.includes('Top renamed')")
    action('remove').last.click()
    assert action('go').count()==2
    p.locator('dialog.nk-confirm[open] button[value=ok]').click()
    p.wait_for_function("document.querySelectorAll('[data-view-action=go]').length===1")
    assert action('go').count()==1
    action('go').first.click()
    assert project()==data,(project(),data)
    assert not errors,errors
    browser.close()
    print('PASS named view, selection region, previous view, reload, rename, delete, unchanged ER')
