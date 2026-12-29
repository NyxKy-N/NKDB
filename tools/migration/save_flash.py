"""Sample real Chrome compositor output during local saves. Not a frame-rate benchmark."""
import argparse
import base64
import io
import json
from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright


def check(browser, port, route, dark, dpr):
    page = browser.new_page(viewport={"width": 1440, "height": 900},
                            device_scale_factor=dpr, service_workers="block")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script("""
        localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
    """)
    page.goto(f"http://127.0.0.1:{port}/#/tools/{route}")
    page.locator("#nk-save").wait_for()
    page.evaluate("dark=>DDB_BOOT.theme({auto:false,dark,contrast:false})", dark)
    page.wait_for_function("""document.fonts.status==='loaded' &&
        !document.querySelector('#view').getAnimations().some(a=>a.playState==='running')""")
    page.evaluate("""() => {
        window.surfaceSeen=false
        window.savedView=document.querySelector('body > #view')
        window.viewDetached=false
        new MutationObserver(records=>{
          for(const record of records){
            for(const node of record.addedNodes)
              if(node.matches?.('.nk-wave-surface'))window.surfaceSeen=true
            for(const node of record.removedNodes)
              if(node===window.savedView)window.viewDetached=true
          }
        }).observe(document.body,{childList:true})
    }""")
    session = page.context.new_cdp_session(page)
    frames = []
    regions = []

    def collect(event):
        session.send("Page.screencastFrameAck", {"sessionId": event["sessionId"]})
        with Image.open(io.BytesIO(base64.b64decode(event["data"]))) as image:
            grey = image.convert("L")
            stats = ImageStat.Stat(grey)
            # A full-frame mean can miss a partially empty workspace. Check
            # each half and the header separately against the initial sample.
            w, h = grey.size
            boxes = [(0, 0, w, h//8), (0, 0, w//2, h), (w//2, 0, w, h),
                     (0, 0, w, h//2), (0, h//2, w, h)]
            regions.append([grey.crop(box).getextrema() for box in boxes])
            frames.append([event["metadata"]["timestamp"], round(stats.mean[0], 2),
                           round(sum(stats.h[0:6])/(grey.width*grey.height), 4),
                           round(stats.stddev[0], 2)])

    session.on("Page.screencastFrame", collect)
    session.send("Page.startScreencast", {"format": "png", "maxWidth": 320, "maxHeight": 200})
    page.evaluate("()=>new Promise(requestAnimationFrame)")
    page.keyboard.press("Control+s")
    wave = page.locator(".nk-save-aurora")
    wave.wait_for(state="attached")
    wave.wait_for(state="detached")
    page.evaluate("()=>new Promise(requestAnimationFrame)")
    session.send("Page.stopScreencast")
    session.detach()
    restored = page.evaluate("""!!window.savedView && !window.viewDetached &&
        window.savedView===document.querySelector('body > #view') &&
        !document.querySelector('.nk-wave-surface,.nk-wave-lens,#nk-wave-filter')""")
    # Transparency alone can replace a black flash with a blank theme background.
    # Each synthetic page has visible content in both themes.
    surface = page.evaluate("surfaceSeen")
    blank = [(i, j) for i, sample in enumerate(regions) for j, (lo, hi) in enumerate(sample)
             if lo == hi and regions[0][j][0] != regions[0][j][1]]
    ok = (restored and not surface and not errors and not blank and len(frames) >= 3 and
          all(contrast > 1 and black < .8 and mean > frames[0][1] * .5
              for _, mean, black, contrast in frames))
    print(json.dumps(dict(route=route, dark=dark, dpr=dpr, ok=ok, errors=errors,
                          surface=surface, restored=restored,
                          blankRegions=blank, frames=frames)), flush=True)
    page.context.close()
    return ok


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4174)
    parser.add_argument("--routes", nargs="+", default=["projects", "report", "er", "ra", "translater", "noer"])
    parser.add_argument("--dpr", type=float, default=1)
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as chrome:
        results = [check(chrome, args.port, route, dark, args.dpr)
                   for route in args.routes for dark in (False, True)]
    raise SystemExit(int(not all(results)))
