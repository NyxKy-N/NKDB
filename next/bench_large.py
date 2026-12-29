"""Compare the ER script to the initial 4.0 preview on the same Chrome machine."""
import os
import statistics
import subprocess
from playwright.sync_api import sync_playwright

base = subprocess.check_output(["git", "show", "6162c73:assets/js/er.js"])
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    for label in ["6162c73", "working tree"]:
        page = browser.new_page(service_workers="block")
        page.set_default_timeout(20000)
        if label == "6162c73":
            page.route("**/assets/js/er.js", lambda route: route.fulfill(
                body=base, content_type="application/javascript"))
        page.goto(os.environ["TEST_URL"] + "#/about")
        page.wait_for_selector(".info-page,.release-page")
        page.evaluate("""() => {
          const entities=Array.from({length:180},(_,i)=>({
            id:'e'+i,name:'E'+i,x:420*(i%15),y:300*Math.floor(i/15),
            attributes:Array.from({length:5},(_,j)=>({id:'a'+i+'_'+j,name:'field'+j})),fks:[]
          }));
          WS.save('er',{model:{name:'Large',entities,relationships:[],isas:[]},view:{x:50,y:50,s:.35}});
          location.hash='#/tools/er'
        }""")
        page.wait_for_function("document.querySelectorAll('line.e-line.attr').length===900")
        page.wait_for_timeout(500)
        times=page.evaluate("""() => {
          const button=document.querySelector('[data-act=add-entity]')
          const samples=[]
          for(let i=0;i<11;i++){
            const start=performance.now()
            button.click()
            document.body.getBoundingClientRect()
            samples.push(performance.now()-start)
          }
          return samples.slice(2)
        }""")
        assert page.locator('#erNodes [data-node]').count()==191
        print(label, round(statistics.median(times),1), "ms median synchronous insert + layout")
        page.close()
    browser.close()
