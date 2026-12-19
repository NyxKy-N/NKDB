"""Run with Playwright installed and a local deepDB server at TEST_URL."""

import os
import time

from playwright.sync_api import sync_playwright

w = sync_playwright().start()
b = w.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
url = os.getenv("TEST_URL", "http://127.0.0.1:8832/") + "#/tools/er"


def page(n, link, relay=False):
    p = b.new_page(viewport={"width": 1480, "height": 900})
    p.set_default_timeout(16000)
    p.on("dialog", lambda d: (print(n, "dialog", d.message[:55]), d.accept()))
    p.on("pageerror", lambda e: print(n, "ERR", e))
    p.on(
        "console",
        lambda m: (
            print(n, m.type, m.text[:130]) if m.type in ["error", "warning"] else None
        ),
    )
    p.add_init_script("localStorage.setItem('designerdb:v1:lang','en')")
    if n == "A":
        p.add_init_script("""window.WebSocket = class extends WebSocket {
    constructor(url,...args) {
      if (String(url).includes('hivemq')) url='wss://127.0.0.1:1/';
      super(url,...args);
    }
  };""")
    if relay:
        p.add_init_script("""window.WebSocket = class extends WebSocket {
    constructor(...args) {super(...args); window.testSocket=this;}
  };""")
    if relay:
        p.route(
            "**/peerjs.min.js",
            lambda route: route.fulfill(
                body="window.Peer=null;", content_type="application/javascript"
            ),
        )
    if os.getenv("DDB_TEST_PORT") and (os.getenv("CHANNEL") == "relay" or n != "A"):
        port = int(os.environ["DDB_TEST_PORT"])
        p.add_init_script(
            """window.WebSocket=class extends WebSocket {
          constructor(url,...args){
            super(String(url).includes('hivemq')?'ws://127.0.0.1:TEST_PORT':url,...args);
            if(String(url).includes('hivemq'))window.testSocket=this
          }
        }""".replace("TEST_PORT", str(port))
        )
    p.goto(link, wait_until="domcontentloaded")
    return p


def act(p, a):
    p.locator("[data-act=" + a + "]:visible").first.click()


def names(p):
    return p.locator("[data-edit-name]").all_text_contents()


def wait(p, n):
    p.wait_for_function(
        'n=>document.querySelectorAll("[data-edit-name]").length===n', arg=n
    )
    print(len(names(p)), p.locator("[data-act=live]").get_attribute("title"))


h = page("H", url)
act(h, "add-entity")
act(h, "live")
link = h.locator(".collab-panel input[readonly]").input_value()
h.locator(".collab-panel button").last.click()
start = time.monotonic()
a = page("A", link)
wait(a, 1)
print("direct join", time.monotonic() - start)
start = time.monotonic()
c = page("C", link, True)
wait(c, 1)
print("relay join", time.monotonic() - start)
for p in [h, a, c]:
    act(p, "add-entity")
for p in [a, c, h]:
    wait(p, 4)
for i, p in enumerate([a, c]):
    p.locator("[data-edit-name]").nth(i).dispatch_event("dblclick")
    p.keyboard.type("Shared" + str(i))
    p.keyboard.press("Enter")
for p in [a, c, h]:
    p.wait_for_function(
        '()=>["Shared0","Shared1"].every(s=>[...document.querySelectorAll("[data-edit-name]")].some(e=>e.textContent===s))'
    )
    print("merged", len(names(p)))
act(c, "undo")
h.wait_for_function(
    '()=>![...document.querySelectorAll("[data-edit-name]")].some(e=>e.textContent==="Shared1")'
)
print("undo", len(names(h)))
assert len(names(h)) == 4 and "Shared0" in names(h) and "Shared1" not in names(h)
assert a.evaluate('typeof Peer !== "undefined"')
assert c.evaluate("window.Peer===null")
c.context.set_offline(True)
c.evaluate("window.testSocket.close()")
act(c, "add-entity")
act(h, "add-entity")
c.wait_for_timeout(800)
c.context.set_offline(False)
for p in [c, h, a]:
    wait(p, 6)
assert names(c) == names(h) == names(a)
print("reconnect OK")
act(h, "live")
h.locator(".collab-panel button").nth(1).click()
# Leaving no longer closes the room or restores other people's drafts.
for p in [c, a]:
    assert len(names(p)) == 6
print("PASS")
b.close()
