"""Regression coverage for retained editor nodes and selection after undo."""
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
    # A blank first document keeps only a placeholder. Do not allocate
    # the full DPR-sized node texture until there is something to draw.
    assert page.locator('.nk-node-sheet').evaluate('c=>c.width*c.height<=300*150')
    page.locator('[data-act=add-entity]').first.click()
    page.wait_for_function("document.querySelector('.nk-node-sheet').width>300")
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
    # During IME conversion browsers may emit Enter without isComposing.
    editor=page.locator('#erNodes [contenteditable=true]')
    editor.evaluate("""el=>{
      el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))
      el.textContent='课程信息'
      el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))
      if(!el.isContentEditable)throw Error('committed during composition')
      el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))
    }""")
    page.keyboard.press('Enter')
    assert page.locator('.er-entity-name').first.inner_text()=='课程信息'
    page.locator('.er-entity-name').first.dblclick()
    page.keyboard.press('Escape')
    page.evaluate("""()=>{
      const origin=document.querySelector('[data-act=add-entity]')
      origin.focus()
      DDB.ui.modal({title:'Focus',body:'<button tabindex="-1">skip</button><div contenteditable="true">editable</div><div inert><button>inert</button></div>'})
    }""")
    page.keyboard.press('Shift+Tab')
    assert page.evaluate('document.activeElement.isContentEditable')
    page.keyboard.press('Tab')
    assert page.evaluate("document.activeElement.hasAttribute('data-close')")
    page.keyboard.press('Escape')
    assert page.evaluate("document.activeElement.dataset.act==='add-entity'")
    assert not errors,errors
    print('PASS retained attribute rename, add, undo, redo, raster')
    browser.close()
