"""Disconnecting must not turn a pending snapshot into an eviction candidate."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block")
    page.goto(os.environ["TEST_URL"] + "#/tools/projects")
    page.wait_for_function("window.NKStorage && window.WS && document.querySelector('#sort')")
    result = page.evaluate("""async () => {
      const original=NKStorage.queueVersion
      try {
        NKStorage.queueVersion=()=>({id:'pending',uid:'old-binding'})
        await WS.snapshot('must keep')
      } finally { NKStorage.queueVersion=original }
      if(!(await WS.nextVersion('old-binding')))throw Error('Missing pending snapshot')
      await WS.releaseVersions('old-binding')
      if(await WS.nextVersion('old-binding'))throw Error('Detached upload still queued')
      for(let n=0;n<32;n++) await WS.snapshot('checkpoint '+n)
      const rows=(await WS.pack()).history
      const kept=rows.find(v=>v.label==='must keep')
      if(!kept || 'outgoing' in kept || 'unconfirmed' in kept)throw Error('Missing or exposed snapshot')
      return [rows.length,await WS.cleanLocal(WS.id,[kept]),(await WS.pack()).history.length]
    }""")
    assert result == [30, 1, 29], result
    print("PASS detached pending history survives automatic eviction, explicit cleanup still works")
    browser.close()
