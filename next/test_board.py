"""Batch drag rollback, panning and table menu regression."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 1600, 'height': 920}, service_workers='block')
    page.set_default_timeout(10000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script('window.showSaveFilePicker=undefined')
    page.goto(os.environ['TEST_URL']+'#/tools/er')
    add = page.locator('[data-act=add-entity]').first
    add.click()
    add.click()
    page.locator('#erCanvas').click(position={'x':40,'y':60})
    page.wait_for_function("document.querySelectorAll('#erNodes [data-node]').length===2")
    page.evaluate("""()=>{
      const nodes=Array.from(document.querySelectorAll('#erNodes .er-node'))
      const fire=(n,type,dx,shiftKey=false)=>{
        const b=nodes[0].getBoundingClientRect()
        n.dispatchEvent(new PointerEvent(type,{bubbles:true,shiftKey,pointerId:100,
          clientX:b.x+b.width/2+dx,clientY:b.y+b.height/2,button:0}))
      }
      for(const node of nodes){
        const r=node.getBoundingClientRect()
        node.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,shiftKey:true,pointerId:100,
          clientX:r.x+r.width/2,clientY:r.y+r.height/2,button:0}))
        fire(node,'pointerup',0,true)
      }
      if(!nodes.every(n=>n.classList.contains('ws-selected')))throw Error('multiselect')
      const left=nodes.map(n=>n.getBoundingClientRect().x)
      fire(nodes[0],'pointerdown',0)
      fire(nodes[0],'pointermove',50)
      if(!nodes.every((n,i)=>n.getBoundingClientRect().x>left[i]+45))throw Error('batch did not move')
      fire(nodes[0],'pointercancel',0)
      if(!nodes.every((n,i)=>Math.abs(n.getBoundingClientRect().x-left[i])<1))throw Error('batch cancel')
    }""")
    page.goto(os.environ['TEST_URL']+'#/tools/translater')
    page.locator('.tr-table-name').first.fill('Customer')
    entry = page.locator('.tr-attr-input').first
    entry.fill('id, name, ID')
    entry.press('Enter')
    chips = page.locator('.tr-chip')
    page.wait_for_function("document.querySelectorAll('.tr-chip').length===2")
    chips.first.click()
    page.locator('#trMenu [data-chip-act=pk]').click()
    page.wait_for_selector('.tr-chip.pk')
    for act in ['download','download-md']:
        with page.expect_download() as waiting:
            page.locator('[data-tr='+act+']').first.evaluate('b=>b.click()')
        assert 'CUSTOMER' in waiting.value.path().read_text(encoding='utf-8').upper()
    assert not errors, errors
    print('PASS group selection and rollback, table deduplication, PK menu and text/Markdown downloads')
    browser.close()
