import os
from playwright.sync_api import sync_playwright

url = os.environ["TEST_URL"]
blocked = "() => !dispatchEvent(new Event('beforeunload', {cancelable:true}))"
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    context = browser.new_context()
    page = context.new_page()
    page.set_default_timeout(5000)
    page.goto(url + "#/tools/er")
    add = page.locator('[data-act="add-entity"]').first
    add.wait_for()
    page.wait_for_timeout(450)
    assert not page.evaluate(blocked), "empty editor"
    add.click()
    assert page.evaluate(blocked), "pending edit"
    assert page.evaluate("WS.get('er').model.entities.length") == 1
    dialogs = []
    def cancel(dialog):
        dialogs.append(dialog.type)
        dialog.dismiss()
    page.on("dialog", cancel)
    page.close(run_before_unload=True)
    page.wait_for_timeout(350)
    assert dialogs == ["beforeunload"], dialogs
    page.evaluate("WS.snapshot('manual')")
    assert not page.evaluate(blocked), "named version"
    page.reload()
    add.wait_for()
    assert page.evaluate("WS.get('er').model.entities.length") == 1
    assert not page.evaluate(blocked), "restored"
    assert not page.evaluate("""() => {
        const d = WS.get('er');
        WS.save('er', {...d,view:{x:10,y:15,k:1}});
        return !dispatchEvent(new Event('beforeunload',{cancelable:true}));
    }"""), "view only"
    assert page.evaluate("""() => {
        const d = WS.get('er');
        d.model.name = 'Saved model';
        if (!DDB.store.save('er', d.model.name, d.model) || WS.get('er').model.name !== d.model.name ||
            !dispatchEvent(new Event('beforeunload',{cancelable:true}))) return false;
        Storage.prototype.setItem = () => {throw Error('quota')};
        return !WS.save('er',{model:{name:'unwritten'}})
    }""")
    assert page.evaluate(blocked), "failed write"
    page.close()
    print("PASS Chrome beforeunload, immediate flush, named version, reload, view only and quota")
    switch = browser.new_page()
    switch.goto(url + '#/tools/er')
    switch.locator('[data-act="add-entity"]').first.click()
    switch.evaluate("WS.create('Second', {}, null).then(pid => WS.open(pid))")
    switch.wait_for_url('**/?project=*#/tools/er', timeout=5000)
    switch.wait_for_function("window.WS && WS.current().name === 'Second'")
    assert switch.evaluate("WS.readProject('local').then(p=>p.history[0].obj.data.er.model.entities.length)") == 1
    print("PASS snapshot before switching projects")
    browser.close()
