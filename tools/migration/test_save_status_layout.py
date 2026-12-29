"""Use disposable projects and the real full-motion shortcut on a loopback build."""
import json
import os
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright
from route_c_optics_lifetime import SELECTORS, SETTLED


def check(browser, base, route, language):
    p = browser.new_page(viewport={"width": 1440, "height": 900}, device_scale_factor=2,
                         locale=language, service_workers="block")
    errors = []
    p.on("pageerror", lambda error: errors.append(type(error).__name__))
    p.add_init_script("""
        localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
        localStorage.setItem('designerdb:v1:lang',LANG)
    """.replace("LANG", json.dumps(language)))
    p.goto(base.rstrip("/") + "/#/tools/" + route)
    p.locator(SELECTORS[route]).first.wait_for()
    p.wait_for_function(SETTLED)
    p.wait_for_function("document.querySelector('#nk-save:enabled')")
    p.evaluate("document.fonts.ready")
    p.evaluate("""()=>{
        window.changes=[]
        window.commits=0
        new MutationObserver(list=>{
          for(const row of list)for(const e of row.addedNodes)
            if(e.matches?.('.nk-save-aurora'))commits++
        }).observe(document.body,{childList:true})
        new PerformanceObserver(list=>{
          for(const e of list.getEntries())changes.push([e.startTime,e.value,e.hadRecentInput,
            e.sources.map(s=>[s.node?.id||s.node?.parentElement?.id||s.node?.nodeName,
             s.previousRect.x,s.currentRect.x,s.previousRect.width,s.currentRect.width])])
        }).observe({type:'layout-shift'})
    }""")
    for i in range(2):
        if i:
            p.evaluate("""async()=>{
                await new Promise(resolve=>navigator.locks.request('nkdb:catalog',()=>new Promise(done=>{
                    window.releaseLock=done
                    resolve()
                })))
            }""")
        p.keyboard.press("Control+s")
        if i:
            p.wait_for_function("document.querySelector('#nk-save-state').dataset.phase==='saving'")
            assert p.evaluate("commits===1 && document.querySelector('#nk-save').ariaBusy==='true'")
            p.evaluate("releaseLock()")
        p.wait_for_function("n=>commits>n", arg=i)
        p.wait_for_function("!document.querySelector('.nk-save-aurora')")
        p.wait_for_function(SETTLED)
        p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
    result = p.evaluate("({changes,commits,lang:document.documentElement.lang})")
    print(route, language, json.dumps(result), errors, flush=True)
    p.context.close()
    return not errors and result["commits"] == 2 and not result["changes"]


if __name__ == "__main__":
    base = os.getenv("TEST_URL", "http://localhost:4174/")
    assert urlsplit(base).hostname in ("127.0.0.1", "localhost")
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as chrome:
        results = [check(chrome, base, route, language)
                   for route in SELECTORS for language in ("en", "it", "zh")]
        assert all(results), results
