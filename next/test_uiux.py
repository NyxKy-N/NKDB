'''Run with TEST_URL pointed at the isolated standard preview. No account is used.'''
import os
from playwright.sync_api import sync_playwright

base=os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
issues=[]
names=['Name','名称','Entity','Relationship','Attribute','Name  中文 / A.01','订单_InventoryManagement'*3,'Name']
model=dict(name='Name',relationships=[],isas=[],entities=[
    dict(id='n'+str(i),name=name,attributes=[],fks=[],x=i%3*245,y=i//3*180)
    for i,name in enumerate(names)])

def settled(page):
    page.wait_for_function('''()=>!window.nkMotion?.count()&&!document.querySelector('[data-shared-view]')&&
      document.getAnimations().every(a=>a.playState!=='running'||a.effect.getTiming().iterations===Infinity)''')
    page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))')

def visit(page,tool):
    page.goto(base+'#/tools/'+tool)
    page.locator({'projects':'#sort','er':'#erCanvas','report':'#cover'}[tool]).wait_for()
    settled(page)

def resize(page,w,h):
    page.set_viewport_size(dict(width=w,height=h))
    settled(page)
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),w

def workspace(page):
    visit(page,'projects')
    auto=page.locator('.nk-workspace-bar input[type=checkbox]')
    for flag in [False,True,False,True]:
        auto.click()
        page.wait_for_function('v=>WS.autoSaveEnabled()===v',arg=flag)
        assert auto.is_checked()==flag
    page.evaluate('''async model=>{
        WS.save('er',{model})
        await WS.saveLocal()
    }''',model)
    page.reload()
    page.locator('#sort').wait_for()
    visit(page,'er')
    page.locator('[data-tab=checks]').click()
    page.locator('.check-summary').wait_for()
    for lang,keyword in [('zh','没有任何属性'),('it','non ha attributi'),('en','has no attributes'),('zh','没有任何属性')]:
        page.evaluate('lang=>DDB_I18N.setLang(lang)',lang)
        settled(page)
        if not page.locator('.check-summary').is_visible():page.locator('[data-tab=checks]').click()
        rows=page.locator('.check-item.warn')
        page.wait_for_function("s=>document.querySelector('#erTabChecks')?.textContent.includes(s)",arg=keyword)
        data=rows.evaluate_all("rows=>rows.map(e=>[e.querySelector('.cgo')?.dataset.id,e.querySelector('.cmsg').textContent])")
        for i,name in enumerate(names):
            assert any(n=='n'+str(i) and name in text and keyword in text for n,text in data),(lang,name,data)
        assert page.evaluate('WS.get("er").model.entities.map(e=>e.name)')==names
        assert int(page.locator('#erCheckCnt').inner_text())==page.locator('.check-item.err,.check-item.warn').count()
        print('PASS',lang,'literal identifiers, issues',len(data))
    for ident in ['n0','n1','n7']:
        page.locator('.check-item.warn .cgo[data-id="'+ident+'"]').first.click()
        page.wait_for_function("id=>document.querySelector('.outline-item.active')?.dataset.id===id",arg=ident)
    page.locator('[data-tab=insp]').click()
    page.locator('#erTabInsp [data-act=del-node]').first.click()
    page.locator('dialog[open]').wait_for()
    assert page.evaluate("document.activeElement.textContent.trim()")=='取消'
    page.keyboard.press('Escape')
    settled(page)
    assert page.locator('.outline-item').count()==len(names)
    page.locator('.tool-bar [data-act=add-entity]').click()
    page.wait_for_function("document.activeElement.matches('#erTabInsp input')")
    page.keyboard.insert_text('New_Name')
    page.keyboard.press('Tab')
    settled(page)
    page.locator('[data-act=undo]').first.click()
    settled(page)
    page.locator('[data-act=redo]').first.click()
    settled(page)
    assert 'New_Name' in page.locator('.oi-name').all_text_contents()
    page.locator('#nk-save').click()
    page.wait_for_function("()=>!WS.hasUnsaved() && !document.querySelector('.nk-save-aurora')")
    page.reload()
    page.locator('.oi-name').first.wait_for()
    assert page.locator('.oi-name').all_text_contents()[:len(names)]==names
    print('PASS toggle cycle, duplicate IDs, cancel, undo/redo and reopen')

def camera(page):
    visit(page,'projects')
    page.evaluate("async m=>{WS.save('er',{model:m});await WS.saveLocal()}",model)
    visit(page,'er')
    page.locator('.nk-map canvas').wait_for()
    def bounds():
        return page.evaluate('''()=>{const r=document.querySelector('.tool-canvas').getBoundingClientRect()
          return [r.width,document.querySelector('.zoom-chip select').value]}''')
    resize(page,1024,768)
    page.locator('#erNodes [data-node]').nth(4).click()
    page.keyboard.press('Escape')
    settled(page)
    start=bounds()
    for w in [1025,1024,1025,1024]:
        resize(page,w,768)
        assert abs(bounds()[0]-start[0])<20 and start[1]==bounds()[1],bounds()
    for w,h in [(1024,768),(820,1180),(390,844),(320,620),(844,390),(1280,768),(1440,900),(1920,1080),(2560,1200)]:
        resize(page,w,h)
        assert start[1]==bounds()[1]
        hits=page.evaluate('''()=>{const map=document.querySelector('.nk-map'),r=map.getBoundingClientRect()
          const chrome='.zoom-chip,.canvas-legend,.nk-legend-toggle,.side-toggle,.m-quick'
          for(const el of document.querySelectorAll(chrome)){
            const a=el.getBoundingClientRect()
            if(Math.min(a.bottom,r.bottom)>Math.max(a.top,r.top)&&Math.min(a.right,r.right)>Math.max(a.left,r.left))return el.className
          }
          const c=map.querySelector('canvas'),box=c.getBoundingClientRect()
          return [.15,.5,.85].every(k=>document.elementFromPoint(box.x+box.width*k,box.y+box.height*.45)===c)
        }''')
        assert hits is True,(w,h,hits)
        print('PASS',w,h,'canvas',bounds(),'hit targets')
    resize(page,390,844)
    page.locator('.nk-legend-toggle').tap()
    page.locator('.canvas-legend').wait_for()
    page.keyboard.press('Escape')
    page.locator('.canvas-legend').wait_for(state='hidden')
    grid=page.locator('.nk-map canvas')
    transform=page.locator('#erWorld').evaluate('e=>e.style.transform')
    grid.tap(position={'x':18,'y':38})
    page.wait_for_function("t=>document.querySelector('#erWorld').style.transform!==t",arg=transform)
    assert start[1]==bounds()[1]
    page.locator('.zoom-chip button').first.tap()
    page.wait_for_function("s=>document.querySelector('.zoom-chip select').value!==s",arg=start[1])
    print('PASS touch map pan, zoom and keyboard legend')

def report(page):
    visit(page,'report')
    page.locator('#manualNotes').fill(('学生选课，学号和课程编号分别构成关系的标识。'*10+'\n')*18)
    page.locator('#cover').focus()
    page.evaluate('''()=>{window.reportBefore=document.querySelector('#paperBody').innerHTML
      window.writes=0
      const save=WS.save
      WS.save=function(name,...args){if(name==='report')writes++;return save.call(this,name,...args)}
    }''')
    page.locator('#jumpPreview').click()
    assert page.evaluate("document.activeElement.dataset.do==='pages'")
    page.keyboard.press('Enter')
    page.locator('#sheetNumber').wait_for()
    page.wait_for_function("document.querySelector('#sheetNumber').textContent==='1 / 3'")
    page.locator('[data-do=nextSheet]').click()
    page.wait_for_function("document.querySelector('#sheetNumber').textContent.startsWith('2 / ')")
    resize(page,390,844)
    assert page.locator('#sheetNumber').inner_text().startswith('2 / ')
    page.locator('[data-do=nextSheet]').click()
    page.wait_for_function("document.querySelector('#sheetNumber').textContent.startsWith('3 / ')")
    page.locator('#jumpEdit').click()
    assert page.evaluate("document.activeElement.id==='cover'&&writes===0&&document.querySelector('#paperBody').innerHTML===reportBefore")
    page.emulate_media(media='print')
    assert not page.locator('#jumpEdit:visible,#jumpPreview:visible').count()
    print('PASS report focus return, responsive pagination, print and no writes')

with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as browser:
    for case in [workspace,camera,report]:
        p=browser.new_page(viewport=dict(width=1440,height=900),service_workers='block',has_touch=case==camera)
        p.set_default_timeout(7000)
        p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','zh')")
        p.on('pageerror',lambda e:issues.append(str(e)))
        case(p)
        p.close()
    assert not issues,issues
