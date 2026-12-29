"""Place models on a zoomed stage, preserving IDs and allowing cancellation."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome')
    p=b.new_page(service_workers='block',viewport={'width':1500,'height':920})
    p.set_default_timeout(9000)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
    p.goto(os.environ['TEST_URL']+'#/tools/er')
    p.locator('[data-act=add-entity]').first.click()
    p.locator('#erZoom select').select_option('75')
    p.locator('[data-board=tools]').click()
    p.get_by_text('Save selection',exact=True).click()
    field=p.locator('dialog[open] input:not([type=search])').last
    field.fill('Reusable')
    field.press('Enter')
    field.wait_for(state='detached')
    panel=p.locator('.nk-components')
    panel.locator('details [data-placement]').first.wait_for(state='attached')
    assert panel.locator('details [data-placement]').count()>0
    bounds=p.locator('#erCanvas').bounding_box()
    x,y=bounds['x']+bounds['width']*.75,bounds['y']+bounds['height']*.66
    def move(el):
        el.hover()
        p.mouse.down()
        p.mouse.move(x,y,steps=6)
        assert panel.get_attribute('data-placing') is not None
    button=panel.locator('[data-placement=Reusable]')
    move(button)
    p.keyboard.press('Escape')
    p.mouse.up()
    assert p.locator('#erNodes [data-node]').count()==1
    move(button)
    p.mouse.up()
    nodes=p.locator('#erNodes [data-node]')
    nodes.nth(1).wait_for()
    box=nodes.nth(1).bounding_box()
    assert abs(box['x']+box['width']/2-x)<3 and abs(box['y']+box['height']/2-y)<3,(box,x,y)
    panel.wait_for(state='detached')
    p.keyboard.press('Control+z')
    p.wait_for_function("document.querySelectorAll('#erNodes [data-node]').length===1")
    p.locator('[data-board=tools]').click()
    p.get_by_text('Components',exact=True).click()
    panel.get_by_text('Insert an ER template',exact=True).click()
    move(panel.locator('details[open] [data-placement]').first)
    p.mouse.up()
    p.wait_for_function("document.querySelectorAll('#erNodes [data-node]').length>1")
    ids=nodes.evaluate_all('ns=>ns.map(n=>n.dataset.node)')
    assert len(set(ids))==len(ids)
    assert p.locator('.er-rel svg').count()==0
    assert not errors,errors
    b.close()
    print('PASS component drag, cancellation, zoom, undo, template IDs, no relationship SVG')
