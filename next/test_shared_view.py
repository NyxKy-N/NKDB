"""Run against the staged app using an isolated profile."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

base=os.environ["TEST_URL"].rstrip("/")+"/"
out=os.getenv("NKDB_SHOTS")
if out:
    Path(out).mkdir(parents=True,exist_ok=True)
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    page=browser.new_page(viewport={"width":1440,"height":920},service_workers="block")
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    def snap(name):
        if out:
            page.screenshot(path=str(Path(out)/(name+".png")))
    def visit(name,target):
        page.goto(base+("#/tools/"+name if name!="home" else ""))
        page.wait_for_selector(target)
        page.evaluate("document.fonts.ready")
        page.wait_for_timeout(950)
        snap(name)
        if name=="settings":
            page.keyboard.press("Escape")
            page.wait_for_selector(".nk-motion-options",state="hidden")
    visit("home","#nk-landing")
    page.frame_locator('#nk-landing').locator('#intro.active').wait_for()
    visit("projects","#sort")
    # Explicitly finish first-use guidance before activating the underlying card.
    if page.locator('.nk-workspace-tour').count():
        page.keyboard.press('Escape')
        page.locator('.nk-workspace-tour').wait_for(state='detached')
    page.evaluate("""() => {
        nkMotion.configure({mode:'full',speed:0.5,disabled:[]})
        const observer=new MutationObserver(()=>{
            const layer=document.querySelector('[data-shared-view]')
            if(layer){
                observer.disconnect()
                const a=layer.getAnimations()[0]
                a.pause()
                a.currentTime=a.effect.getTiming().duration*.25
            }
        })
        observer.observe(document.body,{childList:true})
    }""")
    page.locator('[data-card] [data-do^="open:"]').first.click()
    page.wait_for_selector('[data-shared-view="er"]',timeout=5000)
    assert page.evaluate("""()=>{const el=document.querySelector('[data-shared-view]')
        return el.inert && getComputedStyle(el).pointerEvents==='none' && !!document.querySelector('#erCanvas')}""")
    snap("shared")
    page.keyboard.press("Escape")
    assert not page.locator('[data-shared-view]').count()
    # A broken animation runtime must never leave the reverse overlay attached.
    page.evaluate("""()=>{
      const animate=Element.prototype.animate
      window.restoreMotion=()=>{Element.prototype.animate=animate}
      Element.prototype.animate=function(...args){
        if(this.dataset.sharedView==='projects')throw Error('Reverse WAAPI unavailable')
        return animate.apply(this,args)
      }
    }""")
    page.goto(base+'#/tools/projects')
    page.wait_for_selector('#sort')
    assert not page.locator('[data-shared-view]').count()
    page.evaluate("restoreMotion()")
    page.locator('[data-card] [data-do^="open:"]').first.click()
    page.wait_for_selector('[data-shared-view="er"]')
    page.emulate_media(reduced_motion="reduce")
    page.wait_for_selector('[data-shared-view]',state='detached',timeout=500)
    page.emulate_media(reduced_motion="no-preference")
    page.evaluate("nkMotion.configure({mode:'auto',speed:1,disabled:[]})")
    for route,selector in [('er','#erCanvas'),('translater','#trSrc'),('noer','#noerCanvas'),('ra','#raCanvas'),('settings','.nk-motion-options'),('projects','#sort')]:
        visit(route,selector)
    page.emulate_media(reduced_motion="reduce")
    page.locator('[data-card] [data-do^="open:"]').first.click()
    page.wait_for_selector('#erCanvas')
    assert not page.locator('[data-shared-view]').count()
    page.goto(base+'#/tools/projects')
    page.wait_for_selector('#sort')
    assert page.evaluate("""async()=>{
      const f=new Blob([JSON.stringify({name:'x'.repeat(650000)})])
      const jobs=[1,2,3].map(()=>nkReadJson(f))
      const c=new AbortController()
      const cancelled=nkReadJson(f,0,c.signal).catch(e=>e.name)
      c.abort()
      const results=await Promise.all(jobs)
      const bad=await nkReadJson(new Blob(['{'.repeat(650000)])).then(()=>false,e=>e instanceof SyntaxError)
      return bad && (await cancelled)==='AbortError' && results.every(x=>x.name.length===650000)
    }""")
    assert not errors,errors
    browser.close()
    print("PASS routes, transition interruption, reduced motion and parallel JSON readers")
