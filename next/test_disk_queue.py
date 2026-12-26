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
    page.evaluate("""async()=>{
      const key='local/history'
      const tx=nkDisk.db.transaction('files','readwrite')
      tx.objectStore('files').put(['first','second'].map(name=>({obj:{database:{name,value:'AA=='}}})),key)
      await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=no})
      window.rows=[]
      __TAURI_INTERNALS__.invoke=async(cmd,args)=>{
        if(cmd==='workspace_load')return rows
        if(cmd==='workspace_electron')return []
        if(cmd==='workspace_commit')rows.push(...args.changes)
      }
      await nkDisk.flush([key])
      if(JSON.parse(rows[0].value).pool.length!==1)throw Error('duplicate payload')
    }""")
    page.add_script_tag(content=bundle)
    page.evaluate("""async()=>{
      await nkReady
      const req=nkDisk.db.transaction('files').objectStore('files').get('local/history')
      const [a,b]=await new Promise((ok,no)=>{req.onsuccess=()=>ok(req.result);req.onerror=no})
      if(a.obj.database.name!=='first'||b.obj.database.name!=='second')throw Error('metadata lost')
      a.obj.database.value='new'
      if(b.obj.database.value!=='AA==')throw Error('shared mutable history')
    }""")
    page.evaluate("""async()=>{
      const key='designerdb:v1:draft:er'
      const before=JSON.stringify({data:{name:'A'.repeat(70000)+'😀'}})
      const after=before.replace('😀','😁')
      let phase=0
      __TAURI_INTERNALS__.invoke=async(cmd,args)=>{
        if(phase++===0){
          if(cmd!=='workspace_commit'||args.changes[0].value!==before)throw Error('missing base')
          return
        }
        if(cmd!=='workspace_patch'||args.changes.length||args.patches.length!==1)throw Error('missing patch')
        const d=args.patches[0]
        if(d.revision!==1||d.middle!=='😁'||before.slice(0,d.left)+d.middle+before.slice(before.length-d.right)!==after)throw Error('bad splice')
        if(phase===2)throw Error('temporary failure')
      }
      nkDisk.storage.setItem(key,before)
      await nkDisk.flush()
      nkDisk.storage.setItem(key,after)
      await nkDisk.flush().catch(()=>{})
      if(!nkDisk.failed||!nkDisk.needsFlush)throw Error('lost retry')
      await nkDisk.flush()
      if(phase!==3||nkDisk.failed||nkDisk.needsFlush)throw Error('retry failed')
    }""")
    # A rejected catalog batch may race twice. Never force a retry across
    # a structural edit, an overlapping project or a newer draft revision.
    for case in ('disjoint','same','reordered','removed','moved','draft','race'):
        tab=browser.new_page()
        tab.route('http://localhost/**',lambda route:route.fulfill(content_type='text/html',body='<title>Concurrent</title>'))
        tab.goto('http://localhost/')
        tab.evaluate('''scenario=>{
          window.isTauri=true
          const index='deepdb:2:projects', draft='designerdb:v1:draft:notes:a'
          window.rows=[{id:'a',name:'A'},{id:'b',name:'B'}]
          window.version=1
          window.attempts=0
          window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
            if(cmd==='workspace_load')return [
              {key:'deepdb:2:electron-import-v1',value:'1',revision:1},
              {key:index,value:JSON.stringify(rows),revision:version},
              {key:draft,value:'{}',revision:scenario==='draft'&&version>1?2:1}
            ]
            if(cmd!=='workspace_commit')throw Error(cmd)
            attempts++
            if(attempts===1){
              if(scenario==='same')rows[0].name='peer'
              else if(scenario==='reordered')rows.reverse()
              else if(scenario==='removed')rows.pop()
              else if(scenario==='moved')rows[1].workspaceId='other'
              else rows[1].name='peer'
              version++
            }else if(scenario==='race')version++
            const catalog=args.changes.find(r=>r.key===index)
            const file=args.changes.find(r=>r.key===draft)
            if(!catalog||!file)throw Error('partial batch')
            if(catalog.revision!==version||file.revision!==(scenario==='draft'?2:1))throw Error('revision conflict')
            version++;rows=JSON.parse(catalog.value)
          }}
        }''',case)
        tab.add_script_tag(content=bundle)
        result=tab.evaluate('''async()=>{
          await nkReady
          nkDisk.storage.setItem('deepdb:2:projects',JSON.stringify([{id:'a',name:'local'},{id:'b',name:'B'}]))
          nkDisk.storage.setItem('designerdb:v1:draft:notes:a','{"text":"new"}')
          try{await nkDisk.flush()}catch(e){if(!String(e).includes('revision conflict'))throw e}
          return [attempts,nkDisk.failed,nkDisk.needsFlush,rows.map(r=>r.name)]
        }''')
        if case=='disjoint':
            assert result==[2,False,False,['local','peer']],result
        else:
            assert result[:3]==[2 if case in ('draft','race') else 1,True,True] and 'local' not in result[3],(case,result)
        tab.close()
    print('PASS disjoint native catalog retry and six atomic rejection cases')
    browser.close()
    print("PASS native queued A/B/A, revision order and bounded continuous save and isolated pooled history")
