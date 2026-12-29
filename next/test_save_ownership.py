"""Disposable browser saves and a separate isolated save-controls hook fixture."""
import os
from pathlib import Path
import subprocess

from playwright.sync_api import sync_playwright


def actual_save(browser):
    p = browser.new_page(service_workers='block', reduced_motion='reduce')
    p.set_default_timeout(12000)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script("""
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('nkdb:welcome:4','seen')
    """)
    p.goto(os.getenv('TEST_URL', 'http://localhost:4174/').rstrip('/') + '/#/tools/projects')
    p.locator('#nk-save').wait_for()
    p.evaluate("""async()=>{
        WS.registry.change('local',{auto:false})
        WS.save('notes',{text:'queued'})
        window.acks=0
        const button=document.querySelector('#nk-save')
        new MutationObserver(list=>{
          for(const row of list)if(row.oldValue!=='saved'&&button.dataset.savePhase==='saved')acks++
        }).observe(button,{attributeOldValue:true,attributeFilter:['data-save-phase']})
        await new Promise(resolve=>navigator.locks.request('nkdb:catalog',()=>new Promise(release=>{
          window.releaseSave=release
          resolve()
        })))
    }""")
    p.locator('#query').focus()
    p.keyboard.press('Control+s')
    p.keyboard.press('Control+s')
    p.wait_for_function("document.querySelector('#nk-save').getAttribute('aria-busy')==='true'")
    assert p.evaluate("!acks && !document.querySelector('[data-nk-saved],.nk-save-aurora') && WS.hasUnsaved()")
    p.evaluate("releaseSave()")
    p.wait_for_function("acks>0 && !WS.hasUnsaved()")
    assert p.evaluate("""()=>acks===1 && document.activeElement===document.querySelector('#query') &&
        JSON.parse(localStorage.getItem(DDB.draft.key('notes'))).data.text==='queued'""")
    p.reload()
    p.locator('#nk-save').wait_for()
    assert p.evaluate("WS.get('notes').text==='queued' && !WS.hasUnsaved()")
    assert not errors, errors
    print('PASS actual save, held lock, repeated key, one confirmation, focus, reload')
    p.context.close()


def hook_fixture(browser):
    # Compile the real control separately. No app storage or network is used here.
    script = subprocess.check_output(['node', '-e', """
        const result=require('esbuild').buildSync({entryPoints:['save-controls.ts'],
          bundle:true,write:false,format:'iife',globalName:'fixture'})
        process.stdout.write(result.outputFiles[0].text)
    """], cwd=Path(__file__).parent).decode()
    p = browser.new_page(service_workers='block', reduced_motion='reduce')
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.set_content('<body data-route="projects"><div id="view"><div data-save-slot></div></div></body>')
    p.add_script_tag(content=script)
    p.evaluate("""async()=>{
        let owner='a',remote='pending',dirty=false,connected=true
        const requests=[]
        const controls=()=>fixture.saveControls({
          t:en=>en, owner:()=>owner, uploadState:()=>remote, dirty:()=>dirty,
          save:()=>new Promise(resolve=>requests.push(resolve)),
          room:()=>false, linked:()=>connected, failed:()=>false, busy:()=>false,
          name:()=>'Synthetic', leave:async()=>false
        })
        const button=()=>document.querySelector('#nk-save')
        const check=(phase,label)=>{
          dispatchEvent(new Event('nk:save-slot-ready'))
          const status=document.querySelector('#nk-save-state')
          if(status.dataset.phase!==phase || status.textContent!==label)
            throw Error([phase,label,status.dataset.phase,status.textContent].join(' / '))
        }
        controls()
        check('pending','Saved locally · Upload pending')
        const observer=new MutationObserver(()=>{})
        observer.observe(button(),{attributes:true})
        observer.observe(document.querySelector('#nk-save-state'),{attributes:true})
        check('pending','Saved locally · Upload pending')
        const repeated=observer.takeRecords().map(row=>row.attributeName)
        observer.disconnect()
        if(repeated.length)throw Error('Repeated toolbar writes: '+repeated.join(','))
        controls()
        check('pending','Saved locally · Upload pending')
        remote='conflict'
        check('conflict','Saved locally · Sync conflict')
        dirty=true
        check('conflict','Unsaved · Sync conflict')
        dirty=false
        remote='failed'
        check('upload-failed','Saved locally · Upload failed')
        document.querySelector('#nk-save-state button').click()
        const details=document.querySelector('dialog.nk-save-details')
        if(!details.open||requests.length||!details.innerText.includes('Upload failed'))
          throw Error('Status inspection changed upload state')
        const retry=details.querySelector('button.btn--primary')
        if(retry.hidden||retry.textContent!=='Retry sync')throw Error('Missing retry')
        retry.click()
        if(requests.length!==1)throw Error('Sync retry must use the existing save path exactly once')
        requests.shift()(false)
        await Promise.resolve()
        remote='synced'
        check('synced','Synced')
        if(button().hasAttribute('data-upload-pending'))throw Error('Pending after sync')
        button().click()
        owner='b'
        remote=undefined
        requests.shift()(true)
        await Promise.resolve()
        check('idle','Saved locally')
        if(window[Symbol.for('nkdb.aurora.timing')])throw Error('Stale owner confirmed')
        connected=false
        remote='pending'
        check('idle','Saved locally')
        const ime=new KeyboardEvent('keydown',{key:'s',ctrlKey:true,isComposing:true,cancelable:true})
        if(!dispatchEvent(ime)||requests.length)throw Error('IME intercepted')
        button().click()
        controls()
        requests.shift()(true)
        await Promise.resolve()
        check('idle','Saved locally')
        if(window[Symbol.for('nkdb.aurora.timing')])throw Error('Disposed owner confirmed')
    }""")
    assert not errors, errors
    print('PASS isolated controls, upload states, remount, account switch, late acknowledgement, IME')
    p.context.close()


with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    actual_save(browser)
    hook_fixture(browser)
