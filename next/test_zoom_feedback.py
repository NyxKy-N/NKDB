"""python next/test_zoom_feedback.py next/dist [2500 5000]

Measure first observable world transform and first updated node canvas per
wheel burst. rAF observations are proxies, not GPU presentation timestamps.
"""
import functools
import http.server
import json
import os
import sys
import threading

from bench_rc import Static, measure, sync_playwright


PROBE = """async () => {
  const host=document.querySelector('#erCanvas'), world=document.querySelector('#erWorld')
  const sheet=host.querySelector('canvas.nk-node-sheet')
  const rect=host.getBoundingClientRect()
  const scale=el=>new DOMMatrixReadOnly(getComputedStyle(el).transform).a
  const tick=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(performance.now())))
  const close=(a,b)=>Math.abs(a-b)<0.00005
  if(!sheet)throw Error('Missing node canvas')
  await tick(); await tick()
  const samples=[]
  for(const deltaY of [18,-18,100,-100]){
    const before=scale(world)
    const previous=1/scale(sheet)
    if(sheet.hidden||!close(before,previous))throw Error('Initial node canvas out of sync')
    const count=8, stepped=Math.abs(deltaY)>=60
    const expected=before*1.12**(-count*(stepped?Math.sign(deltaY):deltaY/60))
    const changed=s=>(before-s)*Math.sign(deltaY)>0.00005
    let first=null, canvas=null, sent=0, s, painted
    const start=performance.now()
    do{
      if(sent<count){
        const accepted=!host.dispatchEvent(new WheelEvent('wheel',{
          bubbles:true,cancelable:true,clientX:rect.left+rect.width/2,
          clientY:rect.top+rect.height/2,deltaY
        }))
        if(!accepted)throw Error('Wheel event not handled')
        sent++
      }
      await tick()
      s=scale(world)
      if(first===null&&changed(s))first=performance.now()-start
      painted=1/scale(sheet)
      if(canvas===null&&!sheet.hidden&&changed(painted))canvas=performance.now()-start
      if(performance.now()-start>3000)
        throw Error(JSON.stringify({deltaY,before,expected,s,painted,first,canvas}))
    }while(sent<count||sheet.hidden||!close(s,expected)||!close(painted,expected))
    samples.push({deltaY,first,canvas,settled:performance.now()-start,before,expected,s,painted})
    await tick()
  }
  return samples
}"""


def main():
    os.environ.setdefault("NKDB_BENCH_TOPOLOGY", "grid")
    os.environ.pop("NKDB_BENCH_EDIT", None)
    handler = functools.partial(Static, directory=sys.argv[1])
    failed = []
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            for size in map(int, sys.argv[2:] or [2500, 5000]):
                with pw.chromium.launch(channel="chrome") as browser:
                    page = browser.new_page(service_workers="block", viewport={"width": 1600, "height": 920})
                    errors = []
                    page.on("pageerror", lambda e: errors.append(str(e)))
                    baseline = measure(page, f"http://127.0.0.1:{server.server_port}/", size)
                    samples = page.evaluate(PROBE)
                    print(json.dumps(dict(size=size, topology=baseline["topology"], samples=samples, errors=errors)), flush=True)
                    if errors or any(row["first"] > 100 or row["canvas"] > 100 for row in samples):
                        failed.append(size)
        finally:
            server.shutdown()
    if failed:
        raise SystemExit(f"Zoom feedback over 100 ms or browser errors for {failed}")


if __name__ == "__main__":
    main()
