"""Isolated browser tests for native mirror interruption and DAV revision-only conflict choices."""
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright


def bundle(name):
    return subprocess.check_output(['node', '-e',
        "require('esbuild').build({entryPoints:[process.argv[1]],bundle:true,define:{__EXAM__:'false'},format:'iife',globalName:'Api',"
        "write:false}).then(r=>process.stdout.write(r.outputFiles[0].text))",name], cwd=Path(__file__).parent).decode()


with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    p=browser.new_page(service_workers='block')
    p.route('**/*',lambda route:route.fulfill(body='<body data-route="projects"></body>',content_type='text/html'))
    p.goto('https://localhost/')
    errors=[]
    p.on('pageerror',lambda error: errors.append(str(error)))
    p.evaluate("""async()=>{
      const db=await new Promise(resolve=>{
        const req=indexedDB.open('native-test')
        req.onupgradeneeded=()=>req.result.createObjectStore('files')
        req.onsuccess=()=>resolve(req.result)
      })
      window.writes=0
      window.copies=[]
      window.nkDisk={storage:localStorage,db,flush:async()=>{if(++writes===1)throw Error('offline')}}
      window.DDB={room:{},store:{save(){}},util:{uid:()=>String(Math.random())},
        io:{download:(file,data)=>copies.push(JSON.parse(data))},
        draft:{key:k=>k,load:k=>JSON.parse(localStorage.getItem(k))?.data,save:()=>true,clear:()=>true}}
      window.DDB_BOOT={theme(){}}
      localStorage.setItem('notes',JSON.stringify({data:{text:'initial'}}))
    }""")
    p.add_script_tag(content=bundle('workspace-controller.ts'))
    assert not errors,errors
    p.evaluate("""async()=>{
      const local=await WS.syncSnapshot()
      window.saved=WS.replaceVersion(WS.id,{...local,data:{notes:{text:'restored'}}},local,()=>true,true)
    }""")
    p.wait_for_selector('#nk-restore-error',timeout=3000)
    assert p.evaluate("WS.writeFailed&&!WS.save('notes',{})&&!DDB.draft.clear('notes')")
    p.get_by_text('Export previous').click()
    p.get_by_text('Export restored').click()
    assert p.evaluate("copies.map(x=>x.data.notes.text)")==['initial','restored']
    p.get_by_text('Retry',exact=True).click()
    assert p.evaluate("""async()=>{await saved;const copy=await WS.pack();return !WS.writeFailed&&writes===2&&
      copy.history.length===1&&copy.history[0].obj.data.notes.text==='initial'&&copy.data.notes.text==='restored'}""")
    p.add_script_tag(content=bundle('recovery-cloud.ts'))
    p.evaluate("""async()=>{
      const buttons={}, stored={uid:'a',tag:'"v1"',cipher:'keep'}
      const project={data:{},format:'deepDB/2'}
      let calls=0
      const env={list:()=>[{id:"local"}],WS:{id:'local',json:(_,def)=>def,check(){},data:()=>({}),compareER(){},syncSnapshot:async()=>project,
        file:async(key,value)=>value?Object.assign(stored,value):stored},DDB:{},t:en=>en,
        binding:{uid:'a',tag:stored.tag,blocked:true,url:'https://localhost/file',auth:'local test',name:'file'},
        strong:()=>true,lock:fn=>fn(),sync:async()=>calls++,fingerprint:()=> 'fresh',
        bind:()=>{throw Error('authorization must not change')},slot:'local/dav-v2',
        section:()=>({field:()=>document.createElement('input'),body:document.createElement('div'),
          box:Object.assign(document.createElement('details'),{innerHTML:'<summary>Cloud</summary>'}),button:(text,fn)=>buttons[text]=fn})}
      window.fetch=async()=>new Response(JSON.stringify(project),{headers:{etag:'"v2"'}})
      Api.createCloud(env)(document.body)
      await buttons['Review cloud version']()
      async function replace(){
        const pending=buttons['Replace local project']()
        const dialog=document.querySelector('dialog.nk-confirm[open]')
        if(!dialog?.textContent.includes('file'))throw Error('missing replace confirmation')
        dialog.querySelector('button[value=ok]').click()
        await pending
      }
      stored.uid='another-tab'
      let conflict=false
      try{await replace()}catch(e){conflict=e.status===412}
      if(!conflict||calls||stored.uid!=='another-tab')throw Error('stale tab changed binding')
      stored.uid='a'
      await replace()
      if(calls!==1||stored.mode!=='pull'||stored.tag!=='"v2"'||stored.uid!=='a'||stored.cipher!=='keep'||stored.auth)
        throw Error('queue identity or credentials changed')
    }""")
    # Explicit reauthorization uses a new queue identity. Stale history stays
    # local, and the other tabs receive the refresh notification.
    p.evaluate("""()=>{
      document.body.replaceChildren()
      window.DDB.ui={toast(){}}
      window.signals=[]
      const peer=new BroadcastChannel('nkdb-'+WS.id+'/dav-v2')
      peer.onmessage=e=>signals.push(e.data)
      window.peer=peer
      window.fetch=async (url,options)=>{
        if(options.method==='PROPFIND')return new Response(
          '<multistatus xmlns="DAV:"><response><href>work.nkdb</href><getetag>"etag"</getetag></response></multistatus>')
        throw Error('offline test')
      }
      Object.defineProperty(navigator,'onLine',{value:false})
    }""")
    p.add_script_tag(content=bundle('recovery.ts'))
    p.evaluate("""()=>{
      NKStorage.cloud(document.body)
      document.querySelector('details').open=true
    }""")
    p.set_default_timeout(4000)
    for folder in ('one','two'):
        p.get_by_label('WebDAV URL').fill('https://localhost/'+folder+'/')
        p.get_by_label('Username').fill('test')
        p.get_by_label('App password').fill('placeholder')
        p.get_by_text('Connect and list',exact=True).click()
        p.get_by_text('Auto-sync · work.nkdb',exact=True).click()
        p.locator('dialog.nk-confirm[open] button[value=ok]').click()
        p.wait_for_function("n=>signals.filter(x=>x==='reset').length===n",arg=1 if folder=='one' else 2)
        if folder=='one':
            p.evaluate("""async()=>{
              window.queued=NKStorage.queueVersion()
              if(!queued)throw Error('missing queue')
              if(!await WS.manualSave('test'))throw Error('save')
              if(!await WS.nextVersion(queued.uid))throw Error('no pending version')
            }""")
    assert p.evaluate("""async()=>NKStorage.queueVersion().uid!==queued.uid&&
      !(await WS.nextVersion(queued.uid))&&!(await WS.nextVersion(NKStorage.queueVersion().uid))&&
      (await WS.pack()).history.some(v=>v.label==='test')""")
    assert not errors,errors
    browser.close()
    print('PASS native retry, previous and restored exports, single rollback, DAV queue identity and stale tab')
