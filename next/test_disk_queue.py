"""Run native IPC scheduling against an isolated, in-memory workspace."""
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright

bundle = subprocess.check_output([
    "node", "-e",
    "require('esbuild').build({entryPoints:['disk.ts'],bundle:true,write:false}).then(r=>process.stdout.write(r.outputFiles[0].text))"
], cwd=Path(__file__).resolve().parent).decode()
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page()
    page.route("http://localhost/**", lambda route: route.fulfill(content_type="text/html", body="<title>IPC</title>"))
    page.goto("http://localhost/")
    page.evaluate("""()=>{
      window.isTauri=true
      window.writes=[]
      window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
        if(cmd==='workspace_load'||cmd==='workspace_electron')return []
        if(cmd!=='workspace_commit')throw Error(cmd)
        if(args.changes.length!==1||args.changes[0].revision!==writes.length)throw Error('wrong revision')
        if(!writes.length)await new Promise(ok=>window.release=ok)
        writes.push(args.changes[0].value)
      }}
    }""")
    page.add_script_tag(content=bundle)
    page.evaluate("""async()=>{
      await nkReady
      const {storage,flush}=nkDisk,key='designerdb:v1:draft:notes'
      storage.setItem(key,'A')
      const first=flush()
      await Promise.resolve()
      storage.setItem(key,'B')
      const second=flush()
      storage.setItem(key,'A')
      release()
      await Promise.all([first,second])
      await flush()
      if(storage.getItem(key)!=='A'||writes.join(',')!=='A,B,A')throw Error('lost final edit: '+writes)
      // Continuous edits faster than the debounce must still advance storage.
      const stop=performance.now()+2200
      let i=0
      while(performance.now()<stop){
        storage.setItem(key,'draft'+(++i))
        await new Promise(ok=>setTimeout(ok,40))
      }
      if(writes.length<4)throw Error('autosave starved')
      await flush()
      if(writes.at(-1)!=='draft'+i)throw Error('missing final draft')
    }""")
    browser.close()
    print("PASS native queued A/B/A, revision order and bounded continuous save")
