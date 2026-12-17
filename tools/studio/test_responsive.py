import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(reduced_motion="reduce")
    page.goto(os.environ["TEST_URL"] + "#/")
    page.wait_for_selector(".ah-word")
    page.evaluate("document.fonts.ready")
    for w,h in [(320,568),(375,667),(390,844),(568,320),(844,390),(768,1024),(1024,768),(1366,768),(1920,1080),(2560,1080)]:
        page.set_viewport_size(dict(width=w,height=h))
        page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
        page.wait_for_timeout(100)
        bad = page.evaluate("""() => {
            const boxes = ['word','hero-meta','dock','tagline','prod','reel'].map(k=>[k,document.querySelector('.ah-'+k).getBoundingClientRect()]).filter(([k,r])=>r.width);
            const errors=[];
            for(const [k,r] of boxes){
              if(r.left<0||r.right>innerWidth||r.bottom>innerHeight) errors.push(k);
              for(const [n,b] of boxes) if(n<k&&r.right>b.left&&r.left<b.right&&r.bottom>b.top&&r.top<b.bottom) errors.push([k,n]);
            }
            return errors;
        }""")
        print(w,bad)
        for i in range(4):
            page.evaluate("""i=>{const el=document.querySelector('.ah-works');scrollTo({top:scrollY+el.getBoundingClientRect().top+(i+.5)/4*(el.offsetHeight-innerHeight),behavior:"instant"})}""",i)
            page.wait_for_function("i=>document.querySelector('.ah-slide.on')?.dataset.idx===String(i)",arg=i,timeout=2000)
            assert page.locator(".ah-slide.on .ah-slide-idx").inner_text() == f"0{i+1}", (w,i)
            assert page.evaluate("""()=>{const r=document.querySelector('.ah-slide.on .ah-slide-copy').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.right<=innerWidth}"""), (w,i)
        assert not bad,(w,bad)
    page.emulate_media(reduced_motion="no-preference")
    page.evaluate("scrollTo({top:200,behavior:'instant'})")
    page.wait_for_timeout(120)
    assert page.evaluate("new DOMMatrix(getComputedStyle(document.querySelector('.ah-word')).transform).m42 < 0")
    browser.close()
