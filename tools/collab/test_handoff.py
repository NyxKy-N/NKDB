"""Run with Playwright installed and a local deepDB server at TEST_URL."""

import os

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
    if os.getenv("CHANNEL") == "direct":
        p.add_init_script("""window.WebSocket = class extends WebSocket {
    constructor(url,...args) {
      if (String(url).includes('hivemq')) url='wss://127.0.0.1:1/';
      super(url,...args);
    }
  };""")
    if os.getenv("CHANNEL") == "relay":
        p.add_init_script("""window.WebSocket = class extends WebSocket {
    constructor(...args) {super(...args); window.testSocket=this;}
  };""")
    if os.getenv("CHANNEL") == "relay":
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


def role(p, value):
    p.wait_for_function(
        'v=>document.querySelector("[data-act=live]").dataset.host===v',
        arg=str(value).lower(),
        timeout=26000,
    )


def leave(p):
    act(p, "live")
    p.locator(".collab-panel button").nth(1).click()


h = page("H", url)
act(h, "add-entity")
act(h, "live")
link = h.locator(".collab-panel input[readonly]").input_value()
h.locator(".collab-panel button").last.click()
a = page("A", link)
wait(a, 1)
c = page("C", link)
wait(c, 1)
role(h, True)
role(a, False)
role(c, False)
c.wait_for_timeout(3200)
leave(h)
role(a, True)
role(c, False)
act(a, "add-entity")
wait(c, 2)
act(c, "add-entity")
wait(a, 3)
print("Host transferred and edits synced")
if os.getenv("SLOW_RETURN"):
    h.context.set_offline(True)
    act(h, "live")
    h.wait_for_selector("[data-edit-name]")
    h.context.set_offline(False)
else:
    act(h, "live")
wait(h, 3)
role(h, False)
assert names(h) == names(c) == names(a)
act(h, "add-entity")
wait(c, 4)
wait(a, 4)
print("Creator rejoined")
a.close()
role(c, True)
role(h, False)
act(c, "add-entity")
wait(h, 5)
h.reload()
wait(h, 5)
role(h, False)
role(c, True)
assert names(c) == names(h)
print("PASS: abrupt loss, takeover and reload")
b.close()
