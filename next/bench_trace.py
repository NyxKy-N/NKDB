"""Separate, instrumented Chrome trace. Not a substitute for the RC benchmark.
python next/bench_trace.py next/dist 2500
"""
import collections, functools, http.server, json, os, sys, threading
from bench_rc import Static,measure,sync_playwright
from bench_stability import cycle

def capture(page,size,url):
    cdp=page.context.new_cdp_session(page)
    events=[]
    cdp.on('Tracing.dataCollected',lambda chunk:events.extend(chunk['value']))
    cdp.send('Tracing.start',{'categories':'devtools.timeline,blink.user_timing,v8,disabled-by-default-devtools.timeline','transferMode':'ReportEvents'})
    measure(page,url,size)
    page.evaluate("performance.mark('start-zoom')")
    page.evaluate(cycle,[240,True])
    page.evaluate("performance.mark('end-gesture')")
    complete=threading.Event()
    cdp.on('Tracing.tracingComplete',lambda _:complete.set())
    cdp.send('Tracing.end')
    for _ in range(600):
        if complete.is_set():break
        page.wait_for_timeout(100)
    assert complete.is_set(),'incomplete trace'
    start=next(e for e in events if e['name']=='start-zoom')
    tid=(start['pid'],start['tid'])
    groups=collections.defaultdict(list)
    for event in events:
        if (event['pid'],event['tid'])!=tid or event['ph']!='X':continue
        if not event.get('dur'):continue
        period='gesture' if event['ts']>=start['ts'] else 'initial'
        groups[period,event['name']].append(event['dur']/1000)
    for (period,name),values in sorted(groups.items(),key=lambda x:-sum(x[1])):
        if name not in ('UpdateLayoutTree','RecalculateStyles','Layout','MinorGC','MajorGC',
            'RasterTask','Paint','PrePaint','V8.GC_SCAVENGER','V8.GC_MARK_COMPACTOR','RunTask',
            'FunctionCall','EventDispatch','FireAnimationFrame','TimerFire','EvaluateScript',
            'Layerize','Commit','HitTest','UpdateLayerTree','ParseHTML','v8.compile'):continue
        print(json.dumps(dict(size=size,phase=period,event=name,count=len(values),
              total_ms=round(sum(values),2),max_ms=round(max(values),2))),flush=True)

if __name__=='__main__':
    os.environ.setdefault('NKDB_BENCH_TOPOLOGY','grid')
    os.environ.setdefault('NKDB_BENCH_FRAMES','240')
    with http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Static,directory=sys.argv[1])) as server,sync_playwright() as pw:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        with pw.chromium.launch(channel='chrome',args=['--enable-precise-memory-info']) as browser:
            page=browser.new_page(service_workers='block',viewport={'width':1600,'height':920})
            capture(page,int(sys.argv[2]),'http://127.0.0.1:%s/'%server.server_port)
        server.shutdown()
