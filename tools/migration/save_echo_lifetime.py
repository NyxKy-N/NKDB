"""Real, local Ctrl+S feedback over 65 round trips. Requires Windows and Chrome."""
import argparse
import hashlib
import http.client
import json
from pathlib import Path
import sys
import time
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright
from route_c_gpu_memory import memory
from route_c_optics_lifetime import OBSERVE, SELECTORS, SETTLED

ROUNDS = (5, 20, 20, 20)
CHECKPOINTS = ('documents', 'nodes', 'jsEventListeners', 'heap')
GPU_COUNTERS = ('DedicatedUsage', 'SharedUsage', 'TotalCommitted')
MILESTONES = ('intent', 'requested', 'acquired', 'historyRequested', 'historyRead',
              'historyProcessed', 'historyCommitted', 'persisted', 'confirmed', 'mounted')

# Retain a single record of scalar timestamps only. Observe transaction completion
# independently of the timestamps published by the product, including dedup saves.
INIT = """fields=>{
  localStorage.setItem('nkdb:welcome:4','seen')
  localStorage.setItem('nkdb:workspace-tour:1','done')
  localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
  const s=window.echoProbe={keys:0,mounts:0,ends:0,badLayers:0,phase:'',keyAt:0,commitAt:0}
  addEventListener('keydown',e=>{
    if(!e.isTrusted||!e.ctrlKey||e.key.toLowerCase()!=='s')return
    s.keys++
    s.keyAt=performance.now()
    s.commitAt=0
  },true)
  const get=IDBObjectStore.prototype.get
  IDBObjectStore.prototype.get=function(key){
    const req=get.apply(this,arguments)
    if(s.keyAt && this.name==='files' && this.transaction.mode==='readwrite' &&
       typeof key==='string' && key.endsWith('/history')){
      const keyAt=s.keyAt
      this.transaction.addEventListener('complete',()=>{
        if(s.keyAt===keyAt)s.commitAt=performance.now()
      },{capture:true,once:true})
    }
    return req
  }
  new MutationObserver(list=>{
    for(const row of list){
      for(const node of row.addedNodes){
        if(node.matches?.('.nk-wave-surface,.nk-wave-lens,.nk-wave-warm,#nk-wave-filter'))s.badLayers++
        if(!node.matches?.('.nk-save-aurora'))continue
        s.mounts++
        const at=performance.now()
        const timing=window[Symbol.for('nkdb.aurora.timing')]
        const values=fields.map(k=>timing?.[k])
        s.times=values.map(t=>Number.isFinite(t)?t-s.keyAt:null)
        s.observed=at-s.keyAt
        s.idb=s.commitAt-s.keyAt
        s.phase=document.querySelector('#nk-save')?.dataset.savePhase
        s.ordered=values.every((t,i)=>Number.isFinite(t)&&t>=(i?values[i-1]:s.keyAt)&&t<=at) &&
          s.commitAt>=s.keyAt && s.commitAt<=timing.persisted
        if(!node.isConnected||node.matches('canvas')||node.querySelector('canvas'))s.badLayers++
      }
      for(const node of row.removedNodes)if(node.matches?.('.nk-save-aurora'))s.ends++
    }
  }).observe(document,{subtree:true,childList:true})
}"""


def assets(port):
    # The compact build need not ship the retired optical workers. Include the
    # sealed manifest and build ID to cover changes to all packaged resources.
    paths = ['index.html', 'sw.js', 'assets/css/bundle.css'] + [
        'assets/js/' + name + '.js' for name in
        ('version', 'shell', 'next', 'workspace', 'studio', 'motion', 'er', 'noer', 'ra', 'translater')]
    result = {}
    for path in paths:
        conn = http.client.HTTPConnection('127.0.0.1', port, timeout=12)
        try:
            conn.request('GET', '/' + path)
            response = conn.getresponse()
            if response.status != 200:
                raise RuntimeError('Missing local asset ' + path)
            raw = response.read()
            result[path] = dict(bytes=len(raw), sha256=hashlib.sha256(raw).hexdigest())
        finally:
            conn.close()
    return result


def growth(rows, names):
    return [k for k in names if rows[0][k] < rows[1][k] < rows[2][k]]


def run(browser, options, emit):
    context = browser.new_context(viewport=dict(width=1440, height=900), device_scale_factor=2,
                                  locale='en-US', service_workers='block')
    errors, checkpoints, samples = [], [], []
    counts = dict(workers=0, feedbackWorkers=0, activeWorkers=0, active=False)
    initial = assets(options.port)
    gpu = browser.new_browser_cdp_session()
    emit(dict(browser=browser.version, route=options.route, rounds=ROUNDS,
              viewport=[1440, 900], dpr=2, assets=initial))

    def measure(group, phase):
        start = time.monotonic()
        result = memory(gpu)
        result.update(group=group, phase=phase, queryMs=round((time.monotonic()-start)*1000))
        samples.append(result)
        emit(dict(stage='windows', **result))

    def worker_created(worker):
        counts['workers'] += 1
        path = urlsplit(worker.url).path.rsplit('/', 1)[-1].lower()
        if path.startswith(('aurora-', 'save-')) or counts['active']:
            counts['feedbackWorkers'] += 1

    try:
        page = context.new_page()
        page.on('pageerror', lambda e: errors.append(type(e).__name__))
        page.on('console', lambda e: errors.append('console.error') if e.type == 'error' else None)
        page.on('worker', worker_created)
        page.add_init_script('(' + INIT + ')(' + json.dumps(MILESTONES) + ')')
        root = f'http://127.0.0.1:{options.port}/#/tools/'
        home = 'projects' if options.route != 'projects' else 'report'

        def visit(route):
            page.goto(root + route)
            page.locator(SELECTORS[route]).wait_for()
            page.wait_for_function(SETTLED)

        visit(home)
        session = context.new_cdp_session(page)
        iteration = 0
        for group, count in enumerate(ROUNDS):
            for step in range(count):
                visit(options.route)
                page.locator('#nk-save:enabled').wait_for()
                iteration += 1
                counts['active'] = True
                page.keyboard.press('Control+s')
                page.wait_for_function('n=>echoProbe.mounts>=n', arg=iteration)
                page.wait_for_function("""n=>echoProbe.ends>=n &&
                  document.querySelector('#nk-save')?.dataset.savePhase==='idle'""", arg=iteration)
                page.wait_for_function(SETTLED)
                result = page.evaluate(OBSERVE)
                stats = page.evaluate('echoProbe')
                counts['active'] = False
                counts['activeWorkers'] = len(page.workers)
                times = dict(zip(MILESTONES, stats.pop('times'), strict=True))
                emit(dict(group=group, step=step, stage='effect', mounted=stats['mounts']-iteration+1,
                          timingsMs=times, stats=stats, sample=result, **counts))
                if (errors or stats['phase'] != 'saved' or not stats['ordered'] or
                        any(stats[k] != iteration for k in ('keys', 'mounts', 'ends')) or
                        stats['badLayers'] or counts['feedbackWorkers'] or result['temporary'] or
                        result['active'] or result['tracked']):
                    raise RuntimeError('Feedback order, count, worker or cleanup failed')
                if step == 0:
                    measure(group, 'effect')
                visit(home)
            page.wait_for_function("""()=>typeof window[Symbol.for('nkdb.aurora.prepare')]!=='function'
              && !window[Symbol.for('nkdb.aurora.gpu')]""", polling=250, timeout=80000)
            page.wait_for_function(SETTLED)
            session.send('HeapProfiler.collectGarbage')
            current = page.evaluate(OBSERVE)
            current.update(session.send('Memory.getDOMCounters'))
            current['heap'] = session.send('Runtime.getHeapUsage')['usedSize']
            counts['activeWorkers'] = len(page.workers)
            emit(dict(group=group, stage='idle', sample=current, errors=errors, **counts))
            if errors or counts['feedbackWorkers'] or any(current[k] for k in ('temporary', 'active', 'tracked')):
                raise RuntimeError('Resource remained after idle')
            measure(group, 'idle')
            if group:
                checkpoints.append(current)
        increasing = growth(checkpoints, CHECKPOINTS)
        emit(dict(stage='trend', increasing=increasing, gpuMemory=None))
    finally:
        context.close()
        idle = [s for s in samples if s['phase'] == 'idle' and s['group']]
        stable = initial == assets(options.port)
        complete = (len(idle) == 3 and len(samples) == 8 and stable and
                    len({s['pid'] for s in samples}) == 1)
        gpu_growth = growth(idle, GPU_COUNTERS) if complete else []
        emit(dict(stage='windows-trend', complete=complete, increasing=gpu_growth,
                  assetsUnchanged=stable))
    if increasing or gpu_growth or not complete:
        raise RuntimeError('Growth or incomplete lifetime samples')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    parser.add_argument('--port', type=int, default=4518)
    parser.add_argument('--route', choices=SELECTORS, default='er')
    args = parser.parse_args()
    if sys.platform != 'win32' or not 1 <= args.port <= 65535:
        parser.error('Requires Windows and a valid localhost port')
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open('x', encoding='utf-8') as stream:
        def emit(row):
            print(json.dumps(row), file=stream, flush=True)
        try:
            with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
                run(browser, args, emit)
        except Exception as error:
            emit(dict(failure=type(error).__name__))
            raise


if __name__ == '__main__':
    main()
