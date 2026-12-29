"""Trace the GPU queue separately from the benchmark. No trace payloads leave memory."""
import argparse
import json
import math
import time
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--port", type=int, default=4518)
parser.add_argument("--editor", choices=("ra","er","translater","noer","projects","report"), default="ra")
parser.add_argument("--control", action="store_true", help="Measure the editor without idle preparation or any save")
parser.add_argument("--probe",choices=("empty","controls"),help="Independent synthetic document, never a save sample")
parser.add_argument("--headed", action="store_true",help="Run in a visible Chrome window")
parser.add_argument("--canvas-cpu",action="store_true",help="Diagnostic only. Allocate 2D contexts in system memory.")
parser.add_argument("--action",choices=("control","idle","save"))
parser.add_argument("--factor",choices=("canvas","text-icons","materials","shared","refraction",
                                        "field","storage","preparation"),
                    help="One isolated diagnostic intervention per process. Never a benchmark.")
args = parser.parse_args()
if sum(bool(x) for x in (args.control,args.action,args.probe))>1:
    parser.error("Choose one action")
if args.factor and (args.canvas_cpu or args.probe):
    parser.error("Use a single intervention")
if args.factor in ("storage","refraction","field","preparation") and args.action!="save":
    parser.error("Select --action save for this intervention")

# Only these diagnostic, isolated browser contexts receive overrides.
# Hide paint only: do not remove geometry, UI controls or command handlers.
STYLES={
    "canvas":"#view canvas:not(.nk-wave-surface){visibility:hidden!important}",
    "text-icons":"#view,#view *{-webkit-text-fill-color:transparent!important;text-shadow:none!important} #view svg{visibility:hidden!important}",
    "materials":"#view,#view *,#view *:before,#view *:after{box-shadow:none!important;backdrop-filter:none!important}",
    "refraction":".nk-wave-lens,.nk-wave-sample{visibility:hidden!important} #view.nk-refracting{filter:none!important}",
    "field":".nk-save-aurora{visibility:hidden!important}",
}
selectors = {"ra":"#raCanvas","er":"#erCanvas","translater":"#trSrc","noer":"#noerCanvas","projects":"#sort","report":"#cover"}

def measure(pw, action):
    with pw.chromium.launch(channel="chrome",headless=not args.headed) as browser:
        page = browser.new_page(viewport={"width":1440,"height":900}, device_scale_factor=2, service_workers="block")
        preferences={"mode":"full","disabled":["shared"]} if args.factor=="shared" else {"mode":"full"}
        page.add_init_script("""
        localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('nkdb.motion.v1',JSON.stringify("""+json.dumps(preferences)+"""))
        window.samples=[]
        requestAnimationFrame(function tick(t){
          samples.push([t,performance.now(),document.querySelector('.nk-save-aurora')?.getAnimations()[0]?.currentTime])
          requestAnimationFrame(tick)
        })
        """)
        if args.factor in STYLES:
            page.add_init_script("""(()=>{
              const observer=new MutationObserver(()=>{
                if(!document.head)return
                const style=document.createElement('style')
                style.textContent=""" + json.dumps(STYLES[args.factor]) + """
                document.head.append(style)
                observer.disconnect()
              })
              observer.observe(document,{subtree:true,childList:true})
            })()""")
        if args.canvas_cpu:
            page.add_init_script("""{
              const get=HTMLCanvasElement.prototype.getContext
              HTMLCanvasElement.prototype.getContext=function(type,options){
                return get.call(this,type,type==="2d"?{...options,willReadFrequently:true}:options)
              }
            }""")
        if action == "control" or args.factor=="preparation":
            # Isolate regular page startup. Suppress only the speculative
            # job in this throwaway context, never in the measured build.
            page.add_init_script("window[Symbol.for('nkdb.aurora.prepare')]=()=>{}")
        events, done = [], []
        session = browser.new_browser_cdp_session()
        session.on("Tracing.dataCollected", lambda e: events.extend(e["value"]))
        session.on("Tracing.tracingComplete", lambda _: done.append(True))
        session.send("Tracing.start", {"categories":"gpu,viz,cc,blink.user_timing,devtools.timeline,disabled-by-default-gpu.service,toplevel",
                                      "transferMode":"ReportEvents"})
        if action in ("empty","controls"):
            # Measure browser startup in a document without NKDB, canvas or scripts.
            body = ""
            if action == "controls":
                body = """<style>
                  body {background:#17171f}
                  button {font:550 14px system-ui; margin:4px; background:#282838; color:#eee;
                    padding:0 12px; height:38px; border-radius:15px; corner-shape:superellipse(1.48);
                    border:1px solid #676784; box-shadow:0 3px 8px #1112}
                </style>""" + "<button>Model</button>"*20
            page.route("**/probe.html",lambda r:r.fulfill(content_type="text/html",body="<!doctype html><body>"+body))
            page.goto(f"http://127.0.0.1:{args.port}/probe.html")
        else:
            page.goto(f"http://127.0.0.1:{args.port}/#/tools/{args.editor}")
            page.locator(selectors[args.editor]).wait_for()
        gpu = session.send("SystemInfo.getInfo")["gpu"]["auxAttributes"].get("glRenderer")
        if args.factor=="storage":
            # Queue the actual lock. No write or persistence acknowledgement is mocked.
            page.evaluate("""()=>new Promise((resolve,reject)=>{
              navigator.locks.request("nkdb:catalog",()=>new Promise(release=>{
                window.lockEntered=performance.now()
                resolve(true)
                setTimeout(()=>{window.lockReleased=performance.now();release()},75)
              })).catch(reject)
            })""")
        start = page.evaluate("performance.mark('saveProbe').startTime")
        if action == "save":
            page.keyboard.press("Control+s")
            page.wait_for_selector(".nk-save-aurora", state="attached")
            page.wait_for_selector(".nk-save-aurora", state="detached")
        else:
            page.wait_for_function("t=>performance.now()-t>2500", arg=start)
        session.send("Tracing.end")
        deadline=time.monotonic()+60
        while not done:
            if time.monotonic()>=deadline:raise TimeoutError('Trace completion')
            page.wait_for_timeout(30)
        frames = page.evaluate("samples")
        milestones = page.evaluate("""start=>{
          const clock=window[Symbol.for("nkdb.aurora.timing")]||{}
          const out={}
          for(const k of ["intent","requested","acquired","historyRequested","historyRead","historyProcessed",
              "historyCommitted","persisted","confirmed","mounted","workers","firstFollow","cpuStarted","cpuReady",
              "positiveClock","firstSweepTick","firstFieldSubmit","firstGpuSubmit","released"])
            if(Number.isFinite(clock[k]))out[k]=Math.round(10*(clock[k]-start))/10
          for(const [key,limit] of [["positive",0],["historicalCrestWindow",898]]){
            const sample=window.samples.find(row=>row[2]>limit)
            if(sample)out[key]=Math.round(10*(sample[1]-start))/10
          }
          if(window.lockEntered!==undefined)out.lockHold=[lockEntered-start,lockReleased-start]
          return out
        }""",start)
        if action == "control":
            assert all(sample[2] is None for sample in frames)
            assert not page.locator(".nk-wave-warm,.nk-save-aurora,.nk-wave-lens,.nk-wave-sample").count()
        stamp = next(e["ts"] for e in events if e["name"]=="saveProbe")
        def thread_id(e):
            return e.get('pid'),e.get('tid')
        threads = {thread_id(e):e['args']['name'] for e in events if e['name']=='thread_name'}
        slow = []
        # Attribute stalls to a delayed widget teardown only when the
        # exact thread and time span overlap. Do not retain frame URLs.
        shutdown = [e for e in events if e["name"]=="ThreadControllerImpl::RunTask"
                    and e.get("args",{}).get("src_func")=="Shutdown"
                    and e["args"].get("src_file","").endswith("widget_base.cc")]
        stops = []
        for event in events:
            if event.get("dur",0)<33000 or event["ts"]+event["dur"]<stamp:
                continue
            if event["name"]=="ProxyMain::Stop":
                for task in shutdown:
                    if thread_id(task)==thread_id(event) and task["ts"]<=event["ts"]<=task["ts"]+task.get("dur",0):
                        stops.append(dict(at=round((event["ts"]-stamp)/1000,1),ms=round(event["dur"]/1000,1),
                                          scheduledDelayUs=task["args"].get("chrome_task_annotator",{}).get("task_delay_us")))
            if event["name"] not in {"RasterDecoderImpl::DoEndRasterCHROMIUM::Flush","SkiaOutputSurfaceImplOnGpu::FinishPaintRenderPass",
                                     "ProxyMain::Stop","Display::DrawAndSwap","Layout","FunctionCall","Paint","RasterImplementation::Finish"}:
                continue
            slow.append([round((event["ts"]-stamp)/1000,1),round(event["dur"]/1000,1),threads.get(thread_id(event)),event["name"]])
        gaps = [[round(a[0]-start,1),round(b[0]-a[0],1),b[2]] for a,b in zip(frames,frames[1:]) if b[0]>=start and b[0]-a[0]>33.3]
        # Browser-compositor submissions are independent of page rAF.
        # Neither event is a physical display-present timestamp. Do not mix
        # browser chrome and page events on different threads.
        submissions = {}
        for e in events:
            if e["name"]!="Display::DrawAndSwap" or e["ts"]<stamp or e.get("ph")!="X":
                continue
            if threads.get(thread_id(e))!="VizCompositorThread":
                continue
            submissions.setdefault(thread_id(e),set()).add(e["ts"])
        viz=[]
        for timestamps in submissions.values():
            times=sorted(timestamps)
            intervals=sorted((b-a)/1000 for a,b in zip(times,times[1:]))
            if not intervals:
                continue
            viz.append(dict(count=len(times),firstMs=round((times[0]-stamp)/1000,1),
                lastMs=round((times[-1]-stamp)/1000,1),intervalsMs=intervals,p95Ms=round(intervals[math.ceil(.95*len(intervals))-1],1),
                worstMs=round(intervals[-1],1),over33=sum(v>33.3 for v in intervals)))
        # Do not sum nested trace scopes or compare Chrome's absolute
        # timestamp to document time. Compute the union inside each gap.
        def occupancy(start_ms,end_ms,thread,names):
            intervals=[]
            for e in events:
                if thread is not None and threads.get(thread_id(e))!=thread:continue
                if e["name"] not in names or not e.get("dur"):continue
                a=(e["ts"]-stamp)/1000
                b=a+e["dur"]/1000
                if a<end_ms and b>start_ms:intervals.append((max(start_ms,a),min(end_ms,b)))
            end=start_ms
            total=0
            for a,b in sorted(intervals):
                total+=max(0,b-max(end,a))
                end=max(end,b)
            return round(total,1)
        # Browser versions expose different event names. Report missing
        # classes separately from zero overlap with an observed class.
        classes={
            'rasterTask':{'RasterTask','RasterizerTaskImpl::RunOnWorkerThread'},
            'vizDraw':{'Display::DrawAndSwap'},
            'surface':{'SkiaOutputSurfaceImplOnGpu::Reshape','SkiaOutputSurfaceImplOnGpu::FinishPaintRenderPass'},
            'worker':{'DedicatedWorkerGlobalScope::OnMessage','WorkerThread::RunDebuggerTask','DedicatedWorkerThread::RunTask'},
            'shader':{'GLES2DecoderImpl::DoCompileShader','GLES2DecoderImpl::DoLinkProgram','GrGLProgramBuilder::finalize'},
            'texture':{'GLES2DecoderImpl::DoTexImage2D','GLES2DecoderImpl::DoTexSubImage2D','TextureUpload'},
            'commit':{'LayerTreeHostImpl::CommitComplete','LayerTreeHostImpl::ActivateSyncTree','Commit'},
            'feedback':{'Display::DidReceivePresentationFeedback','FramePresented','PresentationFeedback'}
        }
        seen={e['name'] for e in events if e.get('dur')}
        available={k:sorted(names & seen) for k,names in classes.items()}
        feedback=[(e["ts"]-stamp)/1000 for e in events if e.get("name") in classes['feedback']]
        overlap=[]
        beforeProbe=[]
        for a,b in zip(frames,frames[1:]):
            # Callback entry timestamps bound the period when JS did not
            # sample the compositor. Keep rAF timestamps in "gaps" separately.
            left,right=a[1]-start,b[1]-start
            if right-left<=33.3:continue
            occupied=lambda thread,names:occupancy(left,right,thread,names)
            window=beforeProbe if right<0 else overlap
            window.append(dict(begin=round(left,1),duration=round(right-left,1),
                stages={k:occupied(None,names) if available[k] else None for k,names in classes.items()},
                nextClock=b[2],rasterFlush=occupied("CrGpuMain",{"RasterDecoderImpl::DoEndRasterCHROMIUM::Flush"}),
                gpuPaint=occupied("CrGpuMain",{"SkiaOutputSurfaceImplOnGpu::FinishPaintRenderPass"}),
                stop=occupied("CrRendererMain",{"ProxyMain::Stop"}),
                mainScript=occupied("CrRendererMain",{"FunctionCall","EvaluateScript","EventDispatch"}),
                mainLayout=occupied("CrRendererMain",{"Layout","UpdateLayoutTree","Paint"}),
                finish=occupied("Compositor",{"RasterImplementation::Finish"})))
        # Event names only, never trace args (which can include file names).
        gpu_calls = {}
        for e in events:
            if threads.get(thread_id(e))!="CrGpuMain" or e.get("dur",0)<10000:
                continue
            name=e["name"]
            if name.startswith(("ThreadController","ThreadPool","RunTask")) or not all(c.isalnum() or c in "_: .()-" for c in name):
                continue
            gpu_calls[name]=max(gpu_calls.get(name,0),round(e["dur"]/1000,1))
        print(json.dumps(dict(action=action,headed=args.headed,milestones=milestones,overlap=overlap,
              beforeProbe=beforeProbe,probeMs=start,callbacks=frames,diagnostic=True,factor=args.factor,
              traceEvents=available,feedbackSignalsMs=feedback,physicalPresentation=None,firstRefractedPixel=None,
              vizSubmissions=viz,cpu2d=args.canvas_cpu,editor=None if args.probe else args.editor,
              gpuMaxMs=dict(sorted(gpu_calls.items(),key=lambda entry:-entry[1])[:12]),chrome=browser.version,gpu=gpu,gaps=gaps,tasks=sorted(slow),widgetStops=stops)), flush=True)

with sync_playwright() as pw:
    for mode in ((args.action,) if args.action else (args.probe,) if args.probe else ("control",) if args.control else ("control","idle","save")):
        measure(pw,mode)
