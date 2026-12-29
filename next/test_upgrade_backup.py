"""First-visit browser migration, with isolated storage and no network backup."""
import os
from playwright.sync_api import sync_playwright

base = os.environ.get('TEST_URL', 'http://localhost:4174/').rstrip('/') + '/'
url = base+'#/tools/projects'

def new_page(context):
    p = context.new_page()
    p.set_default_timeout(12000)
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('designerdb:v1:lang','en')""")
    return p

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    with browser.new_context(service_workers='block') as context:
        p = new_page(context)
        p.goto(url)
        p.wait_for_selector('#sort')
        assert p.evaluate('WS.upgradeBackup.status()') is None
        # A previous empty visit must not consume the one-time snapshot.
        p.evaluate("""async()=>{
          const project={id:'legacy',name:'Legacy'}
          localStorage.setItem('deepdb:2:projects',JSON.stringify([project,{id:'trash',name:'Archived',deleted:true}]))
          const large=JSON.stringify({kind:'notes',data:{text:'原文'.repeat(220000)}})
          const key='designerdb:v1:draft:notes:legacy'
          const marker={__idbDraft:true,bytes:new TextEncoder().encode(large).length,updatedAt:1,rev:'before',immutable:true}
          localStorage.setItem(key,JSON.stringify(marker))
          localStorage.setItem('designerdb:v1:draft:er:legacy',JSON.stringify({kind:'er',
            data:{model:{entities:[],relationships:[],isas:[],name:'Before'}}}))
          localStorage.setItem('designerdb:v1:draft:notes:trash',JSON.stringify({data:{text:'Trash note'}}))
          async function put(name,store,values){
            const db=await new Promise((ok,no)=>{
              const req=indexedDB.open(name)
              req.onupgradeneeded=()=>req.result.createObjectStore(store)
              req.onsuccess=()=>ok(req.result)
              req.onerror=()=>no(req.error)
            })
            const tx=db.transaction(store,'readwrite')
            for(const [path,value] of values)tx.objectStore(store).put(value,path)
            await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=()=>no(tx.error)})
            db.close()
          }
          await put('nkdb-drafts-v1','drafts',[[key+String.fromCharCode(0)+'before',large]])
          const row={revisionId:'v1',at:10,pinned:true,milestone:'Base',outgoing:{uid:'private',id:'job'},
            obj:{name:'Legacy',database:{value:'AQID',legacyTag:'preserve'},data:{notes:{text:'First'}}}}
          await put('deepDB-studio','files',[
            ['legacy/history',[row]],['legacy/db',new Uint8Array([1,2,3])],
            ['legacy/unsaved/123/notes',{name:'Legacy',at:123,raw:JSON.stringify({kind:'notes',data:{text:'unsaved'}})}],
            ['legacy/dav-v2',{password:'must-never-be-copied'}]])
        }""")
        p.reload()
        p.wait_for_selector('#sort')
        status = p.evaluate('WS.upgradeBackup.status()')
        assert [x['id'] for x in status['projects']]==['legacy','trash']
        assert p.evaluate("""async()=>{
          const a=await WS.upgradeBackup.exportProject('legacy')
          return a.data.notes.text==='原文'.repeat(220000)&&a.data.er.model.name==='Before'&&
            a.database==='AQID'&&a.history[0].obj.database===a.database&&
            !('outgoing' in a.history[0])&&a.history[0].milestone==='Base'&&
            (await WS.upgradeBackup.exportProject('trash')).data.notes.text==='Trash note'
        }""")
        p.evaluate("""()=>localStorage.setItem('designerdb:v1:draft:er:legacy',
            JSON.stringify({kind:'er',data:{model:{entities:[],relationships:[],isas:[],name:'After'}}}))""")
        p.reload()
        p.wait_for_selector('#sort')
        assert p.evaluate('WS.upgradeBackup.status()')==status
        assert p.evaluate("""async()=>{
            const before=localStorage.getItem('deepdb:2:projects')
            const get=IDBObjectStore.prototype.get
            let staged='',failed=false
            IDBObjectStore.prototype.get=function(key){
                const request=get.call(this,key)
                if(this.name==='files'&&typeof key==='string'&&key.endsWith('/history')&&
                   !['legacy/history','trash/history','local/history'].includes(key)){
                    staged=key.split('/')[0]
                    request.addEventListener('success',()=>this.transaction.abort())
                }
                return request
            }
            try{await WS.upgradeBackup.restore('legacy')}
            catch{failed=true}
            finally{IDBObjectStore.prototype.get=get}
            if(!failed||!staged||before!==localStorage.getItem('deepdb:2:projects'))return false
            if(Object.keys(localStorage).some(k=>k.endsWith(':'+staged)))return false
            for(const path of ['db','history','unsaved/123/notes'])
              if(await WS.file(staged+'/'+path)!==undefined)return false
            return (await WS.readProject('legacy')).data.er.model.name==='After'
        }""")
        print('PASS read-back failure rolls back the unpublished copy and attachments')
        copy=p.evaluate("WS.upgradeBackup.restore('legacy')")
        assert copy and copy!='legacy'
        p.reload()
        p.wait_for_selector('#sort')
        assert p.evaluate("""async id=>{
            const a=await WS.readProject(id)
            const db=await new Promise(ok=>{
                const request=indexedDB.open('deepDB-studio')
                request.onsuccess=()=>ok(request.result)
            })
            const tx=db.transaction('files')
            const history=tx.objectStore('files').get(id+'/history')
            await new Promise(ok=>tx.oncomplete=ok)
            db.close()
            return a.data.notes.text==='原文'.repeat(220000)&&a.data.er.model.name==='Before'&&
              a.database==='AQID'&&a.history[0].pinned&&a.history[0].obj.data.notes.text==='First'&&
              history.result[0].obj.database.legacyTag==='preserve'&&
              (await WS.file(id+'/unsaved/123/notes')).at===123&&!(await WS.file(id+'/dav-v2'))&&
              (await WS.readProject('legacy')).data.er.model.name==='After'
        }""",copy)
        print('PASS immutable backup, large drafts, trash, history, attachments, unsaved entries and private exclusions')
        assert p.evaluate("""async()=>{
            const request=indexedDB.open('nkdb-upgrade-5')
            const db=await new Promise(ok=>request.onsuccess=()=>ok(request.result))
            const tx=db.transaction('projects','readwrite'),s=tx.objectStore('projects')
            const q=s.get('project/legacy')
            q.onsuccess=()=>{q.result.payload.database='broken';s.put(q.result,'project/legacy')}
            await new Promise(ok=>tx.oncomplete=ok)
            db.close()
            const before=localStorage.getItem('deepdb:2:projects')
            try{await WS.upgradeBackup.restore('legacy');return false}
            catch{return before===localStorage.getItem('deepdb:2:projects')}
        }""")
        print('PASS corrupt backup rejected before writing')
    with browser.new_context(service_workers='block') as context:
        p=new_page(context)
        p.add_init_script("""if(!sessionStorage.retry){
          localStorage.setItem('designerdb:v1:draft:notes',JSON.stringify({data:{text:'Original'}}))
          const add=IDBObjectStore.prototype.add
          IDBObjectStore.prototype.add=function(value,key){
            if(this.transaction.db.name==='nkdb-upgrade-5'&&key==='manifest')
              throw new DOMException('Full','QuotaExceededError')
            return add.call(this,value,key)
          }
        }""")
        p.goto(url)
        p.wait_for_selector('[data-upgrade-retry]')
        assert p.evaluate("""()=>!window.WS&&JSON.parse(localStorage.getItem('designerdb:v1:draft:notes')).data.text==='Original'""")
        p.evaluate("sessionStorage.retry='1'")
        p.click('[data-upgrade-retry]')
        p.wait_for_selector('#sort')
        assert p.evaluate("""async()=> (await WS.upgradeBackup.exportProject('local')).data.notes.text==='Original'""")
        print('PASS interrupted transaction rolls back and retry preserves source')
    browser.close()
