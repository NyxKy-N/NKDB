"""Real IndexedDB writes, controlled callback interleaving and staged translatER metadata."""
import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 for engine in os.getenv('NKDB_BROWSERS','chrome,chromium,firefox,webkit').split(','):
  b=pw.chromium.launch(channel='chrome') if engine=='chrome' else getattr(pw,engine).launch()
  ctx=b.new_context(service_workers='block',reduced_motion='reduce')
  ctx.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
  base=os.environ['TEST_URL']+'#/tools/projects'
  p=ctx.new_page()
  p.set_default_timeout(12000)
  p.goto(base)
  p.wait_for_selector('#sort')
  p.evaluate("""async()=>{
    WS.registry.change('local',{auto:false})
    const t={tables:[],model:null,dialect:'PostgreSQL'}
    for(const delta of [{annotations:[{id:'one',text:'Note'}]},{annotations:[]},{dialect:'MySQL'},{syncBaseline:[{id:'one',name:'Base',attrs:[]}]}]){
      Object.assign(t,delta)
      if(!WS.save('translater',t)||!WS.hasUnsaved())throw Error('metadata skipped')
      await WS.saveLocal()
      if(JSON.stringify((await WS.pack()).data.translater)!==JSON.stringify(t))throw Error('metadata changed')
    }
    const before=(await WS.pack()).history.length
    if(before!==4)throw Error('dedup '+before)
    WS.save('translater',{...t,sql:'derived',view:{x:1}})
    if(WS.hasUnsaved())throw Error('transient fields')
    WS.registry.change('local',{auto:true})
    window.slot=DDB.draft.key('er')
    window.large=name=>WS.save('er',{model:{name,entities:[],relationships:[],isas:[],description:'x'.repeat(400000)}})
    large('durable')
    await WS.snapshot('durable')
    window.pointer=localStorage.getItem(slot)
    if(!JSON.parse(pointer).__idbDraft)throw Error('no sentinel')
    const put=IDBObjectStore.prototype.put
    window.shouldFail=true;window.attempts=0
    IDBObjectStore.prototype.put=function(...args){
      if(this.name==='drafts'&&shouldFail){attempts++;throw new DOMException('test','QuotaExceededError')}
      return put.apply(this,args)
    }
    large('A');large('B');large('A')
    if(!await WS.snapshot('must reject').then(()=>false,()=>true))throw Error('false success')
    if(localStorage.getItem(slot)!==pointer||DDB.draft.load('er').model.name!=='durable')throw Error('wrong rollback')
    if(document.querySelector('.nk-save-aurora'))throw Error('false animation')
    window.shouldFail=false
  }""")
  p.reload()
  p.wait_for_selector('#sort')
  assert p.evaluate("DDB.draft.load('er').model.name")=='durable'
  peer=ctx.new_page()
  peer.goto(base)
  peer.wait_for_selector('#sort')
  p.evaluate("""()=>{
    const desc=Object.getOwnPropertyDescriptor(IDBTransaction.prototype,'oncomplete')
    Object.defineProperty(IDBTransaction.prototype,'oncomplete',{...desc,set(fn){
      if(this.db.name!=='nkdb-drafts-v1'||this.mode!=='readwrite')return desc.set.call(this,fn)
      desc.set.call(this,event=>{window.publish=()=>fn.call(this,event)})
      Object.defineProperty(IDBTransaction.prototype,'oncomplete',desc)
    }})
    WS.save('er',{model:{name:'late',entities:[],relationships:[],isas:[],description:'y'.repeat(400000)}})
  }""")
  p.wait_for_function('!!window.publish')
  assert peer.evaluate("WS.save('er',{model:{name:'peer',entities:[],relationships:[],isas:[]}})")
  p.evaluate("publish()")
  # Wait for the active toolbar after a cross-tab refresh. The failure
  # must still appear within the original timeout, with the retry action.
  p.wait_for_function("document.querySelector('#nk-save-state')?.dataset.phase==='failed' && document.querySelector('#nk-save')?.hasAttribute('data-retry')")
  p.reload()
  p.wait_for_selector('#sort')
  assert p.evaluate("DDB.draft.load('er').model.name")=='peer'
  peer.reload()
  peer.wait_for_selector('#sort')
  if p.evaluate('!!navigator.locks'):
   p.evaluate("""()=>new Promise(ready=>{
      window.lockName='nkdb:draft:nkdb-drafts-v1:'+DDB.draft.key('er')
      navigator.locks.request(lockName,()=>new Promise(release=>{window.release=release;ready()}))
   })""")
   for tab,name in [(p,'winner'),(peer,'stale')]:
    tab.evaluate("""name=>{
      window.publicationFailure=false
      addEventListener('nkdb:idb-write-failed',()=>window.publicationFailure=true,{once:true})
      WS.save('er',{model:{name,entities:[],relationships:[],isas:[],description:'z'.repeat(400000)}})
    }""",name)
    p.wait_for_function("async count=>(await navigator.locks.query()).pending.filter(l=>l.name===lockName).length>=count",arg=1 if tab==p else 2)
   p.evaluate('release()')
   try:
    peer.wait_for_function("window.publicationFailure",timeout=6000)
    peer.wait_for_function("document.querySelector('#nk-save-state')?.dataset.phase==='failed' && document.querySelector('#nk-save')?.hasAttribute('data-retry')",timeout=6000)
   except Exception:
    for tab in [p,peer]:
     print(engine,tab.evaluate("""()=>[publicationFailure,document.querySelector('#nk-save-state').dataset.phase,DDB.draft.load('er')?.model?.name,JSON.parse(localStorage.getItem(DDB.draft.key('er')))?.rev]""" ))
    raise
   p.reload()
   p.wait_for_selector('#sort')
   assert p.evaluate("DDB.draft.load('er').model.name")=='winner'
   print(engine,'PASS two large drafts queued on the same base')
  # Stop between each committed IDB phase and localStorage publication.
  # Both an unclaimed payload and a claimed generation must be harmless.
  for stop_after in (1,2):
   previous=p.evaluate("DDB.draft.load('er').model.name")
   p.evaluate("""stopAfter=>{
     const desc=Object.getOwnPropertyDescriptor(IDBTransaction.prototype,'oncomplete')
     let writes=0
     Object.defineProperty(IDBTransaction.prototype,'oncomplete',{...desc,set(fn){
       if(this.db.name!=='nkdb-drafts-v1'||this.mode!=='readwrite'||++writes!==stopAfter)return desc.set.call(this,fn)
       desc.set.call(this,()=>{window.orphanCommitted=true})
       Object.defineProperty(IDBTransaction.prototype,'oncomplete',desc)
     }})
     WS.save('er',{model:{name:'unpublished',entities:[],relationships:[],isas:[],description:'m'.repeat(400000)}})
   }""",stop_after)
   p.wait_for_function('window.orphanCommitted===true')
   p.close()
   p=ctx.new_page()
   p.set_default_timeout(12000)
   p.goto(base)
   p.wait_for_selector('#sort')
   assert p.evaluate("DDB.draft.load('er').model.name")==previous
   print(engine,'PASS interrupted publication after transaction',stop_after)
  p.evaluate("""async()=>{
    WS.save('er',{model:{name:'after crash',entities:[],relationships:[],isas:[],description:'n'.repeat(400000)}})
    await WS.snapshot('after crash')
  }""")
  p.reload()
  p.wait_for_selector('#sort')
  assert p.evaluate("DDB.draft.load('er').model.name")=='after crash'
  print(engine,'PASS staged metadata, ABA failure, cold reload, late IDB completion vs second tab')
  b.close()
