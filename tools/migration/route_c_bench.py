"""Paired, serialized local runs. Preserve each launch including incomplete pairs."""
import argparse
import hashlib
import http.client
import json
import math
import os
from pathlib import Path
import statistics
import subprocess
import sys

ROUTES = ('er', 'translater', 'noer', 'ra', 'projects', 'report')
BUILDS = ('before', 'after')


def rank(values, fraction):
    ordered = sorted(values)
    return ordered[math.ceil(len(ordered) * fraction) - 1] if ordered else None


def distribution(values):
    samples = [v for v in values if isinstance(v,(float,int)) and math.isfinite(v)]
    return dict(n=len(samples),p50=rank(samples,.5),p95=rank(samples,.95),
                p99=rank(samples,.99),worst=max(samples,default=None))


def intervals(values):
    values=[v for v in values if v>0]
    return dict(**distribution(values),slowMs=sum(v for v in values if v>33.3),
                over={str(ms):sum(v>ms for v in values) for ms in (33.3,50,100)})


def stages(row):
    # The historic gap window starts at a JS time stamp just before input.
    # This independent view only counts actual pairs of rAF callbacks.
    startup=row.get('startup') or {}
    points=[*zip(startup.get('frames',[]),startup.get('arrivals',[])),
            *((r[0],r[1]) for r in row.get('callbacks',[]))]
    key=next(e[1] for e in row['events'] if isinstance(e,list) and e[0]=='save')
    mark=row['timeline']
    boundaries=(('beforeKey',key),('beforeObserver',key+row['keyToObserved']),
                ('beforeClock',mark.get('active')),('beforeCrestWindow',mark.get('crest')))
    parts={name:[] for name,_ in boundaries}
    parts['remaining']=[]
    parts['unresolved']=[]
    for a,b in zip(points,points[1:]):
        if b[0]<=a[0]:continue
        for name,edge in boundaries:
            if edge is None:
                parts['unresolved'].append(b[0]-a[0])
                break
            if b[1]<edge:
                parts[name].append(b[0]-a[0])
                break
        else:parts['remaining'].append(b[0]-a[0])
    parts['allCallbacks']=[b[1]-a[1] for a,b in zip(points,points[1:])]
    parts['allTimestamps']=[b[0]-a[0] for a,b in zip(points,points[1:])]
    for name in ('active','crest','field'):parts[name]=row.get(name,[])
    return parts


def milestones(row):
    key=next(e[1] for e in row['events'] if isinstance(e,list) and e[0]=='save')
    timing=row.get('timing') or {}
    result={name:timing[name]-key if isinstance(timing.get(name),(int,float)) else None for name in
            ('intent','requested','acquired','historyRequested','historyRead','historyProcessed',
             'historyCommitted','persisted','confirmed','mounted','workers','firstFollow',
             'cpuStarted','cpuReady','positiveClock','firstFieldSubmit','firstGpuSubmit',
             'firstSweepTick','released')}
    result['mutationObserver']=row['keyToObserved']
    env=row.get('startup')
    if env:
        result['navigationToFirstFrame']=env['frames'][0] if env.get('frames') else None
        bounds=row['host']
        for field in ('clockBefore','clockAfter'):
            if result['mounted'] is not None:
                result['launchToMount_'+field]=bounds[field]-bounds['pageClock']+timing['mounted']
    return result


def summarize(rows, n):
    passed = [r for r in rows.values() if r.get('accepted') and r.get('gaps')]
    gaps = [g for r in passed for g in r['gaps'] if g > 0]
    mounts = [r['keyToObserved'] for r in passed]
    startup = [r['host']['visible'] for r in passed if r.get('startup')]
    phases={}
    times={}
    runs=[]
    for r in passed:
        windows=stages(r)
        for k,values in windows.items():phases.setdefault(k,[]).extend(values)
        milestones_ms=milestones(r)
        for k,v in milestones_ms.items():times.setdefault(k,[]).append(v)
        runs.append(dict(round=r['round'],historical=intervals(r['gaps']),
                         windows={k:intervals(v) for k,v in windows.items()},keyMs=milestones_ms,
                         shifts=len(r.get('shifts',[])),longTasks=len(r['longTasks']),
                         taskMs=r['task_ms'],environment=r.get('environment')))
    return dict(planned=n, succeeded=len(passed), failed=n-len(passed),
                runs=runs,windows={k:intervals(v) for k,v in phases.items()},
                milestonesMs={k:distribution(v) for k,v in times.items()},
                gpuMs=distribution([((r.get('diagnostics') or {}).get('gpu') or {}).get('gpuMs') for r in passed]),
                taskMs=distribution([r['task_ms'] for r in passed]),
                shifts=sum(len(r.get('shifts',[])) for r in passed),
                missing=[i for i in range(n) if i not in rows],
                intervals=len(gaps), p50=rank(gaps, .5), p95=rank(gaps, .95),
                p99=rank(gaps, .99), worst=max(gaps, default=None),
                over={str(ms):sum(g > ms for g in gaps) for ms in (33.3, 50, 100)},
                slowMs=sum(g for g in gaps if g > 33.3),
                mountP95=rank(mounts, .95), mountP99=rank(mounts, .99),
                launchToVisibleP95=rank(startup, .95),
                longTasks=sum(len(r['longTasks']) for r in passed),
                maxNodes=max((r['nodes'] for r in passed), default=None),
                maxHeap=max((r['heap'] for r in passed), default=None),
                maxListeners=max((r['listeners'] for r in passed), default=None),
                gpuMemory=None, displayPresentation=None)


def paired(before, after):
    rows = []
    for i in sorted(before.keys() & after.keys()):
        left, right = before[i], after[i]
        if not (left.get('accepted') and right.get('accepted')):
            continue
        if any(left.get(k) != right.get(k) for k in ('browser','renderer','dpr','headed','size')):
            continue
        if any(left['environment'].get(k)!=right['environment'].get(k) for k in ('language','theme','mode','focused')):
            continue
        def diff(a, b):
            return dict(before=a,after=b,delta=b-a,relative=(b-a)/a if a else None,
                        change='regressed' if b>a else 'improved' if b<a else 'unchanged')
        rows.append(dict(round=i, mount=diff(left['keyToObserved'], right['keyToObserved']),
                         worst=diff(max(left['gaps']),max(right['gaps'])),
                         slowCount=diff(sum(g>33.3 for g in left['gaps']),sum(g>33.3 for g in right['gaps'])),
                         slowMs=diff(sum(g for g in left['gaps'] if g>33.3),sum(g for g in right['gaps'] if g>33.3))))
    changes = {}
    for key in ('mount','worst','slowCount','slowMs'):
        values = [r[key]['delta'] for r in rows]
        if values:
            changes[key] = dict(median=statistics.median(values), low=min(values), high=max(values))
    return dict(count=len(rows), rounds=rows, changes=changes)


def batch(out, route, kind, opts):
    tag = route+'-'+kind
    restart = kind == 'restart'
    rounds = opts.rounds+int(restart)
    env = dict(os.environ, EDITOR=route, BASE_PORT=str(opts.before), AFTER_PORT=str(opts.after),
               ROUNDS=str(rounds), DPR=str(opts.dpr))
    for flag in ('WARM','RESTART_PROFILE','NO_WORKER','MAIN_GL','HEADED'):
        env.pop(flag,None)
    if restart:
        env['RESTART_PROFILE']='1'
    if kind == 'warmed':
        env['WARM']='1'
    log = out/(tag+'.jsonl')
    with log.open('xb') as raw, (out/(tag+'.log')).open('xb') as console:
        proc = subprocess.run([sys.executable,'-u',str(Path(__file__).with_name('frames.py')),*BUILDS],
                              env=env,stdout=console,stderr=raw,check=False)
    first = 'restarted' if restart else kind
    buckets = {phase:{b:{} for b in BUILDS} for phase in (first,'repeat')}
    errors = []
    for number, line in enumerate(log.read_text(encoding='utf-8',errors='replace').splitlines(),1):
        try:
            row = json.loads(line)
        except ValueError:
            errors.append(dict(line=number,error='non-json'))
            continue
        if row.get('error'):
            errors.append(dict(line=number,error=row['error']))
        if row.get('phase') not in buckets or 'gaps' not in row:
            continue
        # Round zero primes a dedicated persistent profile. It is never a restart.
        index = row['round']-int(restart)
        if index < 0:
            continue
        bucket = buckets[row['phase']][row['build']]
        if index in bucket:
            errors.append(dict(line=number,error='duplicate observation'))
            continue
        bucket[index]=row
    report=dict(route=route, cohort=kind, returncode=proc.returncode, errors=errors, phases={})
    for phase, groups in buckets.items():
        report['phases'][phase]=dict(
            before=summarize(groups['before'],opts.rounds),
            after=summarize(groups['after'],opts.rounds),
            comparison=paired(groups['before'],groups['after']))
    report['complete']=not proc.returncode and not errors and all(
        p['comparison']['count']==opts.rounds for p in report['phases'].values())
    with (out/(tag+'.json')).open('x',encoding='utf-8') as file:
        json.dump(report,file,indent=2)
    print(tag, 'complete samples' if report['complete'] else 'incomplete samples',flush=True)
    return report['complete']


def assets(port):
    # Strictly loopback. Do not follow redirects or print response contents.
    output={}
    for name in ['index.html','sw.js','assets/css/bundle.css']+[
            'assets/js/'+file+'.js' for file in ('shell','next','studio','motion','aurora-worker',
                                                  'aurora-gpu','er','noer','ra','translater')]:
        conn=http.client.HTTPConnection('127.0.0.1',port,timeout=12)
        try:
            conn.request('GET','/'+name)
            response=conn.getresponse()
            if response.status!=200:raise RuntimeError('Missing local asset '+name)
            raw=response.read()
            output[name]=dict(bytes=len(raw),sha256=hashlib.sha256(raw).hexdigest())
        finally:conn.close()
    return output


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('out',type=Path)
    parser.add_argument('--before',type=int,default=4524)
    parser.add_argument('--after',type=int,default=4518)
    parser.add_argument('--rounds',type=int,default=10)
    parser.add_argument('--dpr',type=float,default=2)
    opts=parser.parse_args()
    if opts.rounds<10 or opts.before==opts.after:
        parser.error('Use two independent localhost ports and at least ten paired launches.')
    opts.out.mkdir(exist_ok=False,parents=True)
    def manifest():
        return dict(before=assets(opts.before),after=assets(opts.after))
    frozen=manifest()
    with (opts.out/'plan.json').open('x') as stream:
        json.dump(dict(rounds=opts.rounds,routes=ROUTES,dpr=opts.dpr,before=opts.before,
                       after=opts.after,unit='ms',assets=frozen),stream)
    results=[batch(opts.out,r,k,opts) for r in ROUTES for k in ('cold','warmed','restart')]
    end=manifest()
    with (opts.out/'end.json').open('x') as stream:
        json.dump(dict(assets=end,unchanged=frozen==end),stream)
    sys.exit(0 if all(results) and frozen==end else 1)
