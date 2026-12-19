"""Concurrent DOM editing and offline recovery on localhost. No invite logging."""

import os

from playwright.sync_api import sync_playwright

base = os.environ["TEST_URL"]
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    errors = []

    def tab(url):
        p = b.new_context(
            viewport={"width": 1480, "height": 900}, service_workers="block"
        ).new_page()
        p.set_default_timeout(30000)
        p.on("dialog", lambda d: d.accept())
        p.on("pageerror", lambda e: errors.append(e.name))
        p.goto(url)
        return p

    h = tab(base + "#/tools/er")
    h.locator("[data-act=add-entity]").first.click()
    h.locator("[data-act=live]").click()
    invite = h.locator(".collab-panel input[readonly]").input_value()
    h.locator(".collab-panel button").last.click()
    a = tab(invite)
    selector = "[data-edit-name]"
    a.wait_for_selector(selector)
    h.wait_for_function(
        "document.querySelector('[data-act=live]').textContent.includes('2')"
    )
    for p in (a, h):
        p.locator(selector).first.dispatch_event("dblclick")
        p.keyboard.press("End")
    h.keyboard.type("X")
    a.wait_for_timeout(300)
    a.keyboard.type("Y")
    h.wait_for_timeout(300)
    h.keyboard.type("Z")
    for p in (a, h):
        p.keyboard.press("Enter")
    for p in (a, h):
        p.wait_for_function(
            "['X','Y','Z'].every(c=>document.querySelector('[data-edit-name]').textContent.includes(c))"
        )

    def name(p):
        return p.locator(selector).first.inner_text()

    assert name(a) == name(h)
    print("PASS concurrent typing")

    def down(p):
        p.locator(".er-entity").first.dispatch_event(
            "pointerdown", {"button": 0, "clientX": 200, "clientY": 200}
        )

    def move(p, x):
        p.evaluate(
            "x=>window.dispatchEvent(new PointerEvent('pointermove',{clientX:x,clientY:210}))",
            x,
        )

    def up(p):
        p.evaluate("window.dispatchEvent(new PointerEvent('pointerup'))")

    def pos(p):
        return p.locator(".er-entity").first.evaluate("el=>el.style.transform")

    x = pos(h)
    down(h)
    move(h, 258)
    a.wait_for_timeout(350)
    down(a)
    move(a, 100)
    up(a)
    assert pos(a) == x
    up(h)
    h.wait_for_timeout(1200)
    assert pos(a) == pos(h) and pos(h) != x
    print("PASS competing drag")
    saved = name(a)
    a.wait_for_timeout(800)
    context = a.context
    a.close()
    h.close()
    p = context.new_page()
    p.on("dialog", lambda d: d.accept())
    p.route("**/peerjs.min.js", lambda r: r.fulfill(body="window.Peer=null"))
    p.add_init_script(
        "window.WebSocket=class extends WebSocket{constructor(){super('ws://127.0.0.1:1')}}"
    )
    p.goto(invite)
    p.wait_for_selector(selector, timeout=14000)
    assert name(p) == saved
    print("PASS encrypted local restore without peers")
    assert not errors, errors
    b.close()
