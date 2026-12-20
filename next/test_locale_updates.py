"""The translation observer must neither rescan a workspace nor overwrite live values."""
import os
from playwright.sync_api import sync_playwright


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(os.environ["TEST_URL"] + "#/tools/er")
    page.wait_for_selector("#erCanvas")
    page.evaluate("""async()=>{
      const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
      DDB_I18N.setLang('en')
      await frame()
      const name=document.createElement('span')
      name.dataset.i18nSkip=''
      name.textContent='保存'
      const unchanged=document.createElement('aside')
      const label=document.createElement('button')
      label.title='P2P · 1'
      label.textContent='保存'
      document.body.append(name,unchanged,label)
      await frame()
      if(label.textContent==='保存'||name.textContent!=='保存')throw Error('translation boundary')
      let scans=0
      unchanged.hasAttribute=function(k){scans++;return Element.prototype.hasAttribute.call(this,k)}
      label.title='P2P · 2'
      label.firstChild.nodeValue='取消'
      document.getElementById('erWorld').append(document.createElement('i'))
      await frame()
      if(scans||label.title!=='P2P · 2'||label.textContent!=='Cancel')throw Error('stale status or full scan')
      DDB_I18N.setLang('it')
      if(label.textContent!=='Annulla'||label.title!=='P2P · 2')throw Error('Italian status')
      DDB_I18N.setLang('zh')
      if(label.textContent!=='取消')throw Error('restore new source')
    }""")
    assert not errors, errors
    print("PASS incremental language updates, live status and user-supplied names")
    browser.close()
