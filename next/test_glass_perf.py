"""Accelerated landing trace, separate rAF, renderer replies, heap and process measurements."""
import json
import os
import subprocess
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

base=os.environ.get('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
samples=[]
probe="""()=>{
  window.rec={replies:[],long:[],times:[],atlas:false}
  const Native=Worker
  window.Worker=class extends Native{
    constructor(...args){
      super(...args)
      this.addEventListener('message',e=>{
        if(e.data==='refined')rec.atlas=true
        if(e.data==='wall'||e.data==='cards')rec.replies.push(performance.now())
      })
    }
  }
  new PerformanceObserver(l=>rec.long.push(...l.getEntries().map(e=>[e.startTime,e.duration]))).observe({type:'longtask'})
}"""
run="""async ([kind,ms])=>{
  const at=t=>lenis.scrollTo((trackHeight-H)*(kind==='wall'?232+(19+extra)*(.5-.44*Math.cos(t*Math.PI*4)):scrollAt(t*28))/lengthInCues,{immediate:true})
  const frames=rec.times=[]
  rec.replies=[];rec.long=[]
  await new Promise(resolve=>{
    function frame(t){
      frames.push(t)
      const u=(t-frames[0])/ms
      if(u<1){at(u);requestAnimationFrame(frame)}else resolve()
    }
    requestAnimationFrame(frame)
  })
  function stats(list){
    const diffs=list.slice(1).map((t,i)=>t-list[i]).sort((a,b)=>a-b)
    const p=f=>Math.round(diffs[Math.floor(diffs.length*f)]*10)/10
    return {n:list.length,hz:Math.round((list.length-1)*1000/(list.at(-1)-list[0])),p50:p(.5),p95:p(.95),max:p(.99999),over33:diffs.filter(d=>d>33.34).length}
  }
  return {rAF:stats(frames),worker:stats(rec.replies),long:rec.long.filter(e=>e[0]>=frames[0]).map(e=>Math.round(e[1])),high:rec.atlas,dpr:devicePixelRatio}
}"""
def gpu(pid):
    if os.name!='nt':return
    cmd=f"""1..5|ForEach-Object{{
      $p=Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -Filter "Name like 'pid_{pid}_%engtype_3D'"
      if($p){{($p|Measure-Object -Property UtilizationPercentage -Maximum).Maximum}}
      Start-Sleep -Milliseconds 520
    }}"""
    return subprocess.Popen(['powershell.exe','-NoProfile','-NonInteractive','-Command',cmd],
        stdout=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW,text=True)
with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome')
    client=b.new_browser_cdp_session()
    renderer=client.send('SystemInfo.getInfo')['gpu']['auxAttributes']['glRenderer']
    print(renderer)
    def processes():
        return client.send('SystemInfo.getProcessInfo')['processInfo']
    pid=next(p['id'] for p in processes() if p['type']=='GPU')
    def cpu():
        return sum(item['cpuTime'] for item in processes())
    for w,h,dpr in [(1920,1080,1),(1366,768,2),(3840,2160,1)]:
        page=b.new_page(viewport=dict(width=w,height=h),device_scale_factor=dpr,service_workers='block')
        page.add_init_script('('+probe+')()')
        session=page.context.new_cdp_session(page)
        def heap():
            session.send('HeapProfiler.collectGarbage')
            return round(session.send('Runtime.getHeapUsage')['usedSize']/1048576,2)
        page.goto(base+'assets/landing/index.html')
        page.wait_for_function('!!lens?.worker',timeout=12000)
        page.wait_for_timeout(1450)
        if dpr==2 and os.getenv('NKDB_EVIDENCE'):
            page.screenshot(path=str(Path(os.getenv('NKDB_EVIDENCE'))/'hero-2x.png'))
        for kind in ['cards','wall']:
            before=heap()
            counter=gpu(pid)
            start=cpu()
            now=time.monotonic()
            result=page.evaluate(run,[kind,4500])
            result['cpuCores']=round((cpu()-start)/(time.monotonic()-now),2)
            result['heapMiB']=[before,heap()]
            if counter:
                result['gpu3D']=[int(n) for n in counter.communicate(timeout=10)[0].split()]
            result.update(kind=kind,width=w,height=h)
            samples.append(result)
            print(result,flush=True)
        page.close()
    b.close()
if os.getenv('NKDB_EVIDENCE'):
    (Path(os.getenv('NKDB_EVIDENCE'))/'performance.json').write_text(json.dumps(
        dict(renderer=renderer,samples=samples),indent=2),encoding='utf8')
