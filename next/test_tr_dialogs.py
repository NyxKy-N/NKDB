import os
from pathlib import Path
out=os.getenv('NKDB_EVIDENCE')
if out: Path(out).mkdir(parents=True,exist_ok=True)
from playwright.sync_api import sync_playwright
base=os.getenv('TEST_URL','http://localhost:4174/')
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    for lang in ['en','it','zh']:
        p=browser.new_page(service_workers='block',reduced_motion='reduce',viewport={'width':1024,'height':800})
        errors=[]
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.set_default_timeout(5500)
        p.add_init_script(f"localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','{lang}')")
        p.goto(base+'#/tools/er')
        p.wait_for_selector('#erCanvas')
        p.evaluate("""()=>{DDB.setSqlUnlocked(true)
          DDB.draft.save('translater',{model:null,tables:[{name:'',id:'t',attrs:['asddsad','B','C'].map(name=>({name,id:name,pk:false,fk:false}))}]})
        }""")
        p.goto(base+'#/tools/translater')
        dialog=p.locator('dialog.tr-model-dialog[open]')
        def check():
            for width in [390,539,1024,1440,1920]:
                p.set_viewport_size(dict(width=width,height=820))
                result=dialog.evaluate("""d=>{
                  const bounds=d.getBoundingClientRect()
                  const actions=[...d.querySelectorAll('.tr-dialog-actions button')]
                  return [d.scrollWidth-d.clientWidth,actions.every(b=>b.getBoundingClientRect().right<=bounds.right&&b.getBoundingClientRect().left>=bounds.left),d.querySelector('h2').textContent]
                }""")
                assert result[0]<=1 and result[1] and not result[2].startswith('·'),(lang,width,result)
        def themes():
            for dark,contrast in [(True,False),(True,True),(False,True),(False,False)]:
                p.evaluate("prefs=>{WS.set('prefs',prefs);WS.prefs()}",dict(dark=dark,contrast=contrast))
                check()
            p.emulate_media(forced_colors='active')
            check()
            p.emulate_media(forced_colors='none')
        p.locator('[data-tr-fds=t]').click()
        themes()
        if lang=='en' and out:
            dialog.screenshot(path=Path(out)/'fd-preview.png')
            p.set_viewport_size(dict(width=390,height=844))
            dialog.screenshot(path=Path(out)/'fd-mobile.png')
        dialog.locator('textarea').fill('asddsad → B')
        dialog.locator('.tr-dialog-actions button').nth(1).click()
        p.wait_for_function("document.querySelector('.tr-fd-dialog [role=status]').textContent.includes('⁺')")
        check()
        p.keyboard.press('Escape')
        dialog.wait_for(state='detached')
        p.locator('[data-tr-fds=t]').click()
        assert dialog.locator('textarea').input_value()==''
        dialog.locator('textarea').fill('asddsad → B')
        dialog.locator('.tr-dialog-actions button').last.click()
        dialog.wait_for(state='detached')
        p.wait_for_function("DDB.draft.load('translater').tables[0].dependencies?.[0]?.right[0]==='B'")
        p.locator('.tr-view-toggle').click()
        p.get_by_role('button',name={'en':'Settings','it':'Opzioni','zh':'设置'}[lang],exact=True).last.click()
        themes()
        if lang=='en' and out:
            dialog.screenshot(path=Path(out)/'field-preview.png')
            p.set_viewport_size(dict(width=390,height=844))
            dialog.screenshot(path=Path(out)/'field-mobile.png')
        assert dialog.locator('input[name=default]').bounding_box()['height']<60
        dialog.locator('[name=fkOn]').check()
        check()
        dialog.locator('[name=fkOn]').uncheck()
        dialog.locator('[name=comment]').fill('discard')
        dialog.locator('.tr-dialog-actions button').first.click()
        dialog.wait_for(state='detached')
        assert not p.evaluate("DDB.draft.load('translater').tables[0].attrs.some(a=>a._comment==='discard')")
        p.get_by_role('button',name={'en':'Settings','it':'Opzioni','zh':'设置'}[lang],exact=True).last.click()
        dialog.locator('[name=comment]').fill('probe')
        dialog.locator('button[type=submit]').click()
        dialog.wait_for(state='detached')
        p.wait_for_function("DDB.draft.load('translater').tables[0].attrs.some(a=>a._comment==='probe')")
        assert not errors,errors
        print('PASS',lang)
        p.close()
    browser.close()
