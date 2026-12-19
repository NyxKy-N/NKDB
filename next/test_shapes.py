"""Special ER shapes and interrupted gestures in both card editors."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(viewport={"width": 1500, "height": 920}, service_workers="block")
    page.set_default_timeout(10000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def go(tool):
        page.goto(os.environ["TEST_URL"] + "#/tools/" + tool)
        page.wait_for_selector("body[data-route=" + tool + "] .view-tool")

    def cancel(selector):
        card = page.locator(selector).first
        card.wait_for()
        card.evaluate("""n=>{
          const fire=(type,x)=>n.dispatchEvent(new PointerEvent(type,
            {bubbles:true,pointerId:77,button:0,clientX:x,clientY:100}))
          const pos=()=>n.getBoundingClientRect().x
          const x=pos()
          fire('pointerdown',100)
          fire('pointermove',140)
          if(Math.abs(pos()-x-40)>2)throw Error('wrong scale '+(pos()-x))
          fire('pointercancel',140)
          if(Math.abs(pos()-x)>1)throw Error('cancel failed '+(pos()-x))
        }""")

    go("er")
    page.locator("[data-act=add-entity]").first.click()
    page.locator('#erTabInsp input[data-bind*="weak"]').check(force=True)
    page.mouse.move(2, 2)
    page.wait_for_selector("#erNodes .weak[data-raster]", state="attached")
    page.locator("[data-act=add-attr-sel]").first.click()
    page.locator('#erTabInsp input[data-bind*="key"]').first.check(force=True)
    page.mouse.move(2, 2)
    page.wait_for_selector("#erAttrNodes .is-partial[data-raster]", state="attached")
    go("noer")
    page.locator("[data-act=add-col]").first.click()
    cancel(".noer-node")
    go("ra")
    page.locator("[data-kind=relation]").first.click()
    page.locator("#raCanvas").hover(position={"x": 20, "y": 45})
    page.mouse.wheel(0, 100)
    page.wait_for_function("document.querySelector('#raNodes .ra-node')?.offsetWidth>0")
    cancel(".ra-node")
    assert not errors, errors
    print("PASS weak entity, partial key, noER and designQT drag cancellation")
    browser.close()
