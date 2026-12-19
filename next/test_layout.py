"""Appending an attribute must not move siblings or turn auto offsets into manual ones."""
import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    page=browser.new_page(service_workers='block',viewport={'width':1500,'height':920})
    page.set_default_timeout(12000)
    page.goto(os.environ['TEST_URL']+'#/tools/er')
    page.locator('[data-act=add-entity]').first.click()
    marks=page.locator('#erAttrNodes [data-attr-node]')
    def offsets():
        return marks.evaluate_all('els=>els.map(e=>e.style.transform)')
    before=[]
    for i in range(12):
        page.locator('[data-act=add-attr-sel]').first.click()
        after=offsets()
        assert len(set(after))==i+1 and before==after[:-1],(before,after)
        before=after
    page.locator('#erCanvas').click(position={'x':40,'y':60})
    # The initial empty workspace can still be visible during the draft debounce.
    page.wait_for_function("WS.get('er')?.model?.entities?.[0]?.attributes?.length===12")
    assert page.evaluate("WS.get('er').model.entities[0].attributes.every(a=>a.x==null&&a.y==null)")
    page.reload()
    page.wait_for_function("document.querySelectorAll('#erAttrNodes [data-attr-node]').length===12")
    assert before==offsets(),(before,offsets())
    print('PASS 12 stable automatic attributes and reload')
    browser.close()
