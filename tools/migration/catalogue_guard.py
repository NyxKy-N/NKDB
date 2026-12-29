"""Prevent speculative success or writes while another tab holds the catalogue."""
from playwright.sync_api import sync_playwright

with sync_playwright() as pw,pw.chromium.launch(channel="chrome") as browser:
    context=browser.new_context(service_workers="block")
    context.add_init_script("""
      localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
      window.feedback=0
      new MutationObserver(list=>{
        for(const row of list)for(const e of row.addedNodes)if(e.matches?.('.nk-save-aurora'))feedback++
      }).observe(document,{subtree:true,childList:true})
    """)
    blocker=context.new_page()
    blocker.goto("http://127.0.0.1:4518/#/tools/projects")
    blocker.locator("#nk-save").wait_for()
    p=context.new_page()
    p.goto("http://127.0.0.1:4518/#/tools/er")
    p.locator("#nk-save").wait_for()
    blocker.evaluate("""()=>new Promise(held=>{
      navigator.locks.request("nkdb:catalog",()=>new Promise(done=>{window.release=done;held()}))
    })""")
    p.keyboard.press("Control+s")
    p.wait_for_function("""async ()=>(await navigator.locks.query()).pending.some(q=>q.name==='nkdb:catalog')""")
    assert p.evaluate("feedback===0 && !document.querySelector('.nk-save-aurora,.nk-wave-lens')")
    blocker.evaluate("release()")
    p.wait_for_function("feedback===1")
    assert p.evaluate("""()=>{
      const t=window[Symbol.for('nkdb.aurora.timing')]
      return t.requested<=t.acquired && t.acquired<=t.persisted &&
        t.persisted<=t.confirmed && t.confirmed<=t.mounted
    }""")
    p.locator(".nk-save-aurora").wait_for(state="detached")
    assert p.evaluate("feedback===1")
    print("PASS held Web Lock, one post-commit animation, ordered timings")
