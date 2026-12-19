"""Exercise conditional WebDAV autosave in a disposable browser profile."""
import os
import json
from playwright.sync_api import sync_playwright

base=os.environ["TEST_URL"]
with sync_playwright() as pw:
    b=pw.chromium.launch(channel="chrome")
    ctx=b.new_context(service_workers="block")
    p=ctx.new_page()
    p.set_default_timeout(6500)
    errors=[]
    p.on("pageerror",lambda e: errors.append(str(e)))
    p.on("dialog",lambda d:d.accept())
    puts=[]
    def dav(route):
        req=route.request
        headers={"access-control-allow-origin":base.rstrip("/"),"access-control-allow-headers":"*",
            "access-control-allow-methods":"PROPFIND, PUT, GET","access-control-expose-headers":"ETag"}
        headers["access-control-allow-headers"]="authorization, depth, content-type, if-match, if-none-match"
        if req.method=="OPTIONS":
            route.fulfill(status=204,headers=headers)
        elif req.url.endswith('.nkversion'):
            route.fulfill(status=404 if req.method=='GET' else 201,headers=headers)
        elif req.method=="PROPFIND":
            route.fulfill(status=207,headers=headers,body='<d:multistatus xmlns:d="DAV:"><d:response><d:href>/files/demo.nkdb</d:href><d:getetag>"1"</d:getetag></d:response></d:multistatus>')
        elif req.method=='GET':
            route.fulfill(status=304,headers=headers)
        else:
            puts.append((req.headers["if-match"],json.loads(req.post_data)))
            headers["ETag"]='"%s"'%(len(puts)+1)
            route.fulfill(status=412 if len(puts)==3 else 204,headers=headers)
    p.route("https://dav.invalid/**",dav)
    p.goto(base+"#/tools/projects")
    panel=p.locator(".nk-section").first
    panel.locator("summary").click()
    for i,x in enumerate(["QA","https://dav.invalid/files/","","user","FAKE_PASSWORD"]):
        panel.locator("input").nth(i).fill(x)
    panel.get_by_text("Connect and list",exact=True).click()
    panel.get_by_text("Auto-sync · demo.nkdb",exact=True).click()
    state=panel.locator("[data-sync-state]")
    state.get_by_text("Synced").wait_for()
    ctx.set_offline(True)
    p.wait_for_function("!navigator.onLine")
    p.evaluate("WS.save('notes',{text:'offline'})")
    p.wait_for_timeout(1750)
    assert len(puts)==1
    ctx.set_offline(False)
    state.get_by_text("Synced").wait_for()
    assert len(puts)==2 and puts[1][1]["data"]["notes"]["text"]=="offline"
    p.evaluate("WS.save('notes',{text:'conflict'})")
    state.get_by_text("Cloud conflict").wait_for()
    p.evaluate("WS.save('notes',{text:'local edit'})")
    p.wait_for_timeout(1700)
    assert [tag for tag,_ in puts]==['"1"','"2"','"3"']
    assert p.evaluate("WS.get('notes').text==='local edit' && !JSON.stringify(localStorage).includes('FAKE_PASSWORD')")
    assert not errors,errors
    print("PASS offline retry, ETag rotation, pause on 412, local recovery")
    b.close()
