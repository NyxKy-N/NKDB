"""Use independent Chrome processes, fresh contexts and synthetic workspaces."""
import json,sys,os,time,math
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright,TimeoutError as PlaywrightTimeout
failures=0
def rank(samples,q):
 return sorted(samples)[math.ceil(q*len(samples))-1] if samples else None
# Optional diagnostic only. Both variants get their own throwaway Chrome
# profile; the first process pays all cold costs. Subsequent processes
# retain browser caches but clear all NKDB state before navigation.
reuse = bool(os.getenv("RESTART_PROFILE"))
with TemporaryDirectory(prefix="nkdb-frame-probe-") as profiles, sync_playwright() as pw:
 for i in range(int(os.getenv('ROUNDS','3'))):
  for build,port in ([('before',int(os.getenv('BASE_PORT','4517'))),('after',int(os.getenv('AFTER_PORT','4518')))][::(-1 if i%2 else 1)]):
   if build not in sys.argv:continue
   launch = dict(channel="chrome",headless=not os.getenv("HEADED"))
   options = dict(viewport={"width":1440,"height":900},device_scale_factor=float(os.getenv("DPR","2")),service_workers="block")
   host_start=time.perf_counter_ns()
   def elapsed():return (time.perf_counter_ns()-host_start)/1e6
   host={'launch':0,'profile':'restart' if reuse and i else 'fresh','input':'Playwright'}
   route=os.getenv('EDITOR','ra')
   print(json.dumps(dict(build=build,round=i,route=route,probe='launch',warm=bool(os.getenv('WARM')),reuse=reuse)),file=sys.stderr,flush=True)
   browser=context=None
   phase='startup'
   try:
    if reuse:
     context=pw.chromium.launch_persistent_context(Path(profiles)/build,**launch,**options)
     browser=context.browser
     p=context.pages[0] if context.pages else context.new_page()
     if i:
      context.new_cdp_session(p).send("Storage.clearDataForOrigin",{"origin":f"http://127.0.0.1:{port}","storageTypes":"all"})
    else:
     browser=pw.chromium.launch(**launch)
     p=browser.new_page(**options)
    host['browserReady']=elapsed()
    p.set_default_timeout(15000)
    errors=[]
    p.on("pageerror",lambda e: errors.append(type(e).__name__))
    p.on("console",lambda e:errors.append("console.error") if e.type=="error" else None)
    if os.getenv("MAIN_GL"):
     # Diagnostic build only. Execute the exact worker source on the UI
     # thread with the same asynchronous messaging and transfer ownership.
     p.add_init_script("""
     window.Worker=class extends Worker {
       constructor(url,...args){
         if(!String(url).endsWith("aurora-gpu.js")){super(url,...args);return}
         const channel=new MessageChannel(),port=channel.port1
         const local={set onmessage(fn){channel.port2.onmessage=fn},postMessage:(...args)=>channel.port2.postMessage(...args)}
         fetch(url).then(r=>r.text()).then(code=>new Function("self","postMessage",code)(local,local.postMessage))
         port.terminate=()=>{port.close();channel.port2.close()}
         return port
       }
     }""")
    if os.getenv("NO_WORKER"):p.add_init_script("window.Worker=undefined")
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
     localStorage.setItem('nkdb:workspace-tour:1','done')
     localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
     window.gaps=[];window.events=[];window.activeGaps=[];window.crestGaps=[]
     window.startup={installed:performance.now(),frames:[],arrivals:[],routes:[]}
     addEventListener('nk:route-ready',()=>{
       const route={ready:performance.now()}
       startup.routes.push(route)
       requestAnimationFrame(t=>{route.opportunity=t;route.callback=performance.now()})
     })
     addEventListener('DOMContentLoaded',()=>{
       startup.dom=performance.now()
       document.fonts.ready.then(()=>{startup.fontsReady=performance.now()})
     },{once:true})
     if(window===top)window.early=requestAnimationFrame(function opportunity(t){
       startup.frames.push(t);startup.arrivals.push(performance.now())
       window.early=requestAnimationFrame(opportunity)
     })
     addEventListener('keydown',e=>{
       if(e.key!=='s')return
       const now=performance.now()
       events.push(['save',now])
       startup.firstSave??={dispatched:e.timeStamp,captured:now}
     },true)
     new MutationObserver(list=>{
       for(const m of list)for(const nodes of [m.addedNodes,m.removedNodes])for(const el of nodes){
         if(el.matches?.('.nk-wave-surface,.nk-wave-lens,.nk-save-aurora,.nk-wave-warm'))
           events.push([el.className,el.isConnected,performance.now()])
       }
     }).observe(document,{subtree:true,childList:true})
     window.tasks=[]
     window.shifts=[]
     new PerformanceObserver(l=>shifts.push(...l.getEntries().map(e=>[e.startTime,e.value,e.hadRecentInput]))).observe({type:'layout-shift'})
     window.timelineMarks={}
     window.monitorFrame=(anim,t)=>{
       const marks=window.timelineMarks
       if(!anim)return
       if(marks.observed===undefined)marks.observed=performance.now()
       if(anim.startTime!=null&&marks.startTime===undefined)marks.startTime=anim.startTime
       if(anim.currentTime>0&&marks.active===undefined)marks.active=performance.now()
       if(anim.currentTime>=898&&marks.crest===undefined)marks.crest=performance.now()
     }
     new MutationObserver(list=>{
       for(const row of list){
         if(row.target.id==='nk-save'&&row.target.dataset.savePhase==='saved')events.push(['confirmed-observer',performance.now()])
       }
     }).observe(document,{subtree:true,attributes:true,attributeFilter:['data-save-phase']})
     new PerformanceObserver(l=>tasks.push(...l.getEntries().map(e=>[e.startTime,e.duration]))).observe({type:'longtask'})
    """)
    host['navigate']=elapsed()
    try:
     p.goto(f'http://127.0.0.1:{port}/#/tools/{route}')
     p.locator({'ra':'#raCanvas','er':'#erCanvas','translater':'#trSrc','noer':'#noerCanvas','projects':'#sort','report':'#cover'}[route]).wait_for()
    except PlaywrightTimeout:
     failures+=1
     print(json.dumps(dict(build=build,round=i,route=route,host=host,error='startup timeout',until=elapsed())),file=sys.stderr,flush=True)
     continue
    host['visible']=elapsed()
    # Bracket the page clock so alignment uncertainty survives reporting.
    host['clockBefore']=elapsed()
    host['pageClock']=p.evaluate('performance.now()')
    host['clockAfter']=elapsed()
    cd=browser.new_browser_cdp_session()
    info=cd.send('SystemInfo.getInfo')['gpu']['auxAttributes']
    print(json.dumps({'build':build,'round':i,'renderer':info.get('glRenderer')}),file=sys.stderr,flush=True)
    perf=p.context.new_cdp_session(p)
    perf.send('Performance.enable')
    def counters():
     return {m['name']:m['value'] for m in perf.send('Performance.getMetrics')['metrics']}
    for phase in ('cold','repeat'):
     if phase=='cold' and reuse and i:phase='restarted'
     if phase=='cold' and os.getenv('WARM'):
      try:
       # Leave the main thread genuinely idle. Polling on every rAF would
       # compete with the same idle deadline this probe is waiting for.
       p.wait_for_function("window[Symbol.for('nkdb.aurora.prepare')]===true",polling=100)
      except PlaywrightTimeout:
       failures+=1
       print(json.dumps(dict(build=build,round=i,phase='warmed',route=route,error="not prepared")),file=sys.stderr,flush=True)
       break
      if p.evaluate('!!window.nkMotion?.diagnostics'):
       try:
        p.wait_for_function("['IDLE','READY','FALLBACK'].includes(nkMotion.diagnostics().gpu?.state)",polling=100)
       except PlaywrightTimeout:
        failures+=1
        print(json.dumps(dict(build=build,round=i,phase='warmed',route=route,host=host,error="GPU preparation timeout")),file=sys.stderr,flush=True)
        break
      phase='warmed'
     baseline=counters()
     p.evaluate("""()=>{
      cancelAnimationFrame(window.early)
      gaps=[];events=[];activeGaps=[];crestGaps=[];timelineMarks={}
      window.fieldGaps=[]
      window.callbacks=[]
      window.phaseEnv={visible:!document.hidden,focused:document.hasFocus(),language:document.documentElement.lang,
        theme:document.documentElement.dataset.theme,mode:window.nkMotion?.read?.().mode,
        prepared:window[Symbol.for('nkdb.aurora.prepare')]===true,
        worker:window[Symbol.for('nkdb.aurora.stats')]?.state}
      window.obscured=false
      window.changed=()=>{if(document.hidden)window.obscured=true}
      document.addEventListener('visibilitychange',changed)
      window.start=performance.now()
      let last=start,wave,previous
      window.loop=requestAnimationFrame(function tick(t){
        if(!wave)wave=document.querySelector('.nk-save-aurora')?.getAnimations()[0]
        monitorFrame(wave,t)
        const clock=wave?.currentTime
        callbacks.push([t,performance.now(),clock])
        const gap=t-last
        if(gap>33.3)events.push(['gap',last,t,performance.now(),clock])
        if(gap>0){
          gaps.push(gap)
          if(clock>0&&previous!=null)activeGaps.push(gap)
          if(clock>=898&&previous<=1432)crestGaps.push(gap)
          if(clock>=850&&previous<=2050)fieldGaps.push(gap)
        }
        previous=clock
        last=t
        window.loop=requestAnimationFrame(tick)
      })
     }""")
     host['keySent']=elapsed()
     p.keyboard.press('Control+s')
     try:
      p.locator('.nk-save-aurora').wait_for(state='attached')
     except PlaywrightTimeout:
      failures+=1
      p.evaluate("cancelAnimationFrame(loop)")
      print(json.dumps(dict(build=build,round=i,phase=phase,route=route,host=host,startup=p.evaluate('startup'),error="not mounted",eventsAtFailure=p.evaluate("events"))),file=sys.stderr,flush=True)
      break
     size=p.locator('.nk-save-aurora').evaluate("e=>[e.width,e.height]")
     try:
      p.locator('.nk-save-aurora').wait_for(state='detached')
     except PlaywrightTimeout:
      failures+=1
      p.evaluate("cancelAnimationFrame(loop)")
      print(json.dumps(dict(build=build,round=i,phase=phase,route=route,host=host,error="not restored",eventsAtFailure=p.evaluate("events"))),file=sys.stderr,flush=True)
      break
     active,crest,events,values,tasks,residue,callbacks,environment=p.evaluate("""()=>{
       cancelAnimationFrame(loop)
       document.removeEventListener('visibilitychange',changed)
       const transient=document.querySelectorAll('.nk-wave-lens,.nk-save-aurora,.nk-wave-surface,.nk-wave-warm,#nk-wave-filter').length
       return [activeGaps,crestGaps,[start,...events,performance.now()],gaps,tasks.filter(e=>e[0]>=start),
         transient,callbacks,{...phaseEnv,obscured:obscured||document.hidden}]
     }""")
     end=counters()
     diagnostics=p.evaluate("window.nkMotion?.diagnostics?.()")
     keys=[e[-1] for e in events if isinstance(e,list) and e[0]=='save']
     mounts=[e[-1] for e in events if isinstance(e,list) and e[:2]==['nk-save-aurora',True]]
     accepted=(len(keys)==len(mounts)==1 and mounts[0]>=keys[0] and bool(values) and not residue and not errors
               and environment['visible'] and not environment['obscured'])
     if not accepted:failures+=1
     detail=dict(host=host,callbacks=callbacks,environment=environment,startup=p.evaluate('({...startup,resources:performance.getEntriesByType("resource").filter(e=>e.initiatorType==="script"||/[.]woff2?(?:$|[?])/.test(e.name)).map(e=>[e.initiatorType,e.startTime,e.responseEnd]),tasks:tasks.filter(e=>e[0]<start),paints:performance.getEntriesByType("paint").map(e=>[e.name,e.startTime])})') if phase!='repeat' else None,
                 accepted=accepted,keyToObserved=mounts[0]-keys[0] if keys and mounts else None,field=p.evaluate('fieldGaps'),
                 timeline=p.evaluate("timelineMarks"),shifts=p.evaluate("shifts.filter(e=>e[0]>=start)"),timing=p.evaluate("window[Symbol.for('nkdb.aurora.timing')]"),gaps=values,active=active,crest=crest,diagnostics=diagnostics,errors=errors,
                 over={str(th):sum(v>th for v in values) for th in [16.7,33.3,50,100]},
                 p50=rank(values,.5),p95=rank(values,.95),p99=rank(values,.99),slowMs=sum(v for v in values if v>33.3),longTasks=tasks,residue=residue,
                 browser=browser.version,renderer=info.get('glRenderer'),port=port)
     print(json.dumps(dict(build=build,round=i,phase=phase,**detail,task_ms=1000*(end['TaskDuration']-baseline['TaskDuration']),
                            events=events,route=route,size=size,activeMax=max(active,default=None),crestMax=max(crest,default=None),crestCount=len(crest),headed=bool(os.getenv('HEADED')),dpr=p.evaluate('devicePixelRatio'),heap=end['JSHeapUsedSize'],nodes=end['Nodes'],listeners=end['JSEventListeners'])),file=sys.stderr,flush=True)
     print(json.dumps([browser.version,i,build,phase,len(values),rank(values,.5),rank(values,.95),max(values,default=None),sum(v>33.3 for v in values),tasks,residue]),flush=True)
   except Exception as error:
    failures+=1
    print(json.dumps(dict(build=build,round=i,route=route,phase=phase,host=host,
                          error=type(error).__name__,until=elapsed())),file=sys.stderr,flush=True)
   finally:
    try:
     if reuse and context:context.close()
     elif browser:browser.close()
    except Exception as error:
     failures+=1
     print(json.dumps(dict(build=build,round=i,phase='close',route=route,
                           error=type(error).__name__)),file=sys.stderr,flush=True)
if failures:raise SystemExit(1)
