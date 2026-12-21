"""Exercise the actual bundled native backup adapter against isolated IPC faults."""
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent
bundle = subprocess.check_output([
    "node", "-e",
    "require('esbuild').build({entryPoints:['native.ts'],bundle:true,write:false}).then(r=>process.stdout.write(r.outputFiles[0].text))"
],cwd=root).decode()
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome")
    page=browser.new_page()
    page.set_content('<div id="view"></div>')
    page.evaluate("""()=>{
      window.isTauri=true
      window.WS={t:en=>en}
      window.__TAURI_INTERNALS__={invoke:async(cmd,{id})=>{
        if(cmd!=='store_project'||id==='failed')throw Error('simulated I/O failure')
      }}
    }""")
    page.add_script_tag(content=bundle)
    result=page.evaluate("""async()=>{
      const statuses=[]
      for(const id of ['failed','ok']){
        try{await nkStore(id,{});statuses.push('saved')}
        catch{statuses.push('failed')}
      }
      return statuses
    }""")
    assert result==['failed','saved'],result
    assert page.evaluate("""async()=>{
      const order=[]
      window.__TAURI_INTERNALS__.invoke=async(cmd,{payload})=>{
        const {revision}=JSON.parse(payload)
        if(revision===1)await new Promise(r=>setTimeout(r,40))
        order.push(revision)
      }
      await Promise.all([nkStore('same',{revision:1}),nkStore('same',{revision:2})])
      return order
    }""")==[1,2]
    browser.close()
    print("PASS native IPC failure propagated and next save succeeded")
