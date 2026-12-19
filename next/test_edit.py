"""Regression coverage for retained Vue nodes and selection after undo."""
import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    page=browser.new_page(service_workers='block',viewport={'width':1500,'height':920})
    page.set_default_timeout(12000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(os.environ['TEST_URL']+'#/tools/er')
    page.locator('#erCanvas').dblclick(position={'x':40,'y':60})
    assert page.locator('#erNodes [data-node]').count()==0
    page.locator('[data-act=add-entity]').first.click()
    add=page.locator('[data-act=add-attr-sel]').first
    add.click()
    page.wait_for_selector('#erAttrNodes [data-attr-node].selected')
    page.evaluate("window.originalAttr=document.querySelector('[data-attr-node]')")
    page.locator('#erAttrNodes .er-attr-name').first.dblclick()
    page.wait_for_selector('#erAttrNodes [contenteditable=true]')
    page.keyboard.type('CustomerId')
    page.locator('#erCanvas').click(position={'x':40,'y':60})
    assert page.locator('#erNodes [data-node]').count()==1
    page.locator('#erAttrNodes .er-attr-name').first.click()
    page.wait_for_function("originalAttr.textContent.includes('CustomerId')")
    add.click()
    page.wait_for_function("document.querySelectorAll('#erAttrNodes [data-attr-node]').length===2")
    assert page.evaluate("originalAttr.isConnected && !originalAttr.classList.contains('selected')")
    page.locator('[data-act=undo]').first.click()
    page.wait_for_function("document.querySelectorAll('#erAttrNodes [data-attr-node]').length===1")
    assert page.evaluate("originalAttr.isConnected && originalAttr.textContent.includes('CustomerId')")
    page.locator('[data-act=redo]').first.click()
    page.wait_for_function("document.querySelectorAll('#erAttrNodes [data-attr-node]').length===2")
    page.wait_for_selector('#erEdges[data-raster]',state='attached')
    page.locator('#erCanvas').click(position={'x':40,'y':60})
    page.wait_for_selector('#erNodes [data-raster]',state='attached')
    page.wait_for_selector('#erAttrNodes [data-raster]',state='attached')
    assert page.locator('#erTabInsp > .insp').count()==1
    assert page.locator('#erTabInsp input').count()==0
    assert page.evaluate("""()=>{
      const c=document.querySelector('.nk-node-sheet'), r=c.getBoundingClientRect()
      const n=document.querySelector('.er-entity').getBoundingClientRect()
      return c.getContext('2d').getImageData((n.x+n.width/2-r.x)*c.width/r.width,(n.y+10-r.y)*c.height/r.height,1,1).data[3]>0
    }""")
    page.locator('.er-entity-name').first.dblclick()
    page.wait_for_selector('#erNodes [contenteditable=true]')
    page.keyboard.press('Escape')
    assert not errors,errors
    print('PASS retained attribute rename, add, undo, redo, raster')
    browser.close()
