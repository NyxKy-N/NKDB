"""A failed cloud pull or merge must leave project, versions and DB untouched."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    p = browser.new_page(service_workers='block')
    p.goto(os.environ['TEST_URL'] + '#/tools/projects')
    p.wait_for_function('window.WS?.syncSnapshot && document.body.dataset.route==="projects"')
    p.evaluate("""async()=>{
      if(!WS.save('notes',{text:'keep me'}))throw Error('seed')
      const previous=await WS.syncSnapshot()
      const before=await WS.pack()
      const model={entities:[{id:'p',attributes:[{id:'x',children:[{id:'y'}]}]},
        {id:'c'}],relationships:[{id:'link',participants:[{id:'end',entityId:'p'}]}],
        isas:[{id:'i',parentId:'p',childIds:['c']}]}
      const upload=m=>WS.replaceVersion(WS.id,{...previous,data:{er:{model:m}}},previous,()=>true)
      for(const breakGraph of [
        m=>m.entities.push({id:'c'}),
        m=>m.entities[1].attributes=[{id:'y'}],
        m=>m.relationships[0].participants[0].entityId='absent',
        m=>m.entities[0].fks=[{refEntityId:'c',refAttrId:'y'}],
        m=>m.isas[0].childIds.push('absent'),
        m=>m.isas.push({id:'loop',parentId:'c',childIds:['p']})
      ]){
        const copy=structuredClone(model)
        breakGraph(copy)
        let rejected=false
        try{await upload(copy)}catch(e){if(e.status!==412)throw e;rejected=true}
        if(!rejected)throw Error('invalid graph accepted')
        const after=await WS.pack()
        for(const key of ['data','history','database']){
          if(JSON.stringify(before[key])!==JSON.stringify(after[key]))throw Error('changed '+key)
        }
      }
      await upload(model)
      const result=await WS.pack()
      if(result.data.er.model.isas[0].id!=='i'||!result.history.some(x=>x.recovery&&x.obj.data.notes?.text==='keep me'))
        throw Error('valid restore did not retain the old project')
    }""")
    browser.close()
    print('PASS 6 invalid sync graphs refused, compatible graph accepted with recovery version')
