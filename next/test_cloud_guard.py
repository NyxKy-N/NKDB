"""Reject a stale WebDAV start-from-cloud selection in a disposable browser profile."""
import os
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
            assert req.headers['if-match']=='"1"'
            headers["ETag"]='"2"'
            route.fulfill(status=200,headers=headers,json={
                "format":"deepDB/2","name":"Server","data":{"notes":{"text":"other version"}}})
        else:
            raise AssertionError(req.method)
    p.route("https://dav.invalid/**",dav)
    p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
    p.goto(base+"#/tools/projects")
    panel=p.locator(".nk-section").filter(has=p.locator("input[type=url]"))
    panel.locator("summary").click()
    for i,x in enumerate(["QA","https://dav.invalid/files/","","user","FAKE_PASSWORD"]):
        panel.locator("input").nth(i).fill(x)
    panel.get_by_text("Connect and list",exact=True).click()
    p.evaluate("WS.save('notes',{text:'local'})")
    panel.get_by_text("Start from cloud · demo.nkdb",exact=True).click()
    p.locator('dialog.ws-dialog.nk-confirm button[value="ok"]').click()
    panel.locator("[data-sync-state]").get_by_text("Cloud conflict").wait_for()
    assert p.evaluate("WS.get('notes').text==='local'")
    assert not errors,errors
    print("PASS DAV ignored If-Match, refused unconfirmed cloud revision")
    b.close()
