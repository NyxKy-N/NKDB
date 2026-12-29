"""Summarise the original full interval. Include the pre-clock stall."""
from collections import defaultdict
from pathlib import Path
import argparse
import json
import statistics
import sys

def load(path):
    return [json.loads(row) for row in path.read_text(encoding="utf-8-sig").splitlines() if row.strip()]

def analyse(prefix):
    base = Path("test-results/refactor5")
    frames = load(base / (prefix + "-frames.log"))
    path = base / (prefix + "-metrics.log")
    try:
        details = load(path)
    except json.JSONDecodeError:
        # Keep interrupted runs from pre-JSON harness versions as failures.
        text=path.read_text(encoding="utf-8-sig")
        if frames or 'Page.wait_for_function: Timeout' not in text or 'nkdb.aurora.prepare' not in text:
            raise
        print(prefix,"FAILED","idle preparation timed out")
        return dict(failures=[dict(phase="warmed",error="not prepared",log=path.name)],samples={})
    metrics = {(d["build"], d["round"], d["phase"]):d for d in details if "events" in d}
    groups = defaultdict(list)
    for chrome, index, edition, phase, count, median, p95, worst, slow, tasks, residue in frames:
        d = metrics[edition,index,phase]
        events = d["events"][1:-1]
        key = next(e[1] for e in events if e[0]=="save")
        mount = next(e[2] for e in events if e[:2]==["nk-save-aurora",True])
        gaps = [e for e in events if e[0]=="gap"]
        # Browser timestamps can straddle the hotkey, mount or first frame.
        # Classify by endpoint, never discard those intervals from totals.
        beforeKey=sum(e[2]<key for e in gaps)
        beforeMount=sum(key<=e[2]<mount for e in gaps)
        noClock=sum(e[2]>=mount and not e[4] for e in gaps)
        groups[edition+"-"+phase].append(dict(round=index,frames=count,p50=round(median,2),
            p95=round(p95,2),worst=round(worst,2),over33=slow,longTasks=len(tasks),residue=residue,
            preKeySlow=beforeKey,keyToMountSlow=beforeMount,zeroClockSlow=noClock,
            runningSlow=len(gaps)-beforeKey-beforeMount-noClock,
            keyToMount=round(mount-key,2),taskMs=round(d["task_ms"],2),heap=d["heap"],
            size=d.get("size"),activeMax=d.get("activeMax"),crestMax=d.get("crestMax"),crestCount=d.get("crestCount"),clockAtWorstSlowGap=max(gaps,key=lambda e:e[2]-e[1])[-1] if gaps else None))
    failures = [{k: d[k] for k in ("build","round","phase","route","error")} for d in details if "error" in d]
    for failure in failures:
        print(prefix,"FAILED",failure)
    if not groups:
        if failures:
            return dict(failures=failures, samples={})
        raise ValueError("Empty frame sample")
    for title,items in groups.items():
        median = lambda k: round(statistics.median(r[k] for r in items),2)
        total = lambda k: sum(r[k] for r in items)
        print(prefix,title,len(items),median("p50"),median("p95"),max(r["worst"] for r in items),
              total("over33"),total("longTasks"),median("keyToMount"),median("taskMs"),total("residue"))
    return dict(chrome=chrome,gpu=details[0]["renderer"],editor=d["route"],dpr=d["dpr"],headed=d.get("headed"),samples=groups,failures=failures)

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('prefixes',nargs='+')
    parser.add_argument('--output',type=Path,default=Path("docs/5.0/motion-samples.json"))
    args=parser.parse_args()
    report={k:analyse(k) for k in args.prefixes}
    args.output.write_text(json.dumps(report,indent=2)+"\n",encoding="utf-8")
    if any(v.get("failures") for v in report.values()):
        sys.exit(1)
