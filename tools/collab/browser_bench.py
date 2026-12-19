"""Two isolated Chromium profiles, one machine. Never print invite URLs."""

import os
import statistics
import subprocess
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

base = os.environ["TEST_URL"]
original = {
    name: subprocess.check_output(["git", "show", "v2.3.4:assets/js/" + name])
    for name in ["board.js", "er.js", "live.js", "sync.min.js"]
}


def measure(before):
    pages = []
    errors = []
    for i in range(2):
        p = b.new_page(viewport={"width": 1450, "height": 920}, service_workers="block")
        pages.append(p)
        p.set_default_timeout(30000)
        p.on("dialog", lambda d: d.accept())
        p.on("pageerror", lambda e: errors.append(e.name))
        p.add_init_script("""localStorage.setItem('designerdb:v1:lang','en');
  window.metrics={bytes:0};
  for(const cls of [WebSocket,RTCDataChannel]){
    const send=cls.prototype.send;
    cls.prototype.send=function(data){
      metrics.bytes+=data.byteLength||data.size||data.length||0;
      return send.apply(this,arguments)
    }
  }
  window.RTCPeerConnection=class extends RTCPeerConnection{
   constructor(...args){super(...args);this.addEventListener('connectionstatechange',()=>{
    if(this.connectionState==='connected')metrics.rtc??=performance.now()
   })}
  };
  new MutationObserver(()=>{if(document.querySelector('[data-edit-name]'))metrics.first??=performance.now()}).observe(document,{subtree:true,childList:true});
  """)
        if before:

            def serve(route):
                name = route.request.url.split("/")[-1]
                if name in ["board.js", "er.js", "live.js", "sync.min.js"]:
                    data = original[name]
                    route.fulfill(body=data, content_type="application/javascript")
                else:
                    route.continue_()

            p.route("**/assets/js/*", serve)
        else:

            def current(route):
                name = route.request.url.split("/")[-1]
                if name in original:
                    route.fulfill(
                        body=Path("assets/js", name).read_bytes(),
                        content_type="application/javascript",
                    )
                else:
                    route.continue_()

            p.route("**/assets/js/*", current)
        if not i:
            h = p
            h.goto(base + "#/tools/er")
            h.locator("[data-act=add-entity]").first.click()
            h.locator("[data-act=live]").click()
            link = h.locator(".collab-panel input[readonly]").input_value()
            h.locator(".collab-panel button").last.click()
            time.sleep(2)
        else:
            p.goto(link, wait_until="domcontentloaded")
            p.wait_for_function("metrics.first && metrics.rtc")
    time.sleep(1)
    samples = []
    for j in range(5):
        start = h.evaluate(
            """()=>{let start=Date.now();document.querySelector('[data-act=add-entity]').click();return start}"""
        )
        end = p.wait_for_function(
            "n=>document.querySelectorAll('[data-edit-name]').length===n&&Date.now()",
            arg=j + 2,
        ).json_value()
        samples.append(end - start)
        p.wait_for_timeout(120)
    m = p.evaluate("metrics")
    heap = sum(
        x.context.new_cdp_session(x).send("Runtime.getHeapUsage")["usedSize"]
        for x in pages
    )
    print(
        "before" if before else "after",
        "first",
        round(m["first"]),
        "rtc",
        round(m["rtc"]),
        "editMedian",
        statistics.median(samples),
        "bytes",
        m["bytes"] + h.evaluate("metrics.bytes"),
        "heapMiB",
        round(heap / 1048576, 2),
    )
    assert not errors, errors
    for x in pages:
        x.close()


with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for old in [True, False, False, True, True, False]:
        measure(old)
    b.close()
