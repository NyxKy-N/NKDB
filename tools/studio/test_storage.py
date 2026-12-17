"""Run from the repository root against an isolated TEST_URL."""

import os

from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    b = pw.chromium.launch(channel="chrome")
    ctx = b.new_context(service_workers="block")
    a, c = ctx.new_page(), ctx.new_page()
    for p in (a, c):
        p.goto(os.environ["TEST_URL"] + "#/about")
        p.wait_for_selector(".info-page")
        p.evaluate("DDB.draft.load('er')")
    assert a.evaluate("WS.save('er',{model:{name:'A'}})")
    assert not c.evaluate("WS.save('er',{model:{name:'B'}})")
    assert not c.evaluate("DDB.draft.clear('er')")
    assert a.evaluate("WS.get('er').model.name") == "A"
    assert (
        c.evaluate(
            "WS.readProject(WS.list().find(x=>x.id!==WS.id).id).then(x=>x.data.er.model.name)"
        )
        == "B"
    )
    a.evaluate("Promise.all(Array.from({length:8},(_,i)=>WS.snapshot('qa'+i)))")
    assert (
        c.evaluate(
            "WS.pack().then(x=>new Set(x.history.map(h=>h.label).filter(n=>n.startsWith('qa'))).size)"
        )
        == 8
    )
    print("PASS stale save, stale deletion, recovery, concurrent snapshots")
    assert a.evaluate("""async()=>{
      const count=WS.list().length;
      const obj={format:'deepDB/2',data:{er:{model:{name:'older'}}},database:'AQI='};
      await WS.file(WS.id+'/db',new Uint8Array([9]));
      const original=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(k==='deepdb:2:projects')throw Error('quota');
        return original.call(this,k,v);
      };
      let rejected=false;
      try{await WS.replaceVersion(WS.id,obj)}catch{rejected=true}
      finally{Storage.prototype.setItem=original}
      if(!rejected || WS.get('er').model.name!=='A' || (await WS.file(WS.id+'/db'))[0]!==9)return false;
      await WS.replaceVersion(WS.id,obj);
      const backup=(await WS.pack()).history[0];
      if(!backup.recovery || backup.obj.data.er.model.name!=='A' || (await WS.file(WS.id+'/db'))[0]!==1)return false;
      await WS.replaceVersion(WS.id,backup.obj);
      return WS.get('er').model.name==='A' && (await WS.file(WS.id+'/db'))[0]===9 && WS.list().length===count;
    }""")
    print("PASS restore rollback on quota, database recovery, unchanged project count")
    b.close()
