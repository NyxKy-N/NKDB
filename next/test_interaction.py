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
    assert not errors, errors
    browser.close()
    print("PASS active canvas selection, drag, rename and cancel")
