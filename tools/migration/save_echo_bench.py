"""Pair real Chrome saves immediately after FCP and editor readiness.

The outer WAAPI clock is the visibility proxy. Neither a DOM mutation nor a
requestAnimationFrame callback is proof of physical display presentation.
"""
import argparse
import hashlib
import http.client
import json
import math
from pathlib import Path

from playwright.sync_api import sync_playwright


INIT = r"""
if (window === top) {
  localStorage.setItem('nkdb:welcome:4','seen')
  localStorage.setItem('nkdb:workspace-tour:1','done')
  localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
  const runs = [], tasks = []
  let run, animation, element, previous
  const observer = new PerformanceObserver(list => consume(list.getEntries()))
  function consume(entries) {
    for (const e of entries) tasks.push([e.startTime,e.duration])
  }
  observer.observe({type:'longtask',buffered:true})
  const fcp = () => performance.getEntriesByName('first-contentful-paint','paint')[0]?.startTime
  window.echoReady = () => !document.hidden && document.hasFocus() && fcp() != null
    && !!document.querySelector('#nk-save:enabled')
  addEventListener('keydown', e => {
    if (!e.ctrlKey || e.key.toLowerCase() !== 's') return
    if (run && !run.done) {run.duplicateKey=true; return}
    run = {key:performance.now(),dispatched:e.timeStamp,fcp:fcp(),trusted:e.isTrusted,
      hidden:document.hidden,focused:document.hasFocus(),mounts:0,previous,frames:[]}
    runs.push(run)
    animation = element = null
  },true)
  addEventListener('visibilitychange', () => {
    if (run && !run.done && document.hidden) run.hidden=true
  })
  new MutationObserver(list => {
    if (!run || run.done) return
    for (const m of list) {
      for (const node of m.addedNodes) {
        if (!node.matches?.('.nk-save-aurora')) continue
        if (++run.mounts !== 1) continue
        run.observed=performance.now()
        element=node
        const effects=node.getAnimations()
        run.outerCount=effects.length
        animation=effects[0]
        if (animation) {
          const timing=animation.effect.getTiming()
          run.delay=timing.delay
          run.duration=timing.duration
        }
      }
      if (element && !element.isConnected && !run.removed) run.removed=performance.now()
    }
  }).observe(document,{subtree:true,childList:true})
  requestAnimationFrame(function tick(stamp){
    const now=performance.now()
    if (run && !run.done) {
      const clock=animation?.currentTime ?? null
      run.frames.push([stamp,now,clock])
      if (clock>0 && run.positive == null) run.positive=now
      if (clock>run.delay && clock<run.delay+run.duration && run.visible == null) run.visible=now
      if (run.removed) {
        run.done=true
        run.timing={...window[Symbol.for('nkdb.aurora.timing')]}
        run.residue=document.querySelectorAll('.nk-save-aurora,.nk-wave-lens,.nk-wave-surface,#nk-wave-filter').length
      }
    }
    previous=[stamp,now]
    requestAnimationFrame(tick)
  })
  window.echoRuns=runs
  window.echoRead=i=>{
    consume(observer.takeRecords())
    const r=runs[i]
    if (!r) return null
    return {...r,longTasks:tasks.filter(([s,d])=>s+d>r.key && s<(r.removed??performance.now()))}
  }
}
"""


def intervals(values):
    ordered = sorted(values)
    return dict(count=len(ordered),
                p95=ordered[math.ceil(.95*len(ordered))-1] if ordered else None,
                worst=max(ordered, default=None),
                over={str(ms):sum(x > ms for x in ordered) for ms in (16.7,33.3,50,100)},
                slowMs=sum(x for x in ordered if x > 33.3))


def analyse(row):
    timing = row.get('timing', {})
    key = row['key']
    ordered = [key] + [timing.get(k) for k in ('intent','persisted','confirmed','mounted')] + [row.get('observed')]
    valid = all(isinstance(t,(float,int)) for t in ordered) and ordered == sorted(ordered)
    row['confirmationOrder'] = valid
    if valid:
        row['confirmedToMount'] = timing['mounted']-timing['confirmed']
        row['confirmedToObserver'] = row['observed']-timing['confirmed']
        row['keyToObserved'] = row['observed']-key
    for mark in ('positive','visible'):
        if mark in row:
            row['keyTo'+mark.title()] = row[mark]-key
    # Keep whole intervals, even when they straddle a phase boundary. A gap
    # ending on the first visible callback belongs to the entry bucket.
    frames = row.get('frames', [])
    groups = {name:[] for name in ('preClock','delayOnly','entry','visible','exit','all')}
    delay = row.get('delay',0)
    end = delay + row.get('duration',0)
    for a,b in zip(frames,frames[1:]):
        dt = b[0]-a[0]
        groups['all'].append(dt)
        if b[2] is None or b[2] >= end:
            phase = 'exit' if a[2] is not None else 'preClock'
        elif b[2] <= 0:
            phase = 'preClock'
        elif b[2] <= delay:
            phase = 'delayOnly'
        elif a[2] is None or a[2] <= delay:
            phase = 'entry'
        else:
            phase = 'visible'
        groups[phase].append(dt)
    row['gaps'] = groups
    row['raf'] = {name:intervals(values) for name,values in groups.items()}
    if frames:
        row['firstCallbackAfterKey'] = frames[0][1]-key
        if row.get('previous'):
            row['keyStraddlingInterval'] = frames[0][0]-row['previous'][0]
    row['accepted'] = bool(valid and row.get('done') and row.get('focused') and row.get('trusted')
        and not row.get('duplicateKey') and not row.get('hidden') and not row.get('errors')
        and row['mounts']==1 and row.get('outerCount')==1 and not row.get('residue')
        and row.get('fcp') is not None and row['fcp'] <= key and timing.get('finished')
        and 'positive' in row and 'visible' in row and groups['visible'])


def assets(port):
    result = {}
    for file in ('index.html','sw.js','assets/css/bundle.css','assets/js/shell.js',
                 'assets/js/workspace.js','assets/js/translater.js','assets/js/motion.js'):
        conn = http.client.HTTPConnection('127.0.0.1',port,timeout=12)
        try:
            conn.request('GET','/'+file)
            response = conn.getresponse()
            if response.status != 200:
                raise RuntimeError(f'{port} missing {file}')
            result[file] = hashlib.sha256(response.read()).hexdigest()
        finally:
            conn.close()
    return result


def pair(pw, port, build, index, emit):
    phase = 'cold'
    base = dict(build=build,port=port,round=index,route='translater',width=1440,height=900,dpr=2)
    errors = []
    try:
        with pw.chromium.launch(channel='chrome') as browser:
            base['browser'] = browser.version
            page = browser.new_page(viewport=dict(width=1440,height=900),device_scale_factor=2,
                                    service_workers='block',locale='en-US')
            page.set_default_timeout(15000)
            page.on('pageerror',lambda e:errors.append(type(e).__name__))
            page.on('console',lambda m:errors.append('console.error') if m.type=='error' else None)
            page.add_init_script(INIT)
            page.goto(f'http://127.0.0.1:{port}/#/tools/translater',wait_until='commit')
            page.locator('#trSrc').wait_for(state='visible')
            for i,phase in enumerate(('cold','repeat')):
                page.wait_for_function('window.echoReady()')
                page.keyboard.press('Control+s')
                page.wait_for_function('i=>window.echoRuns[i]?.done',arg=i)
                row = page.evaluate('i=>window.echoRead(i)',i)
                row.update(base,phase=phase,errors=errors.copy())
                analyse(row)
                emit(row)
            phase = 'close'
    except Exception as exc:
        emit(dict(**base,phase=phase,accepted=False,error=type(exc).__name__,errors=errors))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('before',type=int)
    parser.add_argument('after',type=int)
    parser.add_argument('output',type=Path)
    parser.add_argument('--rounds',type=int,default=10)
    args = parser.parse_args()
    if args.rounds < 1 or args.before==args.after:
        parser.error('Use independent ports and a positive number of rounds')
    ports = [('before',args.before),('after',args.after)]
    summary = args.output.with_suffix('.summary.json')
    if summary.exists() or args.output.exists():
        parser.error('Use a new output path')
    args.output.parent.mkdir(exist_ok=True,parents=True)
    start = {k:assets(p) for k,p in ports}
    rows = []
    with args.output.open('x',encoding='utf8') as stream, sync_playwright() as pw:
        def emit(row):
            rows.append(row)
            print(json.dumps(row),file=stream,flush=True)
            print(row['round'],row['build'],row['phase'],row['accepted'],
                  row.get('keyToObserved'),row.get('keyToVisible'),row.get('error',''),flush=True)
        for i in range(args.rounds):
            for build,port in (reversed(ports) if i%2 else ports):
                pair(pw,port,build,i,emit)
    end = {k:assets(p) for k,p in ports}
    ok = start == end and len(rows)==args.rounds*4 and all(r['accepted'] for r in rows)
    report = dict(complete=ok,rounds=args.rounds,assetsUnchanged=start==end,start=start,end=end,groups={})
    for build,_ in ports:
        for phase in ('cold','repeat'):
            group = [r for r in rows if r['build']==build and r['phase']==phase and r['accepted']]
            metrics = {k:intervals([r[k] for r in group]) for k in
                       ('confirmedToMount','confirmedToObserver','keyToObserved','keyToPositive','keyToVisible','firstCallbackAfterKey')}
            metrics['raf'] = {k:intervals([dt for r in group for dt in r['gaps'][k]]) for k in
                              ('preClock','delayOnly','entry','visible','exit','all')}
            metrics['longTasks'] = sum(len(r['longTasks']) for r in group)
            metrics['longTaskMs'] = sum(d for r in group for _,d in r['longTasks'])
            metrics['accepted'] = len(group)
            report['groups'][build+'-'+phase] = metrics
            print(build,phase,'accepted',len(group),'mountP95',metrics['keyToObserved']['p95'],
                  'visible',metrics['raf']['visible'],'longTasks',metrics['longTasks'],flush=True)
    with summary.open('x',encoding='utf8') as stream:
        json.dump(report,stream,indent=2)
    if not ok:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
