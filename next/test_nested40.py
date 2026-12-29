import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    with pw.chromium.launch(channel='chrome') as browser:
        page=browser.new_page()
        page.set_default_timeout(4000)
        page.goto(os.environ['TEST_URL']+'#/about')
        page.wait_for_selector('.release-page')
        page.evaluate('''() => {
          const open=(i,origin)=> {
            DDB.ui.modal({origin,title:String(i),body:'<button id="open'+i+'">Next</button>'})
            const node=document.getElementById('open'+i)
            node.onclick=()=>open(i+1,node)
          }
          open(1)
        }''')
        for level in (1,2):
            page.locator('#open'+str(level)).click()
            page.wait_for_function('n=>document.querySelectorAll("#modalHost [inert]").length===n',arg=level)
        for level in (2,1,0):
            page.keyboard.press('Escape')
            page.wait_for_function('n=>document.querySelectorAll("#modalHost .modal").length===n',arg=level)
            if level:
                page.wait_for_function('n=>document.activeElement.id==="open"+n',arg=level)
        assert not page.locator('#modalHost [inert]').count()
