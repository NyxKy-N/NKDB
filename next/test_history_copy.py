"""Two historical revisions, synchronized Canvas comparison and stable-ID jump."""
import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    b=pw.chromium.launch(channel="chrome")
    p=b.new_page(service_workers="block",viewport={"width":1450,"height":920})
    p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
    p.set_default_timeout(12000)
    errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    p.goto(os.environ["TEST_URL"]+"#/tools/projects")
    p.wait_for_selector("#sort")
    p.evaluate("""async()=>{
      for(const [i,name] of ["alpha","beta","gamma"].entries()){
        WS.save("er",{model:{name:"History",entities:[{id:"node",name,x:200*i,y:50,attributes:[{id:"a",name:"attr"+i}],fks:[]}],relationships:[],isas:[]}})
        if(i!==2)await WS.snapshot(name)
      }
    }""")
    box=p.locator(".ws-active details.ws-versions").first
    box.locator("summary").first.click()
    row=box.locator('section:has([data-do^="versionCopy:"])').filter(has_text='beta').first
    btn=row.locator('[data-do^="versionCopy:"]')
    original=p.evaluate('WS.id')
    btn.click()
    p.locator('dialog[open] input').first.wait_for()
    p.keyboard.press('Escape')
    p.locator('dialog[open]').wait_for(state='detached')
    assert p.evaluate('WS.list().length')==1
    btn.click()
    p.locator('dialog[open] input').first.fill('Recovered version')
    p.keyboard.press('Enter')
    p.wait_for_function('WS.list().length===2')
    p.reload()
    p.wait_for_selector('#sort')
    assert p.evaluate('WS.id')==original
    assert p.evaluate("WS.get('er').model.entities[0].name")=='gamma'
    assert p.evaluate("async()=>{const copy=WS.list().find(p=>p.name==='Recovered version');return (await WS.readProject(copy.id)).data.er.model.entities[0].name}")=='beta'
    assert not errors,errors
    b.close()
    print('PASS cancel, restore separate copy, preserve active project on reload')
