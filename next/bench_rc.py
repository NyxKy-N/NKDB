"""Run per build in a fresh Chrome context. JSON lines are safe to archive.

python next/bench_rc.py next/dist             # classroom, then stress
python next/bench_rc.py next/dist 5000 10000  # reproduce the previous sizes
NKDB_BENCH_CPU=2 applies Chrome CPU throttling from navigation through drag.
"""
import math, os, functools, http.server, json, statistics, sys, threading
from playwright.sync_api import sync_playwright

class Static(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

def measure(page, url, size):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(90000)
    mode=os.getenv('NKDB_BENCH_MODE','auto')
    if mode not in ('auto','full','balanced','reduced','off','old'):raise ValueError(mode)
    if mode!='old':
        page.add_init_script("localStorage.setItem('nkdb.motion.v1',"+json.dumps(json.dumps({'mode':mode}))+")")
    rate=float(os.getenv('NKDB_BENCH_CPU','1'))
    if not 1<=rate<=8:
        raise ValueError("Choose a CPU slowdown between 1 and 8")
    if rate!=1:
        throttle=page.context.new_cdp_session(page)
        throttle.send("Emulation.setCPUThrottlingRate",{"rate":rate})
    page.goto(url + "#/about")
    page.wait_for_selector(".info-page,.release-page")
    topology=os.getenv("NKDB_BENCH_TOPOLOGY","chain" if os.getenv("NKDB_BENCH_LINKS")=="1" else "none")
    if topology not in ("grid","chain","none","complex"):
        raise ValueError("Choose grid, chain, complex or none")
    page.evaluate("""([size,topology]) => {
      const entities=Array.from({length:size},(_,i)=>({
        id:'e'+i,name:'E'+i,x:420*(i%15),y:300*Math.floor(i/15),
        attributes:Array.from({length:5},(_,j)=>({id:'a'+i+'_'+j,name:'field'+j})),fks:[]
      }));
      const relationships=topology==="chain"?entities.slice(1).map((e,i)=>({
        id:'r'+i,name:'Link'+i,x:entities[i].x+192,y:entities[i].y+75,attributes:[],
        participants:[entities[i],e].map((n,j)=>({id:'p'+i+'_'+j,entityId:n.id,min:0,max:'N',role:''}))
      })):[];
      if(topology==='grid'||topology==='complex'){
        for(let i=0;i<size;i++){
          for(const step of [1,15]){
            if(i+step>=size||(step===1&&i%15===14))continue
            const a=entities[i],b=entities[i+step],id='grid'+i+'_'+step
            relationships.push({id,name:'Link'+i,x:(a.x+b.x)/2,y:(a.y+b.y)/2,attributes:[],
              participants:[a,b].map((n,j)=>({id:id+'p'+j,entityId:n.id,min:0,max:'N',role:''}))})
          }
        }
      }
      const isas=[]
      if(topology==='complex'){
        for(let i=0;i<size;i++){
          const field=entities[i].attributes[1]
          field.composite=true
          field.children=[{id:'inner'+i,name:'Address',composite:true,children:[{id:'nested'+i,name:'Street',min:0,max:1}]}]
          if(i%3===0&&i+2<size)isas.push({id:'i'+i,parentId:'e'+i,childIds:['e'+(i+1),'e'+(i+2)],totality:'t',exclusivity:'e'})
        }
      }
      window.expectedIsa=isas.length
      window.expectedLinks=relationships.length
      window.benchSize=size
      const start=performance.now();
      if(!WS.save('er',{model:{name:'Large',entities,relationships,isas},view:{x:120,y:100,s:.35}}))throw Error('save');
      window.renderStart=performance.now();
      window.writeTime=renderStart-start;
      // Separate node readiness from the first complete worker frame.
      window.firstNodeFrame=null
      function sampleFrame(){
        const first=document.querySelector('#erNodes [data-node="e0"][data-raster]')
        const elapsed=performance.now()-window.renderStart
        if(first&&!first.closest('[inert]'))window.firstNodeFrame=elapsed
        else if(elapsed<90000)requestAnimationFrame(sampleFrame)
      }
      requestAnimationFrame(sampleFrame)
      location.hash='#/tools/er'
    }""", [size,topology])
    if os.getenv('NKDB_BENCH_EDIT')=='1':
        # Separate run so entering an editor never changes render or drag samples.
        page.wait_for_function("window.firstNodeFrame!=null")
        node=page.locator('#erNodes [data-node="e0"]')
        node.dblclick(timeout=15000)
        page.wait_for_function("""document.activeElement?.isContentEditable &&
            document.activeElement.closest('[data-node="e0"]')!==null""",timeout=6000)
        stats=page.evaluate("""()=>({edit:performance.now()-renderStart,first:firstNodeFrame,
            bytes:performance.getEntriesByType('resource').reduce((n,r)=>n+r.transferSize,0)+
              performance.getEntriesByType('navigation')[0].transferSize})""")
        page.keyboard.press('Escape')
        assert not errors,errors
        return dict(mode=mode,size=size,topology=topology,cpuRate=rate,**stats)
    page.wait_for_selector('#erEdges[data-raster]', state='attached')
    frames=int(os.getenv("NKDB_BENCH_FRAMES","30"))
    if not 30<=frames<=3600:
        raise ValueError("Choose 30 to 3600 drag frames")
    stats=page.evaluate("""async frames => {
      const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(performance.now())));
      await frame();
      const render=await frame()-renderStart;
      const first=window.firstNodeFrame;
      if(first===null)throw Error('Missing first entity frame')
      if(document.querySelector('#erNodes').childElementCount!==window.benchSize+expectedLinks)throw Error('incomplete node layer')
      if(document.querySelector('#erAttrNodes').childElementCount!==(window.expectedIsa?7:5)*window.benchSize)throw Error('incomplete fields')
      const select=document.querySelector('#erZoom select');
      const start=performance.now();
      select.value='75';select.dispatchEvent(new Event('change'));
      await frame();
      const zoom=await frame()-start;
      const node=document.querySelector('#erNodes [data-node=e0]');
      const r=node.getBoundingClientRect();
      const fire=(type,x)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:100,
        clientX:r.x+r.width/2+x,clientY:r.y+r.height/2,button:0,buttons:type==='pointerup'?0:1}));
      fire('pointerdown',0);
      const samples=[],heap=[];
      let prev=await frame(),input;
      for(let i=1;i<=frames;i++){
        fire('pointermove',i===frames?60:2*(60-Math.abs(i%120-60)));
        const now=await frame();
        if(i===1)input=now-prev; samples.push(now-prev);prev=now;heap.push(performance.memory.usedJSHeapSize);
      }
      fire('pointerup',60);
      await frame();
      if(node.getBoundingClientRect().x===r.x)throw Error('drag not applied');
      const a=performance.now(), data=JSON.stringify(await WS.pack()), b=performance.now();
      const packed=JSON.parse(data).data.er.model
      if(packed.entities.length===0)throw Error('empty');
      if(packed.relationships.length!==expectedLinks)throw Error('missing links')
      if(expectedIsa&&(packed.isas.length!==expectedIsa||!packed.entities.every(e=>e.attributes[1].children[0].children[0].name==='Street')))throw Error('missing compound model data')
      return {isa:expectedIsa,input,activeAnimations:window.nkMotion?.count()??0,relationships:expectedLinks,first,render, zoom, save:writeTime,pack:b-a,parse:performance.now()-b,
        load:performance.getEntriesByType('navigation')[0].loadEventEnd,
        requests:performance.getEntriesByType('resource').length,heapMiB:Math.max(...heap)/1048576,samples}
    }""",frames)
    times=stats.pop('samples')
    cdp=page.context.new_cdp_session(page)
    cdp.send('Performance.enable')
    def task():
        return next(m['value'] for m in cdp.send('Performance.getMetrics')['metrics'] if m['name']=='TaskDuration')
    page.wait_for_timeout(800)
    start=task()
    page.wait_for_timeout(1000)
    stats.update(p99=sorted(times)[math.ceil(.99*len(times))-1],taskPct=(task()-start)*100,fps=1000/statistics.mean(times),frames=len(times),p95=sorted(times)[math.ceil(.95*len(times))-1],slowPct=100*sum(t>1000/30 for t in times)/len(times),drag=statistics.median(times))
    assert not errors,errors
    return dict(mode=mode,size=size,topology=topology,cpuRate=rate,**{k:round(v,2) for k,v in stats.items()})

if __name__ == '__main__':
    if len(sys.argv)<2:
        raise SystemExit("Usage: python next/bench_rc.py BUILD_DIR [ENTITY_COUNT ...]")
    sizes=list(map(int,sys.argv[2:])) or [2500,5000]
    if len(sys.argv)==2:
        os.environ.setdefault("NKDB_BENCH_FRAMES","240")

    with http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Static,directory=sys.argv[1])) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(channel='chrome',args=['--enable-precise-memory-info'])
        for size in sizes:
            page=browser.new_page(service_workers='block',viewport={'width':1600,'height':920})
            print(json.dumps(measure(page,'http://127.0.0.1:%s/'%server.server_port,size)),flush=True)
            page.close()
        browser.close()
        server.shutdown()
