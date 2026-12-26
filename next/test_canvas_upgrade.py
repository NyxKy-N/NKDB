"""Exercise editor upgrades against isolated local drafts."""
import os
from playwright.sync_api import sync_playwright
base=os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    errors=[]
    for w,h,lang in [(844,390,'it'),(812,375,'en'),(768,360,'zh'),(1440,900,'it')]:
        p=browser.new_page(viewport=dict(width=w,height=h),has_touch=w<1000,service_workers='block',reduced_motion='reduce')
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.set_default_timeout(8000)
        p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','"+lang+"')")
        p.goto(base+'#/tools/ra')
        p.locator('#nk-save').wait_for()
        p.evaluate('document.fonts.ready')
        buttons=p.locator('.zoom-chip button:visible')
        assert buttons.count()==3
        for button in buttons.all():
            assert button.get_attribute('aria-label')
            assert button.evaluate('e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}')
        if w<1000:
            p.locator('.qt-key summary').tap()
            p.locator('.qt-key .canvas-legend').wait_for()
            p.locator('.qt-key summary').tap()
        else:
            assert not p.evaluate("[...document.querySelectorAll('.ra-ops button span')].some(e=>e.clientWidth>0&&e.scrollWidth>e.clientWidth+1)")
        assert p.locator('#nk-save').evaluate("e=>getComputedStyle(e).backdropFilter==='none'")
        print('PASS zoom',w,lang,flush=True)
        p.close()
    p=browser.new_page(viewport=dict(width=1500,height=920),service_workers='block',reduced_motion='reduce')
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.set_default_timeout(8000)
    p.add_init_script("window.showSaveFilePicker=undefined;localStorage.setItem('designerdb:v1:lang','en')")
    p.goto(base+'#/tools/er')
    p.locator('#erHint button').click()
    p.locator('#erNodes [data-node]').first.wait_for()
    p.close()
    p=browser.new_page(viewport=dict(width=1500,height=920),service_workers='block',reduced_motion='reduce')
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.set_default_timeout(8000)
    p.add_init_script("window.showSaveFilePicker=undefined;localStorage.setItem('designerdb:v1:lang','en')")
    p.goto(base+'#/about')
    p.wait_for_function("location.hash==='#/changelog' && typeof window.WS?.save==='function'")
    p.evaluate("""()=>{const entities=['Credit','Debit','Other'].map((name,i)=>({name,id:'e'+i,type:'entity',x:300*i,y:160,attributes:[],fks:[]}))
      const relationships=[{name:'Flow',id:'r',x:160,y:300,attributes:[],participants:['e0','e1'].map((entityId,i)=>({id:'p'+i,entityId,min:1,max:'N',role:''}))}]
      if(!WS.save('er',{model:{name:'Check',entities,relationships,isas:[],locked:[],version:1},view:{x:120,y:100,s:.75}}))throw Error('draft')
      location.hash='#/tools/er'}""")
    p.locator('#erNodes [data-node=e0]').click()
    def view():
        p.locator('[data-board=tools]').first.click()
        p.locator('.board-toolbox .ct-tabs button').nth(2).click()
    view()
    p.get_by_text('1 hop',exact=True).click()
    p.locator('.board-toolbox').wait_for(state='detached')
    assert p.locator('#erNodes [data-node=e2].nk-muted-node').count()==1
    assert not p.locator('#erNodes [data-node=e1].nk-muted-node').count()
    p.get_by_text('Restore view',exact=True).first.click()
    assert not p.locator('#erNodes .nk-muted-node').count()
    view()
    p.locator('[data-board-layers] summary').click()
    p.locator('[data-board-layers] input').fill('Area')
    p.get_by_text('Group selection',exact=True).click()
    p.locator('[data-board-layers]').get_by_text('Hide',exact=True).click()
    assert p.locator('#erNodes [data-node=e0]').is_hidden()
    p.locator('[data-board-layers]').get_by_text('Show',exact=True).click()
    assert p.locator('#erNodes [data-node=e0]').is_visible()
    p.locator('[data-board-layers] summary').click()
    with p.expect_download() as save:
        p.get_by_text('HTML · Offline',exact=True).click()
    path=save.value.path()
    html=path.read_text(encoding='utf-8-sig')
    assert 'Credit' in html and 'Debit' not in html
    p.locator('#erCanvas').click(position={'x':40,'y':60})
    view()
    with p.expect_download() as full:
        p.get_by_text('HTML · Offline',exact=True).click()
    exported=browser.new_page(service_workers='block')
    exported.on('pageerror',lambda e: errors.append(str(e)))
    exported.set_content(full.value.path().read_text(encoding='utf-8-sig'))
    exported.evaluate("window.dispatchEvent(new Event('beforeprint'))")
    assert exported.locator('#pages section').count()>=2
    exported.evaluate("window.dispatchEvent(new Event('afterprint'))")
    assert not exported.locator('#pages section').count()
    assert len(exported.pdf(prefer_css_page_size=True))>1000
    exported.close()
    p.goto(base+'#/tools/projects')
    p.locator('#query').wait_for()
    p.locator('.ws-active .nk-manage summary').first.click()
    p.locator('[data-do^="browseObjects:"]').first.click()
    search=p.locator('dialog[open] input[type=search]')
    search.fill('Credit')
    p.locator('dialog[open] summary').filter(has_text='Credit').first.wait_for()
    p.keyboard.press('Escape')
    p.context.set_offline(True)
    p.set_content(html)
    p.locator('input').fill('Credit')
    assert 'Credit' in p.locator('output').inner_text()
    assert not errors,errors
    print('PASS focus, restore and partial offline HTML')
    browser.close()
