"""Compatibility with a host that grants live edits only to 81 requests."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    p = browser.new_page(service_workers='block')
    p.set_default_timeout(6000)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script("window.RTCPeerConnection=undefined;window.prompt=()=> 'Guest';window.alert=()=>{}")
    p.route("**/assets/js/sync.min.js*", lambda route: route.fulfill(
        content_type="application/javascript",
        body="window.startCollab=ui=>{window.guest=ui;return new Promise(()=>{})}"))
    p.goto(os.environ["TEST_URL"] + "#/tools/er?join=" + "a"*32 + "." + "b"*32)
    p.wait_for_function("window.guest")
    p.evaluate("""() => {
        window.tile={nodes:[[40,40,'preview']],edges:[],total:2500,links:0}
        window.requests=[]
        guest.overview(tile,(x,y,id)=>requests.push(id))
    }""")
    p.locator('.nk-room-preview canvas').press('ArrowRight')
    p.wait_for_function("requests.length===1")
    assert p.evaluate("requests[0]>>>8") == 0x4e4b82
    p.evaluate("guest.tile({...tile,names:[['e','preview']],requestId:requests[0]})")
    p.wait_for_function("requests.length>=2")
    assert p.evaluate("requests[1]>>>8") == 0x4e4b81
    p.evaluate("""guest.tile({...tile,names:[['e','preview']],requestId:requests[1],
        rename:async(id,name)=>{window.saved=[id,name];return true}})""")
    assert not p.locator("[data-live-link]").is_visible()
    p.locator(".nk-room-preview input").fill("Updated")
    p.locator("[data-live-rename]").click()
    assert p.evaluate("saved") == ["e","Updated"]
    # Lose a full retry sequence. The refresh button must not remain blocked.
    p.locator('.nk-room-preview canvas').press('ArrowRight')
    p.wait_for_function("requests.length>=3")
    p.wait_for_timeout(1150)
    count = p.evaluate('requests.length')
    p.locator('[data-queue-entity] + button').click()
    p.wait_for_function('n=>requests.length>n',arg=count,timeout=900)
    assert not errors,errors
    browser.close()
print("PASS v6 region downgrade, delayed replies and manual retry")
