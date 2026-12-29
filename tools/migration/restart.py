"""Exercise upgrade, rollback and upgrade again in separate Chrome processes."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import sys
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
old = Path(sys.argv[1]).resolve()
new = root / "next/dist"
assert old != new and "4.5.0" in (old / "assets/js/version.js").read_text("utf8")
assert "5.0.0" in (new / "assets/js/version.js").read_text("utf8")

class Site(SimpleHTTPRequestHandler):
    def __init__(self, request, address, server):
        super().__init__(request, address, server, directory=str(server.assets))

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *_):
        pass

def check(reference, snapshot):
    for key in ["name","data","database","format"]:
        assert reference[key]==snapshot[key], key
    assert all(row in snapshot["history"] for row in reference["history"])

with TemporaryDirectory(prefix="nkdb-rollback-") as profile, ThreadingHTTPServer(("127.0.0.1",0),Site) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever,daemon=True).start()
    try:
        for index,assets in enumerate([old,new,old,new]):
            server.assets=assets
            with pw.chromium.launch_persistent_context(profile,channel="chrome",headless=True,service_workers="block") as ctx:
                p=ctx.new_page()
                errors=[]
                p.on("pageerror",lambda e: errors.append(str(e)))
                p.add_init_script("""localStorage.setItem("nkdb:welcome:4","seen")
                    localStorage.setItem("nkdb:workspace-tour:1","done")""")
                p.goto(f"http://127.0.0.1:{server.server_port}/#/tools/projects")
                p.locator("#sort").wait_for()
                if index==0:
                    p.evaluate("""async()=>{
                      const name="Città · 地区"
                      const er={name,entities:[{id:"x",name,x:200,y:90,attributes:[
                        {id:"a",name:"Address",composite:true,children:[{id:"s",name:"街道"}]}],fks:[]}],
                        relationships:[],isas:[],extra_vNext:{ver:42}}
                      WS.save("er",{model:er})
                      WS.save("noer",{model:{name,collections:[{id:"x",name,x:30,y:50,fields:[]}],links:[]}})
                      WS.save("translater",{tables:[{id:"x",name,attrs:[
                        {id:"b",name:"B",pk:true},{id:"a",name:"A",pk:true}]}]})
                      WS.save("ra",{model:{name,root:{id:"q",kind:"select",pred:"x > 12",
                        children:[{id:"blank",kind:"slot",children:[]}]}}})
                      await WS.file(WS.id+"/db",new Uint8Array([0,5,39,80,254]))
                      await WS.snapshot("4.5 source")
                    }""")
                    original=p.evaluate("WS.pack()")
                    assert original["database"] and original["history"]
                    assert original["data"]["er"]["model"]["extra_vNext"]==dict(ver=42)
                elif index==1:
                    check(original,p.evaluate("WS.pack()"))
                    p.evaluate("""async()=>{
                      const er=(await WS.pack()).data.er
                      er.model.entities[0].name="Edited · 编辑"
                      if(!WS.save("er",er))throw Error("save")
                      await WS.snapshot("5.0 edit")
                    }""")
                    edited=p.evaluate("WS.pack()")
                    original["data"]["er"]["model"]["entities"][0]["name"]="Edited · 编辑"
                    check(original,edited)
                    assert len(edited["history"])>len(original["history"])
                else:
                    check(edited,p.evaluate("WS.pack()"))
                assert not errors, errors
            print("PASS",index+1,assets.name,"four tools, metadata, attachment and snapshots",flush=True)
    finally:
        server.shutdown()
