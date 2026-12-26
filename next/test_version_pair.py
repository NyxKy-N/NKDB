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
    pair=box.locator("[data-version-pair]")
    pair.locator("summary").click()
    pair.locator("button").first.click()
    pair.locator("[data-change]").first.wait_for()
    assert "alpha" in pair.inner_text() and "beta" in pair.inner_text() and "gamma" not in pair.inner_text()
    p.evaluate('''()=>{
      window.pairFocus=document.querySelector('[data-version-pair] button')
      window.pairRow=document.querySelector('[data-pair-output] [data-change]')
      window.versionCount=document.querySelectorAll('.ws-active .ws-versions section').length
      pairFocus.focus()
    }''')
    p.keyboard.press('Control+s')
    p.wait_for_function("document.querySelectorAll('.ws-active .ws-versions section').length>versionCount")
    assert p.evaluate("pairRow.isConnected&&pairFocus===document.activeElement&&document.querySelector('[data-version-pair]').open")
    assert 'alpha' in pair.inner_text() and 'beta' in pair.inner_text()
    pair.locator("button").nth(1).click()
    dlg=p.locator(".ws-compare")
    dlg.locator("select").select_option("split")
    dlg.locator("input[type=checkbox]").check()
    dlg.locator("li button[type=button]").first.click()
    p.wait_for_function("""()=>[...document.querySelectorAll(".ws-compare canvas")].filter(c=>c.clientWidth>0&&c.dataset.drawn==="1"&&c.getContext("2d").getImageData(0,0,c.width,c.height).data.some(x=>x)).length===2""")
    dlg.locator('select').select_option('wipe')
    divider=dlg.get_by_role('slider')
    divider.press('ArrowRight')
    assert divider.get_attribute('aria-valuenow')=='55'
    area=dlg.locator('.ws-graph').bounding_box()
    divider.hover()
    p.mouse.down()
    p.mouse.move(area['x']+area['width']*.25,area['y']+area['height']*.5)
    p.mouse.up()
    assert abs(int(divider.get_attribute('aria-valuenow'))-25)<=1
    assert dlg.locator('canvas').evaluate_all("els=>els.every(e=>getComputedStyle(e).clipPath!=='none')")
    dlg.locator("header button.nk-close").click()
    box.locator('section:has([data-do^="diff:"])').filter(has_text='beta').first.locator('[data-do^="diff:"]').click()
    row=box.locator('[data-change]').filter(has_text='attr2').last
    row.locator("[data-jump]").click()
    p.locator('#erAttrNodes [data-attr-node].selected').first.wait_for()
    assert "gamma" in p.locator("#erNodes").text_content() and not errors,errors
    b.close()
    print("PASS saved revisions, split canvas, filters and field navigation")
