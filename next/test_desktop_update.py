"""Isolated browser test of the Tauri release prompt. No external traffic or installers."""
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent
bundle = subprocess.check_output([
    'node', '-e',
    "require('esbuild').build({entryPoints:['desktop-update.ts'],bundle:true,format:'iife',"
    "globalName:'updater',write:false}).then(r=>process.stdout.write(r.outputFiles[0].text))"
], cwd=root).decode()

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    for locale, pattern, download in [
        (0, 'NKDB-{version}-windows-x64-setup.exe', 'Download update'),
        (1, 'NKDB-Exam-{version}-windows-x64-setup.exe', 'Scarica aggiornamento'),
        (2, 'NKDB-{version}-macOS-Universal.zip', '下载更新'),
    ]:
        page = browser.new_page(service_workers='block', viewport={'width':375, 'height':760})
        page.set_default_timeout(4000)
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.set_content('<div id="slot"></div><textarea>untouched</textarea>')
        page.add_script_tag(content=bundle)
        page.evaluate("""([locale,pattern])=>{
          const t=(...values)=>values[locale]
          window.downloads=[]
          window.requests=0
          window.fetch=async (url,options)=>{
            if(url!=='https://api.github.com/repos/NyxKy-N/NKDB/releases/latest'||
              options.credentials!=='omit'||options.referrerPolicy!=='no-referrer'||options.redirect!=='error')
              throw Error('unexpected request')
            requests++
            if(window.offline)throw Error('offline')
            return Response.json(window.release)
          }
          if(updater.desktopUpdates(t)!==undefined)throw Error('web prompt')
          window.isTauri=true
          window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'main'}},
            invoke:async (name,args)=>{
              if(name==='desktop_update_info')return ['4.0.9',pattern]
              if(name!=='desktop_open_update')throw Error('unexpected IPC')
              downloads.push(args)
            }}
          window.release={draft:false,prerelease:false,tag_name:'v4.0.8',assets:[
            {name:pattern.replace('{version}','4.0.10'),state:'uploaded',size:1024,
             browser_download_url:'https://invalid.example/untrusted'}]}
          const real=window.setTimeout
          window.setTimeout=(fn,ms,...a)=>ms===4500||ms===15000 ? (window.nextCheck=fn,1) : real(fn,ms,...a)
          return updater.desktopUpdates(t)(document.getElementById('slot'))
        }""",[locale,pattern])
        assert page.evaluate('requests')==0
        dialog=page.locator('#nk-desktop-update')
        check=page.locator('#slot button')
        for update in ("{}", "{tag_name:'v4.0.9'}", "{tag_name:'v4.0.10',prerelease:true}",
                       "{prerelease:false,draft:true}", "{draft:false,tag_name:'v4.0.10.exe'}",
                       "{tag_name:'v4.0.11'}"):
            page.evaluate("Object.assign(release,"+update+")")
            check.click()
            page.wait_for_function("!document.querySelector('#slot button').disabled")
            assert not dialog.count()
        page.evaluate("window.offline=true")
        check.click()
        assert page.locator('#slot [role=status]').inner_text()
        page.evaluate("""async()=>{
          window.offline=false
          release.tag_name='v4.0.10'
          window.DDB={room:{active:true}}
          await nextCheck()
        }""")
        assert not dialog.count()
        page.evaluate("DDB.room.active=false;nextCheck()")
        dialog.wait_for()
        assert download in dialog.inner_text()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.keyboard.press('Escape')
        dialog.wait_for(state='detached')
        page.evaluate("nextCheck()")
        assert not dialog.count() and page.evaluate('downloads')==[]
        check.click()
        dialog.get_by_text(download,exact=True).click()
        dialog.wait_for(state='detached')
        assert page.evaluate('downloads')==[{'version':'4.0.10'}]
        assert page.locator('textarea').input_value()=='untouched'
        assert not errors,errors
        print('PASS package, stable channel, local-only IPC, P2P deferral, dismiss, manual retry:',pattern)
        page.close()
    browser.close()
