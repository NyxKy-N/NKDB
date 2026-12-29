"""Intercept only the synthetic workspace in a new browser context."""
import os, json
from playwright.sync_api import sync_playwright

base=os.environ.get('TEST_URL','http://localhost:4174/').rstrip('/')
cases={
 'D1':"""async()=>{
   WS.save('notes',{text:'local A'})
   WS.save('layout',{text:'local B'})
   const a=DDB.draft.key('notes'),b=DDB.draft.key('layout')
   const put=IDBObjectStore.prototype.put,remove=Storage.prototype.removeItem
   let refused=false,rollback=false,error
   try{
     IDBObjectStore.prototype.put=function(v,k){
       if(k===WS.id+'/history'){refused=true;throw Error('history refused')}
       return put.apply(this,arguments)
     }
     Storage.prototype.removeItem=function(k){
       if(k===b){rollback=true;throw Error('second failure')}
       return remove.apply(this,arguments)
     }
     await WS.saveLocal()
   }catch(e){error=e}finally{IDBObjectStore.prototype.put=put;Storage.prototype.removeItem=remove}
   const restored=!localStorage.getItem(a),dirty=WS.hasUnsaved()
   const original=error?.cause?.message==='history refused',reported=error?.errors?.some(e=>e.message==='second failure')
   let retried=false
   try{await WS.saveLocal();retried=!WS.hasUnsaved()&&WS.get('layout').text==='local B'&&WS.get('notes').text==='local A'}catch{}
   return {refused,rollback,restored,dirty,original,reported:!!reported,retried}
 }""",
 'D2':"""async()=>{
   WS.renameProject(WS.id,'first')
   WS.save('notes',{text:'first'})
   const put=IDBObjectStore.prototype.put
   let injected=false,renamed=false
   IDBObjectStore.prototype.put=function(v,k){
     if(k===WS.id+'/history'&&!injected){
       injected=true
       try{WS.renameProject(WS.id,'second','first');renamed=true}catch{}
       WS.save('notes',{text:'second'})
     }
     return put.apply(this,arguments)
   }
   try{await WS.saveLocal()}finally{IDBObjectStore.prototype.put=put}
   const dirty=WS.hasUnsaved(),first=WS.current().name==='first'&&JSON.parse(localStorage.getItem(DDB.draft.key('notes'))).data.text==='first'
   await WS.saveLocal()
   return {injected,renamed,dirty,first,second:WS.current().name==='second'&&WS.get('notes').text==='second'&&!WS.hasUnsaved()}
 }""",
 'D2-lock':"""async()=>{
   let release
   await new Promise(resolve=>navigator.locks.request('nkdb:catalog',()=>new Promise(done=>{
     release=done
     resolve()
   })))
   WS.renameProject(WS.id,'first')
   WS.save('notes',{text:'first'})
   const waiting=WS.saveLocal()
   try{
     WS.renameProject(WS.id,'second','first')
     WS.save('notes',{text:'second'})
   }finally{release()}
   await waiting
   const original=WS.current().name==='first'&&JSON.parse(localStorage.getItem(DDB.draft.key('notes'))).data.text==='first'
   const dirty=WS.hasUnsaved()&&WS.get('notes').text==='second'
   const firstVersion=(await WS.pack()).history.some(v=>v.obj?.name==='first'&&v.obj.data?.notes?.text==='first')
   await WS.saveLocal()
   return {original,dirty,firstVersion,second:WS.current().name==='second'&&!WS.hasUnsaved()}
 }""",
 'D3':"""async()=>{
   WS.save('notes',{text:'first'})
   const put=IDBObjectStore.prototype.put
   let injected=false,refused=false
   IDBObjectStore.prototype.put=function(v,k){
     if(k===WS.id+'/history'&&!injected){
       injected=true
       WS.renameProject(WS.id,'late')
     }
     return put.apply(this,arguments)
   }
   try{await WS.saveForUpdate()}catch{refused=true}finally{IDBObjectStore.prototype.put=put}
   const dirty=WS.hasUnsaved()
   const verify=await WS.saveForUpdate()
   const ready=!!verify?.()
   WS.renameProject(WS.id,'after')
   return {injected,refused,dirty,ready,stale:verify?.()===false}
 }""",
}
with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as browser:
 failed=[]
 for case,probe in cases.items():
  p=browser.new_page(service_workers='block',reduced_motion='reduce')
  p.add_init_script("localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('nkdb:welcome:4','seen')")
  p.goto(base+'/#/tools/projects')
  p.locator('#nk-save').wait_for()
  p.evaluate("WS.registry.change('local',{auto:false})")
  result=p.evaluate(probe)
  if case in ('D1','D2','D2-lock'):
   p.reload()
   p.locator('#nk-save').wait_for()
   result['reopened']=p.evaluate("WS.get('notes')?.text==='local A'&&WS.get('layout')?.text==='local B'" if case=='D1' else "WS.current().name==='second'&&WS.get('notes')?.text==='second'")
  print(case,json.dumps(result),flush=True)
  if not all(result.values()):failed.append(case)
  p.context.close()
 assert not failed,failed
