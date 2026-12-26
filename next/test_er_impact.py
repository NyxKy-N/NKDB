"""Exercise impact preview, no-op cancellation, cascading field deletion and undo."""
import os
from playwright.sync_api import sync_playwright


def exercise(browser, url, lang='en', exam=False):
    p=browser.new_page(viewport={'width':1500,'height':920},service_workers='block')
    p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
    p.add_init_script(f"localStorage.setItem('designerdb:v1:lang','{lang}')")
    p.set_default_timeout(18000)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.goto(url+'#/about')
    p.wait_for_function("()=>location.hash==='#/changelog' && !!window.WS?.save")
    p.evaluate("""()=>{
      const save=(k,v)=>{if(!WS.save(k,v))throw Error(k)}
      const model={name:'Impact',entities:[
        {id:'a',name:'Orders',x:160,y:170,attributes:[{id:'pk',name:'id',key:true,type:'INT'},
          {id:'address',name:'Address',composite:true,children:[
            {id:'street',name:'Street',composite:true,children:[{id:'number',name:'number'}]}]}],fks:[]},
        {id:'b',name:'Lines',x:670,y:170,attributes:[{id:'l',name:'n',key:true}],
          fks:[{id:'fk',refEntityId:'a',refAttrId:'pk',relId:'r'},
            {id:'child',refEntityId:'a',refAttrId:'number',relId:'r'}]}],
        relationships:[{id:'r',name:'Contains',x:430,y:390,attributes:[],participants:[
          {id:'p',entityId:'a',min:0,max:'N'},{id:'q',entityId:'b',min:1,max:'1'}]}],
        isas:[]}
      save('translater',{tables:[{name:'Orders',id:'t',attrs:[{id:'f',name:'id'}]}]})
      save('ra',{model:{name:'query',root:{kind:'relation',id:'leaf',name:'Orders',cols:'id,region'}}})
      save('noer',{model:{name:'docs',collections:[{id:'m',name:'Orders',fields:[{id:'u',name:'id'}]}]}})
      save('er',{model,view:{s:1,x:0,y:0}})
      location.hash='#/tools/er'
    }""")
    title=p.locator('#erNodes [data-node=a] [data-edit-name]')
    title.wait_for(state='attached')
    p.wait_for_timeout(300)
    title.dblclick()
    if exam:
        assert not p.locator('.nk-er-impact').count()
        bundle=p.request.get(url+'assets/js/er.js').text()
        assert 'Review deletion' not in bundle and 'nk-er-impact' not in bundle
        assert not errors,errors
        p.close()
        return
    notice=p.locator('.nk-er-impact')
    notice.wait_for()
    expected={'en':'Foreign keys','it':'Chiavi esterne','zh':'外键'}[lang]
    for text in ['Contains','Lines','translatER','noER','designQT',expected]:
        assert text in notice.text_content(),(text,notice.text_content())
    assert p.evaluate("document.activeElement.isContentEditable")
    p.keyboard.press('Escape')
    notice.wait_for(state='detached')
    title.click()
    name=p.locator('#erTabInsp input[data-bind]').first
    name.focus()
    notice.wait_for()
    p.locator('#erTabInsp [data-act=del-node]').click()
    dialog=p.locator('dialog.nk-removal .nk-impact-list')
    dialog.wait_for()
    assert 'Contains' in dialog.text_content() and 'Lines' in dialog.text_content()
    p.keyboard.press('Escape')
    dialog.wait_for(state='detached')
    assert p.locator('#erNodes [data-node=a]').count()==1
    if lang=='en':
        other=p.evaluate("()=>['translater','noer','ra'].map(k=>DDB.draft.load(k))")
        field=p.locator('#erAttrNodes [data-attr-id=pk]')
        field.click()
        p.locator('[data-act=del-attr]').click()
        dialog.wait_for()
        assert 'Foreign keys removed' in dialog.text_content()
        p.locator('dialog.nk-removal .btn--danger').click()
        field.wait_for(state='detached')
        p.wait_for_function("""async()=>{const {entities}= (await WS.pack()).data.er.model
          return entities.length===2&&entities[0].attributes.length===1&&entities[1].fks.length===1&&
            entities[1].fks[0].refAttrId==='number'}""")
        p.locator('[data-act=undo]').first.click()
        field.wait_for(state='attached')
        p.wait_for_function("async()=>(await WS.pack()).data.er.model.entities[1].fks[0]?.refAttrId==='pk'")
        composite=p.locator('#erAttrNodes [data-attr-id=address]')
        composite.click()
        p.locator('[data-act=del-attr]').click()
        dialog.wait_for()
        assert 'Orders.number' in dialog.text_content() and 'Orders.id' not in dialog.text_content()
        p.locator('dialog.nk-removal .btn--danger').click()
        composite.wait_for(state='detached')
        p.wait_for_function("""async()=>{const {entities}= (await WS.pack()).data.er.model
          return entities[1].fks.length===1&&entities[1].fks[0].refAttrId==='pk'}""")
        p.locator('[data-act=undo]').first.click()
        composite.wait_for(state='attached')
        p.wait_for_function("async()=>(await WS.pack()).data.er.model.entities[1].fks[1]?.refAttrId==='number'")
        title.dblclick()
        p.keyboard.press('Control+a')
        p.keyboard.type('Purchases')
        p.keyboard.press('Enter')
        p.wait_for_function("async()=>(await WS.pack()).data.er.model.entities[0].name==='Purchases'")
        assert p.evaluate("()=>['translater','noer','ra'].map(k=>DDB.draft.load(k))")==other
    assert not errors,errors
    p.close()


with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    for lang in ['en','it','zh']:
        exercise(browser,os.environ['TEST_URL'],lang)
    if os.environ.get('TEST_EXAM_URL'):
        exercise(browser,os.environ['TEST_EXAM_URL'],exam=True)
    browser.close()
    print('PASS designER rename impact, references, cancel, delete and undo, independent tools and locales')
