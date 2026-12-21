"""Observe a full reference-length idle, then scroll through the fold and back."""
from pathlib import Path
import tempfile, time
from playwright.sync_api import sync_playwright
out=Path(tempfile.gettempdir())/'nkref'
out.mkdir(exist_ok=True)
with sync_playwright() as pw:
    with pw.chromium.launch(channel='chrome') as browser:
        p=browser.new_page(viewport=dict(width=1280,height=960),device_scale_factor=.325)
        errors=[]
        p.on("pageerror",lambda e: errors.append(str(e)))
        p.goto("http://localhost:4188/")
        start=time.monotonic()
        observed=[]
        for i in range(22):
            p.wait_for_timeout(max(0,(start+i-time.monotonic())*1000))
            observed.append(p.evaluate("""()=>({
              ids:planes.filter(q=>q.alpha>.3).map(q=>q.i),
              scroll:scrollY,heading:document.querySelector('h1').innerText
            })"""))
            if i in (0,1,2,4,6,9,10,14,17,19,20,21):
                p.screenshot(path=str(out/f'live{i:02}.jpg'))
        assert all(r['scroll']==0 and r['heading']==observed[0]['heading'] for r in observed)
        assert not errors,errors
        print('visible',min(len(r['ids']) for r in observed),max(len(r['ids']) for r in observed))
        assert not set(observed[0]['ids']) & set(observed[-1]['ids'])
        for t in (4.8,5.6,6.65,8.35,10.6,6,3,0):
            p.evaluate('t=>lenis.scrollTo((mainTrack.offsetHeight-H)*scrollAt(t)/lengthInCues,{immediate:true})',t)
            p.wait_for_timeout(175)
            assert p.evaluate('planes.length>0 && planes.every(q=>Number.isFinite(q.x+q.y+q.w))')
        assert not errors,errors
        print('PASS 21-second idle and return')
