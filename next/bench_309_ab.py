"""Same-host paired Chrome benchmark. No live workspace or network services needed."""
import io, json, statistics, subprocess, sys, tempfile, zipfile, threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from bench_rc import Static

ROOT=Path(__file__).resolve().parents[1]
def compare(browser,url,n):
    page=browser.new_page(viewport=dict(width=1600,height=920),service_workers="block")
    page.set_default_timeout(60000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(url+'#/about')
    page.wait_for_function('window.WS && document.querySelector(".info-page,.release-page")')
    page.evaluate("""async n=>{
      const entities=Array.from({length:n},(_,i)=>({
        id:'e'+i,name:'E'+i,x:420*(i%15),y:300*Math.floor(i/15),
        attributes:Array.from({length:5},(_,j)=>({id:'a'+i+'_'+j,name:'field'+j})),fks:[]
      }))
      const relationships=entities.slice(1).map((e,i)=>({
        id:'r'+i,name:'Link'+i,x:entities[i].x+192,y:entities[i].y+75,attributes:[],
        participants:[entities[i],e].map((n,j)=>({id:'p'+i+'_'+j,entityId:n.id,min:0,max:'N',role:''}))
      }))
      const start=performance.now()
      await WS.save('er',{model:{name:'AB',entities,relationships,isas:[]},view:{x:120,y:100,s:.75}})
      window.seed=performance.now()-start
      window.start=performance.now()
      location.hash='#/tools/er'
    }""",n)
    page.wait_for_function("""n=>document.querySelectorAll('#erNodes [data-node]').length===2*n-1
      && !document.querySelector('#erNodes [data-node=e0]').closest('[inert]')""",arg=n)
    stats=page.evaluate("""async n=>{
      const tick=()=>new Promise(r=>requestAnimationFrame(()=>r(performance.now())))
      await tick()
      const open=await tick()-window.start
      await new Promise(r=>setTimeout(r,450))
      const node=document.querySelector('#erNodes [data-node=e0]'),r=node.getBoundingClientRect()
      const fire=(type,x)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:100,
        clientX:r.x+r.width/2+x,clientY:r.y+r.height/2,button:0,buttons:type==='pointerup'?0:1}))
      fire('pointerdown',0)
      let last=await tick()
      const frames=[]
      for(let i=1;i<=60;i++){
        fire('pointermove',i)
        const now=await tick()
        frames.push(now-last);last=now
      }
      fire('pointerup',60)
      await tick()
      if(document.querySelector('#erNodes [data-node=e0]').getBoundingClientRect().x===r.x)throw Error('no drag')
      await new Promise(r=>setTimeout(r,350))
      const a=performance.now(),data=JSON.stringify(await WS.pack()),pack=performance.now()-a
      const model=JSON.parse(data).data.er.model
      if(model.entities.length!==n||model.relationships.length!==n-1||!model.entities[0].x
         ||!model.entities.every(e=>e.attributes.length===5))throw Error('bad round trip')
      frames.sort((a,b)=>a-b)
      return {seed,open,p95:frames[56],max:frames[59],pack,heapMiB:performance.memory.usedJSHeapSize/1048576}
    }""",n)
    for route,target in [('translater','#trTables'),('noer','#noerCanvas'),('ra','#raCanvas')]:
        page.evaluate("k=>{window.start=performance.now();location.hash='#/tools/'+k}",route)
        page.wait_for_selector(target,state='attached')
        stats[route]=page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(performance.now()-window.start))))")
    page.close()
    assert not errors,errors
    return {k:round(v,2) for k,v in stats.items()}

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as old,sync_playwright() as pw:
        archive=subprocess.check_output(['git','archive','--format=zip','v3.0.9','assets','index.html','webmanifest.json'],cwd=ROOT)
        with zipfile.ZipFile(io.BytesIO(archive)) as bundle:
            bundle.extractall(old)
        servers=[]
        for path in (old,ROOT/'next/dist'):
            server=ThreadingHTTPServer(('127.0.0.1',0),partial(Static,directory=str(path)))
            servers.append(server)
            threading.Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(channel='chrome',args=['--enable-precise-memory-info'])
        print('Chrome',browser.version,flush=True)
        for size in map(int,sys.argv[1:] or [10,100,2500]):
            rows=[[],[]]
            for i in [0,1,1,0]:
                v=compare(browser,f'http://127.0.0.1:{servers[i].server_port}/',size)
                rows[i].append(v)
                print(json.dumps(dict(size=size,version=('3.0.9','4.0')[i],**v)),flush=True)
            print('medians',size,json.dumps([{k:round(statistics.median(r[k] for r in leg),2) for k in leg[0]} for leg in rows]),flush=True)
        browser.close()
        for server in servers:
            server.shutdown()
            server.server_close()
