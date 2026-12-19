"""Exercise the local version list after closing and reopening the Vue panel."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    page=browser.new_page(service_workers='block')
    page.set_default_timeout(12000)
    errors=[]
    page.on("pageerror", lambda e:errors.append(str(e)))
    page.goto(os.environ["TEST_URL"]+'#/tools/projects')
    page.wait_for_selector('#sort')
    page.evaluate("""async()=>{
      WS.save('notes',{text:'first'})
      await WS.snapshot('A < B & 示例')
      WS.save('notes',{text:'second'})
    }""")
    box=page.locator('.ws-active details.ws-versions').first
    for _ in range(2):
        box.locator('summary').first.click()
        box.locator('section b').first.wait_for()
        assert box.locator('section b').first.text_content()=='A < B & 示例'
        button=box.locator('[data-do^="diff:"]').first
        for _ in range(2):
            button.click()
            diff=box.locator('[data-diff] pre').first
            value=diff.text_content()
            assert 'first' in value and 'second' in value
            button.click()
            diff.wait_for(state="detached")
        box.locator('summary').first.click()
        box.locator('section').first.wait_for(state="detached")
    assert not errors,errors
    browser.close()
    print("PASS literal labels, history reopen and repeated comparison")
