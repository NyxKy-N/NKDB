"""An existing v4 workspace and two conflicting Electron workspaces."""
import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    page=browser.new_page(service_workers='block')
    page.set_default_timeout(12000)
    page.add_init_script("""{
      const source=text=>Object.entries({
        'deepdb:2:projects':[{id:'local',name:'Shared'}],
        'designerdb:v1:draft:notes':{kind:'notes',data:{text}},
        'designerdb:v1:er:Shop':{name:'Shop',kind:'er',model:{name:text}},
        'designerdb:v1:index:er':[{name:'Shop',savedAt:309,description:text}],
        'file:local/history':{pool:[],rows:[{label:text}]}
      }).map(([key,v])=>({key,value:JSON.stringify(v),revision:0}))
      let disk=JSON.parse(sessionStorage.getItem('mock')||'null')||
        Object.fromEntries(source('Current').map(r=>[r.key,{...r,revision:1}]))
      window.isTauri=true
      window.batches=[]
      window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
        if(cmd==='workspace_load')return Object.values(disk)
        if(cmd==='workspace_electron'){
          if(sessionStorage.getItem('mock'))throw Error('repeated migration')
          return [source('旧项目'),source('Altro')]
        }
        if(cmd==='workspace_commit'){
          if(window.blockWrite)throw Error('Simulated disk full')
          batches.push(args.changes.map(row=>row.key))
          for(const row of args.changes){
            if((disk[row.key]?.revision||0)!==row.revision)throw Error('conflict')
            disk[row.key]={...row,revision:row.revision+1}
          }
          sessionStorage.setItem('mock',JSON.stringify(disk))
          return
        }
        if(cmd==='list_projects')return []
      }}
    }""")
    page.goto(os.environ['TEST_URL']+'#/tools/projects')
    for attempt in range(2):
        page.wait_for_function('window.WS && WS.list().length===3')
        result=page.evaluate("""async()=>{
          const read=k=>JSON.parse(nkDisk.storage.getItem('designerdb:v1:'+k))
          const projects=await Promise.all(WS.list().map(async p=>[
            p.name,read('draft:notes'+(p.id==='local'?'':':'+p.id)).data.text,
            (await WS.file(p.id+'/history'))[0].label]))
          return [projects,read('index:er').map(x=>{
            const title=read('er:'+x.name).model.name
            if(x.savedAt!==309||x.description!==title)throw Error('Lost index metadata')
            return title
          })]
        }""")
        assert result==[[['Shared','Current','Current'],['Shared (2)','旧项目','旧项目'],['Shared (3)','Altro','Altro']],['Current','旧项目','Altro']],result
        if not attempt:
            page.reload()
    print('PASS existing SQLite mock + two conflicting imports and restart')
    page.wait_for_function('window.NKStorage && window.WS')
    pid=page.evaluate("""async()=>{
      const archive={format:'deepDB/2',name:'Portable · 示例',database:'AH//',
        data:{er:{model:{entities:[],relationships:[],isas:[]}},translater:{tables:[]},
              noer:{model:{collections:[]}},ra:{root:{id:'query'}}},
        history:[{label:'Saved',at:10,obj:{database:'AH//',data:{notes:{text:'旧项目'}}}}]}
      await nkDisk.flush()
      batches.length=0
      window.blockWrite=true
      for(let i=0;i<2;++i){
        let failed=false
        try{await NKStorage.migrate(archive,0)}catch{failed=true}
        if(!failed||!WS.writeFailed||!nkDisk.needsFlush)throw Error('false durable acknowledgement')
        if(WS.list().length!==4||batches.length)throw Error('incomplete or duplicated import')
      }
      window.blockWrite=false
      const pid=await NKStorage.migrate(archive,0)
      const expected=['deepdb:2:projects','file:'+pid+'/history','file:'+pid+'/db',
        ...Object.keys(archive.data).map(k=>'designerdb:v1:draft:'+k+':'+pid)]
      if(batches.length!==1||expected.some(k=>!batches[0].includes(k)))throw Error('split import')
      if(await NKStorage.migrate(archive,0)!==pid||WS.list().length!==4)throw Error('duplicate import')
      return pid
    }""")
    page.reload()
    page.wait_for_function('window.WS && WS.list().length===4')
    archive=page.evaluate("pid=>WS.readProject(pid)",pid)
    assert set(archive['data'])=={'er','translater','noer','ra'}
    assert archive['database']=='AH//' and archive['history'][0]['obj']['data']['notes']['text']=='旧项目'
    assert page.evaluate('pid=>!!WS.list().find(p=>p.id===pid).migration',pid)
    print('PASS four tools, history, DB and migration identity in one native retry and restart')
    browser.close()
