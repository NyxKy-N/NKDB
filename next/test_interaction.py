"""Exercise the active Canvas layer and its native text input at high DPI."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(viewport={"width": 1500, "height": 920}, device_scale_factor=2)
    page.set_default_timeout(7000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(os.environ["TEST_URL"] + "#/tools/er")
    page.locator("[data-act=add-entity]").first.click()
    node = page.locator("#erNodes .er-entity").first
    title = node.locator("[data-edit-name]")
    node.click()
    active = "#erNodes .er-entity.selected[data-raster]"
    page.wait_for_selector(active, state="attached")
    box = node.bounding_box()
    x, y = box["x"] + 15, box["y"] + 12
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 76, y + 41, steps=7)
    page.wait_for_selector(active, state="attached")
    page.mouse.up()
    page.wait_for_function("x=>document.querySelector('.er-entity').getBoundingClientRect().x>x+60", arg=box["x"])
    title.dblclick()
    page.wait_for_selector("[contenteditable=true]")
    page.keyboard.insert_text("Customer")
    page.keyboard.press("Enter")
    page.wait_for_function("()=>document.querySelector('.er-entity-name').textContent==='Customer'")
    title.dblclick()
    page.keyboard.insert_text("Discard")
    page.keyboard.press("Escape")
    assert title.inner_text() == "Customer"
    page.wait_for_selector(active, state="attached")
    # A different pointer must not finish the drag. Cancellation restores
    # both the data and the live transform without an undo entry.
    page.mouse.move(10, 10)
    origin = node.bounding_box()
    node.evaluate('''n=>{
        const fire=(event,id,x)=>n.dispatchEvent(new PointerEvent(event,
          {bubbles:true,pointerId:id,button:0,clientX:x,clientY:120}))
        fire('pointerdown',77,120)
        fire('pointermove',77,160)
        fire('pointerup',78,160)
        fire('pointermove',77,220)
    }''')
    assert node.bounding_box()['x'] > origin['x'] + 70
    page.evaluate("window.dispatchEvent(new PointerEvent('pointercancel',{pointerId:77}))")
    assert abs(node.bounding_box()['x'] - origin['x']) < 1
    page.locator('[data-act=add-attr-sel]').first.click()
    attr = page.locator('#erAttrNodes [data-attr-node]').first
    attr.wait_for()
    page.keyboard.press('Tab')
    attr.evaluate('''n=>{
        const fire=(event,x)=>n.dispatchEvent(new PointerEvent(event,
          {bubbles:true,pointerId:52,button:0,clientX:x,clientY:100}))
        const before=n.style.transform
        fire('pointerdown',100)
        fire('pointermove',135)
        if(n.style.transform===before)throw Error('attribute did not move')
        fire('pointercancel',135)
        if(n.style.transform!==before)throw Error('attribute not restored')
    }''')
    assert page.evaluate('''()=>{
      const sel={ntype:'entity',id:'root',attrOnly:true}
      const state={selected:sel,selectedAttr:'child'}
      const owner={attributes:[{id:'composite',children:[{id:'child'}]}]}
      const calls=[]
      const remove=()=>nkRecords.remove(state,()=>owner,()=>calls.push('node'),
        ()=>calls.push('field'),(k,id,parent,child)=>calls.push(parent+'/'+child))
      remove()
      owner.attributes=[]
      remove()
      nkRecords.normalize(state,()=>owner)
      remove()
      return !state.selected&&!state.selectedAttr&&calls.join()==='composite/child'
    }''')
    assert not errors, errors
    browser.close()
    print("PASS active canvas selection, drag, rename and cancel")
