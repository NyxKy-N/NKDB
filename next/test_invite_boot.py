"""Cold guest entry must not draw or overwrite personal drafts before consent."""
import os
from playwright.sync_api import sync_playwright

base = os.environ["TEST_URL"] + "#/tools/er"
invite = base + "?join=" + "a"*32 + "." + "b"*32

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers='block')
    page.set_default_timeout(7000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script("""
        window.RTCPeerConnection=undefined
        window.prompt=()=>{
            window.consented=document.querySelectorAll('#erNodes .er-node').length
            return sessionStorage.decline ? null : 'Guest'
        }
        window.alert=()=>{}
    """)
    page.route("**/assets/js/sync.min.js", lambda route: route.fulfill(
        content_type="application/javascript",
        body="window.startCollab=ui=>{window.guest=ui;return new Promise(()=>{})}"))
    page.goto(base)
    page.locator("[data-act=add-entity]").first.click()
    page.wait_for_function("DDB.draft.load('er')?.model?.entities.length===1")
    # Exercise normalization before comparing the persisted snapshot.
    page.reload()
    page.wait_for_selector("#erNodes .er-node")
    page.goto("about:blank")
    page.goto(base)
    page.wait_for_selector("#erNodes .er-node")
    original=page.evaluate("DDB.draft.load('er').model")
    for mode in ("decline","failed","leave"):
        page.evaluate("decline=>decline ? sessionStorage.decline='1' : delete sessionStorage.decline",mode=="decline")
        page.goto("about:blank")
        page.goto(invite)
        page.wait_for_function("window.consented!==undefined")
        assert page.evaluate("consented") == 0
        assert not page.locator('script[src$="peerjs.min.js"],link[href$="peerjs.min.js"]').count()
        assert not page.evaluate("performance.getEntriesByType('resource').some(r=>r.name.endsWith('/peerjs.min.js'))")
        if mode!="decline":
            page.wait_for_function("window.guest")
            assert page.locator("#erCanvas").evaluate("el=>!!el.closest('[inert]')")
            if mode=="failed":
                page.evaluate("""() => {
                  window.tile={nodes:[[40,40,'preview']],edges:[],total:2500,links:0}
                  window.requests=[]
                  guest.overview(tile,(x,y,id)=>requests.push([x,y,id]))
                }""")
                canvas=page.locator('.nk-room-preview canvas')
                canvas.press("ArrowRight")
                page.wait_for_function("requests.length===1")
                canvas.press("0")
                page.evaluate("guest.tile({...tile,requestId:requests[0][2]})")
                assert page.locator(".nk-room-preview").get_attribute("data-region") is None
                canvas.press("ArrowRight")
                page.wait_for_function("requests.length===2")
                canvas.press("ArrowRight")
                page.wait_for_function("requests.length===3")
                page.evaluate("guest.tile({...tile,requestId:requests[1][2]})")
                assert page.locator(".nk-room-preview").get_attribute("data-region") is None
                page.evaluate("guest.tile({...tile,requestId:requests[2][2]})")
                assert page.locator(".nk-room-preview").get_attribute("data-region")=="loaded"
                canvas.press("ArrowLeft")
                canvas.press("ArrowRight")
                page.wait_for_timeout(350)
                assert page.evaluate("requests.length") == 3
                page.evaluate("guest.fail()")
                assert not page.locator('.nk-room-preview').count()
            else:
                page.evaluate("""() => {
                  const remote=guest.get()
                  remote.entities[0].name='REMOTE'
                  guest.set(remote,true)
                }""")
                page.wait_for_function("guest.peek().entities[0].name==='REMOTE'")
                page.evaluate("guest.removed()")
        page.wait_for_function("!location.hash.includes('join=')")
        page.wait_for_selector("#erNodes .er-node")
        assert not page.locator("#erCanvas").evaluate("el=>!!el.closest('[inert]')")
        assert page.evaluate("DDB.draft.load('er').model")==original
        if mode!="decline":
            assert page.evaluate("guest.get().entities[0].name")==original["entities"][0]["name"]
    # A desktop prompt can outlive its editor. Its late answer must be inert.
    assert page.evaluate("""async link=>{
        window.deepdbDesktop={}
        const before=WS.json('nickname','')
        let respond,count=0
        DDB.ui.prompt=()=>new Promise(resolve=>{respond=resolve; count++})
        const client=DDB.liveShare(document.createElement('button'),{
          lock(){},restore(){},toolbar(){}
        })
        history.replaceState(null,'',link)
        const first=client.join()
        const second=client.join()
        client.stop()
        respond('LateAnswer')
        await Promise.all([first,second])
        return count===1&&WS.json('nickname','')===before&&!client.guest
    }""",invite)
    assert not errors,errors
    browser.close()
    print("cold invitation / cancellation / failure / personal draft restoration OK")
