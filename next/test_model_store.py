"""Verify that a failed legacy index write cannot silently overwrite a model."""
import os
from playwright.sync_api import sync_playwright


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block")
    page.set_default_timeout(12000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(os.environ["TEST_URL"] + "#/tools/er")
    page.wait_for_selector("#erCanvas")
    page.evaluate("""() => {
      const {store}=DDB
      const key=store.key('er','known'),index='designerdb:v1:index:er'
      const previous=JSON.stringify({name:'known',kind:'er',model:{name:'first'},savedAt:5})
      const initial=JSON.stringify([{name:'known',savedAt:5}])
      localStorage.setItem(key,previous)
      localStorage.setItem(index,initial)
      const write=Storage.prototype.setItem
      Storage.prototype.setItem=function(k,v){
        if(k===index)throw new DOMException('test storage','QuotaExceededError')
        return write.call(this,k,v)
      }
      try{
        if(store.save('er','known',{name:'second'}))throw Error('reported false success')
        if(store.save('er','new',{name:'other'}))throw Error('reported false creation')
        if(store.remove('er','known'))throw Error('reported false removal')
        if(localStorage.getItem(key)!==previous||localStorage.getItem(index)!==initial||
          localStorage.getItem(store.key('er','new'))!==null)throw Error('rollback failed')
      }finally{Storage.prototype.setItem=write}
      localStorage.setItem(index,'{')
      if(store.save('er','known',{name:'overwrite'})||localStorage.getItem(index)!=='{'||
        localStorage.getItem(key)!==previous)throw Error('invalid index overwritten')
      localStorage.setItem(index,initial)
      if(!store.remove('er','known')||store.list('er').length||store.load('er','known'))throw Error('remove')
    }""")
    page.evaluate("DDB.ui.prompt({title:'Name',value:'draft'}).then(v=>window.answer=v);true")
    field = page.locator("#uiPromptInput")
    field.fill("Alpha")
    field.evaluate("""el=>el.dispatchEvent(new KeyboardEvent('keydown',{
        bubbles:true,key:'Enter',isComposing:true}))""")
    assert field.is_visible() and page.evaluate("window.answer===undefined")
    field.fill("新名称")
    field.press("Enter")
    page.wait_for_function("window.answer!==undefined")
    assert page.evaluate("window.answer") == "新名称"
    assert not errors, errors
    browser.close()
    print("PASS named-model rollback, damaged index, normal removal and IME prompt")
