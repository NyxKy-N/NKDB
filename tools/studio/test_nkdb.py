"""NKDB regression checks. TEST_URL points to a local test instance."""

import os
from pathlib import Path

from playwright.sync_api import sync_playwright

out = Path("desktop/dist/nkqa")
out.mkdir(exist_ok=True, parents=True)
with sync_playwright() as pw:
    b = pw.chromium.launch(channel="chrome")
    p = b.new_page(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(7000)
    p.goto(os.environ["TEST_URL"] + "#/tools/projects")
    p.wait_for_selector(".nk-section")
    assert p.evaluate("""async()=>{
  const data=await WS.pack();
  data.name='深度 · test';
  data.data.er={model:{entities:[{id:'one',name:'deepDB'}],relationships:[],isas:[]}};
  const [a,c]=await Promise.all([NKStorage.migrate(data,0),NKStorage.migrate(data,0)]);
  if(a!==c||(await WS.readProject(c)).data.er.model.entities[0].name!=='deepDB')return false;
  const saved=await NKStorage.encode(data,'qa-test');
  try{await NKStorage.unpack(saved,'bad');return false}catch{}
  const plain=await NKStorage.encode(data,'');
  plain.data.name='tamper';
  try{await NKStorage.unpack(plain,'');return false}catch{}
  const copy=await NKStorage.restore(await NKStorage.unpack(saved,'qa-test'));
  return copy!==WS.id && WS.list().some(x=>x.id===copy);
 }""")
    print("PASS encrypted backup and checksum")
    requests = []

    def server(route):
        req = route.request
        headers = {
            "access-control-allow-origin": os.environ["TEST_URL"].rstrip("/"),
            "access-control-allow-methods": "PROPFIND, GET, PUT, MKCOL",
            "access-control-allow-headers": "authorization, depth, content-type, if-match, if-none-match",
        }
        if req.method == "OPTIONS":
            route.fulfill(status=204, headers=headers)
            return
        requests.append(
            (req.method, req.headers.get("if-none-match"), req.headers.get("if-match"))
        )
        if req.method == "PROPFIND":
            route.fulfill(
                status=207,
                headers=headers,
                body='<d:multistatus xmlns:d="DAV:"><d:response><d:href>'
                + req.url
                + 'test.nkdb</d:href><d:getetag>"v1"</d:getetag></d:response></d:multistatus>',
            )
        else:
            route.fulfill(status=412, headers=headers)

    p.route("https://dav.invalid/**", server)
    panel = p.locator(".nk-section").first
    panel.locator("summary").click()
    for i, value in enumerate(
        ["QA", "https://dav.invalid/path/", "中文 test", "demo", "SYNTHETIC_ONLY"]
    ):
        panel.locator("input").nth(i).fill(value)
    panel.get_by_text("Connect and list", exact=True).click()
    panel.get_by_text("test.nkdb ·", exact=False).first.click()
    panel.locator("[role=status]").get_by_text("412", exact=False).wait_for()
    panel.get_by_text("Upload new copy", exact=True).click()
    p.wait_for_timeout(500)
    assert ("GET", None, '"v1"') in requests and ("PUT", "*", None) in requests, (
        requests
    )
    assert p.evaluate("!JSON.stringify(localStorage).includes('SYNTHETIC_ONLY')")
    p.route("http://dav.invalid/**", server)
    panel.locator("input").nth(1).fill("http://dav.invalid/path/")
    panel.locator("input").nth(4).fill("SYNTHETIC_ONLY")
    count = len(requests)
    p.once("dialog", lambda d: d.dismiss())
    panel.get_by_text("Connect and list", exact=True).click()
    assert len(requests) == count
    p.on("dialog", lambda d: d.accept())
    panel.get_by_text("Connect and list", exact=True).click()
    panel.get_by_text("Replace · test.nkdb", exact=True).click()
    panel.locator("[role=status]").get_by_text("412", exact=False).wait_for()
    assert ("PUT", None, '"v1"') in requests
    print("PASS mocked HTTP consent, HTTPS and DAV conditional requests")
    for key, sel in [
        ("er", "[data-act=add-entity]"),
        ("noer", "[data-act=add-col]"),
        ("ra", ".ra-ops [data-kind=relation]"),
    ]:
        p.evaluate("k=>location.hash='#/tools/'+k", key)
        p.locator(sel).first.click()
        m = p.locator(".nk-map canvas")
        m.wait_for()
        box = m.bounding_box()
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        world = p.locator("#" + key + "World")

        def camera(world=world):
            return world.evaluate("el=>el.style.transform")

        start = camera()
        p.mouse.move(x, y)
        p.mouse.down()
        p.mouse.move(x + 55, y + 12, steps=6)
        p.mouse.up()
        assert camera() != start, (key, start)
        moved = camera()
        p.mouse.move(x, y)
        p.mouse.wheel(0, -95)
        p.wait_for_timeout(250)
        assert moved != camera(), key
        m.press("Home")
        p.wait_for_timeout(320)
        p.screenshot(path=str(out / (key + ".png")))
        print("PASS map", key)
    p.evaluate("location.hash='#/tools/er'")
    p.wait_for_selector("#erCanvas .nk-map canvas")
    p.locator("#erCanvas .nk-map canvas").press("ArrowRight")
    p.locator("[data-act=add-entity]").first.click()
    p.reload()
    p.wait_for_function("WS.get('er')?.model.entities.length===2")
    pid = p.evaluate("""async () => {
      const d=WS.get("er");
      d.model.entities[0].attributes=[{id:'p',name:'A',key:true,children:[{id:'c',name:'B',key:true}]}];
      return WS.create('key fixture',{data:{er:d}},null);
    }""")
    p.goto(os.environ["TEST_URL"] + "?project=" + pid + "#/tools/er")
    p.wait_for_selector("#erCanvas .er-node")
    p.locator("[data-act=add-entity]").first.click()
    p.wait_for_function("WS.get('er').model.entities.length===3")
    p.reload()
    p.wait_for_selector("#erCanvas .er-node")
    p.wait_for_timeout(500)
    assert p.evaluate(
        "WS.get('er').model.entities[0].attributes[0].key && WS.get('er').model.entities[0].attributes[0].children[0].key"
    )
    print("PASS reload and key preservation")
    assert not errors, errors[:3]
    b.close()
