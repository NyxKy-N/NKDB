"""Local Chrome frame timing, sample scroll and round trip over dense transitions."""
from playwright.sync_api import sync_playwright
from statistics import mean
import json
from pathlib import Path
import tempfile

with sync_playwright() as pw:
    with pw.chromium.launch(channel="chrome") as b:
        page=b.new_page(viewport=dict(width=1280,height=960))
        errors=[]
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.goto("http://localhost:4188/")
        page.wait_for_function("window.gsap && document.fonts.status==='loaded'")
        result={}
        for name,a,z in [('hero',0,4),('fold',4,7),('grid',7,12),('lens',37.4,42.6),('hardware',48,54)]:
            data=page.evaluate("""async ([a,b])=>{
             const tick=()=>new Promise(r=>requestAnimationFrame(r))
             const seek=t=>lenis.scrollTo((mainTrack.offsetHeight-H)*scrollAt(t)/lengthInCues,{immediate:true})
             seek(a)
             await tick()
             let last=await tick(),times=[]
             for(let n=1;n<=90;n++){
               seek(a+(b-a)*n/90)
               const now=await tick()
               times.push(now-last);last=now
             }
             return times
            }""",[a,z])
            result[name]=data
            print(name,round(1000/mean(data),1),'fps, p95',round(sorted(data)[85],1),'max',round(max(data),1),'ms',flush=True)
        assert not errors,errors
        print("WebGL",page.evaluate('!!lens'))
        (Path(tempfile.gettempdir())/'nkref'/'frame-times.json').write_text(json.dumps(result))
