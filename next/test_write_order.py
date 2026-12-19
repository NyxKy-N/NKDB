"""Overlapping saves must not reorder the native mirror or poison retries."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block")
    page.goto(os.environ["TEST_URL"] + "#/tools/projects")
    page.wait_for_function("window.NKStorage && window.WS && document.querySelector('#sort')")
    result = page.evaluate("""async () => {
      const completed=[]
      let release, entered
      const first=new Promise(ok=>entered=ok)
      const gate=new Promise(ok=>release=ok)
      window.nkStore=async (_,obj)=>{
        const id=obj.data.er.model.name
        if(id==='A'){entered();await gate}
        if(id==='C')throw Error('simulated write failure')
        completed.push(id)
      }
      function save(name){
        if(!WS.save('er',{model:{name,entities:[],relationships:[],isas:[]}}))throw Error('draft')
        return WS.snapshot(name)
      }
      const a=save('A')
      await first
      const b=save('B')
      await new Promise(ok=>setTimeout(ok,150))
      if(completed.length)throw Error('second save overtook first')
      release()
      await Promise.all([a,b])
      const [c,d]=await Promise.allSettled([save('C'),save('D')])
      return [completed,c.status,d.status]
    }""")
    assert result==[['A','B','D'],'rejected','fulfilled'],result
    print('PASS ordered snapshots, native failure, subsequent retry')
    browser.close()
