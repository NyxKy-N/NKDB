"""Browser-level oversized draft write and independent page reload."""
import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    ctx=browser.new_context(service_workers="block")
    page=ctx.new_page()
    page.goto(os.environ["TEST_URL"]+"#/about")
    page.wait_for_selector(".info-page")
    assert page.evaluate("""()=>{
      const note='原文😀'.repeat(1450000)
      const model={entities:[],relationships:[],isas:[],name:note}
      return WS.save('er',{model})&&localStorage.getItem('designerdb:v1:draft:er').startsWith('NKDB-DRAFT-1:')
    }""")
    other=ctx.new_page()
    other.goto(os.environ["TEST_URL"]+"#/about")
    other.wait_for_selector(".info-page")
    assert other.evaluate("""async()=>{
      const packed=await WS.pack()
      return packed.format==='deepDB/2' && packed.data.er.model.name==='原文😀'.repeat(1450000)
    }""")
    page.reload()
    page.wait_for_selector(".info-page")
    assert page.evaluate("async()=> (await WS.pack()).data.er.model.name==='原文😀'.repeat(1450000)")
    browser.close()
    print("PASS oversized plain export after independent reads and reload")
