"""Only disposable, isolated browser storage."""
from playwright.sync_api import sync_playwright
import os
base=os.environ.get('TEST_URL','http://localhost:4174/')
with sync_playwright() as pw:
 for name in ['chrome','firefox','webkit']:
    b=pw.chromium.launch(channel='chrome') if name=='chrome' else getattr(pw,name).launch()
    ctx=b.new_context(service_workers='block',reduced_motion='reduce')
    ctx.add_init_script("localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('nkdb:welcome:4','seen')")
    page=ctx.new_page()
    page.set_default_timeout(7000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(base+'#/tools/projects')
    page.wait_for_selector('#nk-save')
    result=page.evaluate("""async()=>{
      const r=WS.registry
      const first=r.add('School'),second=r.add('Work')
      const a=await WS.create('One',{data:{notes:{text:'A'}}},false)
      const b=await WS.create('Two',{data:{notes:{text:'B'}}},false)
      r.plan([a],first);r.plan([b],second)
      if(r.plans().length!==2||r.projects('local').length!==3)throw Error('premature move')
      r.undo()
      if(r.plans().length)throw Error('undo')
      r.plan([a],first);r.plan([b],second)
      await r.commitMoves()
      if((await WS.readProject(a)).data.notes.text!=='A'||r.projects(first)[0].id!==a||r.projects(second)[0].id!==b)throw Error('wrong destination')
      if(r.spaces().find(p=>p.id===first).auto)throw Error('default')
      r.change('local',{auto:false})
      WS.save('notes',{text:'pending'})
      if(!WS.hasUnsaved()||WS.get('notes').text!=='pending'||localStorage.getItem(DDB.draft.key('notes')))throw Error('leaked pending change')
      await WS.saveLocal()
      await WS.saveLocal()
      if(WS.hasUnsaved()||(await WS.pack()).history.length!==1)throw Error('save deduplication')
      WS.save('notes',{text:'revision 2'})
      WS.save('layout',{text:'subsequent slot'})
      const original=Storage.prototype.setItem
      const slot=DDB.draft.key('layout')
      // A single quota error now routes drafts to IndexedDB. Fail both
      // backends to exercise rollback, then retry with only localStorage full.
      const put=IDBObjectStore.prototype.put
      let refused=false,attempted=false
      try{
        Storage.prototype.setItem=function(k,v){
          if(k===slot)throw new DOMException('Full','QuotaExceededError')
          original.call(this,k,v)
        }
        IDBObjectStore.prototype.put=function(value,key){
          if(key===slot){attempted=true;throw new DOMException('Full','QuotaExceededError')}
          return put.apply(this,arguments)
        }
        await WS.saveLocal()
      }catch{refused=true}finally{IDBObjectStore.prototype.put=put;Storage.prototype.setItem=original}
      if(!attempted)throw Error('missing fallback attempt')
      if(!refused||!WS.hasUnsaved()||WS.get('notes').text!=='revision 2'||localStorage.getItem(slot)||
        JSON.parse(localStorage.getItem(DDB.draft.key('notes'))).data.text!=='pending')throw Error('partial write')
      try{
        Storage.prototype.setItem=function(k,v){
          if(k===slot)throw new DOMException('Full','QuotaExceededError')
          original.call(this,k,v)
        }
        await Promise.all([WS.saveLocal(),WS.saveLocal()])
      }finally{Storage.prototype.setItem=original}
      if(WS.get('layout')?.text!=='subsequent slot')throw Error('fallback lost layout')
      if(WS.hasUnsaved()||(await WS.pack()).history.length!==2)throw Error('parallel retry')
      r.change('local',{auto:true})
      WS.save('notes',{text:'automatic'})
      await WS.snapshot()
      if(WS.hasUnsaved()||(await WS.pack()).history.length!==2||
          JSON.parse(localStorage.getItem(DDB.draft.key('notes'))).data.text!=='automatic')throw Error('history throttle held save')
      const p=await WS.create('Untitled',{},false,undefined,{workspaceId:first,temporary:true})
      return [p,first]
    }""")
    # A fresh page cannot read the first tab's synchronous draft cache.
    probe=ctx.new_page()
    probe.goto(base+'#/tools/projects')
    probe.wait_for_selector('#nk-save')
    probe.wait_for_function("()=>WS.get('layout')?.text==='subsequent slot'",timeout=7000)
    probe.close()
    page.goto(base+'?project='+result[0]+'#/tools/projects')
    page.wait_for_selector('#nk-save')
    page.evaluate("WS.save('notes',{text:'temporary'})")
    page.wait_for_timeout(3450)
    assert page.evaluate("WS.isTemporary()&&WS.hasUnsaved()&&!localStorage.getItem(DDB.draft.key('notes'))")
    assert page.evaluate("WS.pack().then(x=>x.history.length)") == 0
    page.keyboard.press('Control+s')
    page.wait_for_function('!WS.hasUnsaved()&&!WS.isTemporary()')
    assert page.evaluate("WS.workspaceId")==result[1]
    page.evaluate("WS.save('notes',{text:'changed'})")
    page.reload()
    page.wait_for_selector('#nk-save')
    assert page.evaluate("WS.get('notes').text")=='temporary'
    page.wait_for_selector('[data-recover-drafts]')
    page.goto(base+'?project='+result[0]+'#/tools/er')
    page.wait_for_selector('#erCanvas')
    page.evaluate("WS.save('notes',{text:'other'});location.hash='#/tools/projects'")
    page.locator('.nk-leave button').last.click()
    assert page.evaluate("WS.hasUnsaved() && location.hash==='#/tools/er'")
    page.evaluate("location.hash='#/tools/projects'")
    page.locator('.nk-leave button').nth(1).click()
    page.wait_for_selector('#sort')
    assert page.evaluate("WS.get('notes').text")=='temporary'
    count=page.evaluate("WS.list().length")
    page.evaluate("WS.save('notes',{text:'leaving'});void WS.create('Cancelled',{},'er',undefined,{temporary:true})")
    page.locator('.nk-leave button').last.click()
    assert page.evaluate("WS.list().length")==count
    page.evaluate("location.hash='#/about'")
    page.locator('.nk-leave button').last.click()
    assert page.evaluate("WS.hasUnsaved() && location.hash==='#/tools/projects'")
    page.evaluate("void (window.vetoed=WS.leave(async()=>false))")
    page.locator('.nk-leave button').nth(1).click()
    assert not page.evaluate("window.vetoed")
    assert page.evaluate("!WS.dropped && WS.hasUnsaved() && WS.get('notes').text==='leaving'")
    other=ctx.new_page()
    other.goto(base+'?project='+result[0]+'#/tools/projects')
    other.wait_for_selector('#nk-save')
    other.evaluate("WS.save('notes',{text:'second tab'})")
    page.evaluate("WS.save('notes',{text:'first tab'});WS.saveLocal()")
    assert other.evaluate("""async()=>{
      try{await WS.saveLocal();return false}catch{
        return WS.hasUnsaved() && WS.get('notes').text==='second tab' &&
          JSON.parse(localStorage.getItem(DDB.draft.key('notes'))).data.text==='first tab'
      }
    }""")
    assert not errors,errors
    print(name,'PASS staged saves, first save, failure rollback, parallel retry, stale tab, deduplication, recovery, moves, cancel & discard')
    b.close()
