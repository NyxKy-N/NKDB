"""RC1 repeatability and sustained interaction. Run with an isolated Chrome profile.
python next/bench_stability.py next/dist --rounds 10
python next/bench_stability.py next/dist --soak --sizes 2500 5000
"""
import argparse, functools, http.server, json, os, threading, time
from bench_rc import Static, measure, sync_playwright

def emit(**data):
    print(json.dumps(data), flush=True)

# Original grid benchmark remains unchanged. Sample an additional series of
# quick zoom transitions and real drag gestures, checking motion and topology.
cycle = """async ([frames,reverse])=>{
 const tick=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(performance.now())))
 const zoom=[],select=document.querySelector('#erZoom select')
 const scales=[...select.options].map(o=>Number(o.value)).filter(v=>v>0&&v<=100)
 if(!scales.includes(75)||scales.length<3)throw Error('Missing zoom presets')
 for(const v of [scales.at(-1),scales[1],75,scales[0],scales.at(-1),75]){
   const start=performance.now()
   select.value=String(v);select.dispatchEvent(new Event('change'))
   await tick();zoom.push(await tick()-start)
 }
 const node=document.querySelector('#erNodes [data-node=e0]')
 const box=node.getBoundingClientRect()
 const fire=(type,x)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:100,
    clientX:box.x+box.width/2+x,clientY:box.y+box.height/2,button:0,buttons:type==='pointerup'?0:1}))
 fire('pointerdown',0)
 const frameMs=new Array(frames)
 let prev=await tick(),sum=0,slow=0,input,dx
 for(let i=1;i<=frames;i++){
   dx=(reverse?-1:1)*(i===frames?60:2*(60-Math.abs(i%120-60)))
   fire('pointermove',dx)
   const now=await tick(),dt=now-prev
   frameMs[i-1]=dt
   if(i===1)input=dt
   if(dt>1000/30)slow++
   sum+=dt;prev=now
 }
 // Preserve the historical drag samples, but account for the release
 // separately. An expensive reconciliation can land in the next frame.
 const releaseStart=performance.now()
 fire('pointerup',dx)
 const releaseHandler=performance.now()-releaseStart
 const releaseFirst=await tick()-releaseStart
 const releaseSecond=await tick()-releaseStart
 if(node.getBoundingClientRect().x===box.x)throw Error('drag not applied')
 return {zoom,input,frameMs,releaseHandler,releaseFirst,releaseSecond,
   fps:1000*frames/sum,slowPct:100*slow/frames,heap:performance.memory.usedJSHeapSize}
}"""

def memory(browser_cdp):
    import psutil
    total=0
    for proc in browser_cdp.send("SystemInfo.getProcessInfo")["processInfo"]:
        try:
            total+=psutil.Process(proc["id"]).memory_info().rss
        except psutil.NoSuchProcess:
            continue
    return total

def run(pw,url,size,run,seconds,frames=240):
    with pw.chromium.launch(channel='chrome',args=['--enable-precise-memory-info']) as browser:
        page=browser.new_page(service_workers='block',viewport={'width':1600,'height':920})
        errors=[]
        page.on("pageerror",lambda e: errors.append(str(e)))
        cd=page.context.new_cdp_session(page)
        browser_cd=browser.new_browser_cdp_session()
        cd.send("Performance.enable")
        page.add_init_script("""window.rcLong={count:0,max:0,total:0};
          new PerformanceObserver(list=>{for(const t of list.getEntries()){
            rcLong.count++;rcLong.max=Math.max(rcLong.max,t.duration);rcLong.total+=t.duration
          }}).observe({type:'longtask'})""")
        meta=dict(size=size,run=run,simulation=True,frames=frames) if frames!=240 else dict(size=size,run=run)
        bench=measure(page,url,size)
        # Sample only outside timed frames, without wrapping Worker or
        # requesting a canvas context, which could change the renderer.
        def observe():
            state=page.evaluate("""()=>{
              let profile
              try{profile=localStorage.getItem('nkdb.performance.v1')||'auto'}catch{}
              return {
                markers:document.querySelector('#erCanvas canvas[data-markers]')?.dataset.markers??null,
                edges:document.querySelector('#erCanvas canvas[data-edge-renderer]')?.dataset.edgeRenderer??null,
                nodes:document.querySelector('#erCanvas .nk-node-sheet:not([hidden])')?'canvas':'native',
                profile,motion:document.documentElement.dataset.nkMotion??null
              }
            }""")
            count=next((x['value'] for x in cd.send("Performance.getMetrics")['metrics'] if x['name']=='Nodes'),None)
            return dict(renderer=state,workers=len(page.workers),domNodes=count)
        emit(**meta,cold=bench,chrome=browser.version,**observe())
        start=time.monotonic()
        index=0
        while True:
            result=page.evaluate(cycle,[frames,index%2==0])
            elapsed=time.monotonic()-start
            assert not errors,errors
            emit(**meta,elapsed=elapsed,step=index,rss=memory(browser_cd),**result,**observe())
            index+=1
            if elapsed>=seconds:break
        assert page.evaluate("""async n=>{const m=(await WS.pack()).data.er.model
          return m.entities.length===n&&m.relationships.length===expectedLinks}""",size)
        perf={x['name']:x['value'] for x in cd.send("Performance.getMetrics")['metrics']
              if x['name'] in ('LayoutDuration','RecalcStyleDuration','TaskDuration','Nodes','JSHeapUsedSize','ScriptDuration','LayoutCount')}
        emit(**meta,performance=perf,longTasks=page.evaluate('rcLong'))
        # Reopen saved project in the same context to retain browser caches.
        page.goto(url+'#/about')
        page.wait_for_selector('.info-page,.release-page')
        page.evaluate("()=>{window.hot=performance.now();location.hash='#/tools/er'}")
        page.wait_for_selector('#erEdges[data-raster]',state='attached')
        hot=page.evaluate("""async n=>{
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
          const elapsed=performance.now()-hot
          if((await WS.pack()).data.er.model.entities.length!==n)throw Error('hot reload lost data')
          return elapsed
        }""",size)
        assert not errors,errors
        emit(**meta,hot=hot)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('build')
    parser.add_argument('--rounds',type=int,default=1)
    mode=parser.add_mutually_exclusive_group()
    mode.add_argument('--soak',action='store_true')
    mode.add_argument('--quick',action='store_true',help='15 seconds of accelerated interactions per size for development, not full soak acceptance')
    parser.add_argument('--sizes',nargs='+',type=int,default=[2500,5000])
    args=parser.parse_args()
    os.environ.setdefault('NKDB_BENCH_TOPOLOGY','grid')
    os.environ.setdefault('NKDB_BENCH_FRAMES','240')
    with http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Static,directory=args.build)) as server,sync_playwright() as pw:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        for i in range(args.rounds):
            for size in args.sizes:
                run(pw,'http://127.0.0.1:%s/'%server.server_port,size,i,
                    {2500:1800,5000:900}[size] if args.soak else 15 if args.quick else 0,24 if args.quick else 240)
        server.shutdown()
