"""Verify optional checks, preview, undo and schema compatibility with NKDB 3."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block", viewport={"width": 1500,"height":920})
    page.set_default_timeout(10000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(os.environ["TEST_URL"] + "#/about")
    page.wait_for_function("()=>location.hash==='#/changelog' && typeof window.WS?.save==='function'")
    page.evaluate("""() => {
      const sample={name:'Review',entities:[
        {id:'a',name:' A ',x:40,y:100,attributes:[{id:'keyA',name:'id',key:true,type:'INT'}],fks:[]},
        {id:'b',name:'SELECT',x:550,y:115,attributes:[{id:'keyB',name:'id',key:true,type:'INT'}],fks:[]}
      ],relationships:[0,1].map(i=>({id:'r'+i,name:'Contains',x:300,y:100+170*i,attributes:[],
        participants:['a','b'].map((entityId,n)=>({id:'p'+i+n,entityId,min:1,max:n?'N':'1',role:''}))})),isas:[]}
      if(!WS.save('er',{model:sample,view:{s:1,x:0,y:0}}))throw Error('save')
      location.hash='#/tools/er'
    }""")
    page.locator('#erTabs [data-tab=checks]').click()
    checks=page.locator('#erTabChecks')
    assert 'SQL identifier' in checks.locator('.check-list').inner_text()
    assert 'Same name' in checks.locator('.check-list').inner_text()
    checks.locator('details').first.locator('summary').click()
    checks.locator('[data-check-rule=names]').uncheck()
    assert 'SQL identifier' not in checks.locator('.check-list').inner_text()
    checks.locator('[data-check-rule=names]').check()
    preview=checks.locator('[data-review-renames]')
    preview.locator('summary').click()
    name=page.locator('#erNodes [data-node=a] [data-edit-name]')
    assert name.text_content()==' A '
    preview.locator('button').click()
    assert name.text_content()=='A'
    page.locator('[data-act=undo]').first.click()
    assert name.text_content()==' A '
    # Keep the application running its own implementation. Load the frozen
    # implementation into a separate context solely for a differential oracle.
    frame=browser.new_page(service_workers="block")
    frame.goto(os.environ["TEST_URL"] + "#/about")
    frame.wait_for_function("()=>location.hash==='#/changelog' && typeof window.WS?.save==='function'")
    frame.evaluate("window.ERSCHEMA=null")
    frame.add_script_tag(path=str(Path(__file__).resolve().parents[1]/"assets/js/er-schema.js"))
    assert frame.evaluate("typeof window.ERSCHEMA?.checks==='function'")
    sample=page.evaluate("WS.get('er').model")
    for locale in ("en","it","zh"):
        for weak in (False,True):
            sample['entities'][0]['weak']=weak
            derive="""([m,l])=>{document.documentElement.lang=l;return [ERSCHEMA.checks(m),ERSCHEMA.build(m)]}"""
            current=page.evaluate(derive,[sample,locale])
            expected=frame.evaluate(derive,[sample,locale])
            # NKDB 4 adds explicit referential actions, participant identity
            # for weak owners and a warning per total 1:N participation.
            refs=[c['fk'] for table in expected[1]['tables'] for c in table['columns'] if c['fk']]
            assert len(refs)==2
            for fk in refs:
                fk.update(onDelete='CASCADE',onUpdate='CASCADE')
                if fk['group']=='weak:r0:SELECT':
                    fk['group']='weak:r0:p01:SELECT'
            warning={
                'en':'1:N relationship "Contains": total participation (min=1) on the many-side "SELECT" cannot be enforced by SQL FKs alone (use a trigger or application check).',
                'it':'Relazione 1:N "Contains": la partecipazione totale (min=1) sul lato N "SELECT" non può essere garantita dalle sole FK SQL (usa un trigger o controllo applicativo).',
                'zh':'1:N 关系「Contains」中多端「SELECT」为完全参与 (min=1)，仅靠 A 上的 SQL 外键无法强制保证（需触发器或应用校验）。'
            }
            expected[1]['warnings'].extend([warning[locale]]*(1 if weak else 2))
            assert current==expected,(locale,weak,current[1]['warnings'])
    assert not errors,errors
    browser.close()
    print("PASS optional checks, rename preview and undo, six legacy schema comparisons")
