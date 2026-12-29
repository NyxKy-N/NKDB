"""Use real tagged draft writers on one isolated origin. Requires the 4.x tags."""
import json
import os
from pathlib import Path
import subprocess
from playwright.sync_api import expect, sync_playwright


def writer(version):
    return subprocess.check_output(['node', '-e', """
        const {execFileSync}=require('node:child_process')
        const load=file=>execFileSync('git',['show','v'+process.argv[1]+':next/'+file+'.ts'],{encoding:'utf8'})
        const source=load('draft-port')
        const idb=source.includes('idb-drafts')
        const {build}=require('esbuild')
        build({stdin:{contents:source+(idb?'\\nexport * from "./idb-drafts"':''),loader:'ts',resolveDir:process.cwd()},
          plugins:[{name:'legacy',setup(b){
            b.onResolve({filter:/idb-drafts$/},()=>({path:'idb-drafts',namespace:'tag'}))
            b.onLoad({filter:/.*/,namespace:'tag'},()=>({contents:load('idb-drafts'),loader:'ts'}))
          }}],bundle:true,format:'iife',globalName:'older',write:false}).then(r=>process.stdout.write(r.outputFiles[0].text))
    """, version], cwd=Path(__file__).parent).decode()


base = os.environ.get('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    with browser.new_context(service_workers='block',reduced_motion='reduce') as context:
        context.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
            localStorage.setItem('nkdb:workspace-tour:1','done')
            localStorage.setItem('designerdb:v1:lang','en')""")
        page=context.new_page()
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.set_default_timeout(15000)

        def projects():
            page.goto(base+'#/tools/projects')
            page.wait_for_selector('#sort')

        def old_edit(version,action):
            page.goto(base+'assets/js/version.js')
            page.add_script_tag(content=writer(version))
            page.evaluate("""async ([version,action])=>{
              const port=older.draftPort(localStorage)
              await older.hydrateDraftsFromIdb?.(localStorage)
              const key='designerdb:v1:draft:notes'
              if(action==='clear')port.removeItem(key)
              else{
                const suffix=action==='large'?'x'.repeat(400000):''
                port.setItem(key,older.draftRecord('notes',{text:version+suffix}))
              }
              await older.flushIdbDrafts?.()
            }""",[version,action])

        def save_large(version):
            page.evaluate("""async version=>{
              if(!WS.save('notes',{text:version+'原文😀'.repeat(100000)}))throw Error('save')
              await WS.snapshot(version)
              const token=JSON.parse(localStorage.getItem(DDB.draft.key('notes')))
              if(!token.__idbDraft)throw Error('missing pointer')
            }""",version)

        projects()
        for count,version in enumerate(['4.0.0','4.0.1','4.0.2','4.0.3','4.5.0'],1):
            save_large(version)
            old_edit(version,'small')
            projects()
            assert page.evaluate("WS.get('notes').text")==version
            page.locator('[data-recover-drafts]').click()
            rows=page.locator('dialog.nk-drafts[open] .nk-draft-list p').filter(has_text='Before version change')
            expect(rows).to_have_count(count)
            with page.expect_download() as downloaded:
                rows.last.get_by_role('button',name='Export draft').click()
            draft=json.loads(downloaded.value.path().read_text(encoding='utf8'))
            assert draft['data']['notes']['text']==version+'原文😀'*100000
            if count==1:
                rows.first.locator('.nk-confirm').click()
                page.wait_for_function('WS.list().length===2')
                assert page.evaluate("""async()=>(
                  await WS.readProject(WS.list().find(p=>p.id!==WS.id).id)
                ).data.notes.text""")==version+'原文😀'*100000
            page.reload()
            page.wait_for_selector('#sort')
            assert page.evaluate("WS.get('notes').text")==version
            page.locator('[data-recover-drafts]').click()
            expect(rows).to_have_count(count)
            page.locator('dialog.nk-drafts[open]').get_by_role('button',name='Close').click()
            page.locator('dialog.nk-drafts[open]').wait_for(state='detached')
            print('PASS',version,'retains both revisions after cold reload')

        save_large('large to large')
        old_edit('4.5.0','large')
        projects()
        assert page.evaluate("WS.get('notes').text")=='4.5.0'+'x'*400000
        page.locator('[data-recover-drafts]').click()
        expect(rows).to_have_count(6)
        old_edit('4.0.3','small')
        projects()
        assert page.evaluate("WS.get('notes').text")=='4.0.3'
        page.locator('[data-recover-drafts]').click()
        expect(rows).to_have_count(7)
        page.locator('dialog.nk-drafts[open]').get_by_role('button',name='Close').click()
        page.locator('dialog.nk-drafts[open]').wait_for(state='detached')
        save_large('cleared')
        old_edit('4.5.0','clear')
        projects()
        assert page.evaluate("WS.get('notes')") is None
        page.locator('[data-recover-drafts]').click()
        expect(rows).to_have_count(7)
        assert not errors,errors
        print('PASS 4.5 large replacement, consecutive downgrade and explicit clear')

        # Interrupt publication to the existing recovery UI. The source copy
        # and the legacy edit must both survive an aborted transfer.
        page.locator('dialog.nk-drafts[open]').get_by_role('button',name='Close').click()
        page.locator('dialog.nk-drafts[open]').wait_for(state='detached')
        save_large('before interrupted transfer')
        old_edit('4.0.3','small')
        page.add_init_script("""{
          const add=IDBObjectStore.prototype.add
          IDBObjectStore.prototype.add=function(value,key){
            const result=add.call(this,value,key)
            if(this.name==='files'&&String(key).includes('/unsaved/rollback-')&&!sessionStorage.aborted){
              sessionStorage.aborted='yes'
              this.transaction.abort()
            }
            return result
          }
        }""")
        page.goto(base+'#/tools/projects')
        page.wait_for_selector('[data-upgrade-retry]')
        assert page.evaluate("JSON.parse(localStorage.getItem('designerdb:v1:draft:notes')).data.text")=='4.0.3'
        page.locator('[data-upgrade-retry]').click()
        page.wait_for_selector('#sort')
        page.locator('[data-recover-drafts]').click()
        expect(rows).to_have_count(8)
        with page.expect_download() as downloaded:
            rows.last.get_by_role('button',name='Export draft').click()
        draft=json.loads(downloaded.value.path().read_text(encoding='utf8'))
        assert draft['data']['notes']['text']=='before interrupted transfer'+'原文😀'*100000
        assert page.evaluate("WS.get('notes').text")=='4.0.3'
        print('PASS recovery transaction abort, retry and exact download')
