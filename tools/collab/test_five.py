"""Run with Playwright installed and a local deepDB server at TEST_URL."""

import os

from playwright.sync_api import sync_playwright

w = sync_playwright().start()
b = w.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
errors = []
url = os.getenv("TEST_URL", "http://127.0.0.1:8832/") + "#/tools/er"


def local_relay(page):
    if os.getenv("NKDB_LOOPBACK_PORT"):
        port = int(os.environ["NKDB_LOOPBACK_PORT"])
        page.add_init_script("""window.WebSocket = class extends WebSocket {
          constructor(url,...args) {
            super(String(url).includes('hivemq')?'ws://127.0.0.1:PORT':url,...args);
          }
        }""".replace("PORT", str(port)))


def page(n, link, relay=False):
    p = b.new_page(viewport={"width": 1480, "height": 900})
    local_relay(p)
    p.set_default_timeout(16000)
    p.on("dialog", lambda d: (print(n, "dialog", d.message[:55]), d.accept()))
    p.on("pageerror", lambda e: errors.append((n, e.name, e.message)))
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
    print(names(p), p.locator("[data-act=live]").get_attribute("title"))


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
h.evaluate(
    "token=>sessionStorage.setItem('ddb:vault',token)", os.environ["DEEPDB_TEST_TOKEN"]
)
act(h, "add-entity")
# Cursor names come from presence. Advertise the host's name before joining.
h.evaluate("()=>WS.set('nickname','Host')")
act(h, "live")
link = h.locator(".collab-panel input[readonly]").input_value()
h.wait_for_function(
    """() => document.querySelector("[data-act=live]").title.includes("Encrypted relay")""",
    timeout=60000,
)
h.locator(".collab-panel details:not([data-log]) > summary").click()
h.get_by_role("button", name="Read-only link").click()
h.wait_for_function(
    """() => document.querySelector(".collab-panel input[readonly]").value.includes("watch.html")"""
)
watch = h.locator(".collab-panel input[readonly]").input_value()
assert "watch.html" in watch
viewer = b.new_page()
local_relay(viewer)
viewer.goto(watch)
viewer.wait_for_function(
    '()=>document.querySelector("img").naturalWidth>0', timeout=14000
)
assert viewer.locator("nav button").count() == 0
h.get_by_role("button", name="Preview all four tools").click()
h.wait_for_function(
    "old=>document.querySelector('.collab-panel input[readonly]').value!==old", arg=watch
)
viewer.close()
viewer = b.new_page()
local_relay(viewer)
viewer.goto(h.locator(".collab-panel input[readonly]").input_value())
viewer.wait_for_selector("nav button")
for i in [1, 2, 3]:
    viewer.locator("nav button").nth(i).click()
    assert viewer.locator("pre").is_visible()
assert viewer.locator("input,textarea,[contenteditable]").count() == 0
print("viewer OK")
h.locator(".collab-panel button").last.click()
ps = [h]
for i in range(4):
    p = page(str(i), link)
    wait(p, 1)
    ps.append(p)
print("5 joined")
for p in ps:
    act(p, "add-entity")
for p in ps:
    wait(p, 6)
assert all(names(p) == names(h) for p in ps)
print("5 merged")
h.mouse.move(640, 525)
h.mouse.move(715, 520, steps=6)
for p in ps[1:]:
    cursor = p.locator(".board-cursors span").filter(has_text="Host").first
    try:
        cursor.wait_for()
    except Exception:
        if errors:
            raise AssertionError(errors)
        raise
    assert cursor.evaluate("el=>el.style.background !== ''")
assert not errors, errors
print("cursor OK")
h.wait_for_timeout(2000)
print("backup", h.locator("[data-act=live]").get_attribute("data-vault"))
assert h.locator("[data-act=live]").get_attribute("data-vault") == "Backup ✓"
for p in ps:
    p.close()
viewer.close()
q = b.new_page(viewport={"width": 1480, "height": 900})
q.on("pageerror", lambda e: errors.append(("recovery", e.name, e.message)))
local_relay(q)
q.on("dialog", lambda d: d.accept())
q.goto(url)
q.evaluate(
    "token=>sessionStorage.setItem('ddb:vault',token)", os.environ["DEEPDB_TEST_TOKEN"]
)
q.goto(link)
wait(q, 6)
assert not errors, errors
print("PASS: recovery from encrypted server after everyone leaves")
b.close()
