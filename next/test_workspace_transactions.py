from playwright.sync_api import sync_playwright
import os
base=os.getenv("TEST_URL","http://localhost:4174/").rstrip("/")+"/#/tools/projects"
with sync_playwright() as pw:
    with pw.chromium.launch(channel="chrome") as browser:
        ctx=browser.new_context(service_workers="block",reduced_motion="reduce",viewport={"width":1440,"height":900})
        ctx.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','en')""")
        errors=[]
        def tab():
            p=ctx.new_page()
            p.set_default_timeout(15000)
            p.on("pageerror",lambda e: errors.append(str(e)))
            p.on("console",lambda m:errors.append(m.text[:100]) if m.type=="error" else None)
            p.goto(base)
            p.wait_for_selector("#sort")
            p.wait_for_selector("[data-shared-view]",state="detached")
            return p
        p=tab()
        # No catalogue exists on a fresh install. Reading it twice must not
        # change the revision while the user is reviewing the copy.
        first=p.evaluate("WS.current().updated")
        p.evaluate("new Promise(resolve=>requestAnimationFrame(resolve))")
        assert p.evaluate("WS.current().updated")==first
        target=p.evaluate("""async()=>{const r=WS.registry;const a=r.add('Alpha');const b=r.add('Beta');r.add('Gamma');r.change(b,{favorite:true});await WS.create('AuditSource',{data:{notes:{text:'isolated'}}},false);return a}""")
        p.reload()
        p.wait_for_selector("#sort")
        p.locator(".nk-space-trigger").click()
        dialog=p.locator("dialog.nk-spaces-dialog")
        dialog.wait_for()
        def order():return dialog.locator("section strong").all_text_contents()
        print("initial",order())
        alpha=dialog.locator("section").filter(has_text="Alpha")
        alpha.locator("summary").click()
        alpha.get_by_role("button",name="Move down",exact=True).click()
        p.wait_for_function("WS.registry.spaces()[3].name==='Alpha'")
        assert order()[-2:]==["Gamma","Alpha"],order()
        print("after Alpha down",order(),"raw",p.evaluate("WS.registry.spaces().map(s=>s.name)"))
        p.keyboard.press("Escape")
        dialog.wait_for(state="detached")
        card=p.locator("[data-card]").filter(has_text="AuditSource").first
        card.locator(".nk-manage summary").click()
        card.locator('[data-do^="duplicate:"]').click()
        dialog.wait_for()
        dialog.locator("select").evaluate("(el,id)=>{el.value=id;el.dispatchEvent(new Event('change',{bubbles:true}))}",target)
        q=tab()
        q.evaluate("id=>WS.registry.change(id,{deleted:true})",target)
        print("stale dialog",dialog.count(),"deleted",p.evaluate("id=>WS.registry.spaces().find(x=>x.id===id).deleted",target))
        assert dialog.count()==1
        duplicate=dialog.get_by_role("button",name="Duplicate project",exact=True)
        duplicate.click()
        p.wait_for_function("!document.querySelector('dialog.nk-spaces-dialog button.primary')?.disabled")
        assert dialog.is_visible()
        assert p.evaluate("id=>WS.registry.projects(id).length",target)==0
        p.keyboard.press("Escape")
        dialog.wait_for(state="detached")
        print("PASS stale destination blocked")
        p.reload()
        p.wait_for_selector("#sort")
        card.locator(".nk-manage summary").click()
        card.locator('[data-do^="duplicate:"]').click()
        duplicate.click()
        dialog.wait_for(state="detached")
        p.wait_for_function("WS.list().some(p=>p.name==='AuditSource (2)')")
        q.locator('[data-card]').get_by_text('AuditSource (2)',exact=True).first.wait_for()
        assert p.evaluate("async()=> (await WS.readProject(WS.list().find(p=>p.name==='AuditSource (2)').id)).data.notes.text")== 'isolated'
        print("PASS valid copy and second tab refresh")
        for a in p.locator('[data-card]').filter(has_text='AuditSource').all():
            a.locator('[data-pick]').check()
        p.locator('.nk-bulk').get_by_role('button',name='Trash',exact=True).click()
        p.locator('.nk-removal .btn--danger').click()
        p.wait_for_function("WS.list().filter(p=>p.deleted).length===2")
        p.locator('.nk-bulk').get_by_role('button',name='Undo trash',exact=False).click()
        p.wait_for_function("!WS.list().some(p=>p.deleted)")
        print("PASS batch trash and undo")
        copied=p.locator("[data-card]").filter(has_text="AuditSource (2)")
        copied.locator(".nk-manage summary").click()
        copied.locator('[data-do^="trash:"]').click()
        p.locator('.nk-removal .btn--danger').click()
        p.wait_for_function("WS.list().filter(p=>p.deleted).length===1")
        p.locator("#sort").select_option("trash")
        copied.locator('[data-do^="trash:"]').click()
        p.wait_for_function("!WS.list().some(p=>p.deleted)")
        print("PASS single trash and restore")
        p.evaluate("""()=>{
          const r=WS.registry, pid=WS.list().find(p=>p.name==='AuditSource').id
          r.change('local',{auto:false})
          WS.renameProject(pid,'AfterRename')
          r.plan([pid],r.spaces().find(s=>s.name==='Gamma').id)
          document.querySelector('.ws-shell>section>main').dispatchEvent(new Event('ws:committed'))
        }""")
        p.get_by_role('button',name='Confirm and save changes',exact=True).click()
        p.wait_for_function("WS.registry.plans().length===0")
        p.reload()
        p.wait_for_selector('#sort')
        assert p.evaluate("""async()=>{
          const r=WS.registry,p=r.projects(r.spaces().find(s=>s.name==='Gamma').id).find(x=>x.name==='AfterRename')
          return p&&(await WS.readProject(p.id)).data.notes.text==='isolated'
        }""")
        assert not errors,errors
        print("PASS rename, move and reopen")
