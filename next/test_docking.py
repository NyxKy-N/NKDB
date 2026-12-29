"""Classroom desktop layout controls keep each tool independent."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    page=browser.new_page(viewport={'width':1440,'height':920},service_workers='block',reduced_motion='reduce')
    page.set_default_timeout(6000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    def visit(tool):
        page.goto(os.environ['TEST_URL']+'#/tools/'+tool)
        page.wait_for_selector('body[data-route='+tool+'] .nk-grab')
    def menu(id):
        page.locator('.nk-layout-open').click()
        page.locator('[data-dock='+id+']').click()
    visit('er')
    left=page.locator('.tool-left')
    right=page.locator('.tool-right')
    canvas=page.locator('.tool-canvas')
    handle=left.locator('.nk-grab')
    before=canvas.bounding_box()['width']
    handle.click()
    page.wait_for_selector('.nk-floating')
    assert canvas.bounding_box()['width']>before+170
    # Insets are relative to the grid content box. Reapplying offsets used
    # to accumulate the grid's 10px/8px padding each time the pointer lifted.
    start=handle.bounding_box()
    x,y=start['x']+16,start['y']+10
    page.mouse.move(x,y)
    page.mouse.down()
    positions=[]
    for dy in (30,280,30):
        page.mouse.move(x+92,y+dy)
        page.evaluate("()=>new Promise(r=>requestAnimationFrame(r))")
        positions.append(left.bounding_box())
    page.mouse.up()
    end=left.bounding_box()
    assert abs(end['x']-positions[-1]['x'])<=1 and abs(end['y']-positions[-1]['y'])<=1
    assert abs(positions[0]['y']-positions[2]['y'])<=1
    assert all(abs(r['height']-end['height'])<=1 for r in positions)
    handle.press('ArrowRight')
    x=left.bounding_box()['x']
    page.reload()
    page.wait_for_selector('.nk-floating')
    assert abs(left.bounding_box()['x']-x)<=1
    page.set_viewport_size({'width':390,'height':820})
    page.wait_for_selector('.lb-collapsed')
    assert not handle.is_visible()
    page.set_viewport_size({'width':1440,'height':920})
    page.wait_for_selector('.nk-floating')
    handle.press('Escape')
    page.wait_for_selector('.nk-floating',state='detached')
    b=handle.bounding_box()
    page.mouse.move(b['x']+8,b['y']+8)
    page.mouse.down()
    page.mouse.move(1410,350,steps=6)
    page.mouse.up()
    page.wait_for_selector('.nk-swapped')
    assert left.bounding_box()['x']>right.bounding_box()['x']
    menu('focus')
    assert not left.is_visible() and not right.is_visible()
    menu('reset')
    assert left.bounding_box()['x']<right.bounding_box()['x']
    for tool in ('translater','ra','noer'):
        visit(tool)
        assert not page.locator('.nk-floating').count()
        page.locator('.nk-grab').first.click()
        page.wait_for_selector('.nk-floating')
        menu('reset')
        page.wait_for_selector('.nk-floating',state='detached')
    assert not errors,errors
    browser.close()
    print('PASS floating, desktop reload, compact isolation, keyboard dock, drag swap, focus and reset')
