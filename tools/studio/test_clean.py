"""Run against the isolated Exam web directory or a packaged desktop instance."""

import os

from playwright.sync_api import sync_playwright

url = os.environ["TEST_URL"]
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    p = b.new_page(service_workers="block", viewport={"width": 1500, "height": 950})
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("dialog", lambda d: d.accept())
    p.set_default_timeout(8000)
    p.add_init_script("""sessionStorage.setItem('designerdb:v1:devsql','1');
        document.addEventListener('DOMContentLoaded',()=>document.documentElement.setAttribute('data-sql-unlock','1'))""")
    p.add_init_script('''localStorage.setItem("nkdb:welcome:4","seen")
        localStorage.setItem("nkdb:workspace-tour:1","done")''')
    p.goto(url + "#/about")
    # The current About alias opens the changelog. Exercise the original
    # avatar when present and both delegated selectors even on this route.
    p.locator("img.about-avatar,.release-page h1").first.wait_for()
    p.evaluate('''()=>{
      const probe=document.createElement("img")
      probe.className="about-avatar"
      probe.dataset.authorAvatar=""
      document.body.append(probe)
      try {
        for(const target of document.querySelectorAll("img.about-avatar,[data-author-avatar]")){
          for(let i=0;i<6;i++){
            target.click()
            if("sqlUnlocked" in DDB || "setSqlUnlocked" in DDB)throw Error("Exam unlock")
          }
        }
      }finally{probe.remove()}
    }''')
    assert p.evaluate("!('sqlUnlocked' in DDB) && !('setSqlUnlocked' in DDB)")
    for k in ("er", "translater", "noer", "ra", "report", "projects"):
        p.evaluate("k=>location.hash='#/tools/'+k", k)
        p.wait_for_selector("body[data-route=" + k + "]")
        p.wait_for_selector({"er":"#erCanvas","translater":"#trSrc","noer":"#noerCanvas",
                             "ra":"#raCanvas","report":"#paperBody","projects":"#sort"}[k],
                            state="attached")
        if k == "projects":
            p.wait_for_selector(".ws-tabs")
            assert p.locator("[data-do=templates],.nk-templates").count() == 0
        assert not errors, errors
        assert (
            p.locator(
                "[data-sql-feature],[data-tr=translate],[data-tr=download-sql],[data-act=sample],[data-tr=sample],[data-act=gen],[data-tab=expr],[data-tab=schema],.ra-expr,#trOutSql"
            ).count()
            == 0
        )
        assert p.evaluate("typeof window.ERSCHEMA==='undefined'")
        if k == "er":
            p.locator("[data-act=add-entity]").first.click()
            p.locator("[data-act=add-attr-sel]").first.click()
            assert not p.locator("[data-tab=checks]").count()
            p.wait_for_function("WS.get('er')?.model.entities.length>0")
        if k == "translater":
            p.locator("[data-table-name]").first.fill("COURSE")
            assert not p.locator("[data-tr=done]").count()
            assert p.locator(".tr-exports [data-tr]").count() == 2
        if k == "noer":
            p.locator("[data-act=add-col]").first.click()
            p.wait_for_selector(".noer-node")
        if k == "ra":
            p.locator(".ra-ops [data-kind=relation]").first.click()
            p.wait_for_selector(".ra-node")
        if k == "report":
            p.wait_for_selector("#paperBody")
            assert "CREATE TABLE" not in p.locator("#paperBody").inner_text()
        assert not errors, errors
        print(k, "OK")
    b.close()
