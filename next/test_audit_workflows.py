"""Regression for search ranking, verbatim report data and cached editor return."""
import os
from playwright.sync_api import sync_playwright

base=os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as browser:
    p=browser.new_page(viewport=dict(width=1440,height=900),service_workers='block')
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(10000)
    p.add_init_script('''localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('designerdb:v1:lang','zh')''')
    p.goto(base+'#/tools/projects')
    p.locator('#sort').wait_for()
    p.evaluate('''async()=>{
      const names=[...Array.from({length:75},(_,i)=>'InvoicePart_'+(i+1)),'InvoicePart','Student','Student','Name','名称','Entity']
      const entities=names.map((name,i)=>({name,id:'e'+i,x:420*(i%12),y:300*Math.floor(i/12),fks:[],
        attributes:[{name:i===76?'student_id':'id',type:'int',key:true,id:'a'+i},{name:'value',type:'text',id:'b'+i}]}))
      WS.save('er',{model:{name:'Sample',entities,relationships:[],isas:[]}})
      await WS.saveLocal()
      Object.defineProperty(navigator.clipboard,'writeText',{value:async s=>window.clipResult=s})
    }''')
    def route(name):
        p.goto(base+'#/tools/'+name)
        p.wait_for_function('key=>document.body.dataset.route===key&&!nkMotion.count()',arg=name)
    route('er')
    for action,value in [('复制名称','student_id'),('复制路径','Student / student_id')]:
        p.keyboard.press('Control+k')
        search=p.locator('.nk-commands input')
        results=p.locator('#nk-results [role=option]')
        p.locator('.nk-search-scopes button').nth(1).click()
        search.fill('InvoicePart')
        assert results.first.text_content()=='InvoicePart'
        assert '60 / 76' in p.locator('.nk-search-next').inner_text()
        p.locator('.nk-search-next').click()
        assert results.count()==76
        search.fill('Student')
        assert results.nth(0).get_attribute('data-detail')!=results.nth(1).get_attribute('data-detail')
        p.locator('.nk-search-scopes button').nth(2).click()
        search.fill('student_id')
        assert results.count()==1
        search.press('Tab')
        p.locator('#nk-results').get_by_text(action,exact=True).click()
        p.locator('.nk-commands').wait_for(state='detached')
        assert p.evaluate('window.clipResult')==value
    print('PASS exact, scopes, 76 results, disambiguation, field and path')
    route('report')
    stage=p.locator('#paperBody')
    stage.wait_for()
    for lang,expected in [('2','实体「Name」'),('0','Entity “Name”'),('1','L’entità «Name»')]:
        p.locator('#outlang').select_option(lang,force=True)
        text=stage.locator('[data-check-lines]').text_content()
        assert expected in text and '名称' in text and 'Entity' in text,(lang,text[-600:])
    p.evaluate("window.originalTable=document.querySelector('#paperBody table')")
    for selector in ['#manualNotes','#author']:
        p.locator(selector).fill('Test')
        p.locator(selector).press('Tab')
        assert p.evaluate("originalTable===document.querySelector('#paperBody table')")
    assert stage.locator('[data-conclusions]').count()==1
    p.locator('#manualNotes').fill('')
    assert stage.locator('[data-conclusions]').count()==0
    print('PASS verbatim names, language, stable table and optional conclusion')
    link=stage.locator('[data-check-source]').filter(has_text='InvoicePart_3»').first
    link.press('Enter')
    back=p.locator('[data-return-report]')
    back.wait_for()
    p.wait_for_function("document.querySelector('#erNodes .selected')?.dataset.node==='e2'")
    back.click()
    p.wait_for_function("document.activeElement?.textContent?.includes('InvoicePart_3»')&&document.activeElement.matches('[data-check-source]')")
    assert not errors,errors
    print('PASS cached editor selection and report focus return')
